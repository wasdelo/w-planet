"""Read-only Markdown/YAML vault parser for Primordial Planet."""

from __future__ import annotations

import datetime as dt
import hashlib
import os
import re
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

MEDIA_EXTS = {
    ".png",
    ".jpg",
    ".jpeg",
    ".webp",
    ".gif",
    ".svg",
    ".heic",
    ".heif",
    ".bmp",
    ".tif",
    ".tiff",
    ".pdf",
    ".m4a",
    ".mp3",
    ".wav",
    ".webm",
    ".ogg",
    ".aac",
    ".mp4",
    ".mov",
    ".zip",
}

WIKILINK_NOTE_RE = re.compile(
    r"(?<!!)\[\[([^\[\]|#]+)(?:#[^\[\]|]+)?(?:\|([^\[\]]+))?\]\]"
)


@dataclass(frozen=True)
class NoteRecord:
    path: str
    stem: str
    title: str
    category: str
    is_noise: bool
    meta: dict[str, Any] = field(default_factory=dict)
    tags: list[str] = field(default_factory=list)
    excerpt: str = ""
    wikilinks: list[str] = field(default_factory=list)
    mtime: float = 0.0
    creato: str = ""
    ultima_revisione: str = ""


@dataclass(frozen=True)
class VaultSnapshot:
    vault_path: str
    vault_status: str  # "ok" | "permission_denied" | "not_found" | "demo"
    notes: list[NoteRecord]
    stem_map: dict[str, str]
    fingerprint: str


def _unquote(val: str) -> str:
    s = val.strip()
    if len(s) >= 2 and ((s[0] == '"' and s[-1] == '"') or (s[0] == "'" and s[-1] == "'")):
        return s[1:-1]
    return s


def _parse_scalar(val: str) -> Any:
    raw = val.strip()
    if not raw:
        return ""
    if raw.startswith("[") and raw.endswith("]"):
        inner = raw[1:-1].strip()
        if not inner:
            return []
        return [_unquote(part) for part in inner.split(",") if _unquote(part)]
    unq = _unquote(raw)
    if unq != raw:
        return unq
    low = raw.lower()
    if low == "true":
        return True
    if low == "false":
        return False
    if re.fullmatch(r"-?\d+", raw):
        try:
            return int(raw)
        except ValueError:
            return raw
    if re.fullmatch(r"-?\d+\.\d+", raw):
        try:
            return float(raw)
        except ValueError:
            return raw
    return raw


def parse_frontmatter(raw: str) -> tuple[dict[str, Any], str]:
    """Parse lightweight YAML frontmatter safely without failing on malformed blocks."""
    if not raw.startswith("---"):
        return {}, raw
    lines = raw.splitlines(keepends=True)
    if not lines or lines[0].strip() != "---":
        return {}, raw

    end_idx = -1
    for i in range(1, len(lines)):
        if lines[i].strip() in ("---", "..."):
            end_idx = i
            break
    if end_idx == -1:
        return {}, raw

    fm_lines = lines[1:end_idx]
    body = "".join(lines[end_idx + 1 :])
    meta: dict[str, Any] = {}
    current_list_key: str | None = None

    for line in fm_lines:
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        if stripped.startswith("- ") and current_list_key is not None:
            item = _unquote(stripped[2:])
            if item:
                meta.setdefault(current_list_key, []).append(item)
            continue
        m = re.match(r"^([A-Za-z0-9_.\-]+)\s*:\s*(.*)$", stripped)
        if not m:
            current_list_key = None
            continue
        key = m.group(1).strip()
        val_raw = m.group(2).strip()
        if not val_raw:
            meta[key] = []
            current_list_key = key
        else:
            meta[key] = _parse_scalar(val_raw)
            current_list_key = None

    return meta, body


def _extract_title(body: str, fallback_stem: str) -> str:
    for line in body.splitlines():
        m = re.match(r"^#\s+(.+)$", line.strip())
        if m:
            return unicodedata.normalize("NFC", m.group(1).strip())
    return unicodedata.normalize("NFC", fallback_stem)


def _extract_excerpt(body: str, max_len: int = 180) -> str:
    for line in body.splitlines():
        s = line.strip()
        if not s or s.startswith("#") or s.startswith("---") or s.startswith("![["):
            continue
        s = re.sub(r"^>\s*(\[![^\]]+\]\s*)?", "", s)
        s = re.sub(r"\[\[([^\]|]+)(?:\|([^\]]+))?\]\]", lambda m: m.group(2) or m.group(1), s)
        s = re.sub(r"[`*_]", "", s).strip()
        if s:
            return (s[:max_len] + "…") if len(s) > max_len else s
    return ""


def extract_note_wikilinks(raw: str) -> list[str]:
    """Extract normalized NFC note wikilinks, ignoring media embeds and aliases/headings."""
    seen: set[str] = set()
    ordered: list[str] = []
    for match in WIKILINK_NOTE_RE.finditer(raw):
        target = unicodedata.normalize("NFC", match.group(1).strip())
        if not target:
            continue
        suffix = Path(target).suffix.lower()
        if suffix in MEDIA_EXTS:
            continue
        if "/" in target:
            target = target.rsplit("/", 1)[-1]
        if target.lower().endswith(".md"):
            target = target[:-3]
        target = unicodedata.normalize("NFC", target.strip())
        if target and target not in seen:
            seen.add(target)
            ordered.append(target)
    return ordered


def categorize_rel_path(rel_nfc: str) -> str:
    """Categorize a vault-relative NFC path identically to wasdelo brain OS."""
    rel = unicodedata.normalize("NFC", rel_nfc)
    name = Path(rel).name
    if rel.startswith("03 - Risorse/Fonti/Corso - "):
        return "courses"
    if rel.startswith("03 - Risorse/Fonti/Appunti a mano - "):
        return "handwritten"
    if rel.startswith("03 - Risorse/Fonti/Lezione "):
        return "lessons"
    if rel.startswith("03 - Risorse/Note Atomiche/"):
        return "atomic"
    if rel.startswith("01 - Progetti/") and name != "Indice Progetti.md":
        return "projects"
    if rel.startswith("00 - Inbox/"):
        return "inbox"
    if rel.startswith("05 - Daily/"):
        return "daily"
    if rel.startswith("02 - Aree/"):
        return "areas"
    if rel.startswith("03 - Risorse/Mail IED/"):
        return "mail"
    if rel.startswith("03 - Risorse/Fonti/"):
        return "sources"
    return "system"


def _normalize_tags(meta: dict[str, Any]) -> list[str]:
    raw_tags = meta.get("tags")
    if isinstance(raw_tags, list):
        return [str(t).strip().lstrip("#") for t in raw_tags if str(t).strip()]
    if isinstance(raw_tags, str) and raw_tags.strip():
        return [t.strip().lstrip("#") for t in raw_tags.split(",") if t.strip()]
    return []


def _walk_markdown_files(vault_root: Path) -> list[Path]:
    files: list[Path] = []
    stack: list[Path] = [vault_root]
    while stack:
        current = stack.pop()
        entries = sorted(current.iterdir(), key=lambda p: p.name)
        for entry in entries:
            if entry.name.startswith("."):
                continue
            rel_nfc = unicodedata.normalize("NFC", str(entry.relative_to(vault_root)))
            if rel_nfc == "99 - Sistema/Template" or rel_nfc.startswith("99 - Sistema/Template/"):
                continue
            if entry.is_dir():
                stack.append(entry)
            elif entry.is_file() and entry.suffix.lower() == ".md":
                files.append(entry)
    return sorted(files, key=lambda p: unicodedata.normalize("NFC", str(p.relative_to(vault_root))))


def scan_vault(vault_root: Path) -> VaultSnapshot:
    """Scan a Markdown vault strictly read-only, handling permissions and NFD/NFC safely."""
    vault_str = str(vault_root)
    try:
        exists = vault_root.exists()
        is_dir = vault_root.is_dir()
    except PermissionError:
        return VaultSnapshot(vault_str, "permission_denied", [], {}, "permission_denied")
    except OSError:
        return VaultSnapshot(vault_str, "not_found", [], {}, "not_found")

    if not exists or not is_dir:
        return VaultSnapshot(vault_str, "not_found", [], {}, "not_found")

    try:
        md_files = _walk_markdown_files(vault_root)
    except PermissionError:
        return VaultSnapshot(vault_str, "permission_denied", [], {}, "permission_denied")
    except OSError:
        return VaultSnapshot(vault_str, "not_found", [], {}, "not_found")

    notes: list[NoteRecord] = []
    stem_map: dict[str, str] = {}
    fp_hasher = hashlib.sha256()

    for md_path in md_files:
        try:
            rel_nfc = unicodedata.normalize("NFC", str(md_path.relative_to(vault_root)))
            st = md_path.stat()
            raw = md_path.read_text(encoding="utf-8", errors="ignore")
        except PermissionError:
            return VaultSnapshot(vault_str, "permission_denied", [], {}, "permission_denied")
        except OSError:
            continue

        fp_hasher.update(f"{rel_nfc}:{st.st_mtime_ns}:{st.st_size}\n".encode("utf-8"))
        meta, body = parse_frontmatter(raw)
        stem_nfc = unicodedata.normalize("NFC", md_path.stem)
        stem_map.setdefault(stem_nfc, rel_nfc)
        category = categorize_rel_path(rel_nfc)
        is_noise = category in ("mail", "system")

        notes.append(
            NoteRecord(
                path=rel_nfc,
                stem=stem_nfc,
                title=_extract_title(body, stem_nfc),
                category=category,
                is_noise=is_noise,
                meta=meta,
                tags=_normalize_tags(meta),
                excerpt=_extract_excerpt(body),
                wikilinks=extract_note_wikilinks(raw),
                mtime=st.st_mtime,
                creato=str(meta.get("creato") or "").strip(),
                ultima_revisione=str(meta.get("ultima_revisione") or "").strip(),
            )
        )

    return VaultSnapshot(
        vault_path=vault_str,
        vault_status="ok",
        notes=notes,
        stem_map=stem_map,
        fingerprint=fp_hasher.hexdigest(),
    )


def build_demo_snapshot(vault_path: str = "", vault_status: str = "demo") -> VaultSnapshot:
    """Create a rich deterministic demo Second Brain snapshot when real vault is unavailable."""
    today = dt.date.today()
    recent = (today - dt.timedelta(days=2)).strftime("%Y-%m-%d")
    mid = (today - dt.timedelta(days=10)).strftime("%Y-%m-%d")
    old = (today - dt.timedelta(days=45)).strftime("%Y-%m-%d")
    due_day = today.strftime("%Y-%m-%d")
    future_day = (today + dt.timedelta(days=14)).strftime("%Y-%m-%d")
    now_ts = dt.datetime.now().timestamp()

    def _note(
        rel: str,
        title: str,
        cat: str,
        area: str,
        stato: str,
        padronanza: int,
        creato: str,
        prossimo: str,
        links: list[str],
        excerpt: str,
    ) -> NoteRecord:
        stem = Path(rel).stem
        return NoteRecord(
            path=rel,
            stem=stem,
            title=title,
            category=cat,
            is_noise=False,
            meta={
                "tipo": "atomica" if cat == "atomic" else "fonte",
                "stato": stato,
                "area": f"[[MOC - {area}]]",
                "padronanza": padronanza,
                "creato": creato,
                "ultima_revisione": creato,
                "prossimo_ripasso": prossimo,
            },
            tags=[f"area/{area.lower().split()[0]}"],
            excerpt=excerpt,
            wikilinks=links,
            mtime=now_ts if creato == recent else now_ts - 86400 * 30,
            creato=creato,
            ultima_revisione=creato,
        )

    specs: list[tuple[str, str, str, str, str, int, str, str, list[str], str]] = [
        # Cluster 1 (Land - T-Rex: high hub dominance in Comunicazione)
        ("03 - Risorse/Note Atomiche/Worldbuilding situato.md", "Worldbuilding situato", "atomic", "Comunicazione e Marketing", "consolidata", 5, recent, future_day,
         ["Ways of Worldmaking", "Iperstizione progettuale", "Vincolo combinatorio", "Narrazione transmediale", "Semiotica generativa"],
         "Progettare mondi coerenti ancorati a vincoli culturali e materiali concreti."),
        ("03 - Risorse/Note Atomiche/Ways of Worldmaking.md", "Ways of Worldmaking", "atomic", "Comunicazione e Marketing", "consolidata", 4, recent, future_day,
         ["Worldbuilding situato", "Iperstizione progettuale"], "Goodman: costruire mondi per composizione, soppressione e deformazione."),
        ("03 - Risorse/Note Atomiche/Iperstizione progettuale.md", "Iperstizione progettuale", "atomic", "Comunicazione e Marketing", "in-corso", 3, recent, due_day,
         ["Worldbuilding situato", "Vincolo combinatorio"], "Finzioni progettuali che si rendono vere attraverso l'adozione collettiva."),
        ("03 - Risorse/Note Atomiche/Vincolo combinatorio.md", "Vincolo combinatorio", "atomic", "Comunicazione e Marketing", "in-corso", 3, mid, future_day,
         ["Worldbuilding situato", "Semiologia grafica di Bertin"], "I limiti formali generano varietà creativa e igiene progettuale."),
        ("03 - Risorse/Note Atomiche/Narrazione transmediale.md", "Narrazione transmediale", "atomic", "Comunicazione e Marketing", "consolidata", 4, mid, future_day,
         ["Worldbuilding situato"], "Espandere un universo narrativo attraverso media complementari."),

        # Cluster 2 (Ocean - Mosasaurus: deep dense Informatica & AI)
        ("03 - Risorse/Note Atomiche/LLM Wiki Pattern.md", "LLM Wiki Pattern", "atomic", "Informatica e AI", "consolidata", 5, recent, future_day,
         ["Memory Consolidation", "Grafo Concettuale", "Embedding Semantici", "Agentic RAG"],
         "Architettura in cui agenti locali compilano e mantengono una wiki persistente."),
        ("03 - Risorse/Note Atomiche/Memory Consolidation.md", "Memory Consolidation", "atomic", "Informatica e AI", "consolidata", 4, mid, future_day,
         ["LLM Wiki Pattern", "Grafo Concettuale", "Embedding Semantici"], "Sintesi periodica di memorie episodiche in conoscenza semantica."),
        ("03 - Risorse/Note Atomiche/Grafo Concettuale.md", "Grafo Concettuale", "atomic", "Informatica e AI", "consolidata", 5, recent, future_day,
         ["LLM Wiki Pattern", "Memory Consolidation", "Agentic RAG", "Semiologia grafica di Bertin"],
         "Rete bidirezionale di atomi di conoscenza e ponti interdisciplinari."),
        ("03 - Risorse/Note Atomiche/Embedding Semantici.md", "Embedding Semantici", "atomic", "Informatica e AI", "in-corso", 3, old, future_day,
         ["LLM Wiki Pattern", "Memory Consolidation", "Agentic RAG"], "Spazi vettoriali densi per misurare affinità tra concetti."),
        ("03 - Risorse/Note Atomiche/Agentic RAG.md", "Agentic RAG", "atomic", "Informatica e AI", "in-corso", 3, mid, due_day,
         ["LLM Wiki Pattern", "Grafo Concettuale", "Embedding Semantici"], "Retrieval iterativo guidato da ragionamento su grafo e fonti."),

        # Cluster 3 (Sky - Pteranodon: high transversality Design & Bertin)
        ("03 - Risorse/Note Atomiche/Semiologia grafica di Bertin.md", "Semiologia grafica di Bertin", "atomic", "Design e Semiotica Visiva", "consolidata", 5, recent, future_day,
         ["Le 7 variabili visive", "Data Physicalization", "Grafo Concettuale", "Vincolo combinatorio", "Tektologia delle organizzazioni"],
         "Sistema rigoroso delle variabili visive per codificare relazioni e quantità."),
        ("03 - Risorse/Note Atomiche/Le 7 variabili visive.md", "Le 7 variabili visive", "atomic", "Design e Semiotica Visiva", "consolidata", 4, recent, future_day,
         ["Semiologia grafica di Bertin", "Data Physicalization", "Shader Volumetrici GLSL"],
         "Posizione, dimensione, forma, colore, valore, grana e orientamento."),
        ("03 - Risorse/Note Atomiche/Data Physicalization.md", "Data Physicalization", "atomic", "Design e Semiotica Visiva", "in-corso", 3, recent, due_day,
         ["Semiologia grafica di Bertin", "Le 7 variabili visive", "Worldbuilding situato"],
         "Tradurre strutture dati astratte in artefatti spaziali e mondi percepibili."),

        # Cluster 4 (Land - Spinosaurus: linked to Ocean AI nodes -> coastal!)
        ("01 - Progetti/Osservatorio Elden.md", "Osservatorio Elden", "projects", "Design e Semiotica Visiva", "in-corso", 4, recent, due_day,
         ["Shader Volumetrici GLSL", "Fresnel Iridescente", "Bloom Selettivo", "Grafo Concettuale", "Embedding Semantici"],
         "Prototipo 3D contemplativo con shader eterei e stelle interne."),
        ("03 - Risorse/Note Atomiche/Shader Volumetrici GLSL.md", "Shader Volumetrici GLSL", "atomic", "Design e Semiotica Visiva", "in-corso", 3, recent, due_day,
         ["Osservatorio Elden", "Fresnel Iridescente", "Bloom Selettivo"],
         "Campi FBM 3D animati dentro geometrie traslucide senza depthWrite."),
        ("03 - Risorse/Note Atomiche/Fresnel Iridescente.md", "Fresnel Iridescente", "atomic", "Design e Semiotica Visiva", "consolidata", 4, mid, future_day,
         ["Osservatorio Elden", "Shader Volumetrici GLSL", "Bloom Selettivo"],
         "Luce di contorno che enfatizza la silhouette organica semitrasparente."),
        ("03 - Risorse/Note Atomiche/Bloom Selettivo.md", "Bloom Selettivo", "atomic", "Design e Semiotica Visiva", "bozza", 2, recent, due_day,
         ["Osservatorio Elden", "Shader Volumetrici GLSL"],
         "Post-processing con soglia di luminanza calibrata su stelle e filamenti."),

        # Cluster 5 (Ocean - Plesiosaurus: Filosofia / Tektologia chain)
        ("03 - Risorse/Note Atomiche/Tektologia delle organizzazioni.md", "Tektologia delle organizzazioni", "atomic", "Filosofia e Worldbuilding", "in-corso", 3, old, future_day,
         ["Ingressione Tektologica", "Legge dei Minimi Relativi", "Equilibrio Dinamico"],
         "Bogdanov: scienza generale dell'organizzazione dei complessi naturali e sociali."),
        ("03 - Risorse/Note Atomiche/Ingressione Tektologica.md", "Ingressione Tektologica", "atomic", "Filosofia e Worldbuilding", "bozza", 1, old, due_day,
         ["Tektologia delle organizzazioni", "Legge dei Minimi Relativi"],
         "Meccanismo di collegamento tra complessi attraverso anelli intermedi."),
        ("03 - Risorse/Note Atomiche/Legge dei Minimi Relativi.md", "Legge dei Minimi Relativi", "atomic", "Filosofia e Worldbuilding", "bozza", 2, old, future_day,
         ["Tektologia delle organizzazioni", "Ingressione Tektologica", "Equilibrio Dinamico"],
         "La stabilità di un sistema dipende dal suo anello strutturale più debole."),
        ("03 - Risorse/Note Atomiche/Equilibrio Dinamico.md", "Equilibrio Dinamico", "atomic", "Filosofia e Worldbuilding", "in-corso", 2, old, future_day,
         ["Tektologia delle organizzazioni", "Legge dei Minimi Relativi"],
         "Stabilità mobile tra forze opposte in un ecosistema complesso."),

        # Cluster 6 (Sky - Quetzalcoatlus: large cross-area Diritto + Comunicazione + AI)
        ("03 - Risorse/Fonti/Lezione G01 - Strategia, design e tecnologia.md", "Lezione G01 - Strategia", "lessons", "Comunicazione e Marketing", "consolidata", 4, mid, future_day,
         ["Governance dei Dati", "Etica Algoritmica", "Spazio Pubblico Digitale", "Diritti Digitali", "LLM Wiki Pattern", "Worldbuilding situato"],
         "Convergenza tra strategia culturale, design sistemico e infrastrutture AI."),
        ("03 - Risorse/Note Atomiche/Governance dei Dati.md", "Governance dei Dati", "atomic", "Informatica e AI", "in-corso", 3, mid, future_day,
         ["Lezione G01 - Strategia", "Etica Algoritmica", "Diritti Digitali"],
         "Regole di sovranità, trasparenza e conservazione nei sistemi informativi."),
        ("03 - Risorse/Note Atomiche/Etica Algoritmica.md", "Etica Algoritmica", "atomic", "Filosofia e Worldbuilding", "in-corso", 3, recent, due_day,
         ["Lezione G01 - Strategia", "Governance dei Dati", "Spazio Pubblico Digitale"],
         "Responsabilità progettuale nelle interfacce cognitive e predittive."),
        ("03 - Risorse/Note Atomiche/Spazio Pubblico Digitale.md", "Spazio Pubblico Digitale", "atomic", "Comunicazione e Marketing", "bozza", 2, mid, due_day,
         ["Lezione G01 - Strategia", "Etica Algoritmica", "Diritti Digitali"],
         "Ecosistemi partecipativi oltre le piattaforme estrattive."),
        ("03 - Risorse/Note Atomiche/Diritti Digitali.md", "Diritti Digitali", "atomic", "Filosofia e Worldbuilding", "consolidata", 4, old, future_day,
         ["Lezione G01 - Strategia", "Governance dei Dati", "Spazio Pubblico Digitale"],
         "Tutela dell'espressione e accessibilità nella sfera digitale contemporanea."),

        # Cluster 7 (Land - Velociraptor: compact agile Marketing Culturale)
        ("03 - Risorse/Note Atomiche/Marketing Culturale.md", "Marketing Culturale", "atomic", "Comunicazione e Marketing", "consolidata", 4, recent, future_day,
         ["Audience Development", "Community Rituals", "Economia Simbolica"],
         "Costruzione di valore condiviso attorno a istituzioni e pratiche culturali."),
        ("03 - Risorse/Note Atomiche/Audience Development.md", "Audience Development", "atomic", "Comunicazione e Marketing", "in-corso", 3, recent, due_day,
         ["Marketing Culturale", "Community Rituals", "Economia Simbolica"],
         "Trasformare spettatori occasionali in comunità attive e co-autrici."),
        ("03 - Risorse/Note Atomiche/Community Rituals.md", "Community Rituals", "atomic", "Comunicazione e Marketing", "in-corso", 4, recent, future_day,
         ["Marketing Culturale", "Audience Development", "Economia Simbolica"],
         "Micro-rituali ricorrenti che consolidano appartenenza e memoria comune."),
        ("03 - Risorse/Note Atomiche/Economia Simbolica.md", "Economia Simbolica", "atomic", "Comunicazione e Marketing", "bozza", 2, recent, due_day,
         ["Marketing Culturale", "Audience Development", "Community Rituals"],
         "Scambio di capitale culturale e riconoscimento oltre il prezzo monetario."),

        # Cluster 8 (Ocean - Ichthyosaurus: compact Local-First software)
        ("03 - Risorse/Note Atomiche/Local-First Software.md", "Local-First Software", "atomic", "Informatica e AI", "consolidata", 5, old, future_day,
         ["File Markdown Portabili", "Zero Telemetry"],
         "Software che mantiene i dati dell'utente sul suo dispositivo in formati aperti."),
        ("03 - Risorse/Note Atomiche/File Markdown Portabili.md", "File Markdown Portabili", "atomic", "Informatica e AI", "consolidata", 5, old, future_day,
         ["Local-First Software", "Zero Telemetry"],
         "Testo semplice duraturo leggibile indipendentemente da qualsiasi app."),
        ("03 - Risorse/Note Atomiche/Zero Telemetry.md", "Zero Telemetry", "atomic", "Informatica e AI", "consolidata", 4, old, future_day,
         ["Local-First Software", "File Markdown Portabili"],
         "Architetture locali autonome che rispettano la privacy cognitiva."),

        # Cluster 9 (Sky - Pteranodon/Quetzalcoatlus: cross-bridge Studio & Spaced Repetition)
        ("03 - Risorse/Note Atomiche/Spaced Repetition.md", "Spaced Repetition", "atomic", "Informatica e AI", "consolidata", 4, recent, future_day,
         ["Active Recall", "Appunti Atomici", "Memory Consolidation", "Community Rituals"],
         "Intervalli crescenti di ripasso calibrati sulla curva dell'oblio."),
        ("03 - Risorse/Note Atomiche/Active Recall.md", "Active Recall", "atomic", "Comunicazione e Marketing", "consolidata", 4, mid, future_day,
         ["Spaced Repetition", "Appunti Atomici", "Marketing Culturale"],
         "Richiamo attivo dalla memoria per rafforzare le tracce sinaptiche."),
        ("03 - Risorse/Note Atomiche/Appunti Atomici.md", "Appunti Atomici", "atomic", "Design e Semiotica Visiva", "consolidata", 5, recent, future_day,
         ["Spaced Repetition", "Active Recall", "Grafo Concettuale"],
         "Un'idea autonoma e ben titolata per ogni nota per massimizzare le ricombinazioni."),

        # Plankton (isolated / pair)
        ("00 - Inbox/Idea Sonora.md", "Idea Sonora", "inbox", "Design e Semiotica Visiva", "bozza", 1, recent, due_day,
         [], "Possibile paesaggio sonoro generativo legato ai battiti delle stelle."),
        ("00 - Inbox/Appunto Musei.md", "Appunto Musei", "inbox", "Comunicazione e Marketing", "bozza", 1, mid, due_day,
         ["Installazione Interattiva"], "Riferimenti a installazioni museali interattive a Roma."),
        ("00 - Inbox/Installazione Interattiva.md", "Installazione Interattiva", "inbox", "Design e Semiotica Visiva", "bozza", 1, mid, due_day,
         ["Appunto Musei"], "Proiezioni ambientali reattive alla presenza del visitatore."),
    ]

    notes = [_note(*item) for item in specs]
    stem_map = {n.stem: n.path for n in notes}
    return VaultSnapshot(
        vault_path=vault_path or "~/Desktop/Second Brain (Demo)",
        vault_status=vault_status,
        notes=notes,
        stem_map=stem_map,
        fingerprint=f"demo-{len(notes)}",
    )
