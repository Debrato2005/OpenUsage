"""Synthetic unit tests for AT-114 owner-PC differential log-parity script (V5, V6, V9)."""

from __future__ import annotations

import importlib.util
import json
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "tests/tools/verify_owner_parity.py"
FIXTURE = ROOT / "crates/openusage-locallogs/tests/fixtures/ccusage-20.0.48-daily-by-agent.json"

spec = importlib.util.spec_from_file_location("verify_owner_parity", SCRIPT)
parity = importlib.util.module_from_spec(spec)
spec.loader.exec_module(parity)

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
  estimated_value_usd_micros TEXT
);
CREATE TABLE local_usage_scopes (
  tool TEXT PRIMARY KEY,
  time_zone TEXT
);
CREATE TABLE local_usage_records (
  id TEXT PRIMARY KEY,
  tool TEXT NOT NULL,
  kind TEXT NOT NULL,
  period_key TEXT NOT NULL
);
CREATE TABLE local_usage_record_models (
  record_id TEXT NOT NULL,
  model TEXT NOT NULL,
  input_tokens TEXT NOT NULL,
  output_tokens TEXT NOT NULL,
  cache_write_tokens TEXT NOT NULL,
  cache_read_tokens TEXT NOT NULL,
  reasoning_tokens TEXT,
  total_tokens TEXT NOT NULL,
  estimated_value_micros TEXT
);
"""


def make_db(path: Path, legacy_rows=(), grouped_rows=(), zones=()):
    conn = sqlite3.connect(path)
    try:
        conn.executescript(SCHEMA_SQL)
        for index, (tool, zone) in enumerate(zones):
            conn.execute("INSERT INTO log_sources VALUES (?, ?, ?)", (f"src-{index}", tool, zone))
            conn.execute("INSERT OR REPLACE INTO local_usage_scopes VALUES (?, ?)", (tool, zone))
        for index, row in enumerate(legacy_rows):
            conn.execute(
                "INSERT INTO local_usage_days VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (f"day-{index}", "src-0", *row),
            )
        for index, row in enumerate(grouped_rows):
            tool, local_date, model, inp, out, cw, cr, reasoning, total, micros = row
            record_id = f"rec-{index}"
            conn.execute("INSERT INTO local_usage_records VALUES (?, ?, 'day', ?)", (record_id, tool, local_date))
            conn.execute(
                "INSERT INTO local_usage_record_models VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (record_id, model, str(inp), str(out), str(cw), str(cr),
                 None if reasoning is None else str(reasoning), str(total),
                 None if micros is None else str(micros)),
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
        res = self.run_cli("--db", str(db), "--ccusage-json", str(FIXTURE), "--timezone", "UTC")
        self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
        report = json.loads(res.stdout)
        self.assertEqual(report["rowsCompared"], 4)
        self.assertEqual(report["diffCount"], 0)
        self.assertEqual(report["diffs"], [])

    def test_missing_pricing_recorded_as_zero_fails_with_cost_diff(self):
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
        res = self.run_cli("--db", str(db), "--ccusage-json", str(FIXTURE), "--timezone", "UTC")
        self.assertEqual(res.returncode, 1)
        report = json.loads(res.stdout)
        self.assertEqual(report["diffCount"], 1)
        self.assertEqual(report["diffs"][0]["model"], "totally-unknown-model-x")
        self.assertEqual(report["diffs"][0]["field"], "estimated_value_usd_micros")
        self.assertEqual((report["diffs"][0]["openusage"], report["diffs"][0]["ccusage"]), (0, None))

    def test_thinking_tokens_counted_once_pass_and_double_count_fails(self):
        cc_path = self.dir / "gemini.json"
        cc_payload = {
            "daily": [
                {
                    "date": "2026-12-18",
                    "modelBreakdowns": [
                        {
                            "modelName": "gemini-2.5-pro",
                            "inputTokens": 100,
                            "outputTokens": 45,  # includes 20 thinking tokens
                            "cacheCreationTokens": 0,
                            "cacheReadTokens": 10,
                            "thinkingTokens": 20,
                            "totalTokens": 155,
                            "costUSD": 0.00125,
                        }
                    ],
                }
            ]
        }
        cc_path.write_text(json.dumps(cc_payload), encoding="utf-8")

        matching_db = self.dir / "ok.db"
        make_db(
            matching_db,
            zones=[("gemini", "Asia/Kolkata")],
            grouped_rows=[("gemini", "2026-12-18", "gemini-2.5-pro", 100, 45, 0, 10, 20, 155, 1250)],
        )
        ok = self.run_cli("--db", str(matching_db), "--ccusage-json", f"gemini={cc_path}", "--timezone", "Asia/Kolkata")
        self.assertEqual(ok.returncode, 0, ok.stdout + ok.stderr)

        doubled_db = self.dir / "doubled.db"
        make_db(
            doubled_db,
            zones=[("gemini", "Asia/Kolkata")],
            grouped_rows=[("gemini", "2026-12-18", "gemini-2.5-pro", 100, 45, 0, 10, 20, 175, 1250)],
        )
        bad = self.run_cli("--db", str(doubled_db), "--ccusage-json", f"gemini={cc_path}", "--timezone", "Asia/Kolkata")
        self.assertEqual(bad.returncode, 1)
        fields = {d["field"] for d in json.loads(bad.stdout)["diffs"]}
        self.assertIn("total_tokens", fields)
        self.assertIn("openusage_total_invariant", fields)

    def test_zone_mismatch_missing_row_and_zero_message_leakage(self):
        sentinel = "SECRET_PROMPT_SENTINEL_NEVER_LOG"
        cc_path = self.dir / "codex.json"
        cc_path.write_text(json.dumps({
            "daily": [{
                "period": "2026-12-18",
                "modelBreakdowns": [{
                    "modelName": "gpt-5-codex",
                    "inputTokens": 3000,
                    "outputTokens": 600,
                    "cacheCreationTokens": 0,
                    "cacheReadTokens": 1000,
                    "cost": 0.009875,
                    "message": sentinel,
                }],
            }]
        }), encoding="utf-8")
        db_json = self.dir / "db.json"
        db_json.write_text(json.dumps({
            "timeZones": {"codex": ["Asia/Kolkata"]},
            "rows": [{
                "tool": "codex",
                "local_date": "2026-12-18",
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

    def test_ccusage_bin_subprocess_mode_matches_synthetic_tool_output(self):
        fake_bin = self.dir / "fake-ccusage"
        fake_bin.write_text(
            "#!/bin/sh\n"
            '[ "$1" = "codex" ] && [ "$2" = "daily" ] || exit 9\n'
            'cat <<\'EOF\'\n'
            '{"daily":[{"date":"2026-12-18","modelBreakdowns":[{"modelName":"gpt-5-codex","inputTokens":10,"outputTokens":5,"cacheCreationTokens":0,"cacheReadTokens":0,"cost":0.0005}]}]}\n'
            'EOF\n',
            encoding="utf-8",
        )
        fake_bin.chmod(0o755)
        db = self.dir / "usage.db"
        make_db(
            db,
            zones=[("codex", "UTC")],
            legacy_rows=[("codex", "gpt-5-codex", "2026-12-18", "10", "5", "0", "0", "15", "500")],
        )
        res = self.run_cli("--db", str(db), "--ccusage-bin", str(fake_bin), "--tool", "codex", "--timezone", "UTC")
        self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
        self.assertEqual(json.loads(res.stdout)["diffCount"], 0)


if __name__ == "__main__":
    unittest.main()
