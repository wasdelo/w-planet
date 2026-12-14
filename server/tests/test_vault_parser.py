import tempfile
import unittest
import unicodedata
from pathlib import Path
from unittest import mock

from server.vault_parser import (
    build_demo_snapshot,
    categorize_rel_path,
    extract_note_wikilinks,
    parse_frontmatter,
    scan_vault,
)


class VaultParserTests(unittest.TestCase):
    def test_categorize_and_exclude_templates_and_hidden(self) -> None:
        self.assertEqual(categorize_rel_path("03 - Risorse/Fonti/Corso - Marketing.md"), "courses")
        self.assertEqual(categorize_rel_path("03 - Risorse/Fonti/Appunti a mano - G01.md"), "handwritten")
        self.assertEqual(categorize_rel_path("03 - Risorse/Fonti/Lezione G01 - Intro.md"), "lessons")
        self.assertEqual(categorize_rel_path("03 - Risorse/Fonti/Libro.md"), "sources")
        self.assertEqual(categorize_rel_path("03 - Risorse/Note Atomiche/Idea.md"), "atomic")
        self.assertEqual(categorize_rel_path("01 - Progetti/Project Work.md"), "projects")
        self.assertEqual(categorize_rel_path("01 - Progetti/Indice Progetti.md"), "system")
        self.assertEqual(categorize_rel_path("03 - Risorse/Mail IED/Avviso.md"), "mail")
        self.assertEqual(categorize_rel_path("99 - Sistema/Log Conoscenza.md"), "system")

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for rel, text in [
                ("03 - Risorse/Fonti/Corso - AI.md", "# Corso AI\n[[Idea]]"),
                ("03 - Risorse/Note Atomiche/Idea.md", "# Idea\nTesto"),
                ("03 - Risorse/Mail IED/Avviso.md", "# Avviso\nMail"),
                ("99 - Sistema/Log.md", "# Log\nSys"),
                ("99 - Sistema/Template/Template - Nota.md", "# {{title}}"),
                (".obsidian/workspace.md", "# hidden"),
            ]:
                p = root / rel
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_text(text, encoding="utf-8")

            snap = scan_vault(root)
            self.assertEqual(snap.vault_status, "ok")
            paths = {n.path for n in snap.notes}
            self.assertIn("03 - Risorse/Fonti/Corso - AI.md", paths)
            self.assertIn("03 - Risorse/Note Atomiche/Idea.md", paths)
            self.assertNotIn("99 - Sistema/Template/Template - Nota.md", paths)
            self.assertNotIn(".obsidian/workspace.md", paths)

            by_path = {n.path: n for n in snap.notes}
            self.assertTrue(by_path["03 - Risorse/Mail IED/Avviso.md"].is_noise)
            self.assertTrue(by_path["99 - Sistema/Log.md"].is_noise)
            self.assertFalse(by_path["03 - Risorse/Note Atomiche/Idea.md"].is_noise)

    def test_nfc_accents_embeds_aliases_and_malformed_yaml(self) -> None:
        raw_bad = "---\ntipo: atomica\ntags: [unclosed\n---\nCorpo [[Città e Verità#Sezione|Alias]] ![[schema.png]] ![[deck.pdf]] [[Nota Fantasma]]"
        meta, body = parse_frontmatter(raw_bad)
        self.assertIsInstance(meta, dict)
        self.assertIn("Corpo", body)

        links = extract_note_wikilinks(raw_bad)
        self.assertEqual(links, ["Città e Verità", "Nota Fantasma"])

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            nfd_name = unicodedata.normalize("NFD", "Città e Verità.md")
            target_file = root / "03 - Risorse/Note Atomiche" / nfd_name
            target_file.parent.mkdir(parents=True, exist_ok=True)
            target_file.write_text("# Città e Verità\nContenuto valido", encoding="utf-8")

            src_file = root / "03 - Risorse/Note Atomiche/Sorgente.md"
            src_file.write_text(raw_bad, encoding="utf-8")

            snap = scan_vault(root)
            self.assertEqual(snap.vault_status, "ok")
            nfc_stem = unicodedata.normalize("NFC", "Città e Verità")
            self.assertIn(nfc_stem, snap.stem_map)
            src_rec = next(n for n in snap.notes if n.stem == "Sorgente")
            resolved = [snap.stem_map[w] for w in src_rec.wikilinks if w in snap.stem_map]
            self.assertEqual(resolved, [f"03 - Risorse/Note Atomiche/{nfc_stem}.md"])

    def test_scan_vault_permission_and_missing_safety(self) -> None:
        missing = Path("/tmp/non_existent_primordial_vault_987654321")
        snap_missing = scan_vault(missing)
        self.assertEqual(snap_missing.vault_status, "not_found")
        self.assertEqual(snap_missing.notes, [])

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            with mock.patch.object(Path, "iterdir", side_effect=PermissionError("TCC denied")):
                snap_perm = scan_vault(root)
            self.assertEqual(snap_perm.vault_status, "permission_denied")
            self.assertEqual(snap_perm.notes, [])

    def test_demo_snapshot_has_rich_structure(self) -> None:
        demo = build_demo_snapshot()
        self.assertEqual(demo.vault_status, "demo")
        self.assertGreaterEqual(len(demo.notes), 24)
        self.assertTrue(demo.fingerprint)

    def test_dotted_folder_wikilinks_and_explicit_md_suffix(self) -> None:
        links = extract_note_wikilinks(
            "Vedi [[03 - Risorse/Cap. 1 - Introduzione]], [[Worldbuilding situato.md]], [[v1.2/Nota.v2.md|Alias]] e ![[img.v1.png]]"
        )
        self.assertEqual(
            links,
            ["Cap. 1 - Introduzione", "Worldbuilding situato", "Nota.v2"],
        )


if __name__ == "__main__":
    unittest.main()
