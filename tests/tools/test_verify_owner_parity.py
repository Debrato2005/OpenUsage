"""Synthetic unit tests for AT-114 owner-PC differential log-parity script (V5, V6, V9)."""

from __future__ import annotations

import json
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "tests/tools/verify_owner_parity.py"
BY_AGENT_FIXTURE = ROOT / "crates/openusage-locallogs/tests/fixtures/ccusage-20.0.48-daily-by-agent.json"
CODEX_FIXTURE = ROOT / "crates/openusage-locallogs/tests/fixtures/codex-snapshot-candidate.json"
REMAINING_EXPECTED = ROOT / "crates/openusage-locallogs/tests/fixtures/remaining-tools/expected.json"

# Match schema_v10.sql (UNIQUE per log_source_id, local_date, model) and
# schema_v13.sql (nullable token columns in local_usage_record_models + day columns on records).
SCHEMA_SQL = """
CREATE TABLE log_sources (
  id TEXT PRIMARY KEY,
  tool TEXT NOT NULL,
  time_zone TEXT
);
CREATE TABLE local_usage_days (
  id TEXT PRIMARY KEY,
  log_source_id TEXT NOT NULL,
  tool TEXT NOT NULL,
  model TEXT NOT NULL,
  local_date TEXT NOT NULL,
  input_tokens TEXT NOT NULL,
  output_tokens TEXT NOT NULL,
  cache_write_tokens TEXT NOT NULL,
  cache_read_tokens TEXT NOT NULL,
  total_tokens TEXT NOT NULL,
  estimated_value_usd_micros TEXT,
  UNIQUE(log_source_id, local_date, model)
);
CREATE TABLE local_usage_scopes (
  tool TEXT PRIMARY KEY,
  time_zone TEXT
);
CREATE TABLE local_usage_records (
  id TEXT PRIMARY KEY,
  tool TEXT NOT NULL,
  kind TEXT NOT NULL,
  period_key TEXT NOT NULL,
  total_tokens TEXT NOT NULL,
  input_tokens TEXT,
  output_tokens TEXT,
  cache_write_tokens TEXT,
  cache_read_tokens TEXT,
  reasoning_tokens TEXT,
  estimated_value_micros TEXT
);
CREATE TABLE local_usage_record_models (
  record_id TEXT NOT NULL,
  model TEXT NOT NULL,
  total_tokens TEXT,
  input_tokens TEXT,
  output_tokens TEXT,
  cache_write_tokens TEXT,
  cache_read_tokens TEXT,
  reasoning_tokens TEXT,
  estimated_value_micros TEXT,
  PRIMARY KEY(record_id, model)
);
"""


def _opt_str(value: int | None) -> str | None:
    return None if value is None else str(value)


def make_db(path: Path, legacy_rows=(), grouped_days=(), grouped_models=(), zones=()):
    conn = sqlite3.connect(path)
    try:
        conn.executescript(SCHEMA_SQL)
        for index, (tool, zone) in enumerate(zones):
            conn.execute("INSERT INTO log_sources VALUES (?, ?, ?)", (f"src-{index}", tool, zone))
            conn.execute("INSERT OR REPLACE INTO local_usage_scopes VALUES (?, ?)", (tool, zone))
        for index, row in enumerate(legacy_rows):
            if len(row) == 9:
                source_id, *fields = ("src-0", *row)
            else:
                source_id, *fields = row
            conn.execute(
                "INSERT INTO local_usage_days VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (f"day-{index}", source_id, *fields),
            )
        record_ids: dict[tuple[str, str], str] = {}
        for index, row in enumerate(grouped_days):
            tool, local_date, total, inp, out, cw, cr, reasoning, micros = row
            record_id = f"rec-{index}"
            record_ids[(tool, local_date)] = record_id
            conn.execute(
                "INSERT INTO local_usage_records VALUES (?, ?, 'day', ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    record_id, tool, local_date, str(total),
                    _opt_str(inp), _opt_str(out), _opt_str(cw), _opt_str(cr),
                    _opt_str(reasoning), _opt_str(micros),
                ),
            )
        for row in grouped_models:
            tool, local_date, model, total, inp, out, cw, cr, reasoning, micros = row
            record_id = record_ids[(tool, local_date)]
            conn.execute(
                "INSERT INTO local_usage_record_models VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    record_id, model, _opt_str(total),
                    _opt_str(inp), _opt_str(out), _opt_str(cw), _opt_str(cr),
                    _opt_str(reasoning), _opt_str(micros),
                ),
            )
        conn.commit()
    finally:
        conn.close()


class OwnerParityTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="openusage-parity-test-")
        self.addCleanup(self.tmp.cleanup)
        self.dir = Path(self.tmp.name)

    def run_cli(self, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, str(SCRIPT), *args],
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )

    def test_matching_by_agent_fixture_returns_zero_diffs_and_exact_cost_micros(self):
        db = self.dir / "usage.db"
        make_db(
            db,
            zones=[("claude", "UTC"), ("codex", "UTC")],
            legacy_rows=[
                ("claude", "claude-sonnet-4-5-20250929", "2026-11-04", "3000", "1300", "200", "8000", "12500", "31650"),
                ("claude", "claude-opus-4-1-20250805", "2026-11-05", "1500", "700", "100", "0", "2300", "76875"),
                ("claude", "totally-unknown-model-x", "2026-11-05", "100", "50", "0", "0", "150", None),
                ("codex", "gpt-5-codex", "2026-11-05", "3000", "600", "0", "1000", "4600", "9875"),
            ],
        )
        res = self.run_cli("--db", str(db), "--ccusage-json", str(BY_AGENT_FIXTURE), "--timezone", "UTC")
        self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
        report = json.loads(res.stdout)
        self.assertEqual(report["rowsCompared"], 4)
        self.assertEqual(report["daysCompared"], 3)
        self.assertEqual(report["diffCount"], 0)
        self.assertEqual(report["diffs"], [])
        self.assertEqual(report["dayDiffs"], [])

    def test_multi_folder_same_tool_aggregates_without_duplicate_error(self):
        db = self.dir / "multi-folder.db"
        make_db(
            db,
            zones=[("claude", "UTC"), ("claude", "UTC"), ("codex", "UTC")],
            legacy_rows=[
                ("src-0", "claude", "claude-sonnet-4-5-20250929", "2026-11-04", "2000", "800", "150", "5000", "7950", "20000"),
                ("src-1", "claude", "claude-sonnet-4-5-20250929", "2026-11-04", "1000", "500", "50", "3000", "4550", "11650"),
                ("src-0", "claude", "claude-opus-4-1-20250805", "2026-11-05", "1500", "700", "100", "0", "2300", "76875"),
                ("src-0", "claude", "totally-unknown-model-x", "2026-11-05", "100", "50", "0", "0", "150", None),
                ("src-2", "codex", "gpt-5-codex", "2026-11-05", "3000", "600", "0", "1000", "4600", "9875"),
            ],
        )
        res = self.run_cli("--db", str(db), "--ccusage-json", str(BY_AGENT_FIXTURE), "--timezone", "UTC")
        self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
        self.assertEqual(json.loads(res.stdout)["diffCount"], 0)

    def test_missing_pricing_recorded_as_zero_fails_with_model_and_day_cost_diff(self):
        db = self.dir / "usage.db"
        make_db(
            db,
            zones=[("claude", "UTC"), ("codex", "UTC")],
            legacy_rows=[
                ("claude", "claude-sonnet-4-5-20250929", "2026-11-04", "3000", "1300", "200", "8000", "12500", "31650"),
                ("claude", "claude-opus-4-1-20250805", "2026-11-05", "1500", "700", "100", "0", "2300", "76875"),
                ("claude", "totally-unknown-model-x", "2026-11-05", "100", "50", "0", "0", "150", "0"),
                ("codex", "gpt-5-codex", "2026-11-05", "3000", "600", "0", "1000", "4600", "9875"),
            ],
        )
        res = self.run_cli("--db", str(db), "--ccusage-json", str(BY_AGENT_FIXTURE), "--timezone", "UTC")
        self.assertEqual(res.returncode, 1)
        report = json.loads(res.stdout)
        self.assertEqual(report["diffs"][0]["model"], "totally-unknown-model-x")
        self.assertEqual(report["diffs"][0]["field"], "estimated_value_usd_micros")
        self.assertEqual((report["diffs"][0]["openusage"], report["diffs"][0]["ccusage"]), (0, None))
        self.assertTrue(report["diffs"][0]["oneSidedNone"])
        self.assertEqual(report["dayDiffs"][0]["date"], "2026-11-05")
        self.assertEqual(report["dayDiffs"][0]["field"], "estimated_value_usd_micros")
        self.assertEqual((report["dayDiffs"][0]["openusage"], report["dayDiffs"][0]["ccusage"]), (76875, None))

    def test_real_codex_models_map_reasoning_and_mixed_attribution(self):
        codex_cases = json.loads(CODEX_FIXTURE.read_text(encoding="utf-8"))["cases"]
        lineage_path = self.dir / "codex-lineage.json"
        lineage_path.write_text(json.dumps(codex_cases["lineage"]["snapshot"]["daily"]), encoding="utf-8")

        matching_db = self.dir / "codex-ok.db"
        make_db(
            matching_db,
            zones=[("codex", "UTC")],
            grouped_days=[("codex", "2026-11-11", 12650, 8250, 1650, 0, 2750, 550, 27156)],
            grouped_models=[("codex", "2026-11-11", "gpt-5", 12650, 8250, 1650, 0, 2750, 550, None)],
        )
        ok = self.run_cli("--db", str(matching_db), "--ccusage-json", f"codex={lineage_path}", "--timezone", "UTC")
        self.assertEqual(ok.returncode, 0, ok.stdout + ok.stderr)
        self.assertEqual(json.loads(ok.stdout)["diffCount"], 0)

        # Dropping reasoning_tokens to NULL (one-sided None) must fail, never silently skip.
        dropped_reasoning_db = self.dir / "codex-no-reasoning.db"
        make_db(
            dropped_reasoning_db,
            zones=[("codex", "UTC")],
            grouped_days=[("codex", "2026-11-11", 12650, 8250, 1650, 0, 2750, None, 27156)],
            grouped_models=[("codex", "2026-11-11", "gpt-5", 12650, 8250, 1650, 0, 2750, None, None)],
        )
        bad = self.run_cli("--db", str(dropped_reasoning_db), "--ccusage-json", f"codex={lineage_path}", "--timezone", "UTC")
        self.assertEqual(bad.returncode, 1)
        bad_report = json.loads(bad.stdout)
        model_reasoning = [d for d in bad_report["diffs"] if d["field"] == "reasoning_tokens"]
        day_reasoning = [d for d in bad_report["dayDiffs"] if d["field"] == "reasoning_tokens"]
        self.assertEqual((model_reasoning[0]["openusage"], model_reasoning[0]["ccusage"]), (None, 550))
        self.assertTrue(model_reasoning[0]["oneSidedNone"])
        self.assertEqual((day_reasoning[0]["openusage"], day_reasoning[0]["ccusage"]), (None, 550))
        self.assertTrue(day_reasoning[0]["oneSidedNone"])

        # Mixed attribution keeps unattributed tokens in day totals (40 vs model 23) with NULL costUSD.
        mixed_path = self.dir / "codex-mixed.json"
        mixed_path.write_text(json.dumps(codex_cases["mixed_attribution"]["snapshot"]["daily"]), encoding="utf-8")
        mixed_db = self.dir / "codex-mixed.db"
        make_db(
            mixed_db,
            zones=[("codex", "UTC")],
            grouped_days=[("codex", "2026-11-11", 40, 40, 0, 0, 0, 0, None)],
            grouped_models=[("codex", "2026-11-11", "gpt-5", 23, 23, 0, 0, 0, 0, None)],
        )
        mixed_ok = self.run_cli("--db", str(mixed_db), "--ccusage-json", f"codex={mixed_path}", "--timezone", "UTC")
        self.assertEqual(mixed_ok.returncode, 0, mixed_ok.stdout + mixed_ok.stderr)

        # Dropping the 17 unattributed tokens from the day total must fail in dayDiffs.
        mixed_bad_db = self.dir / "codex-mixed-bad.db"
        make_db(
            mixed_bad_db,
            zones=[("codex", "UTC")],
            grouped_days=[("codex", "2026-11-11", 23, 23, 0, 0, 0, 0, None)],
            grouped_models=[("codex", "2026-11-11", "gpt-5", 23, 23, 0, 0, 0, 0, None)],
        )
        mixed_bad = self.run_cli("--db", str(mixed_bad_db), "--ccusage-json", f"codex={mixed_path}", "--timezone", "UTC")
        self.assertEqual(mixed_bad.returncode, 1)
        mixed_day_fields = {d["field"] for d in json.loads(mixed_bad.stdout)["dayDiffs"]}
        self.assertIn("total_tokens", mixed_day_fields)
        self.assertIn("input_tokens", mixed_day_fields)

    def test_real_gemini_and_antigravity_outputs_expose_thinking_gap_and_catch_double_count(self):
        expected = json.loads(REMAINING_EXPECTED.read_text(encoding="utf-8"))
        for tool, day_date, inp, out, cw, cr, gap, total, micros in (
            ("gemini", "2026-11-04", 90, 20, 0, 10, 5, 125, 364),
            ("antigravity", "2026-05-28", 100, 20, 5, 10, 5, 140, 384),
        ):
            cc_path = self.dir / f"{tool}.json"
            cc_path.write_text(json.dumps(expected[tool]["daily"]), encoding="utf-8")

            # OpenUsage agent_report.rs folds the logged thinking gap into day output_tokens + reasoning_tokens
            # and leaves model total_tokens NULL when subtotal != day total. Because ccusage daily JSON omits
            # thinkingTokens, the checker must report the one-sided reasoning_tokens and output_tokens gap explicitly.
            db = self.dir / f"{tool}-ou.db"
            make_db(
                db,
                zones=[(tool, "UTC")],
                grouped_days=[(tool, day_date, total, inp, out + gap, cw, cr, gap, micros)],
                grouped_models=[(tool, day_date, "gemini-2.5-pro", None, inp, out, cw, cr, None, micros)],
            )
            res = self.run_cli("--db", str(db), "--ccusage-json", f"{tool}={cc_path}", "--timezone", "UTC")
            self.assertEqual(res.returncode, 1, tool)
            report = json.loads(res.stdout)
            self.assertEqual(report["diffs"], [], f"{tool}: model rows should match with NULL total_tokens")
            day_diff_map = {d["field"]: d for d in report["dayDiffs"]}
            self.assertEqual(set(day_diff_map), {"output_tokens", "reasoning_tokens"}, tool)
            self.assertEqual((day_diff_map["output_tokens"]["openusage"], day_diff_map["output_tokens"]["ccusage"]), (out + gap, out))
            self.assertEqual((day_diff_map["reasoning_tokens"]["openusage"], day_diff_map["reasoning_tokens"]["ccusage"]), (gap, None))
            self.assertTrue(day_diff_map["reasoning_tokens"]["oneSidedNone"])

            # Double-counting thinking in total_tokens must also be flagged.
            doubled_db = self.dir / f"{tool}-doubled.db"
            make_db(
                doubled_db,
                zones=[(tool, "UTC")],
                grouped_days=[(tool, day_date, total + gap, inp, out + gap, cw, cr, gap, micros)],
                grouped_models=[(tool, day_date, "gemini-2.5-pro", None, inp, out, cw, cr, None, micros)],
            )
            doubled = self.run_cli("--db", str(doubled_db), "--ccusage-json", f"{tool}={cc_path}", "--timezone", "UTC")
            self.assertEqual(doubled.returncode, 1, tool)
            doubled_fields = {d["field"] for d in json.loads(doubled.stdout)["dayDiffs"]}
            self.assertIn("total_tokens", doubled_fields)
            self.assertIn("openusage_total_invariant", doubled_fields)

    def test_pi_prefix_normalization_and_nullable_model_counts(self):
        expected = json.loads(REMAINING_EXPECTED.read_text(encoding="utf-8"))
        pi_path = self.dir / "pi.json"
        pi_path.write_text(json.dumps(expected["pi"]["daily"]), encoding="utf-8")

        # OpenUsage strips `[pi] ` from modelName and stores NULL token/cost details when unmeasured.
        db = self.dir / "pi-nulls.db"
        make_db(
            db,
            zones=[("pi", "UTC")],
            grouped_days=[("pi", "2026-11-08", 162, None, None, None, None, None, None)],
            grouped_models=[("pi", "2026-11-08", "claude-sonnet-4-20250514", 162, None, None, None, None, None, None)],
        )
        res = self.run_cli("--db", str(db), "--ccusage-json", f"pi={pi_path}", "--timezone", "UTC")
        self.assertEqual(res.returncode, 1, res.stdout + res.stderr)
        report = json.loads(res.stdout)
        # Stripped model name matches (zero missingInOpenUsage / missingInCcusage).
        self.assertEqual(report["missingInOpenUsage"], [])
        self.assertEqual(report["missingInCcusage"], [])
        # NULL counts are loaded cleanly and reported as one-sided None differences, never crashing or skipping.
        diff_fields = {d["field"] for d in report["diffs"]}
        self.assertIn("input_tokens", diff_fields)
        self.assertIn("estimated_value_usd_micros", diff_fields)
        self.assertTrue(all(d.get("oneSidedNone") for d in report["diffs"]))

    def test_zone_mismatch_missing_row_and_zero_message_leakage(self):
        sentinel = "SECRET_PROMPT_SENTINEL_NEVER_LOG"
        codex_cases = json.loads(CODEX_FIXTURE.read_text(encoding="utf-8"))["cases"]
        payload = json.loads(json.dumps(codex_cases["known"]["snapshot"]["daily"]))
        payload["daily"][0]["models"]["gpt-5"]["message"] = sentinel
        cc_path = self.dir / "codex.json"
        cc_path.write_text(json.dumps(payload), encoding="utf-8")

        db_json = self.dir / "db.json"
        db_json.write_text(json.dumps({
            "timeZones": {"codex": ["Asia/Kolkata"]},
            "rows": [{
                "tool": "codex",
                "local_date": "2026-11-11",
                "model": "extra-model",
                "input_tokens": 1,
                "output_tokens": 2,
                "cache_write_tokens": 0,
                "cache_read_tokens": 0,
                "total_tokens": 3,
                "estimated_value_usd_micros": 10,
                "prompt": sentinel,
            }],
        }), encoding="utf-8")
        res = self.run_cli("--db-json", str(db_json), "--ccusage-json", f"codex={cc_path}", "--timezone", "UTC")
        self.assertEqual(res.returncode, 1)
        self.assertNotIn(sentinel, res.stdout)
        self.assertNotIn(sentinel, res.stderr)
        report = json.loads(res.stdout)
        self.assertEqual(len(report["zoneMismatches"]), 1)
        self.assertEqual(len(report["missingInOpenUsage"]), 1)
        self.assertEqual(len(report["missingInCcusage"]), 1)

    def test_ccusage_bin_subprocess_mode_matches_real_codex_models_shape(self):
        codex_cases = json.loads(CODEX_FIXTURE.read_text(encoding="utf-8"))["cases"]
        sample = json.dumps(codex_cases["two_days"]["snapshot"]["daily"])
        fake_bin = self.dir / "fake-ccusage"
        fake_bin.write_text(
            "#!/bin/sh\n"
            '[ "$1" = "codex" ] && [ "$2" = "daily" ] || exit 9\n'
            f"cat <<'EOF'\n{sample}\nEOF\n",
            encoding="utf-8",
        )
        fake_bin.chmod(0o755)
        db = self.dir / "usage.db"
        make_db(
            db,
            zones=[("codex", "UTC")],
            grouped_days=[
                ("codex", "2026-11-11", 17, 17, 0, 0, 0, 0, 21),
                ("codex", "2026-11-12", 23, 23, 0, 0, 0, 0, 29),
            ],
            grouped_models=[
                ("codex", "2026-11-11", "gpt-5", 17, 17, 0, 0, 0, 0, None),
                ("codex", "2026-11-12", "gpt-5", 23, 23, 0, 0, 0, 0, None),
            ],
        )
        res = self.run_cli("--db", str(db), "--ccusage-bin", str(fake_bin), "--tool", "codex", "--timezone", "UTC")
        self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
        report = json.loads(res.stdout)
        self.assertEqual(report["daysCompared"], 2)
        self.assertEqual(report["diffCount"], 0)


if __name__ == "__main__":
    unittest.main()
