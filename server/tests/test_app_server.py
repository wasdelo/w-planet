import http.client
import json
import tempfile
import threading
import time
import unittest
from pathlib import Path
from urllib.request import ProxyHandler, build_opener

from server.app import create_http_server

_DIRECT_OPENER = build_opener(ProxyHandler({}))


def _get(url: str):
    return _DIRECT_OPENER.open(url, timeout=3)


def _write_mini_vault(root: Path) -> None:
    atomic_dir = root / "03 - Risorse/Note Atomiche"
    atomic_dir.mkdir(parents=True, exist_ok=True)
    names = ["Concetto A", "Concetto B", "Concetto C", "Concetto D", "Concetto E", "Concetto F"]
    for idx, name in enumerate(names):
        links = " ".join(f"[[{other}]]" for j, other in enumerate(names) if j != idx)
        (atomic_dir / f"{name}.md").write_text(
            f"---\ntipo: atomica\nstato: consolidata\npadronanza: 4\n---\n# {name}\n{links}\n",
            encoding="utf-8",
        )


class AppServerTests(unittest.TestCase):
    def test_ping_and_planet_with_temp_vault(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            vault_dir = tmp_path / "vault"
            web_dir = tmp_path / "web"
            web_dir.mkdir()
            (web_dir / "index.html").write_text("<html><body>Primordial</body></html>", encoding="utf-8")
            _write_mini_vault(vault_dir)

            server, store = create_http_server("127.0.0.1", 0, vault_dir, web_dir, watch_interval=0.2)
            port = server.server_address[1]
            t = threading.Thread(target=server.serve_forever, daemon=True)
            t.start()
            try:
                with _get(f"http://127.0.0.1:{port}/api/ping") as r:
                    self.assertEqual(r.status, 200)
                    ping = json.loads(r.read().decode("utf-8"))
                    self.assertTrue(ping["ok"])
                    self.assertEqual(ping["vault_status"], "ok")

                with _get(f"http://127.0.0.1:{port}/api/planet") as r:
                    self.assertEqual(r.status, 200)
                    planet = json.loads(r.read().decode("utf-8"))
                    self.assertEqual(planet["vault_status"], "ok")
                    self.assertGreaterEqual(planet["stats"]["creature_count"], 1)

                with _get(f"http://127.0.0.1:{port}/") as r:
                    self.assertEqual(r.status, 200)
                    self.assertIn("text/html", r.headers.get("Content-Type", ""))
                    self.assertIn("Primordial", r.read().decode("utf-8"))
            finally:
                store.stop()
                server.shutdown()
                server.server_close()

    def test_planet_endpoint_falls_back_to_demo_when_vault_unreadable(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            web_dir = Path(tmp) / "web"
            web_dir.mkdir()
            (web_dir / "index.html").write_text("<html></html>", encoding="utf-8")
            missing_vault = Path(tmp) / "nonexistent_vault"

            server, store = create_http_server("127.0.0.1", 0, missing_vault, web_dir, watch_interval=0.5)
            port = server.server_address[1]
            t = threading.Thread(target=server.serve_forever, daemon=True)
            t.start()
            try:
                with _get(f"http://127.0.0.1:{port}/api/planet") as r:
                    self.assertEqual(r.status, 200)
                    planet = json.loads(r.read().decode("utf-8"))
                    self.assertEqual(planet["vault_status"], "not_found")
                    self.assertGreaterEqual(len(planet["creatures"]), 6)
            finally:
                store.stop()
                server.shutdown()
                server.server_close()

    def test_server_lifecycle_and_sse_stream(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            vault_dir = tmp_path / "vault"
            web_dir = tmp_path / "web"
            web_dir.mkdir()
            (web_dir / "index.html").write_text("<html></html>", encoding="utf-8")
            _write_mini_vault(vault_dir)

            server, store = create_http_server("127.0.0.1", 0, vault_dir, web_dir, watch_interval=0.1)
            port = server.server_address[1]
            t = threading.Thread(target=server.serve_forever, daemon=True)
            t.start()
            conn = http.client.HTTPConnection("127.0.0.1", port, timeout=4)
            try:
                conn.request("GET", "/api/events")
                resp = conn.getresponse()
                self.assertEqual(resp.status, 200)
                self.assertIn("text/event-stream", resp.getheader("Content-Type", ""))

                # Read initial connected line
                first_line = resp.fp.readline().decode("utf-8")
                self.assertTrue(first_line.startswith(":"))

                # Modify vault file and expect planet_updated event within 2s
                time.sleep(0.15)
                extra_file = vault_dir / "03 - Risorse/Note Atomiche/Concetto G.md"
                extra_file.write_text("# Concetto G\n[[Concetto A]] [[Concetto B]]\n", encoding="utf-8")

                seen_event = ""
                seen_data = ""
                deadline = time.time() + 2.5
                while time.time() < deadline:
                    line = resp.fp.readline().decode("utf-8", errors="ignore")
                    if line.startswith("event:"):
                        seen_event = line.strip()
                    elif line.startswith("data:") and seen_event == "event: planet_updated":
                        seen_data = line[5:].strip()
                        break

                self.assertEqual(seen_event, "event: planet_updated")
                payload_evt = json.loads(seen_data)
                self.assertGreaterEqual(payload_evt["revision"], 2)
            finally:
                conn.close()
                store.stop()
                server.shutdown()
                server.server_close()

    def test_models_discovery_priority_and_binary_streaming(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            vault_dir = tmp_path / "vault"
            web_dir = tmp_path / "web"
            bundled_models = web_dir / "assets" / "models"
            desktop_models = tmp_path / "Dinosauri GLB"
            bundled_models.mkdir(parents=True)
            desktop_models.mkdir(parents=True)
            (web_dir / "index.html").write_text("<html></html>", encoding="utf-8")
            _write_mini_vault(vault_dir)

            bundled_trex = b"glTF\x02\x00\x00\x00\x0c\x00\x00\x00bundled-trex"
            desktop_trex = b"glTF\x02\x00\x00\x00\x0c\x00\x00\x00desktop-trex"
            desktop_mosa = b"glTF\x02\x00\x00\x00\x0c\x00\x00\x00desktop-mosa"
            (bundled_models / "trex.glb").write_bytes(bundled_trex)
            (desktop_models / "trex.glb").write_bytes(desktop_trex)
            (desktop_models / "mosasaurus.glb").write_bytes(desktop_mosa)
            # Invalid non-glTF file or unsupported species must be ignored
            (desktop_models / "spinosaurus.glb").write_bytes(b"NOT_A_GLB")
            (desktop_models / "unknown_beast.glb").write_bytes(b"glTF\x02\x00\x00\x00")

            server, store = create_http_server(
                "127.0.0.1",
                0,
                vault_dir,
                web_dir,
                watch_interval=0.5,
                models_dir=desktop_models,
            )
            port = server.server_address[1]
            t = threading.Thread(target=server.serve_forever, daemon=True)
            t.start()
            try:
                with _get(f"http://127.0.0.1:{port}/api/models") as r:
                    self.assertEqual(r.status, 200)
                    data = json.loads(r.read().decode("utf-8"))
                    models = data["models"]
                    self.assertIn("trex", models)
                    self.assertIn("mosasaurus", models)
                    self.assertNotIn("spinosaurus", models)
                    self.assertNotIn("unknown_beast", models)

                with _get(f"http://127.0.0.1:{port}{models['trex']}") as r:
                    self.assertEqual(r.status, 200)
                    self.assertIn("model/gltf-binary", r.headers.get("Content-Type", ""))
                    # Desktop folder overrides bundled asset
                    self.assertEqual(r.read(), desktop_trex)

                with _get(f"http://127.0.0.1:{port}/api/models/mosasaurus.glb") as r:
                    self.assertEqual(r.status, 200)
                    self.assertEqual(r.read(), desktop_mosa)

                conn = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
                conn.request("GET", "/api/models/spinosaurus.glb")
                self.assertEqual(conn.getresponse().status, 404)
                conn.close()
            finally:
                store.stop()
                server.shutdown()
                server.server_close()

    def test_static_audio_range_and_head_requests(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            vault_dir = tmp_path / "vault"
            web_dir = tmp_path / "web"
            audio_dir = web_dir / "assets" / "audio"
            audio_dir.mkdir(parents=True)
            (web_dir / "index.html").write_text("<html></html>", encoding="utf-8")
            fake_mp3 = bytes(range(256)) * 16  # 4096 bytes
            (audio_dir / "tour_theme.mp3").write_bytes(fake_mp3)
            _write_mini_vault(vault_dir)

            server, store = create_http_server("127.0.0.1", 0, vault_dir, web_dir, watch_interval=0.5)
            port = server.server_address[1]
            t = threading.Thread(target=server.serve_forever, daemon=True)
            t.start()
            conn = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
            try:
                conn.request("GET", "/assets/audio/tour_theme.mp3", headers={"Range": "bytes=0-1023"})
                resp = conn.getresponse()
                body = resp.read()
                self.assertEqual(resp.status, 206)
                self.assertEqual(resp.getheader("Content-Type"), "audio/mpeg")
                self.assertEqual(resp.getheader("Accept-Ranges"), "bytes")
                self.assertEqual(resp.getheader("Content-Range"), f"bytes 0-1023/{len(fake_mp3)}")
                self.assertEqual(body, fake_mp3[:1024])

                conn.request("HEAD", "/assets/audio/tour_theme.mp3")
                hresp = conn.getresponse()
                hbody = hresp.read()
                self.assertEqual(hresp.status, 200)
                self.assertEqual(hresp.getheader("Accept-Ranges"), "bytes")
                self.assertEqual(hresp.getheader("Content-Length"), str(len(fake_mp3)))
                self.assertEqual(hbody, b"")
            finally:
                conn.close()
                store.stop()
                server.shutdown()
                server.server_close()

    def test_get_and_post_vault_config_persists(self) -> None:
        from unittest import mock
        from urllib.request import Request, urlopen
        from server import app as app_mod

        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            vault_a = tmp_path / "VaultA"
            vault_a.mkdir()
            (vault_a / "note1.md").write_text("# Note 1\nBody [[note2]]\n", encoding="utf-8")
            vault_b = tmp_path / "VaultB"
            vault_b.mkdir()
            (vault_b / "alpha.md").write_text("# Alpha\nHello world\n", encoding="utf-8")
            cfg_file = tmp_path / "config.json"

            web_dir = Path(__file__).resolve().parent.parent.parent / "web"
            with mock.patch.object(app_mod, "_config_file_path", return_value=cfg_file):
                server, store = create_http_server(
                    host="127.0.0.1",
                    port=0,
                    vault_path=vault_a,
                    web_dir=web_dir,
                    watch_interval=10.0,
                )
                port = server.server_address[1]
                t = threading.Thread(target=server.serve_forever, daemon=True)
                t.start()
                try:
                    with urlopen(f"http://127.0.0.1:{port}/api/config/vault", timeout=3) as resp:
                        self.assertEqual(resp.status, 200)
                        cfg = json.loads(resp.read().decode("utf-8"))
                    self.assertEqual(cfg["vault_path"], str(vault_a))
                    self.assertEqual(cfg["vault_status"], "ok")
                    self.assertEqual(cfg["vault_name"], "VaultA")

                    req = Request(
                        f"http://127.0.0.1:{port}/api/config/vault",
                        data=json.dumps({"vault_path": str(vault_b)}).encode("utf-8"),
                        headers={"Content-Type": "application/json"},
                        method="POST",
                    )
                    with urlopen(req, timeout=3) as resp:
                        self.assertEqual(resp.status, 200)
                        res_data = json.loads(resp.read().decode("utf-8"))
                    self.assertTrue(res_data["ok"])
                    self.assertEqual(res_data["vault_status"], "ok")
                    self.assertEqual(app_mod._load_saved_vault_path(), str(vault_b))
                finally:
                    store.stop()
                    server.shutdown()
                    server.server_close()


if __name__ == "__main__":
    unittest.main()
