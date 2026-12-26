"""Autonomous Louvain clustering, three-realm balance, guaranteed species & Bertin 7-variable engine."""

from __future__ import annotations

import datetime as dt
import math
import re
from collections import Counter, defaultdict, deque
from pathlib import Path
from typing import Any
from urllib.parse import quote

from server.vault_parser import NoteRecord, VaultSnapshot, extract_note_wikilinks

DOMAIN_PALETTE_FAMILIES: dict[str, list[tuple[str, str]]] = {
    "Comunicazione e Marketing": [
        ("#ff9e44", "#ffe0a3"),
        ("#f43f5e", "#fda4af"),
        ("#ec4899", "#f9a8d4"),
        ("#eab308", "#fef08a"),
        ("#fb7185", "#fecdd3"),
        ("#e879f9", "#f5d0fe"),
    ],
    "Informatica e AI": [
        ("#38bdf8", "#bae6fd"),
        ("#3b82f6", "#bfdbfe"),
        ("#06b6d4", "#a5f3fc"),
        ("#6366f1", "#c7d2fe"),
        ("#0ea5e9", "#e0f2fe"),
    ],
    "Design e Semiotica Visiva": [
        ("#c084fc", "#f5d0fe"),
        ("#8b5cf6", "#ddd6fe"),
        ("#d946ef", "#f5d0fe"),
        ("#a78bfa", "#ede9fe"),
    ],
    "Filosofia e Worldbuilding": [
        ("#34d399", "#a7f3d0"),
        ("#10b981", "#6ee7b7"),
        ("#14b8a6", "#99f6e4"),
        ("#84cc16", "#d9f99d"),
    ],
    "Letture, Filosofia e Lingue": [
        ("#34d399", "#a7f3d0"),
        ("#10b981", "#6ee7b7"),
        ("#14b8a6", "#99f6e4"),
        ("#84cc16", "#d9f99d"),
    ],
}

DOMAIN_PALETTE: dict[str, tuple[str, str]] = {k: v[0] for k, v in DOMAIN_PALETTE_FAMILIES.items()}

FALLBACK_PALETTE: list[tuple[str, str]] = [
    ("#60a5fa", "#bfdbfe"),
    ("#f472b6", "#fbcfe8"),
    ("#2dd4bf", "#99f6e4"),
    ("#fbbf24", "#fef08a"),
    ("#a78bfa", "#ddd6fe"),
]

SPECIES_META: dict[str, tuple[str, bool]] = {
    "trex": ("Tyrannosaurus Rex", True),
    "spinosaurus": ("Spinosaurus", True),
    "velociraptor": ("Velociraptor", True),
    "brachiosaurus": ("Brachiosaurus", False),
    "triceratops": ("Triceratops", False),
    "stegosaurus": ("Stegosaurus", False),
    "ankylosaurus": ("Ankylosaurus", False),
    "parasaurolophus": ("Parasaurolophus", False),
    "mosasaurus": ("Mosasaurus", True),
    "plesiosaurus": ("Plesiosaurus", False),
    "ichthyosaurus": ("Ittiosauro", False),
    "dunkleosteus": ("Dunkleosteus", True),
    "pteranodon": ("Pteranodonte", True),
    "quetzalcoatlus": ("Quetzalcoatlus", True),
    "dimorphodon": ("Dimorphodon", True),
}

STATO_SCORE_MAP: dict[str, float] = {
    "consolidata": 0.8,
    "attivo": 0.8,
    "in-corso": 0.5,
    "bozza": 0.2,
    "archiviata": 0.6,
}


def _safe_int(val: Any, default: int = 0) -> int:
    if isinstance(val, int) and not isinstance(val, bool):
        return val
    try:
        return int(str(val or "").strip())
    except ValueError:
        return default


def _infer_note_area(note: NoteRecord, stem_map: dict[str, str], note_by_path: dict[str, NoteRecord]) -> str:
    for field_key in ("area", "corso"):
        raw = str(note.meta.get(field_key) or "").strip()
        if raw:
            links = extract_note_wikilinks(raw)
            name = links[0] if links else raw
            name = re.sub(r"^(?:MOC|Corso)\s*[—-]\s*", "", name).strip()
            if name:
                return name
    for tag in note.tags:
        if tag.startswith("area/"):
            slug = tag.split("/", 1)[1].strip()
            if slug in ("comunicazione", "marketing"):
                return "Comunicazione e Marketing"
            if slug in ("informatica", "ai", "tecnologia"):
                return "Informatica e AI"
            if slug in ("design", "semiotica", "visiva"):
                return "Design e Semiotica Visiva"
            if slug in ("filosofia", "letteratura", "letture", "worldbuilding"):
                return "Filosofia e Worldbuilding"
            if slug:
                return slug.capitalize()
    for wl in note.wikilinks:
        tgt = stem_map.get(wl)
        if tgt and tgt in note_by_path:
            t_note = note_by_path[tgt]
            if t_note.category in ("areas", "courses"):
                clean = re.sub(r"^(?:MOC|Corso)\s*[—-]\s*", "", t_note.stem).strip()
                if clean:
                    return clean
    if note.category in ("areas", "courses"):
        clean_self = re.sub(r"^(?:MOC|Corso)\s*[—-]\s*", "", note.stem).strip()
        if clean_self:
            return clean_self
    return "Trasversale"


def _color_for_domain(domain: str, is_hybrid_gold: bool, variant_idx: int = 0) -> tuple[str, str]:
    if is_hybrid_gold or domain == "Trasversale":
        return ("#f5c85c", "#fff0b3")
    if domain in DOMAIN_PALETTE_FAMILIES:
        family = DOMAIN_PALETTE_FAMILIES[domain]
        return family[variant_idx % len(family)]
    idx = (sum(ord(ch) for ch in domain) + variant_idx) % len(FALLBACK_PALETTE)
    return FALLBACK_PALETTE[idx]


def run_deterministic_louvain(
    nodes: list[str],
    edges: list[tuple[str, str]],
    resolution: float = 1.0,
) -> list[list[str]]:
    """Deterministic two-phase Louvain community detection in pure Python."""
    sorted_nodes = sorted(set(nodes))
    if not sorted_nodes:
        return []

    node_set = set(sorted_nodes)
    adj: dict[int, dict[int, float]] = {i: {} for i in range(len(sorted_nodes))}
    idx_of = {nid: i for i, nid in enumerate(sorted_nodes)}
    total_weight = 0.0

    for u_str, v_str in sorted(edges):
        if u_str == v_str or u_str not in node_set or v_str not in node_set:
            continue
        u, v = idx_of[u_str], idx_of[v_str]
        if v not in adj[u]:
            adj[u][v] = 1.0
            adj[v][u] = 1.0
            total_weight += 1.0

    if total_weight == 0.0:
        return [[n] for n in sorted_nodes]

    # Maintain node groups through aggregation passes
    groups: list[list[str]] = [[n] for n in sorted_nodes]
    cur_adj = adj
    m2 = 2.0 * total_weight

    for _outer in range(8):
        n_cur = len(cur_adj)
        deg = [sum(cur_adj[i].values()) for i in range(n_cur)]
        comm = list(range(n_cur))
        comm_tot = list(deg)

        improved_any = False
        for _pass in range(25):
            moved = False
            for i in range(n_cur):
                ci = comm[i]
                ki = deg[i]
                if ki == 0.0:
                    continue
                comm_tot[ci] -= ki
                neigh_w: dict[int, float] = defaultdict(float)
                for j, w in cur_adj[i].items():
                    if j != i:
                        neigh_w[comm[j]] += w

                best_c = ci
                best_gain = 0.0
                # Include self community weight for accurate delta-Q comparison
                k_i_in_ci = neigh_w.get(ci, 0.0)
                base_score = k_i_in_ci - resolution * (comm_tot[ci] * ki) / m2

                for cand_c in sorted(neigh_w.keys()):
                    cand_score = neigh_w[cand_c] - resolution * (comm_tot[cand_c] * ki) / m2
                    gain = cand_score - base_score
                    if gain > 1e-12 and (gain > best_gain + 1e-12 or (abs(gain - best_gain) <= 1e-12 and cand_c < best_c)):
                        best_gain = gain
                        best_c = cand_c

                comm[i] = best_c
                comm_tot[best_c] += ki
                if best_c != ci:
                    moved = True
                    improved_any = True
            if not moved:
                break

        # Renumber communities deterministically
        by_c: dict[int, list[int]] = defaultdict(list)
        for i, c in enumerate(comm):
            by_c[c].append(i)

        if len(by_c) == n_cur or not improved_any:
            break

        ordered_comms = sorted(by_c.values(), key=lambda mems: min(groups[m][0] for m in mems))
        new_groups: list[list[str]] = []
        old_to_new: dict[int, int] = {}
        for new_idx, mems in enumerate(ordered_comms):
            merged: list[str] = []
            for m in mems:
                old_to_new[m] = new_idx
                merged.extend(groups[m])
            new_groups.append(sorted(merged))

        new_adj: dict[int, dict[int, float]] = {i: defaultdict(float) for i in range(len(new_groups))}
        for u, nbrs in cur_adj.items():
            nu = old_to_new[u]
            for v, w in nbrs.items():
                nv = old_to_new[v]
                new_adj[nu][nv] += w

        groups = new_groups
        cur_adj = {k: dict(v) for k, v in new_adj.items()}

    return sorted([sorted(g) for g in groups], key=lambda g: g[0])


def _split_largest_cluster(
    cluster: list[str],
    adj_set: dict[str, set[str]],
) -> tuple[list[str], list[str]] | None:
    """Deterministically split a large or monolithic cluster into two >=3-node subclusters."""
    if len(cluster) < 6:
        return None
    sub_set = set(cluster)
    sub_edges = [
        (u, v)
        for u in cluster
        for v in adj_set.get(u, set())
        if v in sub_set and u < v
    ]
    sub_comms = run_deterministic_louvain(cluster, sub_edges, resolution=2.2)
    valid_subs = [c for c in sub_comms if len(c) >= 3]
    if len(valid_subs) >= 2:
        # Merge smaller sub-communities into two largest balanced parts
        valid_subs.sort(key=lambda c: (-len(c), c[0]))
        a = list(valid_subs[0])
        b = list(valid_subs[1])
        for extra in valid_subs[2:]:
            if len(a) <= len(b):
                a.extend(extra)
            else:
                b.extend(extra)
        # Keep <3 leftovers in the smaller side if any
        leftovers = [n for c in sub_comms if len(c) < 3 for n in c]
        for n in leftovers:
            if len(a) <= len(b):
                a.append(n)
            else:
                b.append(n)
        return sorted(a), sorted(b)

    # Monolithic clique/dense fallback: deterministic balanced bisection by degree & path
    ordered = sorted(cluster, key=lambda n: (-len(adj_set.get(n, set()) & sub_set), n))
    mid = len(ordered) // 2
    part_a = sorted(ordered[:mid])
    part_b = sorted(ordered[mid:])
    if len(part_a) >= 3 and len(part_b) >= 3:
        return part_a, part_b
    return None


def calibrate_communities(
    nodes: list[str],
    edges: list[tuple[str, str]],
    min_k: int = 6,
    max_k: int = 18,
) -> tuple[list[list[str]], list[list[str]]]:
    """Run adaptive deterministic Louvain and enforce target creature window when feasible."""
    if not nodes:
        return [], []

    adj_set: dict[str, set[str]] = {n: set() for n in nodes}
    for u, v in edges:
        if u != v and u in adj_set and v in adj_set:
            adj_set[u].add(v)
            adj_set[v].add(u)

    best_comms: list[list[str]] = []
    best_penalty = float("inf")
    for res in (1.0, 0.8, 1.25, 0.6, 1.5, 1.8, 2.0):
        comms = run_deterministic_louvain(nodes, edges, resolution=res)
        dinos = [c for c in comms if len(c) >= 3]
        k = len(dinos)
        if min_k <= k <= max_k:
            penalty = 0.0 if res == 1.0 else abs(res - 1.0) * 0.01
        elif k < min_k:
            penalty = float(min_k - k) + abs(res - 1.0) * 0.01
        else:
            penalty = float(k - max_k) + abs(res - 1.0) * 0.01
        if penalty < best_penalty:
            best_penalty = penalty
            best_comms = comms

    dinos = [list(c) for c in best_comms if len(c) >= 3]
    plankton = [list(c) for c in best_comms if len(c) < 3]

    # Deterministic merge if > max_k
    while len(dinos) > max_k:
        dinos.sort(key=lambda c: (len(c), c[0]))
        smallest = dinos.pop(0)
        s_set = set(smallest)
        best_idx = 0
        best_shared = -1
        for idx, cand in enumerate(dinos):
            c_set = set(cand)
            shared = sum(len(adj_set[n] & c_set) for n in s_set)
            if shared > best_shared:
                best_shared = shared
                best_idx = idx
        dinos[best_idx] = sorted(dinos[best_idx] + smallest)

    # Deterministic split if < min_k and there are enough nodes in large blocks
    total_dino_nodes = sum(len(c) for c in dinos)
    while len(dinos) < min_k and total_dino_nodes >= 12:
        dinos.sort(key=lambda c: (-len(c), c[0]))
        largest = dinos[0]
        if len(largest) < 6:
            break
        split_res = _split_largest_cluster(largest, adj_set)
        if not split_res:
            break
        dinos.pop(0)
        dinos.extend([split_res[0], split_res[1]])

    dinos = sorted([sorted(c) for c in dinos], key=lambda c: c[0])
    plankton = sorted([sorted(c) for c in plankton], key=lambda c: c[0])
    return dinos, plankton


def compute_transversality(
    cluster_nodes: list[str],
    all_edges: list[tuple[str, str]],
    node_areas: dict[str, str],
    total_areas: int,
) -> float:
    """Compute T(c) in [0.0, 1.0] combining external bridge ratio and area diversity."""
    c_set = set(cluster_nodes)
    internal_edges = 0
    external_edges = 0
    for u, v in all_edges:
        in_u = u in c_set
        in_v = v in c_set
        if in_u and in_v:
            internal_edges += 1
        elif in_u or in_v:
            external_edges += 1
    total_inc = internal_edges + external_edges
    ext_ratio = external_edges / max(1, total_inc)

    distinct_areas = {
        node_areas.get(n, "Trasversale")
        for n in cluster_nodes
        if node_areas.get(n, "Trasversale") != "Trasversale"
    }
    area_div = len(distinct_areas) / max(1, total_areas)
    score = 0.65 * ext_ratio + 0.35 * min(1.0, area_div)
    return round(max(0.0, min(1.0, score)), 6)


def assign_realms_terciles(scored_clusters: list[dict[str, Any]]) -> dict[str, str]:
    """Partition K clusters into Sky / Land / Ocean terciles with <= 1 difference for K >= 3."""
    k = len(scored_clusters)
    if k == 0:
        return {}
    ordered = sorted(
        scored_clusters,
        key=lambda c: (
            -round(float(c.get("transversality", 0.0)), 6),
            -round(float(c.get("avg_degree", 0.0)), 6),
            str(c.get("hub_path", c.get("id", ""))),
        ),
    )
    if k == 1:
        return {ordered[0]["id"]: "land"}
    if k == 2:
        return {ordered[0]["id"]: "sky", ordered[1]["id"]: "land"}

    q, r = divmod(k, 3)
    n_sky = q + (1 if r == 2 else 0)
    n_land = q + (1 if r >= 1 else 0)
    # Remaining go to ocean (= q)

    mapping: dict[str, str] = {}
    for idx, c in enumerate(ordered):
        if idx < n_sky:
            mapping[c["id"]] = "sky"
        elif idx < n_sky + n_land:
            mapping[c["id"]] = "land"
        else:
            mapping[c["id"]] = "ocean"
    return mapping


def _pick_unique_species(preferred: str, pool: tuple[str, ...], used: set[str], fallback_idx: int) -> str:
    if preferred not in used:
        used.add(preferred)
        return preferred
    for candidate in pool:
        if candidate not in used:
            used.add(candidate)
            return candidate
    chosen = pool[fallback_idx % len(pool)]
    used.add(chosen)
    return chosen


def assign_species_for_realm(realm: str, realm_clusters: list[dict[str, Any]]) -> dict[str, str]:
    """Assign iconic carnivore-guaranteed species deterministically without repeats while unused models exist."""
    if not realm_clusters:
        return {}

    remaining = list(realm_clusters)
    result: dict[str, str] = {}
    used: set[str] = set()

    if realm == "land":
        # 1. T-Rex -> highest hub_dominance
        remaining.sort(key=lambda c: (-c["hub_dominance"], -c["concept_count"], c["id"]))
        trex = remaining.pop(0)
        result[trex["id"]] = "trex"
        used.add("trex")

        # 2. Spinosaurus -> strongest coastal/ocean connection
        if remaining:
            remaining.sort(key=lambda c: (-c["ocean_links"], -c["transversality"], c["id"]))
            spino = remaining.pop(0)
            result[spino["id"]] = "spinosaurus"
            used.add("spinosaurus")

        # 3. Velociraptor -> highest vitality + internal density
        if remaining:
            remaining.sort(key=lambda c: (-(c["vitality"] + c["internal_density"]), c["concept_count"], c["id"]))
            raptor = remaining.pop(0)
            result[raptor["id"]] = "velociraptor"
            used.add("velociraptor")

        # 4+ Iconic herbivores by internal topology (strictly unique while 5 herbivores remain)
        herbivore_pool = ("brachiosaurus", "triceratops", "stegosaurus", "ankylosaurus", "parasaurolophus")
        for idx, c in enumerate(sorted(remaining, key=lambda x: (-x["diameter"], -x["internal_density"], x["id"]))):
            if c["diameter"] >= 3 and idx % 5 == 0:
                pref = "brachiosaurus"
            elif c["internal_density"] >= 0.55 and idx % 2 == 0:
                pref = "triceratops"
            else:
                pref = herbivore_pool[idx % len(herbivore_pool)]
            result[c["id"]] = _pick_unique_species(pref, herbivore_pool, used, idx)
        return result

    if realm == "ocean":
        # 1. Mosasaurus -> largest/most dominant marine predator
        remaining.sort(key=lambda c: (-c["concept_count"], -c["hub_dominance"], c["id"]))
        mosa = remaining.pop(0)
        result[mosa["id"]] = "mosasaurus"
        used.add("mosasaurus")

        ocean_pool = ("plesiosaurus", "ichthyosaurus", "dunkleosteus")
        for idx, c in enumerate(sorted(remaining, key=lambda x: (-x["diameter"], x["id"]))):
            if c["diameter"] >= 2 and idx % 3 == 0:
                pref = "plesiosaurus"
            elif idx % 3 == 1:
                pref = "ichthyosaurus"
            else:
                pref = "dunkleosteus"
            result[c["id"]] = _pick_unique_species(pref, ocean_pool, used, idx)
        return result

    # Sky realm
    remaining.sort(key=lambda c: (-(c["vitality"] + c["internal_density"]), c["id"]))
    ptera = remaining.pop(0)
    result[ptera["id"]] = "pteranodon"
    used.add("pteranodon")

    if remaining:
        remaining.sort(key=lambda c: (-c["concept_count"], -c["transversality"], c["id"]))
        quetz = remaining.pop(0)
        result[quetz["id"]] = "quetzalcoatlus"
        used.add("quetzalcoatlus")

    sky_pool = ("dimorphodon", "pteranodon", "quetzalcoatlus")
    for idx, c in enumerate(remaining):
        result[c["id"]] = _pick_unique_species(sky_pool[idx % len(sky_pool)], sky_pool, used, idx)
    return result


def _graph_diameter(nodes: list[str], adj: dict[str, set[str]]) -> int:
    if len(nodes) <= 1:
        return 0
    n_set = set(nodes)
    best = 1
    for start in nodes:
        dist = {start: 0}
        q = deque([start])
        while q:
            u = q.popleft()
            for v in adj.get(u, set()):
                if v in n_set and v not in dist:
                    dist[v] = dist[u] + 1
                    if dist[v] > best:
                        best = dist[v]
                    q.append(v)
    return best


def _note_mastery_and_vitality(note: NoteRecord, today_date: dt.date, today_str: str) -> tuple[float, float, bool, int]:
    stato = str(note.meta.get("stato") or "").strip().lower()
    raw_pad = note.meta.get("padronanza")
    if note.category == "atomic" and raw_pad is not None and str(raw_pad).strip() != "":
        pad_int = max(0, min(5, _safe_int(raw_pad, 0)))
        mastery = pad_int / 5.0
    else:
        mastery = STATO_SCORE_MAP.get(stato, 0.4)
        pad_int = round(mastery * 5)

    pross = str(note.meta.get("prossimo_ripasso") or "").strip()
    due = bool(note.category == "atomic" and ((not pross) or (pross <= today_str)))

    is_recent = False
    for d_str in (note.ultima_revisione, note.creato):
        if d_str:
            try:
                parsed = dt.date.fromisoformat(d_str[:10])
                if (today_date - parsed).days <= 14:
                    is_recent = True
                    break
            except ValueError:
                pass
    if not is_recent and note.mtime > 0:
        age_days = (dt.datetime.combine(today_date, dt.time.max).timestamp() - note.mtime) / 86400.0
        if age_days <= 14.0:
            is_recent = True

    return mastery, 1.0 if (is_recent or due) else 0.0, due, pad_int


def _obsidian_url(vault_name: str, rel_path: str) -> str:
    no_ext = rel_path[:-3] if rel_path.endswith(".md") else rel_path
    return f"obsidian://open?vault={quote(vault_name)}&file={quote(no_ext)}"


EMBRYONIC_STATES = frozenset({"seme", "seed", "inbox", "idea", "germe"})
DRAFT_STATES = frozenset({"bozza", "da-distillare"})


def _is_broth_candidate(nr: NoteRecord, concept_degree: int, allow_draft: bool = False) -> bool:
    if nr.category in ("areas", "courses"):
        return False
    stato = str(nr.meta.get("stato", "")).strip().lower()
    return (
        nr.category == "inbox"
        or stato in EMBRYONIC_STATES
        or concept_degree <= 1
        or (allow_draft and stato in DRAFT_STATES)
    )


def build_planet_payload(
    snapshot: VaultSnapshot,
    include_noise: bool = False,
    today: str | None = None,
    revision: int = 1,
) -> dict[str, Any]:
    """Transform a VaultSnapshot into the complete PlanetPayload JSON structure."""
    today_str = today or dt.date.today().strftime("%Y-%m-%d")
    today_date = dt.date.fromisoformat(today_str)
    vault_name = Path(snapshot.vault_path).name if snapshot.vault_path else "Second Brain"
    if not vault_name or vault_name.endswith("(Demo)"):
        vault_name = "Second Brain"

    filtered_notes = [n for n in snapshot.notes if include_noise or not n.is_noise]
    note_by_path = {n.path: n for n in filtered_notes}
    valid_paths = set(note_by_path.keys())
    stem_map = {s: p for s, p in snapshot.stem_map.items() if p in valid_paths}

    # Build simple undirected edges over all active notes
    edge_set: set[tuple[str, str]] = set()
    adj: dict[str, set[str]] = {p: set() for p in valid_paths}
    for n in filtered_notes:
        src = n.path
        for wl in n.wikilinks:
            tgt = stem_map.get(wl)
            if tgt and tgt in valid_paths and tgt != src:
                pair = (src, tgt) if src < tgt else (tgt, src)
                if pair not in edge_set:
                    edge_set.add(pair)
                    adj[src].add(tgt)
                    adj[tgt].add(src)

    # Infer areas for every note (structural hubs help propagate domain, not Louvain clustering)
    node_areas = {p: _infer_note_area(note_by_path[p], stem_map, note_by_path) for p in valid_paths}
    distinct_vault_areas = {a for a in node_areas.values() if a != "Trasversale"}
    total_areas = max(1, len(distinct_vault_areas))

    # Separate structural hubs (areas/courses) from concept subgraph for autonomous Louvain
    concept_nodes = sorted(
        p for p in valid_paths if note_by_path[p].category not in ("areas", "courses")
    )
    concept_set = set(concept_nodes)
    concept_edges = [(u, v) for (u, v) in sorted(edge_set) if u in concept_set and v in concept_set]

    dino_clusters, plankton_groups = calibrate_communities(concept_nodes, concept_edges)

    # Approach 4: also nurture inbox, embryonic-state, and peripheral leaf concepts in the primordial broth
    # while keeping each dinosaur's core (>= 3 stars) intact.
    concept_deg: dict[str, int] = {p: 0 for p in concept_nodes}
    for u, v in concept_edges:
        concept_deg[u] = concept_deg.get(u, 0) + 1
        concept_deg[v] = concept_deg.get(v, 0) + 1
    for cl in dino_clusters:
        if len(cl) <= 3:
            continue
        non_draft_count = sum(
            1 for p in cl if str(note_by_path[p].meta.get("stato", "")).strip().lower() not in DRAFT_STATES
        )
        allow_draft = non_draft_count >= 3
        candidates = [
            p
            for p in cl
            if _is_broth_candidate(note_by_path[p], concept_deg.get(p, 0), allow_draft=allow_draft)
        ]
        if not candidates:
            continue
        candidates.sort(
            key=lambda p: (0 if note_by_path[p].category == "inbox" else 1, concept_deg.get(p, 0), p)
        )
        peeled = candidates[: len(cl) - 3]
        peeled_set = set(peeled)
        cl[:] = [p for p in cl if p not in peeled_set]
        for p in peeled:
            plankton_groups.append([p])

    # Re-attach structural hubs (areas/courses) to the dinosaur cluster with most shared edges
    structural_hubs = sorted(
        p for p in valid_paths if note_by_path[p].category in ("areas", "courses")
    )
    for hub in structural_hubs:
        if not dino_clusters:
            plankton_groups.append([hub])
            continue
        hub_nbrs = adj.get(hub, set())
        best_idx = -1
        best_hits = 0
        for idx, cl in enumerate(dino_clusters):
            hits = len(hub_nbrs & set(cl))
            if hits > best_hits:
                best_hits = hits
                best_idx = idx
        if best_idx >= 0:
            dino_clusters[best_idx].append(hub)
            dino_clusters[best_idx].sort()
        else:
            plankton_groups.append([hub])

    all_edges_sorted = sorted(edge_set)

    # Pre-score clusters
    raw_clusters: list[dict[str, Any]] = []
    node_to_cluster: dict[str, str] = {}
    for idx, cl_nodes in enumerate(dino_clusters):
        cid = f"cluster-{idx + 1:02d}"
        for p in cl_nodes:
            node_to_cluster[p] = cid
        c_set = set(cl_nodes)
        int_edges = [(u, v) for (u, v) in all_edges_sorted if u in c_set and v in c_set]
        degrees = {p: len(adj[p] & c_set) for p in cl_nodes}
        total_degrees = {p: len(adj[p]) for p in cl_nodes}
        avg_deg = sum(total_degrees.values()) / max(1, len(cl_nodes))
        max_deg = max(total_degrees.values()) if total_degrees else 0
        hub_path = sorted(
            cl_nodes,
            key=lambda p: (
                1 if note_by_path[p].category in ("areas", "courses") else 0,
                -degrees[p],
                -total_degrees[p],
                p,
            ),
        )[0]
        hub_dominance = round(max_deg / max(0.5, avg_deg), 3)
        transversality = compute_transversality(cl_nodes, all_edges_sorted, node_areas, total_areas)
        n_count = len(cl_nodes)
        possible_edges = max(1, n_count * (n_count - 1) // 2)
        internal_density = round(min(1.0, len(int_edges) / possible_edges), 4)
        diameter = _graph_diameter(cl_nodes, adj)

        masteries = []
        vitalities = []
        pad_ints = []
        for p in cl_nodes:
            m_s, v_s, _, p_i = _note_mastery_and_vitality(note_by_path[p], today_date, today_str)
            masteries.append(m_s)
            vitalities.append(v_s)
            pad_ints.append(p_i)

        vitality = round(sum(vitalities) / max(1, n_count), 4)
        mastery_score = round(sum(masteries) / max(1, n_count), 4)
        avg_pad = round(sum(pad_ints) / max(1, n_count), 2)

        raw_clusters.append(
            {
                "id": cid,
                "nodes": cl_nodes,
                "internal_edges": int_edges,
                "hub_path": hub_path,
                "avg_degree": avg_deg,
                "hub_dominance": hub_dominance,
                "transversality": transversality,
                "concept_count": n_count,
                "internal_density": internal_density,
                "diameter": diameter,
                "vitality": vitality,
                "mastery_score": mastery_score,
                "avg_padronanza": avg_pad,
                "ocean_links": 0,
            }
        )

    realm_map = assign_realms_terciles(raw_clusters)

    # Count links from each land cluster toward ocean clusters (for Spinosaurus coastal affinity)
    for cl in raw_clusters:
        if realm_map.get(cl["id"]) != "land":
            continue
        c_set = set(cl["nodes"])
        ocean_hits = 0
        for u, v in all_edges_sorted:
            if u in c_set and v not in c_set and realm_map.get(node_to_cluster.get(v, "")) == "ocean":
                ocean_hits += 1
            elif v in c_set and u not in c_set and realm_map.get(node_to_cluster.get(u, "")) == "ocean":
                ocean_hits += 1
        cl["ocean_links"] = ocean_hits

    species_map: dict[str, str] = {}
    for r_name in ("sky", "land", "ocean"):
        r_clusters = [c for c in raw_clusters if realm_map.get(c["id"]) == r_name]
        species_map.update(assign_species_for_realm(r_name, r_clusters))

    max_n = max((c["concept_count"] for c in raw_clusters), default=3)
    min_n = min((c["concept_count"] for c in raw_clusters), default=3)

    creatures: list[dict[str, Any]] = []
    domain_seen_count: dict[str, int] = defaultdict(int)
    for cl in raw_clusters:
        cid = cl["id"]
        realm = realm_map[cid]
        species = species_map[cid]
        sp_label, is_carnivore = SPECIES_META[species]
        n_count = cl["concept_count"]

        # Bertin #2: Dimensione -> normalized N^(1/3) scale in [0.75, 1.65]
        cube_n = n_count ** (1.0 / 3.0)
        cube_min = min_n ** (1.0 / 3.0)
        cube_max = max(cube_min + 0.01, max_n ** (1.0 / 3.0))
        norm_size = (cube_n - cube_min) / (cube_max - cube_min) if max_n > min_n else 0.5
        scale_factor = round(0.78 + norm_size * 0.85, 3)

        # Bertin #4: Colore -> domain + hybrid gold detection
        area_counts = Counter(
            node_areas[p] for p in cl["nodes"] if node_areas[p] != "Trasversale"
        )
        if area_counts:
            top_domain, top_cnt = area_counts.most_common(1)[0]
            total_titled = sum(area_counts.values())
            is_hybrid_gold = len(area_counts) >= 2 and (top_cnt / max(1, total_titled)) <= 0.50
            domain = "Ibrido Multidisciplinare" if is_hybrid_gold else top_domain
        else:
            domain = "Trasversale"
            is_hybrid_gold = True
        variant_idx = domain_seen_count[domain]
        domain_seen_count[domain] += 1
        hex_col, rim_hex = _color_for_domain(domain, is_hybrid_gold, variant_idx)

        # Bertin #7: Orientamento -> internal cosmic nebula flow angle 15..90 deg
        flow_angle_deg = round(15.0 + cl["vitality"] * 75.0, 2)

        # Build stars anchored deterministically along body segments
        hub_path = cl["hub_path"]
        other_paths = sorted(
            [p for p in cl["nodes"] if p != hub_path],
            key=lambda p: (-len(adj[p]), p),
        )
        ordered_stars = [hub_path] + other_paths
        stars: list[dict[str, Any]] = []
        for s_idx, p in enumerate(ordered_stars):
            nr = note_by_path[p]
            _, _, due, pad_int = _note_mastery_and_vitality(nr, today_date, today_str)
            is_core = p == hub_path
            if is_core:
                spine_t, radial_r, radial_angle = 0.42, 0.0, 0.0
            else:
                frac = s_idx / max(1, len(ordered_stars) - 1)
                spine_t = round(0.18 + frac * 0.60, 4)
                radial_r = round(0.20 + 0.50 * ((s_idx * 0.61803398875) % 1.0), 4)
                radial_angle = round((s_idx * 2.399963229728653) % (2.0 * math.pi), 4)
            stars.append(
                {
                    "id": p,
                    "label": nr.title,
                    "category": nr.category,
                    "area": node_areas[p],
                    "excerpt": nr.excerpt,
                    "tags": nr.tags,
                    "stato": str(nr.meta.get("stato") or ""),
                    "padronanza": pad_int,
                    "due": due,
                    "degree": len(adj[p]),
                    "is_core_hub": is_core,
                    "spine_t": spine_t,
                    "radial_r": radial_r,
                    "radial_angle": radial_angle,
                    "obsidian_url": _obsidian_url(vault_name, p),
                }
            )

        hub_title = note_by_path[hub_path].title
        creatures.append(
            {
                "id": cid,
                "title": f"{domain} — {hub_title}",
                "realm": realm,
                "species": species,
                "species_label": sp_label,
                "is_carnivore": is_carnivore,
                "bertin": {
                    "position": {
                        "realm": realm,
                        "transversality": cl["transversality"],
                        "altitude_band": 1.0 if realm == "sky" else (0.0 if realm == "land" else -1.0),
                        "coastal_affinity": species == "spinosaurus",
                    },
                    "size": {
                        "concept_count": n_count,
                        "scale_factor": scale_factor,
                    },
                    "shape": {
                        "species": species,
                        "species_label": sp_label,
                        "hub_dominance": cl["hub_dominance"],
                        "diameter": cl["diameter"],
                    },
                    "color": {
                        "domain": domain,
                        "hex": hex_col,
                        "rim_hex": rim_hex,
                        "is_hybrid_gold": is_hybrid_gold,
                    },
                    "value": {
                        "mastery_score": cl["mastery_score"],
                        "avg_padronanza": cl["avg_padronanza"],
                    },
                    "grain": {
                        "internal_density": cl["internal_density"],
                        "internal_edges": len(cl["internal_edges"]),
                    },
                    "orientation": {
                        "vitality": cl["vitality"],
                        "flow_angle_deg": flow_angle_deg,
                    },
                },
                "stars": stars,
                "internal_links": [[u, v] for (u, v) in cl["internal_edges"]],
            }
        )

    # Plankton (isolated / pair / inbox / embryonic / peripheral leaf notes)
    plankton_groups.sort(key=lambda g: g[0])
    plankton: list[dict[str, Any]] = []
    for grp in plankton_groups:
        for p in grp:
            nr = note_by_path[p]
            area = node_areas[p]
            hex_col, _ = _color_for_domain(area, area == "Trasversale")
            plankton.append(
                {
                    "id": p,
                    "label": nr.title,
                    "area": area,
                    "hex": hex_col,
                    "excerpt": nr.excerpt,
                    "obsidian_url": _obsidian_url(vault_name, p),
                }
            )

    # Inter-creature bridges & pair affinities
    inter_bridges: list[dict[str, Any]] = []
    pair_counts: Counter[tuple[str, str]] = Counter()
    for u, v in all_edges_sorted:
        cu = node_to_cluster.get(u)
        cv = node_to_cluster.get(v)
        if cu and cv and cu != cv:
            pair_key = (cu, cv) if cu < cv else (cv, cu)
            pair_counts[pair_key] += 1
            inter_bridges.append(
                {
                    "source_creature": cu,
                    "target_creature": cv,
                    "source_star": u,
                    "target_star": v,
                }
            )

    pair_affinities = [
        {"creature_a": a, "creature_b": b, "bridge_count": cnt}
        for (a, b), cnt in sorted(pair_counts.items())
    ]

    sky_cnt = sum(1 for c in creatures if c["realm"] == "sky")
    land_cnt = sum(1 for c in creatures if c["realm"] == "land")
    ocean_cnt = sum(1 for c in creatures if c["realm"] == "ocean")

    return {
        "revision": revision,
        "generated_at": dt.datetime.now().strftime("%Y-%m-%dT%H:%M:%S"),
        "vault_path": snapshot.vault_path,
        "vault_status": snapshot.vault_status,
        "include_noise": include_noise,
        "stats": {
            "total_notes": len(snapshot.notes),
            "active_concepts": len(filtered_notes),
            "creature_count": len(creatures),
            "plankton_count": len(plankton),
            "sky_count": sky_cnt,
            "land_count": land_cnt,
            "ocean_count": ocean_cnt,
            "cross_cluster_bridges": len(inter_bridges),
        },
        "creatures": creatures,
        "plankton": plankton,
        "inter_creature_bridges": inter_bridges,
        "pair_affinities": pair_affinities,
    }
