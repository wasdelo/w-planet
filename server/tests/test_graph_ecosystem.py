import math
import unittest
from pathlib import Path

from server.graph_ecosystem import (
    assign_realms_terciles,
    assign_species_for_realm,
    build_planet_payload,
    calibrate_communities,
    compute_transversality,
    run_deterministic_louvain,
)
from server.vault_parser import NoteRecord, VaultSnapshot, build_demo_snapshot


def _make_snapshot_from_clusters(
    clusters: list[tuple[str, list[str], str, int, str]],
    extra_edges: list[tuple[str, str]] | None = None,
    isolated_notes: list[str] | None = None,
    pair_notes: tuple[str, str] | None = None,
) -> VaultSnapshot:
    notes: list[NoteRecord] = []
    links_by_path: dict[str, list[str]] = {}
    stem_map: dict[str, str] = {}

    for cname, node_stems, area, pad, stato in clusters:
        for st in node_stems:
            path = f"03 - Risorse/Note Atomiche/{st}.md"
            stem_map[st] = path
            links_by_path[path] = [other for other in node_stems if other != st]

    if isolated_notes:
        for st in isolated_notes:
            path = f"00 - Inbox/{st}.md"
            stem_map[st] = path
            links_by_path[path] = []

    if pair_notes:
        a, b = pair_notes
        pa, pb = f"00 - Inbox/{a}.md", f"00 - Inbox/{b}.md"
        stem_map[a] = pa
        stem_map[b] = pb
        links_by_path[pa] = [b]
        links_by_path[pb] = [a]

    for src_stem, dst_stem in extra_edges or []:
        src_path = stem_map[src_stem]
        if dst_stem not in links_by_path[src_path]:
            links_by_path[src_path].append(dst_stem)

    for cname, node_stems, area, pad, stato in clusters:
        for idx, st in enumerate(node_stems):
            path = stem_map[st]
            notes.append(
                NoteRecord(
                    path=path,
                    stem=st,
                    title=st,
                    category="atomic",
                    is_noise=False,
                    meta={
                        "area": f"[[MOC - {area}]]",
                        "padronanza": pad,
                        "stato": stato,
                        "creato": "2026-12-10" if idx % 2 == 0 else "2026-10-01",
                        "prossimo_ripasso": "2026-12-12" if idx == 0 else "2027-01-10",
                    },
                    tags=[f"area/{area.lower().split()[0]}"],
                    excerpt=f"Estratto di {st}",
                    wikilinks=links_by_path[path],
                    mtime=1797100000.0,
                    creato="2026-12-10",
                )
            )

    for st in isolated_notes or []:
        path = stem_map[st]
        notes.append(
            NoteRecord(
                path=path,
                stem=st,
                title=st,
                category="inbox",
                is_noise=False,
                meta={"area": "[[MOC - Generale]]", "stato": "bozza"},
                excerpt="Isolata",
                wikilinks=[],
            )
        )

    if pair_notes:
        for st in pair_notes:
            path = stem_map[st]
            notes.append(
                NoteRecord(
                    path=path,
                    stem=st,
                    title=st,
                    category="inbox",
                    is_noise=False,
                    meta={"area": "[[MOC - Generale]]", "stato": "bozza"},
                    excerpt="Coppia",
                    wikilinks=links_by_path[path],
                )
            )

    return VaultSnapshot(
        vault_path="/tmp/Second Brain",
        vault_status="ok",
        notes=notes,
        stem_map=stem_map,
        fingerprint="test-fp",
    )


class GraphEcosystemTests(unittest.TestCase):
    def test_louvain_determinism_and_plankton_threshold(self) -> None:
        snap = _make_snapshot_from_clusters(
            clusters=[
                ("A", ["A1", "A2", "A3", "A4"], "AI", 4, "consolidata"),
                ("B", ["B1", "B2", "B3", "B4", "B5"], "Design", 3, "in-corso"),
                ("C", ["C1", "C2", "C3", "C4", "C5", "C6"], "Marketing", 2, "bozza"),
            ],
            extra_edges=[("A1", "B1")],
            isolated_notes=["Sola1"],
            pair_notes=("Pair1", "Pair2"),
        )
        p1 = build_planet_payload(snap, today="2026-12-12")
        p2 = build_planet_payload(snap, today="2026-12-12")
        p3 = build_planet_payload(snap, today="2026-12-12")

        self.assertEqual(p1["creatures"], p2["creatures"])
        self.assertEqual(p2["creatures"], p3["creatures"])
        self.assertEqual(p1["stats"]["plankton_count"], 3)
        plankton_ids = {pl["id"] for pl in p1["plankton"]}
        self.assertIn("00 - Inbox/Sola1.md", plankton_ids)
        self.assertIn("00 - Inbox/Pair1.md", plankton_ids)
        self.assertIn("00 - Inbox/Pair2.md", plankton_ids)
        for c in p1["creatures"]:
            self.assertGreaterEqual(len(c["stars"]), 3)

    def test_structural_hubs_do_not_collapse_communities_and_are_retained(self) -> None:
        snap = _make_snapshot_from_clusters(
            clusters=[
                ("A", ["A1", "A2", "A3", "A4"], "Comunicazione", 4, "consolidata"),
                ("B", ["B1", "B2", "B3", "B4"], "Comunicazione", 3, "in-corso"),
                ("C", ["C1", "C2", "C3", "C4"], "Comunicazione", 2, "bozza"),
            ]
        )
        moc_path = "02 - Aree/MOC - Comunicazione.md"
        course_path = "03 - Risorse/Fonti/Corso - X.md"
        snap.stem_map["MOC - Comunicazione"] = moc_path
        snap.stem_map["Corso - X"] = course_path
        snap.notes.extend(
            [
                NoteRecord(
                    path=moc_path,
                    stem="MOC - Comunicazione",
                    title="MOC - Comunicazione",
                    category="areas",
                    is_noise=False,
                    meta={"stato": "attivo"},
                    wikilinks=["A1", "A2", "A3", "B1", "C1"],
                ),
                NoteRecord(
                    path=course_path,
                    stem="Corso - X",
                    title="Corso - X",
                    category="courses",
                    is_noise=False,
                    meta={"stato": "attivo"},
                    wikilinks=["A2", "B2", "C2"],
                ),
            ]
        )
        payload = build_planet_payload(snap, today="2026-12-12")
        self.assertGreaterEqual(len(payload["creatures"]), 3)
        all_star_ids = {s["id"] for c in payload["creatures"] for s in c["stars"]}
        self.assertIn(moc_path, all_star_ids)
        self.assertIn(course_path, all_star_ids)

        # Structural hubs must not hijack the core star or become "Trasversale"
        for c in payload["creatures"]:
            core = next(s for s in c["stars"] if s["is_core_hub"])
            self.assertNotIn(core["category"], ("areas", "courses"))
            if core["area"] != "Trasversale":
                self.assertNotEqual(c["bertin"]["color"]["domain"], "Trasversale")
        moc_star = next(s for c in payload["creatures"] for s in c["stars"] if s["id"] == moc_path)
        self.assertEqual(moc_star["area"], "Comunicazione")

    def test_tercile_realm_balance_and_guaranteed_carnivores(self) -> None:
        demo = build_demo_snapshot()
        payload = build_planet_payload(demo, today="2026-12-12")
        stats = payload["stats"]
        self.assertGreaterEqual(stats["creature_count"], 6)
        self.assertLessEqual(abs(stats["sky_count"] - stats["land_count"]), 1)
        self.assertLessEqual(abs(stats["land_count"] - stats["ocean_count"]), 1)
        self.assertLessEqual(abs(stats["sky_count"] - stats["ocean_count"]), 1)

        by_realm = {"sky": set(), "land": set(), "ocean": set()}
        for c in payload["creatures"]:
            by_realm[c["realm"]].add(c["species"])

        self.assertIn("trex", by_realm["land"])
        self.assertIn("spinosaurus", by_realm["land"])
        self.assertIn("velociraptor", by_realm["land"])
        self.assertIn("mosasaurus", by_realm["ocean"])
        self.assertIn("pteranodon", by_realm["sky"])
        if stats["sky_count"] >= 2:
            self.assertIn("quetzalcoatlus", by_realm["sky"])

        # Explicit K=11 check on assign_realms_terciles
        scored_11 = [{"id": f"c{i}", "transversality": 1.0 - i * 0.05, "avg_degree": 3.0, "hub_path": f"p{i}"} for i in range(11)]
        realm_map = assign_realms_terciles(scored_11)
        counts = {r: sum(1 for v in realm_map.values() if v == r) for r in ("sky", "land", "ocean")}
        self.assertEqual(counts, {"sky": 4, "land": 4, "ocean": 3})

    def test_bertin_seven_variables_ranges_and_obsidian_urls(self) -> None:
        # Build a multi-area balanced cluster to also check hybrid gold color (#f5c85c)
        snap = _make_snapshot_from_clusters(
            clusters=[
                ("H", ["H1", "H2", "H3", "H4"], "AI", 4, "consolidata"),
            ]
        )
        # Make cluster balanced across 3 areas (max area share <= 50%)
        areas = ["AI", "Design", "Marketing", "Filosofia"]
        for i, n in enumerate(snap.notes):
            n.meta["area"] = f"[[MOC - {areas[i % 4]}]]"

        payload = build_planet_payload(snap, today="2026-12-12")
        self.assertEqual(len(payload["creatures"]), 1)
        c = payload["creatures"][0]
        b = c["bertin"]
        for key in ("position", "size", "shape", "color", "value", "grain", "orientation"):
            self.assertIn(key, b)
        self.assertTrue(b["color"]["is_hybrid_gold"])
        self.assertEqual(b["color"]["hex"].lower(), "#f5c85c")

        # Validate ranges on full demo payload too
        demo_payload = build_planet_payload(build_demo_snapshot(), today="2026-12-12")
        for cr in demo_payload["creatures"]:
            br = cr["bertin"]
            self.assertGreaterEqual(br["value"]["mastery_score"], 0.0)
            self.assertLessEqual(br["value"]["mastery_score"], 1.0)
            self.assertGreaterEqual(br["grain"]["internal_density"], 0.0)
            self.assertLessEqual(br["grain"]["internal_density"], 1.0)
            self.assertGreaterEqual(br["orientation"]["vitality"], 0.0)
            self.assertLessEqual(br["orientation"]["vitality"], 1.0)
            self.assertGreaterEqual(br["orientation"]["flow_angle_deg"], 15.0)
            self.assertLessEqual(br["orientation"]["flow_angle_deg"], 90.0)
            core_hubs = [s for s in cr["stars"] if s["is_core_hub"]]
            self.assertEqual(len(core_hubs), 1)
            for s in cr["stars"]:
                self.assertGreaterEqual(s["radial_r"], 0.0)
                self.assertLessEqual(s["radial_r"], 0.78)
                self.assertTrue(s["obsidian_url"].startswith("obsidian://open?vault="))

        # Multiple clusters in the same domain receive distinct analogous shades
        from server.graph_ecosystem import _color_for_domain
        shades = {_color_for_domain("Comunicazione e Marketing", False, i)[0] for i in range(4)}
        self.assertEqual(len(shades), 4)
        self.assertEqual(_color_for_domain("Comunicazione e Marketing", True, 2)[0], "#f5c85c")

    def test_degenerate_small_and_monolithic_graphs(self) -> None:
        empty_snap = VaultSnapshot("/tmp/empty", "ok", [], {}, "empty")
        empty_payload = build_planet_payload(empty_snap, today="2026-12-12")
        self.assertEqual(empty_payload["creatures"], [])
        self.assertEqual(empty_payload["stats"]["creature_count"], 0)

        # K=2 small graph -> land & sky without ZeroDivisionError
        small_snap = _make_snapshot_from_clusters(
            clusters=[
                ("X", ["X1", "X2", "X3"], "AI", 3, "in-corso"),
                ("Y", ["Y1", "Y2", "Y3"], "Design", 4, "consolidata"),
            ]
        )
        small_payload = build_planet_payload(small_snap, today="2026-12-12")
        self.assertEqual(len(small_payload["creatures"]), 2)
        realms = {c["realm"] for c in small_payload["creatures"]}
        self.assertEqual(realms, {"land", "sky"})

        # Monolithic dense 24-node clique -> split cleanly without NaN/Inf
        mono_nodes = [f"M{i:02d}" for i in range(24)]
        mono_snap = _make_snapshot_from_clusters(
            clusters=[("Mono", mono_nodes, "AI", 3, "in-corso")]
        )
        mono_payload = build_planet_payload(mono_snap, today="2026-12-12")
        self.assertGreaterEqual(len(mono_payload["creatures"]), 2)
        for c in mono_payload["creatures"]:
            for section in c["bertin"].values():
                for v in section.values():
                    if isinstance(v, float):
                        self.assertTrue(math.isfinite(v))

    def test_assign_species_for_realm_avoids_duplicates_while_unused_models_exist(self) -> None:
        from server.graph_ecosystem import assign_species_for_realm

        land_clusters = [
            {
                "id": f"L{i}",
                "hub_dominance": 0.9 - i * 0.05,
                "concept_count": 10 - i,
                "ocean_links": i % 3,
                "transversality": 0.5,
                "vitality": 0.8 - i * 0.04,
                "internal_density": 0.75,
                "diameter": 4,
            }
            for i in range(8)
        ]
        land_species = list(assign_species_for_realm("land", land_clusters).values())
        self.assertEqual(len(set(land_species)), 8)

        ocean_clusters = [
            {
                "id": f"O{i}",
                "hub_dominance": 0.8 - i * 0.1,
                "concept_count": 9 - i,
                "diameter": 3,
            }
            for i in range(4)
        ]
        ocean_species = list(assign_species_for_realm("ocean", ocean_clusters).values())
        self.assertEqual(len(set(ocean_species)), 4)

        sky_clusters = [
            {
                "id": f"S{i}",
                "vitality": 0.9 - i * 0.1,
                "internal_density": 0.7,
                "concept_count": 8 - i,
                "transversality": 0.6,
            }
            for i in range(3)
        ]
        sky_species = list(assign_species_for_realm("sky", sky_clusters).values())
        self.assertEqual(len(set(sky_species)), 3)

    def test_combined_broth_collects_inbox_seeds_and_leaves_without_starving_dinosaurs(self) -> None:
        snap = _make_snapshot_from_clusters(
            clusters=[
                ("A", ["A1", "A2", "A3", "A4"], "AI", 4, "consolidata"),
                ("B", ["B1", "B2", "B3", "B4"], "Design", 3, "in-corso"),
                ("C", ["C1", "C2", "C3", "C4"], "Marketing", 2, "consolidata"),
                ("D", ["D1", "D2", "D3", "D4"], "AI", 3, "consolidata"),
                ("E", ["E1", "E2", "E3", "E4"], "Design", 2, "in-corso"),
                ("F", ["F1", "F2", "F3", "F4"], "Marketing", 3, "consolidata"),
            ],
        )
        # Attach an inbox note, a seed note, a degree-1 leaf, and draft notes to Cluster A
        inbox_path = "00 - Inbox/Germina1.md"
        seed_path = "03 - Risorse/Note Atomiche/Seme1.md"
        leaf_path = "03 - Risorse/Note Atomiche/Foglia1.md"
        draft_path = "03 - Risorse/Note Atomiche/Bozza1.md"
        distill_path = "03 - Risorse/Note Atomiche/Distill1.md"
        snap.stem_map["Germina1"] = inbox_path
        snap.stem_map["Seme1"] = seed_path
        snap.stem_map["Foglia1"] = leaf_path
        snap.stem_map["Bozza1"] = draft_path
        snap.stem_map["Distill1"] = distill_path
        snap.notes.extend(
            [
                NoteRecord(
                    path=inbox_path,
                    stem="Germina1",
                    title="Germina1",
                    category="inbox",
                    is_noise=False,
                    meta={"stato": "in-corso", "area": "[[MOC - AI]]"},
                    wikilinks=["A1", "A2"],
                ),
                NoteRecord(
                    path=seed_path,
                    stem="Seme1",
                    title="Seme1",
                    category="atomic",
                    is_noise=False,
                    meta={"stato": "seme", "area": "[[MOC - AI]]"},
                    wikilinks=["A2", "A3"],
                ),
                NoteRecord(
                    path=leaf_path,
                    stem="Foglia1",
                    title="Foglia1",
                    category="atomic",
                    is_noise=False,
                    meta={"stato": "consolidata", "area": "[[MOC - AI]]"},
                    wikilinks=["A1"],
                ),
                NoteRecord(
                    path=draft_path,
                    stem="Bozza1",
                    title="Bozza1",
                    category="atomic",
                    is_noise=False,
                    meta={"stato": "bozza", "area": "[[MOC - AI]]"},
                    wikilinks=["A1", "A3"],
                ),
                NoteRecord(
                    path=distill_path,
                    stem="Distill1",
                    title="Distill1",
                    category="atomic",
                    is_noise=False,
                    meta={"stato": "da-distillare", "area": "[[MOC - AI]]"},
                    wikilinks=["A2", "A4"],
                ),
            ]
        )
        payload = build_planet_payload(snap, today="2026-12-12")
        plankton_ids = {pl["id"] for pl in payload["plankton"]}
        self.assertIn(inbox_path, plankton_ids)
        self.assertIn(seed_path, plankton_ids)
        self.assertIn(leaf_path, plankton_ids)
        self.assertIn(draft_path, plankton_ids)
        self.assertIn(distill_path, plankton_ids)
        for c in payload["creatures"]:
            self.assertGreaterEqual(len(c["stars"]), 3)


if __name__ == "__main__":
    unittest.main()
