# Primordial Planet Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Costruire *Primordial Planet*, un'applicazione nativa macOS (`Cocoa/WKWebView` + sidecar Python read-only + Three.js/GLSL) che trasforma il Second Brain in un piccolo pianeta primordiale 3D abitato da dinosauri-costellazione in stile *Elden Beast* differenziati con le 7 variabili visive di Jacques Bertin.

**Architecture:** Un sidecar Python 3 (stdlib pura, porta `127.0.0.1:4325`) scansiona in sola lettura i file Markdown del vault, esegue clustering autonomo Louvain deterministico con bilanciamento in terzili `1/3 Cielo · 1/3 Terra · 1/3 Oceano`, garantisce la presenza dei carnivori iconici, calcola le 7 variabili di Bertin ed espone REST + live-sync SSE; un frontend Three.js locale (ESM importmap offline, zero CDN) renderizza il pianeta sferico, gli shader GLSL *Elden Beast* con `UnrealBloomPass`, 11 specie procedurali scolpite e la regia contemplativa a 3 livelli; un wrapper macOS nativo (`arm64`) impacchetta il tutto in `Primordial Planet.app` gestendo il ciclo di vita del sidecar.

**Tech Stack:** Python 3.12 (`unittest`, `http.server`, stdlib pura), Three.js `0.170.0` (ESM locale + `EffectComposer`/`UnrealBloomPass`), Custom GLSL Shaders (WebGL2), Node.js `node:test` (test unitari JS puri), Objective-C (`Cocoa` + `WebKit`, `clang -target arm64-apple-macosx14.0`).

**Spec:** `/Users/luigisorace/.gemini/antigravity/scratch/primordial-planet/docs/superpowers/specs/2026-12-12-primordial-planet-design.md`

---

## Global Constraints

- Piattaforma target: macOS 14+ Apple Silicon (`arm64-apple-macosx14.0`), progetto isolato in `/Users/luigisorace/.gemini/antigravity/scratch/primordial-planet`.
- Accesso al vault `~/Desktop/Second Brain` (o env `WASDELO_VAULT_PATH`): **strictly read-only** (nessuna scrittura, modifica o cancellazione mai dentro il vault).
- Esclusione fissa di directory nascoste (`.*`) e `99 - Sistema/Template/`; filtro predefinito delle categorie rumore `mail` (`03 - Risorse/Mail IED/`) e `system` (attivabili solo con `include_noise=true`).
- Porta locale dedicata: `127.0.0.1:4325` (sovrascrivibile via `PRIMORDIAL_PORT`, mai `4321` di `wasdelo brain OS`).
- Zero dipendenze Python esterne (solo Python 3 stdlib) e zero CDN runtime nel frontend (Three.js vendored in `web/vendor/`).
- Regole dell'ecosistema: soglia dinosauro `>= 3` concetti (`1–2` concetti → plancton/lucciole stellari); finestra target `6–18` creature; scarto massimo tra Cielo, Terraferma e Oceano `<= 1` per `K >= 3`; carnivori iconici garantiti (`trex`, `spinosaurus`, `velociraptor`, `mosasaurus`, `pteranodon`/`quetzalcoatlus`) in convivenza 100% pacifica.

---

## Review Focus

1. **Permessi macOS TCC negati (`PermissionError` su `~/Desktop/Second Brain`) o percorso assente:** parser e server non devono crashare; devono restituire `vault_status` (`"permission_denied"` o `"not_found"`) e un ecosistema demo di cortesia finché l'utente non concede il permesso o seleziona la cartella dal menu nativo *(testato in Task 1 `test_scan_vault_permission_and_missing_safety` e Task 3 `test_planet_endpoint_falls_back_to_demo_when_vault_unreadable`)*.
2. **Nomi file macOS in Unicode NFD (accenti italiani `è, à, ù`), embed multimediali `![[file.pdf]]`, alias `[[Nota#Sezione|Testo]]` e frontmatter YAML malformato:** APFS/macOS salva i nomi in NFD mentre il Markdown usa NFC; senza normalizzazione NFC su path e target, i wikilink italiani si spezzano *(testato in Task 1 `test_nfc_accents_embeds_aliases_and_malformed_yaml`)*.
3. **Grafi degeneri (vault piccolo con `K < 3`, componenti sconnesse, cluster monolitico denso):** nessuna divisione per zero, split/merge deterministico in `6–18` quando applicabile, fallback ordinato `Terra → Cielo → Oceano` per `K < 3`, e tutte le metriche di Bertin finite in `[0.0, 1.0]` *(testato in Task 2 `test_degenerate_small_and_monolithic_graphs`)*.
4. **Super-hub strutturali (`MOC - *`, `Corso - *`) che collasserebbero il clustering autonomo o sparirebbero dal pianeta:** esclusione degli hub `areas`/`courses` durante Louvain (usati per propagare il dominio tematico) e successivo ri-aggancio deterministico post-Louvain al cluster più affine *(testato in Task 2 `test_structural_hubs_do_not_collapse_communities_and_are_retained`)*.
5. **Processi sidecar orfani o porta `4325` occupata al riavvio rapido dell'app `.app`:** gestione pulita di `SIGTERM`, chiusura ordinata del `ThreadingHTTPServer` e riuso/verifica healthcheck `/api/ping` in `main.m` *(testato in Task 3 `test_server_lifecycle_and_sse_stream` e verificato in Task 8)*.

---

## Contratto Dati Unificato (`PlanetPayload`)

Prodotto da `build_planet_payload(...)` in `server/graph_ecosystem.py`, servito da `GET /api/planet` in `server/app.py`, e consumato dai moduli JS (`web/src/*`):

```json
{
  "revision": 1,
  "generated_at": "2026-12-12T20:45:00",
  "vault_path": "/Users/luigisorace/Desktop/Second Brain",
  "vault_status": "ok",
  "include_noise": false,
  "stats": {
    "total_notes": 92,
    "active_concepts": 74,
    "creature_count": 9,
    "plankton_count": 6,
    "sky_count": 3,
    "land_count": 3,
    "ocean_count": 3,
    "cross_cluster_bridges": 14
  },
  "creatures": [
    {
      "id": "cluster-01",
      "title": "Comunicazione e Marketing — Worldbuilding",
      "realm": "land",
      "species": "trex",
      "species_label": "Tyrannosaurus Rex",
      "is_carnivore": true,
      "bertin": {
        "position": { "realm": "land", "transversality": 0.42, "altitude_band": 0.0, "coastal_affinity": false },
        "size": { "concept_count": 12, "scale_factor": 1.18 },
        "shape": { "species": "trex", "species_label": "Tyrannosaurus Rex", "hub_dominance": 2.45, "diameter": 3 },
        "color": { "domain": "Comunicazione e Marketing", "hex": "#ff9e44", "rim_hex": "#ffd780", "is_hybrid_gold": false },
        "value": { "mastery_score": 0.64, "avg_padronanza": 3.2 },
        "grain": { "internal_density": 0.38, "internal_edges": 25 },
        "orientation": { "vitality": 0.75, "crest_angle_deg": 67.5 }
      },
      "stars": [
        {
          "id": "03 - Risorse/Note Atomiche/Worldbuilding.md",
          "label": "Worldbuilding situato",
          "category": "atomic",
          "area": "Comunicazione e Marketing",
          "excerpt": "Costruire mondi possibili...",
          "tags": ["area/comunicazione"],
          "stato": "consolidata",
          "padronanza": 4,
          "due": false,
          "degree": 9,
          "is_core_hub": true,
          "spine_t": 0.42,
          "radial_r": 0.0,
          "radial_angle": 0.0,
          "obsidian_url": "obsidian://open?vault=Second%20Brain&file=03%20-%20Risorse%2FNote%20Atomiche%2FWorldbuilding"
        }
      ],
      "internal_links": [["03 - Risorse/Note Atomiche/A.md", "03 - Risorse/Note Atomiche/B.md"]]
    }
  ],
  "plankton": [
    { "id": "...", "label": "...", "area": "...", "hex": "#93c5fd", "excerpt": "...", "obsidian_url": "..." }
  ],
  "inter_creature_bridges": [
    { "source_creature": "cluster-01", "target_creature": "cluster-02", "source_star": "...", "target_star": "..." }
  ],
  "pair_affinities": [
    { "creature_a": "cluster-01", "creature_b": "cluster-02", "bridge_count": 3 }
  ]
}
```

---

## File Map

- `server/__init__.py`, `server/vault_parser.py` — Parser read-only del vault Markdown/YAML e snapshot demo.
- `server/graph_ecosystem.py` — Louvain deterministico, calibrazione `6–18`, terzili `1/3`, specie garantite e 7 variabili di Bertin.
- `server/app.py` — HTTP server + static serving + watcher `mtime` `2.5s` + SSE `/api/events`.
- `server/tests/` — Suite `unittest` per parser, ecosistema/Bertin e server SSE.
- `scripts/vendor_three.sh`, `web/vendor/` — Distribuzione locale offline di Three.js `0.170.0` + `examples/jsm`.
- `web/index.html`, `web/styles.css` — Shell WebGL dark mode e stile HUD minimale.
- `web/src/shaders/elden_materials.js` — Shader GLSL *Elden Beast* (Fresnel, FBM volumetrico per *Grana*, stelle, oceano, atmosfera).
- `web/src/creatures/species_profiles.js` — Rig cinematico e profili anatomici scolpiti per tutte le 11 specie.
- `web/src/constellation.js` — Stelle interne vincolate ai segmenti vertebrali + filamenti Bézier dorati.
- `web/src/creatures/creature_actor.js` — Assemblaggio 3D della creatura + animazione IK sferica + creste *Orientamento*.
- `web/src/planet.js` — Pianeta sferico primordiale, biomi, oceano semitrasparente e plancton/lucciole `InstancedMesh`.
- `web/src/creatures/ecosystem_sim.js` — Steering su sfera, rispetto biomi, affinità, incontri pacifici e onda silenziosa.
- `web/src/camera_hud.js`, `web/src/main.js` — Regia contemplativa a 3 livelli, legenda 7 variabili Bertin, SSE live-update.
- `web/tests/*.mjs` — Suite `node:test` per shader/vendor, geometrie specie/stelle, simulazione sferica e stati camera.
- `macos-app/` (`make_icon.m`, `Info.plist`, `main.m`, `build_app.sh`) — App nativa macOS `Primordial Planet.app`.

---

### Task 1: Read-Only Second Brain Vault Parser

**Files:**
- Create: `server/__init__.py`
- Create: `server/vault_parser.py`
- Create: `server/tests/__init__.py`
- Create: `server/tests/test_vault_parser.py`

**Interfaces:**
- Produces:
  - `NoteRecord` (dataclass): `path: str`, `stem: str`, `title: str`, `category: str`, `is_noise: bool`, `meta: dict[str, Any]`, `tags: list[str]`, `excerpt: str`, `wikilinks: list[str]`, `mtime: float`, `creato: str`, `ultima_revisione: str`
  - `VaultSnapshot` (dataclass): `vault_path: str`, `vault_status: str` (`"ok" | "permission_denied" | "not_found" | "demo"`), `notes: list[NoteRecord]`, `stem_map: dict[str, str]`, `fingerprint: str`
  - `parse_frontmatter(raw: str) -> tuple[dict[str, Any], str]`
  - `extract_note_wikilinks(raw: str) -> list[str]`
  - `categorize_rel_path(rel_nfc: str) -> str`
  - `scan_vault(vault_root: Path) -> VaultSnapshot`
  - `build_demo_snapshot(vault_path: str = "", vault_status: str = "demo") -> VaultSnapshot`

- [ ] **Step 1: Write the failing tests in `server/tests/test_vault_parser.py`**

Scrivere 4 test mirati:
1. `test_categorize_and_exclude_templates_and_hidden`: verifica che `03 - Risorse/Fonti/Corso - X.md` → `"courses"`, `Appunti a mano - X.md` → `"handwritten"`, `Lezione X.md` → `"lessons"`, `03 - Risorse/Note Atomiche/X.md` → `"atomic"`, `01 - Progetti/P.md` → `"projects"` (escluso `Indice Progetti.md` → `"system"`), `03 - Risorse/Mail IED/M.md` → `"mail"` (`is_noise=True`), `99 - Sistema/Log.md` → `"system"` (`is_noise=True`), e che `99 - Sistema/Template/*.md` e `.obsidian/*.md` vengano esclusi del tutto.
2. `test_nfc_accents_embeds_aliases_and_malformed_yaml`: crea un file con nome in Unicode NFD (`unicodedata.normalize("NFD", "Città e Verità.md")`), un altro con frontmatter YAML malformato/non chiuso e link `[[Città e Verità#Sezione|Alias]]`, `![[schema.png]]`, `![[deck.pdf]]`, `[[Nota Fantasma]]`. Asserisce che `extract_note_wikilinks` ignori gli embed `![[...]]`, normalizzi in NFC `"Città e Verità"`, risolva contro `stem_map` escludendo `"Nota Fantasma"` nei link risolti e non sollevi eccezioni sul frontmatter rotto.
3. `test_scan_vault_permission_and_missing_safety`: su directory inesistente ritorna `vault_status == "not_found"` e `notes == []`; simulando `PermissionError` su `rglob`/`iterdir` ritorna `vault_status == "permission_denied"` senza eccezioni.
4. `test_demo_snapshot_has_rich_structure`: verifica che `build_demo_snapshot()` produca almeno 24 note collegate tra più aree così che la demo copra Cielo/Terra/Oceano.

- [ ] **Step 2: Run tests to verify they fail**

Run: `python3 -m unittest server/tests/test_vault_parser.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'server.vault_parser'`

- [ ] **Step 3: Implement `server/__init__.py`, `server/tests/__init__.py`, and `server/vault_parser.py`**

Implementare il parser in Python stdlib puro (zero dipendenze esterne, mai aprire file in scrittura nel vault):
- `parse_frontmatter` gestisce YAML semplice (chiavi scalari, liste `- item`, inline `[a, b]`, stringhe quotate) degradando pulitamente a `{}` se malformato.
- `extract_note_wikilinks` esclude match preceduti da `!` (`(?<!!)\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|[^\]]+)?\]\]`), ignora estensioni media (`.png`, `.jpg`, `.pdf`, `.m4a`, ecc.) e normalizza in NFC.
- `scan_vault` normalizza ogni path/stem in NFC, gestisce `OSError`/`PermissionError`, costruisce `fingerprint` deterministico dai `(rel, mtime_ns, size)` ordinati e legge `title`/`excerpt`/`tags` senza mai modificare il filesystem.
- `build_demo_snapshot` fornisce un piccolo ecosistema dimostrativo coerente (in italiano, con più aree tematiche e link trasversali) usato solo quando il vault reale non è ancora accessibile.

- [ ] **Step 4: Run tests to verify they pass**

Run: `python3 -m unittest server/tests/test_vault_parser.py -v`
Expected: PASS (4 tests)

- [ ] **Step 5: Commit**

```bash
git add server/__init__.py server/vault_parser.py server/tests/__init__.py server/tests/test_vault_parser.py
git commit -m "feat(server): add read-only Markdown/YAML vault parser with NFC and safety fallbacks"
```

---

### Task 2: Autonomous Louvain Ecosystem, Three-Realm Balance & Bertin 7-Variables Engine

**Files:**
- Create: `server/graph_ecosystem.py`
- Create: `server/tests/test_graph_ecosystem.py`

**Interfaces:**
- Consumes: `VaultSnapshot`, `NoteRecord` da `server/vault_parser.py`.
- Produces:
  - `run_deterministic_louvain(nodes: list[str], edges: list[tuple[str, str]], resolution: float = 1.0) -> list[list[str]]`
  - `calibrate_communities(nodes: list[str], edges: list[tuple[str, str]], min_k: int = 6, max_k: int = 18) -> tuple[list[list[str]], list[list[str]]]` *(ritorna `(dinosaur_clusters_ge_3, plankton_groups_lt_3)`)*
  - `compute_transversality(cluster_nodes: list[str], all_edges: list[tuple[str, str]], node_areas: dict[str, str], total_areas: int) -> float`
  - `assign_realms_terciles(scored_clusters: list[dict[str, Any]]) -> dict[str, str]`
  - `assign_species_for_realm(realm: str, realm_clusters: list[dict[str, Any]]) -> dict[str, str]`
  - `build_planet_payload(snapshot: VaultSnapshot, include_noise: bool = False, today: str | None = None, revision: int = 1) -> dict[str, Any]`

- [ ] **Step 1: Write the failing tests in `server/tests/test_graph_ecosystem.py`**

Scrivere 5 test mirati:
1. `test_louvain_determinism_and_plankton_threshold`: su un grafo con 3 comunità dense (da 4, 5, 6 nodi) + 1 coppia (2 nodi) + 1 nodo isolato, ripetendo `build_planet_payload` 3 volte si ottiene identica partizione, identiche specie e i gruppi da 1–2 nodi finiscono in `plankton` anziché `creatures`.
2. `test_structural_hubs_do_not_collapse_communities_and_are_retained`: in un grafo con 3 comunità concettuali distinte tutte collegate a un unico hub `"02 - Aree/MOC - Comunicazione.md"` (`category="areas"`) e `"03 - Risorse/Fonti/Corso - X.md"` (`category="courses"`), Louvain mantiene le comunità separate invece di fonderle tutte e ri-aggancia gli hub nel payload finale così nessuna nota attiva scompare.
3. `test_tercile_realm_balance_and_guaranteed_carnivores`: su un grafo che produce 9 cluster (`K=9`) e su uno che produce 11 cluster (`K=11`), verifica che `|sky_count - land_count| <= 1` e `|land_count - ocean_count| <= 1`, che in `land` compaiano sempre `trex`, `spinosaurus`, `velociraptor`, in `ocean` sempre `mosasaurus`, e in `sky` sempre `pteranodon` (e `quetzalcoatlus` con `>= 2` volanti).
4. `test_bertin_seven_variables_ranges_and_obsidian_urls`: verifica la presenza di tutte e 7 le chiavi `bertin` (`position`, `size`, `shape`, `color`, `value`, `grain`, `orientation`), `0.0 <= mastery_score <= 1.0`, `0.0 <= internal_density <= 1.0`, `0.0 <= vitality <= 1.0`, `15.0 <= crest_angle_deg <= 85.0`, colore oro `#f5c85c` per cluster multi-area bilanciati, e per ogni stella `0.0 <= radial_r <= 0.78`, esattamente 1 `is_core_hub=True` per creatura, e `obsidian_url` con `obsidian://open?vault=...`.
5. `test_degenerate_small_and_monolithic_graphs`: verifica `VaultSnapshot` vuoto (`0` creature, nessun crash), grafo piccolo con solo `K=2` cluster (assegnati `land` e `sky`, zero `ZeroDivisionError`), e grafo monolitico denso da 24 nodi completamente connesso (split deterministico o gestione pulita senza valori `NaN`/infiniti).

- [ ] **Step 2: Run tests to verify they fail**

Run: `python3 -m unittest server/tests/test_graph_ecosystem.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'server.graph_ecosystem'`

- [ ] **Step 3: Implement `server/graph_ecosystem.py`**

Punti chiave algoritmici da implementare in pure Python:
- Louvain deterministico in due fasi (ottimizzazione modularità locale su nodi ordinati alfabeticamente + aggregazione), con ricerca adattiva della risoluzione in `[0.6, 2.0]` e passata finale deterministica di merge (se `> 18`) o split locale (se `< 6` e nodi collegati `>= 18`).
- Esclusione temporanea di `areas` e `courses` dal passo Louvain; propagazione dell'area tematica alle note collegate; ri-aggancio di `areas`/`courses` al cluster con maggior numero di archi condivisi (o creazione di piccolo cluster/plancton se isolati).
- Calcolo esatto di `T(c)`, partizione in terzili con regola dei resti `(Terra → Cielo → Oceano)`, assegnazione deterministica delle 11 specie (`trex` su max `hub_dominance`, `spinosaurus` su max link verso cluster oceanici, `velociraptor` su max vitalità/compattezza, poi erbivori `brachiosaurus`/`triceratops`/`stegosaurus` per diametro/densità; `mosasaurus` su max stazza/dominanza oceanica, poi `plesiosaurus`/`ichthyosaurus`; `pteranodon` + `quetzalcoatlus` in cielo).
- Calcolo deterministico delle coordinate locali delle stelle (`spine_t` in `[0.08, 0.92]`, `radial_r` in `[0.0, 0.72]`, `radial_angle` con spirale aurea; stella `core_hub` al centro toracico `spine_t=0.42, radial_r=0.0`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `python3 -m unittest server/tests/test_graph_ecosystem.py -v`
Expected: PASS (5 tests)

- [ ] **Step 5: Commit**

```bash
git add server/graph_ecosystem.py server/tests/test_graph_ecosystem.py
git commit -m "feat(server): add deterministic Louvain ecosystem, 1/3 realm balancer, species ranking and Bertin metrics"
```

---

### Task 3: Local HTTP + Live-Sync SSE Sidecar Server

**Files:**
- Create: `server/app.py`
- Create: `server/tests/test_app_server.py`

**Interfaces:**
- Consumes: `scan_vault`, `build_demo_snapshot` (`server/vault_parser.py`), `build_planet_payload` (`server/graph_ecosystem.py`).
- Produces:
  - `PlanetStateStore`: gestisce cache thread-safe, `get_payload(include_noise: bool) -> dict`, `set_vault_path(new_path: Path) -> dict`, `refresh_if_changed(force: bool = False) -> bool`, `subscribe_sse() -> queue.Queue`, `unsubscribe_sse(q)` e loop watcher `2.5s`.
  - `create_http_server(host: str, port: int, vault_path: Path, web_dir: Path, watch_interval: float = 2.5) -> tuple[ThreadingHTTPServer, PlanetStateStore]`
  - Endpoints HTTP:
    - `GET /api/ping` → `{"ok": true, "port": ..., "vault_path": ..., "vault_status": ..., "revision": ...}`
    - `GET /api/planet?include_noise=0|1` → `PlanetPayload` JSON
    - `POST /api/config/vault` (`{"vault_path": "..."}`) → aggiorna dinamicamente il percorso del vault e notifica i client SSE
    - `GET /api/events` → `text/event-stream` con `event: planet_updated` e heartbeat `: keepalive\n\n`
    - `GET /...` → serve `web/` (con MIME corretto `.js`/`.mjs` → `application/javascript`, `.css`, `.html`, `.json`)

- [ ] **Step 1: Write the failing tests in `server/tests/test_app_server.py`**

Scrivere 3 test mirati su porta effimera (`port=0`):
1. `test_ping_and_planet_with_temp_vault`: crea un mini vault temporaneo con 6 note collegate, avvia il server, verifica `GET /api/ping` (`200`, `ok=True`), `GET /api/planet` (`vault_status="ok"`, `creature_count >= 1`) e `GET /` (`200`, `text/html`).
2. `test_planet_endpoint_falls_back_to_demo_when_vault_unreadable`: avvia il server puntando a un path inesistente, verifica che `GET /api/planet` restituisca `200` con `vault_status="not_found"` e `creatures` popolato dal fallback demo (`demo_fallback=True` o creature demo valide).
3. `test_server_lifecycle_and_sse_stream`: apre connessione streaming verso `GET /api/events`, modifica un file `.md` nel vault temporaneo, verifica ricezione dell'evento SSE `planet_updated` entro 2 secondi con `revision` incrementato, e verifica chiusura pulita del server senza thread appesi.

- [ ] **Step 2: Run tests to verify they fail**

Run: `python3 -m unittest server/tests/test_app_server.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'server.app'`

- [ ] **Step 3: Implement `server/app.py`**

Implementare `PlanetStateStore`, `RequestHandler` (`BaseHTTPRequestHandler`), static file serving sicuro (check `is_relative_to(web_dir)`), watcher in daemon thread con `threading.Event` per stop immediato, gestione `SIGINT`/`SIGTERM` e CLI `python3 -m server.app --host 127.0.0.1 --port 4325 --vault ...`.

- [ ] **Step 4: Run all Python tests to verify they pass**

Run: `python3 -m unittest discover -s server/tests -v`
Expected: PASS (all 12 Python tests)

- [ ] **Step 5: Commit**

```bash
git add server/app.py server/tests/test_app_server.py
git commit -m "feat(server): add HTTP/SSE sidecar on port 4325 with 2.5s vault watcher and demo fallback"
```

---

### Task 4: Offline Three.js Vendoring, App Shell & Elden Beast GLSL Shaders

**Files:**
- Create: `scripts/vendor_three.sh`
- Create: `web/vendor/` (file ESM `three@0.170.0`: `three.module.min.js` + `jsm/controls/OrbitControls.js`, `jsm/postprocessing/*`, `jsm/shaders/*`, `jsm/utils/BufferGeometryUtils.js`)
- Create: `web/index.html`
- Create: `web/styles.css`
- Create: `web/src/shaders/elden_materials.js`
- Create: `web/tests/test_shaders_and_vendor.mjs`

**Interfaces:**
- Produces in `web/src/shaders/elden_materials.js`:
  - `createEldenShellMaterial(bertin: object) -> THREE.ShaderMaterial` (uniforms obbligatorie: `uTime`, `uBaseColor`, `uRimColor`, `uMasteryValue`, `uGrainDensity`, `uFocusFade`)
  - `createDorsalFilamentsMaterial(bertin: object) -> THREE.ShaderMaterial`
  - `createCoreStarMaterial(hexColor: string) -> THREE.ShaderMaterial`
  - `createOceanMaterial() -> THREE.ShaderMaterial`
  - `createAtmosphereMaterial() -> THREE.ShaderMaterial`
  - `updateEldenMaterialUniforms(material: THREE.ShaderMaterial, time: number, focusFade?: number) -> void`

- [ ] **Step 1: Vendorizzare Three.js `0.170.0` in locale (`scripts/vendor_three.sh`)**

Creare `scripts/vendor_three.sh` che usa `npm pack three@0.170.0 --pack-destination .npm-cache` (usando `BypassSandbox: true` solo su quel comando se la rete sandbox è chiusa) ed estrae in `web/vendor/` esclusivamente `three.module.min.js` e i moduli JSM necessari (`controls/OrbitControls.js`, `postprocessing/*`, `shaders/*`), riscrivendo eventuali import relativi a `'three'` se necessario o affidandosi all'`importmap` in `web/index.html`. Eseguirlo e verificare la presenza dei file.

- [ ] **Step 2: Write the failing tests in `web/tests/test_shaders_and_vendor.mjs`**

Usando `node:test` e `node:assert/strict`:
1. `test_vendor_and_offline_html_contain_no_remote_urls`: verifica che `web/vendor/three.module.min.js`, `web/vendor/jsm/postprocessing/EffectComposer.js`, `web/vendor/jsm/postprocessing/UnrealBloomPass.js`, `web/vendor/jsm/controls/OrbitControls.js` esistano su disco e che `web/index.html` definisca `"three"` nell'`importmap` senza alcun URL `http://` o `https://` esterno.
2. `test_elden_materials_export_valid_uniforms_and_glsl`: importa `elden_materials.js` (mappando `'three'` al file vendored locale) e verifica che `createEldenShellMaterial(sampleBertin)` restituisca un `THREE.ShaderMaterial` con `transparent: true`, `depthWrite: false`, `vertexShader` e `fragmentShader` non vuoti e contenenti `main()`, e tutte le uniform di Bertin (`uBaseColor`, `uRimColor`, `uMasteryValue`, `uGrainDensity`, `uFocusFade`) aggiornate correttamente da `updateEldenMaterialUniforms`.

- [ ] **Step 3: Run test to verify it fails**

Run: `node --test web/tests/test_shaders_and_vendor.mjs`
Expected: FAIL (`Cannot find module .../elden_materials.js`)

- [ ] **Step 4: Implement `web/index.html`, `web/styles.css`, and `web/src/shaders/elden_materials.js`**

- `index.html`: importmap locale `"three": "/vendor/three.module.min.js"`, `"three/addons/": "/vendor/jsm/"`, canvas WebGL full-bleed e contenitori HUD minimi (`#hud-top`, `#hud-tooltip`, `#hud-card`, `#hud-bertin-drawer`, `#hud-status-banner`).
- `styles.css`: tema notturno abissale (`#04060d`), card vetro traslucido (`backdrop-filter: blur(16px)`), tipografia pulita SF Pro / Inter senza chrome pesante.
- `elden_materials.js`: shader GLSL vertex/fragment con Simplex/FBM 3D noise nel fragment shader modulato da `uGrainDensity` (Bertin *Grana*), Fresnel rim iridescente modulato da `uMasteryValue` (Bertin *Valore*), attenuazione dolce `uFocusFade` per l'immersione di Livello 3, più shader oceanico traslucido e alone atmosferico.

- [ ] **Step 5: Run tests to verify they pass**

Run: `node --test web/tests/test_shaders_and_vendor.mjs`
Expected: PASS (2 tests)

- [ ] **Step 6: Commit**

```bash
git add scripts/vendor_three.sh web/vendor web/index.html web/styles.css web/src/shaders/elden_materials.js web/tests/test_shaders_and_vendor.mjs
git commit -m "feat(web): vendor Three.js offline, add dark shell and Elden Beast GLSL shaders"
```

---

### Task 5: Sculpted Procedural Dinosaur Species & Inner Star Constellations

**Files:**
- Create: `web/src/creatures/species_profiles.js`
- Create: `web/src/constellation.js`
- Create: `web/src/creatures/creature_actor.js`
- Create: `web/tests/test_creatures_and_constellations.mjs`

**Interfaces:**
- Consumes: `CreatureDict` (`PlanetPayload.creatures[i]`), `elden_materials.js`.
- Produces:
  - `SPECIES_IDS` (le 11 specie) & `getSpeciesProfile(speciesId: string) -> SpeciesProfile`
  - `buildCreatureBodyGeometry(profile: SpeciesProfile, crestAngleDeg: number) -> { bodyGeo: BufferGeometry, appendagesGeo: BufferGeometry, dorsalCrestsMeta: Array }`
  - `ConstellationRig(stars: Array, internalLinks: Array, bertinColor: object)`:
    - `.group: THREE.Group`
    - `.updateFromSpine(spineFrames: Array<{pos, tangent, normal, binormal, radius}>, time: number, highlightedStarId?: string) -> void`
    - `.getStarWorldPosition(starId: string, outVec: THREE.Vector3) -> boolean`
  - `CreatureActor(creatureData: object)`:
    - `.id`, `.data`, `.group`, `.shellMaterial`, `.constellation`, `.updateAnimation(dt: number, elapsed: number, focusFade: number) -> void`, `.triggerSilentRoar() -> void`, `.dispose() -> void`

- [ ] **Step 1: Write the failing tests in `web/tests/test_creatures_and_constellations.mjs`**

Scrivere 4 test mirati:
1. `test_all_11_species_generate_finite_distinct_geometries`: verifica che per ogni `speciesId` tra le 11 previste (`trex`, `spinosaurus`, `velociraptor`, `brachiosaurus`, `triceratops`, `stegosaurus`, `mosasaurus`, `plesiosaurus`, `ichthyosaurus`, `pteranodon`, `quetzalcoatlus`) la geometria generata abbia attributo `position` senza `NaN`, bounds distinti e riconoscibili (es. `brachiosaurus` ha altezza collo/testa nettamente > `velociraptor`, `pteranodon`/`quetzalcoatlus` hanno apertura alare `width >> height`, `spinosaurus` genera appendice vela dorsale più alta del dorso).
2. `test_constellation_stars_stay_inside_animated_body`: crea un `CreatureActor` con 10 stelle e `internal_links`, esegue `updateAnimation(0.016, t, 1.0)` su più fasi del ciclo di camminata (`t = 0, 0.7, 1.4, 2.1`), e verifica che ogni stella rimanga entro il raggio locale del proprio segmento vertebrale (`dist <= segmentRadius * 0.95`) e che il core hub resti al torace.
3. `test_bertin_orientation_modulates_dorsal_crest_angle`: confronta due `CreatureActor` identici ma con `crest_angle_deg = 20` vs `crest_angle_deg = 80` e verifica che i vertici/rotazioni dei filamenti dorsali differiscano coerentemente con l'angolo di Bertin *Orientamento*.
4. `test_silent_roar_ring_expands_and_fades`: chiama `actor.triggerSilentRoar()` su un carnivoro e verifica che l'onda anulare dorata si attivi, si espanda nei frame successivi e ritorni inattiva a fine ciclo.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test web/tests/test_creatures_and_constellations.mjs`
Expected: FAIL (`Cannot find module .../species_profiles.js`)

- [ ] **Step 3: Implement `species_profiles.js`, `constellation.js`, and `creature_actor.js`**

- `species_profiles.js`: curve vertebrali parametriche (testa-collo-dorso-coda) + funzioni di sezione trasversale (`rx(t), ry(t), yOffset(t)`) scolpite per ogni specie (cranio profondo e zampe corte `trex`, vela dorsale a ventaglio `spinosaurus`, postura orizzontale `velociraptor`, lungo collo verticale `brachiosaurus`, collare e 3 corna `triceratops`, placche alternate `stegosaurus`, corpo serpentiforme e 4 pinne `mosasaurus`/`plesiosaurus`, profilo affusolato `ichthyosaurus`, ali membranose e cresta `pteranodon`/`quetzalcoatlus`). Lofting procedurale in una **singola mesh continua chiusa** + mesh filamenti/ali dorsali orientabili (`crest_angle_deg`).
- `constellation.js`: mappa ogni stella `spine_t, radial_r, radial_angle` al frame locale `(tangent, normal, binormal)` del segmento vertebrale corrispondente, genera linee/curve di Bézier luminose per `internal_links` e aggiorna le posizioni a ogni frame.
- `creature_actor.js`: combina `Mesh` con `createEldenShellMaterial`, filamenti dorsali, arti/ali/pinne animati in sincronia con la respirazione/andatura, onda anulare dorata del ruggito silenzioso e `ConstellationRig`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test web/tests/test_creatures_and_constellations.mjs`
Expected: PASS (4 tests)

- [ ] **Step 5: Commit**

```bash
git add web/src/creatures/species_profiles.js web/src/constellation.js web/src/creatures/creature_actor.js web/tests/test_creatures_and_constellations.mjs
git commit -m "feat(web): implement 11 sculpted procedural dinosaur species and spine-anchored star constellations"
```

---

### Task 6: Primordial 3D Planet, Spherical Biomes & Peaceful Ecosystem Simulation

**Files:**
- Create: `web/src/planet.js`
- Create: `web/src/creatures/ecosystem_sim.js`
- Create: `web/tests/test_planet_and_ecosystem.mjs`

**Interfaces:**
- Consumes: `CreatureActor`, `PlanetPayload` (`creatures`, `plankton`, `inter_creature_bridges`, `pair_affinities`).
- Produces:
  - In `planet.js`: `PLANET_RADIUS = 28.0`, `sampleTerrainHeight(unitDir: THREE.Vector3) -> number`, `classifyBiome(unitDir: THREE.Vector3) -> "land" | "coast" | "ocean"`, `createPrimordialPlanet(planktonList: Array) -> { group, oceanMesh, atmosphereMesh, update(time: number, planktonList?: Array) }`
  - In `ecosystem_sim.js`: `EcosystemSimulator(planetContext)`:
    - `.syncPayload(payload: object) -> void`
    - `.step(dt: number, elapsed: number) -> void`
    - `.getActors() -> Array<CreatureActor>`
    - `.getActiveBridges() -> Array<{sourceCreatureId, targetCreatureId, ttl}>`

- [ ] **Step 1: Write the failing tests in `web/tests/test_planet_and_ecosystem.mjs`**

Scrivere 3 test mirati su 600 step di simulazione (`dt = 0.033`):
1. `test_creatures_respect_spherical_biomes_and_coastal_spinosaurus`: posiziona 9 creature (3 cielo, 3 terra tra cui `spinosaurus`, 3 oceano) ed esegue `step()` 600 volte. Verifica che tutti i terrestri restino su raggi `>= PLANET_RADIUS` e bioma terra/costa (`h > -0.02`), gli oceanici restino sotto il livello del mare (`r < PLANET_RADIUS`), i volanti mantengano la fascia orbitale (`r >= PLANET_RADIUS + 3.0`), e lo `spinosaurus` rimanga entro la fascia costiera (`h <= 0.25`).
2. `test_peaceful_encounter_activates_silent_roar_and_golden_bridges`: posiziona due creature con un ponte condiviso in `inter_creature_bridges` su rotte convergenti; verifica che quando entrano nel raggio d'incontro rallentino pacificamente (nessuna sovrapposizione/collisione sotto soglia minima), attivino il ponte luminoso temporaneo in `getActiveBridges()` e che il carnivoro emetta il ruggito silenzioso visivo.
3. `test_plankton_instanced_mesh_matches_payload_count`: verifica che `createPrimordialPlanet` crei un `InstancedMesh` con conteggio esatto pari a `plankton.length` e posizionato attorno al pelo dell'acqua/atmosfera.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test web/tests/test_planet_and_ecosystem.mjs`
Expected: FAIL (`Cannot find module .../planet.js`)

- [ ] **Step 3: Implement `web/src/planet.js` and `web/src/creatures/ecosystem_sim.js`**

- `planet.js`: simplex/value 3D noise deterministico su sfera unitaria che garantisce ~48% terre emerse / ~52% oceani con coste continue, vertex colors basaltici scuri con venature bioluminescenti discrete, sfera oceanica traslucida (`createOceanMaterial`), alone atmosferico (`createAtmosphereMaterial`), campo stellare esterno e `InstancedMesh` per il plancton/lucciole stellari.
- `ecosystem_sim.js`: steering geodetico su `S^2` (posizione `unitDir` + tangente `forwardDir`), gradient ascent/descent morbido per evitare l'acqua ai terrestri / evitare la terra ai marini / attirare lo Spinosauro verso `h ≈ 0.04`, separazione morbida anti-collisione, attrazione debole verso `pair_affinities`, stato di incontro pacifico (`encounterTimer`, `cooldownTimer`, archi Bézier dorati temporanei inter-creatura tra le stelle-ponte reali).

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test web/tests/test_planet_and_ecosystem.mjs`
Expected: PASS (3 tests)

- [ ] **Step 5: Commit**

```bash
git add web/src/planet.js web/src/creatures/ecosystem_sim.js web/tests/test_planet_and_ecosystem.mjs
git commit -m "feat(web): add primordial spherical planet, translucent ocean, plankton and peaceful ecosystem steering"
```

---

### Task 7: 3-Level Contemplative Camera Rig, Bertin 7-Variable HUD & Live SSE Client

**Files:**
- Create: `web/src/camera_hud.js`
- Create: `web/src/main.js`
- Create: `web/tests/test_camera_state.mjs`

**Interfaces:**
- Consumes: `createPrimordialPlanet`, `EcosystemSimulator`, `GET /api/planet`, `GET /api/events`.
- Produces:
  - `ContemplativeCameraController` (macchina stati pura testabile separata dal DOM quando serve, più binding Three.js):
    - `.mode`: `"ORBIT" | "COMPANION" | "CONSTELLATION"`
    - `.selectCreature(creatureId: string) -> void` (passa a `"COMPANION"`)
    - `.selectStar(creatureId: string, starId: string) -> void` (passa a `"CONSTELLATION"`)
    - `.setZoomDistance(dist: number) -> void` (auto-transizione `COMPANION ↔ CONSTELLATION` oltre soglia ravvicinata)
    - `.stepBack() -> void` (`CONSTELLATION → COMPANION → ORBIT`, legato a `Esc` / doppio click nel vuoto)
    - `.preserveSelectionOnHotSwap(newPayload: object) -> void`
  - `initHudController(...)`: hover tooltip discreto, pannello a scomparsa **7 Variabili di Bertin** (con modalità highlight visivo per ciascuna variabile), card creatura (Livello 2), card stella con estratto + tag + padronanza + link `obsidian://open` (Livello 3), etichette 3D proiettate solo sulle stelle prossime al focus, toggle discreto `Mostra Sistema / Mail`.

- [ ] **Step 1: Write the failing tests in `web/tests/test_camera_state.mjs`**

Scrivere 3 test mirati:
1. `test_camera_three_level_transitions_and_esc_step_back`: verifica `ORBIT` iniziale → `selectCreature("c1")` → `"COMPANION"` → `selectStar("c1", "s1")` → `"CONSTELLATION"` → `stepBack()` → `"COMPANION"` → `stepBack()` → `"ORBIT"`.
2. `test_zoom_threshold_triggers_constellation_immersion`: in `"COMPANION"`, avvicinando la distanza sotto la soglia di immersione il modo passa a `"CONSTELLATION"` e `targetShellFade` scende a `0.18`; allontanando risale a `"COMPANION"` (`targetShellFade = 1.0`).
3. `test_hot_swap_preserves_selected_creature_and_star`: simulando un aggiornamento SSE `planet_updated` mentre una creatura e una stella sono selezionate, se gli ID esistono ancora nel nuovo payload la selezione resta attiva; se scompaiono, degrada pulitamente senza errori.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test web/tests/test_camera_state.mjs`
Expected: FAIL (`Cannot find module .../camera_hud.js`)

- [ ] **Step 3: Implement `web/src/camera_hud.js` and `web/src/main.js`**

- `camera_hud.js`: gestisce macchina stati 3 livelli, interpolazione esponenziale morbida nel frame locale sferico della creatura (così la camera viaggia insieme al dinosauro senza scatti), raycasting click/hover su creature e stelle interne, proiezione 2D di etichette filtrate per prossimità in Livello 3, e l'HUD minimale traslucido (Legenda 7 Variabili Bertin, toggle `Mostra Sistema/Mail`, banner discreto se `vault_status != "ok"`, card nota + bottone `Apri in Obsidian`).
- `main.js`: inizializza `WebGLRenderer`, `EffectComposer` + `UnrealBloomPass` calibrato, carica `/api/planet`, avvia `EventSource('/api/events')` per aggiornamenti live, gestisce resize e loop `requestAnimationFrame`.

- [ ] **Step 4: Run all JS + Python unit tests to verify they pass**

Run: `python3 -m unittest discover -s server/tests -v && node --test web/tests/*.mjs`
Expected: PASS (all Python and JS tests)

- [ ] **Step 5: Live smoke test del server & scena WebGL**

Avviare temporaneamente `python3 -m server.app --port 4325` e verificare (con `browser` subagent o verifica diretta sulla finestra locale) che `http://127.0.0.1:4325` carichi la scena 3D senza errori console/JS e mostri il pianeta con i dinosauri e la legenda di Bertin.

- [ ] **Step 6: Commit**

```bash
git add web/src/camera_hud.js web/src/main.js web/tests/test_camera_state.mjs
git commit -m "feat(web): add 3-level contemplative camera, Bertin 7-variable HUD and live SSE sync"
```

---

### Task 8: Native macOS App Bundle (`Primordial Planet.app`) & End-to-End Verification

**Files:**
- Create: `macos-app/make_icon.m`
- Create: `macos-app/Info.plist`
- Create: `macos-app/main.m`
- Create: `macos-app/build_app.sh`
- Create: `README.md`

**Interfaces:**
- Consumes: `server/app.py` (`python3 -m server.app --port 4325 --vault ...`), `web/`.
- Produces:
  - `macos-app/build/Primordial Planet.app` (bundle nativo macOS `arm64`, firmato ad-hoc con `codesign`)
  - `./macos-app/build_app.sh [--install-desktop]`

- [ ] **Step 1: Create `macos-app/make_icon.m` and `macos-app/Info.plist`**

- `make_icon.m`: disegna via CoreGraphics un'icona squircle macOS notturna (`#060913`) con pianeta primordiale scuro, corona atmosferica ciano/oro e costellazione luminosa stilizzata di un dinosauro, esportando l'iconset da `16x16` a `512x512@2x`.
- `Info.plist`: `CFBundleDisplayName = "Primordial Planet"`, `CFBundleIdentifier = "com.wasdelo.primordial-planet"`, `LSMinimumSystemVersion = "14.0"`, `NSDesktopFolderUsageDescription`, `NSDocumentsFolderUsageDescription`, `NSAllowsLocalNetworking = true`.

- [ ] **Step 2: Create `macos-app/main.m`**

Implementare il wrapper nativo Cocoa + `WKWebView` prendendo come riferimento pulito il pattern collaudato di `wasdelo brain OS`:
- Finestra Dark Mode (`1400x900`, `titlebarAppearsTransparent = YES`), splash notturna di caricamento.
- Ricerca deterministica di `python3` (`~/.local/bin/python3`, `/opt/homebrew/bin/python3`, `/usr/local/bin/python3`, `/usr/bin/python3`).
- Avvio in background di `python3 -m server.app --port 4325 --vault <vaultPath>` (usando `NSUserDefaults` per ricordare eventuale cartella scelta con menu *"Scegli cartella Second Brain…"* tramite `NSOpenPanel`, fallback `~/Desktop/Second Brain`) e attesa healthcheck `GET http://127.0.0.1:4325/api/ping`. Se la porta `4325` risponde già a un'istanza sana di Primordial Planet o va riavviata dal menu, gestione pulita senza crash.
- Intercettazione `obsidian://` (e link esterni) inoltrati a `[[NSWorkspace sharedWorkspace] openURL:url]`.
- In `applicationWillTerminate`: invio `SIGTERM` al processo sidecar figlio (con fallback `SIGKILL` dopo breve timeout) per non lasciare mai processi appesi.

- [ ] **Step 3: Create `macos-app/build_app.sh` and `README.md`**

- `build_app.sh`: compila `make_icon.m`, genera `AppIcon.icns`, copia/riferisce `server/` e `web/` dentro `Contents/Resources/app/` (così la `.app` è autocontenuta rispetto al codice sorgente!), compila `main.m` con `-target arm64-apple-macosx14.0 -framework Cocoa -framework WebKit`, copia `Info.plist`, firma con `codesign --force --deep --sign -` e con flag `--install-desktop` installa in `~/Desktop/Primordial Planet.app`.
- `README.md`: breve guida d'uso, scorciatoie (`Esc`, drag, scroll, menu scelta vault), test e rebuild.

- [ ] **Step 4: Build `.app` and run full verification suite**

Run:
```bash
chmod +x macos-app/build_app.sh && ./macos-app/build_app.sh
codesign --verify --deep --strict "macos-app/build/Primordial Planet.app"
python3 -m unittest discover -s server/tests -v
node --test web/tests/*.mjs
```
Expected: Build uscita `0`, `codesign --verify` valida su `Primordial Planet.app`, tutti i test Python e Node `PASS`.

- [ ] **Step 5: Commit**

```bash
git add macos-app/make_icon.m macos-app/Info.plist macos-app/main.m macos-app/build_app.sh README.md
git commit -m "feat(macos): build self-contained Primordial Planet.app native Cocoa/WKWebView bundle"
```

---

## Self-Review Checklist (eseguita prima dell'handoff)
- **Spec coverage:** ogni requisito della spec (`2026-12-12-primordial-planet-design.md`) è coperto (Task 1 parser read-only, Task 2 Louvain + `1/3` + carnivori + 7 Bertin, Task 3 HTTP/SSE `:4325`, Task 4 Three.js offline + GLSL Elden Beast, Task 5 11 specie + stelle ancorate alla spina, Task 6 pianeta + biomi + incontri pacifici, Task 7 regia 3 livelli + Obsidian + HUD Bertin, Task 8 `.app` nativa macOS).
- **Type & Contract consistency:** tutte le chiavi di `PlanetPayload` (`vault_status`, `bertin.*`, `stars[*]`, `inter_creature_bridges`, `pair_affinities`) e i nomi delle 11 specie coincidono tra Task 1–3 e Task 4–8.
- **Review Focus coverage:** tutti i 5 edge case in `## Review Focus` hanno un test esplicito associato nei Task 1, 2, 3 e 8.
