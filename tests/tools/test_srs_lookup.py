import importlib.util
import io
from contextlib import redirect_stdout
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

SCRIPT_PATH = Path(__file__).parents[2] / "scripts" / "srs-lookup.py"
SPEC = importlib.util.spec_from_file_location("srs_lookup", SCRIPT_PATH)
srs_lookup = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(srs_lookup)


class SrsLookupTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="srs-lookup-")
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        (self.root / "docs" / "archive").mkdir(parents=True)

        (self.root / "docs" / "SRS.md").write_text(
            "# SRS\n\n"
            "## 1. Scope\n\n"
            "| ID | Requirement |\n"
            "|---|---|\n"
            "| OU-UI-035 | Show exact quota state. |\n"
            "| OU-UI-0350 | Unrelated longer ID. |\n\n"
            "### 1.1 Notes\n\n"
            "See OU-UI-035 for details.\n",
            encoding="utf-8",
        )
        (self.root / "docs" / "srs-clarifications.md").write_text(
            "# Clarifications\n\n"
            "## SC-061. Prototype target\n\n"
            "Line one of SC-061.\n"
            "Line two of SC-061.\n\n"
            "## SC-062. Ten accounts\n\n"
            "Ten accounts max.\n",
            encoding="utf-8",
        )
        (self.root / "docs" / "archive" / "srs-clarifications-settled.md").write_text(
            "# Archived SC\n\n"
            "## SC-012: unknown freshness\n\n"
            "Archived decision body.\n",
            encoding="utf-8",
        )
        (self.root / "docs" / "acceptance-traceability.md").write_text(
            "# AT\n\n"
            "| Req | Evidence | Status |\n"
            "|---|---|---|\n"
            "| AT-042 | Passed synthetic check. | Pass |\n",
            encoding="utf-8",
        )
        (self.root / "docs" / "archive" / "acceptance-traceability-settled.md").write_text(
            "# AT Archive\n\n"
            "| Req | Evidence | Status |\n"
            "|---|---|---|\n"
            "| AT-001 | Older archived check. | Pass |\n",
            encoding="utf-8",
        )

    def run_cli(self, *args):
        buf = io.StringIO()
        with redirect_stdout(buf):
            code = srs_lookup.main(["--root", str(self.root), *args])
        return code, buf.getvalue()

    def test_list_sections(self):
        code, out = self.run_cli("--list-sections")
        self.assertEqual(code, 0)
        self.assertIn("docs/SRS.md:1: # SRS", out)
        self.assertIn("docs/SRS.md:3: ## 1. Scope", out)
        self.assertIn("docs/SRS.md:10: ### 1.1 Notes", out)

    def test_id_lookup_exact_boundary_and_table_header(self):
        code, out = self.run_cli("OU-UI-035")
        self.assertEqual(code, 0)
        self.assertIn("=== OU-UI-035 ===", out)
        self.assertIn("| ID | Requirement |", out)
        self.assertIn("OU-UI-035", out)
        self.assertNotIn("OU-UI-0350", out)

    def test_id_lookup_spans_active_and_archive(self):
        code, out = self.run_cli("SC-061", "SC-012", "AT-042", "AT-001")
        self.assertEqual(code, 0)
        self.assertIn("docs/srs-clarifications.md:3", out)
        self.assertIn("Line two of SC-061.", out)
        self.assertNotIn("Ten accounts max.", out)
        self.assertIn("docs/archive/srs-clarifications-settled.md:3", out)
        self.assertIn("Archived decision body.", out)
        self.assertIn("docs/acceptance-traceability.md:5", out)
        self.assertIn("docs/archive/acceptance-traceability-settled.md:5", out)

    def test_search_regex_bounded(self):
        code, out = self.run_cli("--search", "archived (decision|check)")
        self.assertEqual(code, 0)
        self.assertIn("docs/archive/srs-clarifications-settled.md:5", out)
        self.assertIn("docs/archive/acceptance-traceability-settled.md:5", out)

    def test_missing_id_reports_no_matches(self):
        code, out = self.run_cli("OU-DOES-NOT-EXIST")
        self.assertEqual(code, 0)
        self.assertIn("(no matches)", out)

    def test_invalid_regex_returns_error(self):
        err = io.StringIO()
        with patch("sys.stderr", err):
            code = srs_lookup.main(["--root", str(self.root), "--search", "["])
        self.assertEqual(code, 2)


if __name__ == "__main__":
    unittest.main()
