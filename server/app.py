"""Local HTTP + Live-Sync SSE sidecar server for Primordial Planet."""

from __future__ import annotations

import argparse
import json
import mimetypes
import os
import queue
import signal
import sys
import threading
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

from server.graph_ecosystem import build_planet_payload
from server.vault_parser import VaultSnapshot, build_demo_snapshot, scan_vault


def _config_file_path() -> Path:
    return Path.home() / ".config" / "w-planet" / "config.json"


def _load_saved_vault_path() -> str | None:
    cfg_path = _config_file_path()
    try:
        if not cfg_path.is_file():
            return None
        data = json.loads(cfg_path.read_text(encoding="utf-8"))
        vp = str(data.get("vault_path") or "").strip()
        return vp or None
    except (OSError, ValueError, TypeError):
        return None


def _save_vault_path(vault_path: Path) -> None:
    cfg_path = _config_file_path()
    try:
        cfg_path.parent.mkdir(parents=True, exist_ok=True)
        cfg_path.write_text(
            json.dumps({"vault_path": str(vault_path.expanduser())}, indent=2, ensure_ascii=False),
            encoding="utf-8",
        )
    except OSError:
        pass

MIME_OVERRIDES = {
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".glb": "model/gltf-binary",
    ".wasm": "application/wasm",
    ".mp3": "audio/mpeg",
}

ALLOWED_SPECIES = (
    "trex",
    "spinosaurus",
    "velociraptor",
    "brachiosaurus",
    "triceratops",
    "stegosaurus",
    "ankylosaurus",
    "parasaurolophus",
    "mosasaurus",
    "plesiosaurus",
    "ichthyosaurus",
    "dunkleosteus",
    "pteranodon",
    "quetzalcoatlus",
    "dimorphodon",
)


def _is_valid_glb(path: Path) -> bool:
    try:
        if not path.is_file():
            return False
        with path.open("rb") as fh:
            return fh.read(4) == b"glTF"
    except (OSError, PermissionError):
        return False


def _discover_models(search_dirs: list[Path]) -> dict[str, Path]:
    found: dict[str, Path] = {}
    for directory in search_dirs:
        try:
            if not directory.is_dir():
                continue
        except (OSError, PermissionError):
            continue
        for sp in ALLOWED_SPECIES:
            if sp in found:
                continue
            cand = directory / f"{sp}.glb"
            if _is_valid_glb(cand):
                found[sp] = cand
    return found


class PlanetStateStore:
    """Thread-safe cache, vault mtime watcher, and SSE broadcaster."""

    def __init__(self, vault_path: Path, watch_interval: float = 2.5) -> None:
        self._lock = threading.RLock()
        self._vault_path = vault_path.expanduser()
        self._watch_interval = max(0.05, float(watch_interval))
        self._revision = 0
        self._fingerprint = ""
        self._snapshot: VaultSnapshot | None = None
        self._payload_cache: dict[bool, dict[str, Any]] = {}
        self._subscribers: set[queue.Queue[str]] = set()
        self._stop_event = threading.Event()
        self._watcher_thread: threading.Thread | None = None
        self.refresh_if_changed(force=True)

    @property
    def vault_path(self) -> Path:
        with self._lock:
            return self._vault_path

    @property
    def revision(self) -> int:
        with self._lock:
            return self._revision

    @property
    def vault_status(self) -> str:
        with self._lock:
            return self._snapshot.vault_status if self._snapshot else "not_found"

    def _effective_snapshot(self, raw_snap: VaultSnapshot) -> VaultSnapshot:
        if raw_snap.vault_status in ("permission_denied", "not_found") or not raw_snap.notes:
            status = raw_snap.vault_status if raw_snap.vault_status != "ok" else "demo"
            return build_demo_snapshot(raw_snap.vault_path, vault_status=status)
        return raw_snap

    def refresh_if_changed(self, force: bool = False) -> bool:
        with self._lock:
            current_path = self._vault_path
        raw_snap = scan_vault(current_path)
        effective = self._effective_snapshot(raw_snap)

        subs_to_notify: list[queue.Queue[str]] = []
        new_rev = 0
        with self._lock:
            if not force and effective.fingerprint == self._fingerprint and effective.vault_status == (
                self._snapshot.vault_status if self._snapshot else ""
            ):
                return False
            self._revision += 1
            new_rev = self._revision
            self._fingerprint = effective.fingerprint
            self._snapshot = effective
            self._payload_cache.clear()
            subs_to_notify = list(self._subscribers)

        msg = f"event: planet_updated\ndata: {json.dumps({'revision': new_rev, 'vault_status': effective.vault_status})}\n\n"
        for q in subs_to_notify:
            try:
                q.put_nowait(msg)
            except queue.Full:
                pass
        return True

    def get_payload(self, include_noise: bool = False) -> dict[str, Any]:
        with self._lock:
            if include_noise not in self._payload_cache:
                snap = self._snapshot or build_demo_snapshot(str(self._vault_path), "demo")
                self._payload_cache[include_noise] = build_planet_payload(
                    snap,
                    include_noise=include_noise,
                    revision=self._revision,
                )
            return self._payload_cache[include_noise]

    def set_vault_path(self, new_path: Path) -> dict[str, Any]:
        with self._lock:
            self._vault_path = new_path.expanduser()
        self.refresh_if_changed(force=True)
        return self.get_payload(include_noise=False)

    def subscribe_sse(self) -> queue.Queue[str]:
        q: queue.Queue[str] = queue.Queue(maxsize=32)
        with self._lock:
            self._subscribers.add(q)
        return q

    def unsubscribe_sse(self, q: queue.Queue[str]) -> None:
        with self._lock:
            self._subscribers.discard(q)

    def start_watcher(self) -> None:
        if self._watcher_thread is not None and self._watcher_thread.is_alive():
            return
        self._stop_event.clear()

        def _loop() -> None:
            while not self._stop_event.wait(self._watch_interval):
                try:
                    self.refresh_if_changed(force=False)
                except Exception:
                    pass

        self._watcher_thread = threading.Thread(target=_loop, name="vault-watcher", daemon=True)
        self._watcher_thread.start()

    def stop(self) -> None:
        self._stop_event.set()
        with self._lock:
            subs = list(self._subscribers)
        for q in subs:
            try:
                q.put_nowait("")
            except queue.Full:
                pass
        if self._watcher_thread and self._watcher_thread.is_alive():
            self._watcher_thread.join(timeout=1.0)


class _ReusableThreadingHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True


def _make_handler(
    store: PlanetStateStore,
    web_dir: Path,
    port_ref: list[int],
    model_dirs: list[Path],
) -> type[BaseHTTPRequestHandler]:
    web_root = web_dir.resolve()

    class PrimordialHandler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            return

        def _send_json(self, obj: Any, status: int = 200) -> None:
            raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(raw)

        def _serve_static(self, rel_url_path: str, head_only: bool = False) -> None:
            rel = rel_url_path.lstrip("/") or "index.html"
            candidate = (web_root / rel).resolve()
            if not candidate.is_relative_to(web_root) or not candidate.is_file():
                self.send_error(HTTPStatus.NOT_FOUND)
                return
            ext = candidate.suffix.lower()
            ctype = MIME_OVERRIDES.get(ext) or mimetypes.guess_type(str(candidate))[0] or "application/octet-stream"
            data = candidate.read_bytes()
            total_len = len(data)

            range_hdr = self.headers.get("Range")
            if range_hdr and range_hdr.startswith("bytes="):
                spec = range_hdr[6:].split(",", 1)[0].strip()
                if "-" in spec:
                    start_s, end_s = spec.split("-", 1)
                    try:
                        if start_s == "":
                            suffix_len = int(end_s)
                            start = max(0, total_len - suffix_len)
                            end = total_len - 1
                        else:
                            start = int(start_s)
                            end = int(end_s) if end_s else total_len - 1
                    except ValueError:
                        self.send_error(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                        return

                    if total_len == 0 or start < 0 or start >= total_len or end < start:
                        self.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                        self.send_header("Content-Range", f"bytes */{total_len}")
                        self.send_header("Content-Length", "0")
                        self.end_headers()
                        return

                    end = min(end, total_len - 1)
                    chunk = data[start : end + 1]
                    self.send_response(HTTPStatus.PARTIAL_CONTENT)
                    self.send_header("Content-Type", ctype)
                    self.send_header("Accept-Ranges", "bytes")
                    self.send_header("Content-Range", f"bytes {start}-{end}/{total_len}")
                    self.send_header("Content-Length", str(len(chunk)))
                    self.send_header("Cache-Control", "no-cache")
                    self.end_headers()
                    if not head_only:
                        self.wfile.write(chunk)
                    return

            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", ctype)
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Length", str(total_len))
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            if not head_only:
                self.wfile.write(data)

        def do_HEAD(self) -> None:  # noqa: N802
            parsed = urlparse(self.path)
            if not parsed.path.startswith("/api/"):
                self._serve_static(parsed.path, head_only=True)
                return
            self.send_error(HTTPStatus.METHOD_NOT_ALLOWED)

        def do_GET(self) -> None:  # noqa: N802
            parsed = urlparse(self.path)
            path = parsed.path

            if path == "/api/ping":
                self._send_json(
                    {
                        "ok": True,
                        "app": "primordial-planet",
                        "port": port_ref[0],
                        "web_dir": str(web_root),
                        "vault_path": str(store.vault_path),
                        "vault_status": store.vault_status,
                        "revision": store.revision,
                    }
                )
                return

            if path == "/api/config/vault":
                self._send_json(
                    {
                        "vault_path": str(store.vault_path),
                        "vault_status": store.vault_status,
                        "vault_name": store.vault_path.name,
                    }
                )
                return

            if path == "/api/planet":
                qs = parse_qs(parsed.query)
                inc = qs.get("include_noise", ["0"])[0] in ("1", "true", "yes")
                self._send_json(store.get_payload(include_noise=inc))
                return

            if path == "/api/models":
                discovered = _discover_models(model_dirs)
                urls: dict[str, str] = {}
                for sp, fpath in discovered.items():
                    try:
                        mtime = int(fpath.stat().st_mtime)
                    except (OSError, PermissionError):
                        mtime = 0
                    urls[sp] = f"/api/models/{sp}.glb?m={mtime}"
                self._send_json({"models": urls})
                return

            if path.startswith("/api/models/") and path.endswith(".glb"):
                sp = path[len("/api/models/") : -4]
                if sp in ALLOWED_SPECIES:
                    discovered = _discover_models(model_dirs)
                    fpath = discovered.get(sp)
                    if fpath is not None:
                        try:
                            data = fpath.read_bytes()
                            self.send_response(HTTPStatus.OK)
                            self.send_header("Content-Type", "model/gltf-binary")
                            self.send_header("Content-Length", str(len(data)))
                            self.send_header("Cache-Control", "no-cache")
                            self.end_headers()
                            self.wfile.write(data)
                            return
                        except (OSError, PermissionError):
                            pass
                self.send_error(HTTPStatus.NOT_FOUND)
                return

            if path == "/api/events":
                self.send_response(HTTPStatus.OK)
                self.send_header("Content-Type", "text/event-stream; charset=utf-8")
                self.send_header("Cache-Control", "no-cache")
                self.send_header("Connection", "keep-alive")
                self.end_headers()
                q = store.subscribe_sse()
                try:
                    self.wfile.write(b": connected\n\n")
                    self.wfile.flush()
                    while not store._stop_event.is_set():
                        try:
                            evt = q.get(timeout=15.0)
                        except queue.Empty:
                            self.wfile.write(b": keepalive\n\n")
                            self.wfile.flush()
                            continue
                        if not evt:
                            break
                        self.wfile.write(evt.encode("utf-8"))
                        self.wfile.flush()
                except (BrokenPipeError, ConnectionResetError, OSError):
                    pass
                finally:
                    store.unsubscribe_sse(q)
                return

            self._serve_static(path)

        def do_POST(self) -> None:  # noqa: N802
            parsed = urlparse(self.path)
            if parsed.path != "/api/config/vault":
                self.send_error(HTTPStatus.NOT_FOUND)
                return
            try:
                length = int(self.headers.get("Content-Length") or "0")
            except ValueError:
                length = 0
            raw = self.rfile.read(min(length, 65536)) if length > 0 else b"{}"
            try:
                body = json.loads(raw.decode("utf-8"))
            except json.JSONDecodeError:
                self._send_json({"error": "Invalid JSON"}, status=400)
                return
            vp = str(body.get("vault_path") or "").strip()
            if not vp:
                self._send_json({"error": "Missing vault_path"}, status=400)
                return
            payload = store.set_vault_path(Path(vp))
            if payload.get("vault_status") == "ok":
                _save_vault_path(Path(vp))
            self._send_json({"ok": True, "vault_path": payload["vault_path"], "vault_status": payload["vault_status"], "revision": payload["revision"]})

    return PrimordialHandler


def create_http_server(
    host: str,
    port: int,
    vault_path: Path,
    web_dir: Path,
    watch_interval: float = 2.5,
    models_dir: Path | None = None,
) -> tuple[ThreadingHTTPServer, PlanetStateStore]:
    """Create the sidecar HTTP/SSE server and start its background vault watcher."""
    store = PlanetStateStore(vault_path=vault_path, watch_interval=watch_interval)
    port_ref = [port]
    override_dir = models_dir if models_dir is not None else Path.home() / "Desktop" / "Dinosauri GLB"
    bundled_dir = web_dir / "assets" / "models"
    handler_cls = _make_handler(store, web_dir, port_ref, [override_dir, bundled_dir])
    server = _ReusableThreadingHTTPServer((host, port), handler_cls)
    port_ref[0] = server.server_address[1]
    store.start_watcher()
    return server, store


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="w planet local sidecar server")
    parser.add_argument("--host", default=os.environ.get("PRIMORDIAL_HOST", "127.0.0.1"))
    parser.add_argument("--port", type=int, default=int(os.environ.get("PRIMORDIAL_PORT", "4325")))
    default_vault = (
        os.environ.get("W_PLANET_VAULT")
        or os.environ.get("WASDELO_VAULT_PATH")
        or _load_saved_vault_path()
        or str(Path.home() / "Desktop/Second Brain")
    )
    parser.add_argument(
        "--vault",
        default=default_vault,
    )
    parser.add_argument(
        "--web-dir",
        default=str(Path(__file__).resolve().parent.parent / "web"),
    )
    parser.add_argument(
        "--models-dir",
        default=os.environ.get("PRIMORDIAL_MODELS_DIR", str(Path.home() / "Desktop" / "Dinosauri GLB")),
    )
    args = parser.parse_args(argv)

    server, store = create_http_server(
        host=args.host,
        port=args.port,
        vault_path=Path(args.vault),
        web_dir=Path(args.web_dir),
        models_dir=Path(args.models_dir),
    )

    def _shutdown_handler(_signum: int, _frame: Any) -> None:
        store.stop()
        threading.Thread(target=server.shutdown, daemon=True).start()

    signal.signal(signal.SIGTERM, _shutdown_handler)
    signal.signal(signal.SIGINT, _shutdown_handler)

    try:
        server.serve_forever()
    finally:
        store.stop()
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
