#!/usr/bin/env python3
"""AT-114 differential local-log parity checker (V5, V6, V9).

Compares saved OpenUsage usage rows against `ccusage` daily JSON output per
(tool, local_date, model) using exact integer token arithmetic and Decimal
micro-dollar pricing. Never reads or logs prompts, responses, or message text.

Exit codes:
  0  zero differences
  1  one or more parity differences
  2  invalid arguments, unreadable input, or scanner failure
"""

from __future__ import annotations

import argparse
import json
import os
import sqlite3
import subprocess
import sys
import tempfile
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from pathlib import Path
from typing import Any

TOKEN_FIELDS = (
    "input_tokens",
    "output_tokens",
    "cache_write_tokens",
    "cache_read_tokens",
    "total_tokens",
)
ALL_FIELDS = (*TOKEN_FIELDS, "estimated_value_usd_micros", "reasoning_tokens")
MICROS = Decimal(1_000_000)


class ParityInputError(Exception):
    """Raised when CLI input, JSON, or database schema is invalid."""


def _parse_int(value: Any, label: str) -> int:
    if isinstance(value, bool):
        raise ParityInputError(f"Invalid boolean for {label}.")
    if isinstance(value, int):
        if value < 0:
            raise ParityInputError(f"Negative integer for {label}.")
        return value
    if isinstance(value, str) and value.isdigit():
        return int(value)
    raise ParityInputError(f"Expected non-negative integer for {label}.")


def _parse_optional_int(value: Any, label: str) -> int | None:
    if value is None:
        return None
    return _parse_int(value, label)


def _cost_to_micros(value: Any, missing_pricing: bool, label: str) -> int | None:
    if missing_pricing:
        return None
    if value is None:
        return None
    if isinstance(value, bool):
        raise ParityInputError(f"Invalid boolean cost for {label}.")
    try:
        dec = Decimal(str(value))
    except InvalidOperation as exc:
        raise ParityInputError(f"Invalid decimal cost for {label}.") from exc
    if not dec.is_finite() or dec < 0:
        raise ParityInputError(f"Out-of-range cost for {label}.")
    return int((dec * MICROS).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def _row_key(tool: str, local_date: str, model: str) -> tuple[str, str, str]:
    return (str(tool), str(local_date), str(model))


def _merge_entry(target: dict[tuple[str, str, str], dict[str, int | None]], key: tuple[str, str, str], row: dict[str, int | None]) -> None:
    if key in target:
        raise ParityInputError(f"Duplicate row for {key[0]} {key[1]} {key[2]}.")
    target[key] = row


def _breakdown_to_row(tool: str, date_str: str, model: dict[str, Any]) -> tuple[tuple[str, str, str], dict[str, int | None]]:
    model_name = model.get("modelName")
    if not isinstance(model_name, str) or not model_name:
        raise ParityInputError(f"Missing modelName for {tool} {date_str}.")
    label = f"{tool}/{date_str}/{model_name}"
    inp = _parse_int(model.get("inputTokens", 0), f"{label}.inputTokens")
    out = _parse_int(model.get("outputTokens", 0), f"{label}.outputTokens")
    cw = _parse_int(model.get("cacheCreationTokens", 0), f"{label}.cacheCreationTokens")
    cr = _parse_int(model.get("cacheReadTokens", 0), f"{label}.cacheReadTokens")
    raw_total = model.get("totalTokens")
    total = inp + out + cw + cr if raw_total is None else _parse_int(raw_total, f"{label}.totalTokens")
    missing_pricing = bool(model.get("missingPricing", False))
    cost_value = model.get("cost") if "cost" in model else model.get("costUSD")
    micros = _cost_to_micros(cost_value, missing_pricing, f"{label}.cost")
    reasoning = None
    for key in ("reasoningTokens", "thinkingTokens"):
        if key in model and model[key] is not None:
            reasoning = _parse_int(model[key], f"{label}.{key}")
            break
    return _row_key(tool, date_str, model_name), {
        "input_tokens": inp,
        "output_tokens": out,
        "cache_write_tokens": cw,
        "cache_read_tokens": cr,
        "total_tokens": total,
        "estimated_value_usd_micros": micros,
        "reasoning_tokens": reasoning,
    }


def parse_ccusage_report(payload: dict[str, Any], default_tool: str | None = None) -> dict[tuple[str, str, str], dict[str, int | None]]:
    """Parse either `ccusage daily --json --by-agent` or `ccusage <tool> daily --json`."""
    if not isinstance(payload, dict) or not isinstance(payload.get("daily"), list):
        raise ParityInputError("ccusage JSON must be an object with a 'daily' list.")
    rows: dict[tuple[str, str, str], dict[str, int | None]] = {}
    for day in payload["daily"]:
        if not isinstance(day, dict):
            raise ParityInputError("Each entry in ccusage 'daily' must be an object.")
        date_str = day.get("period") or day.get("date")
        if not isinstance(date_str, str) or len(date_str) != 10:
            raise ParityInputError("Each ccusage day must include a YYYY-MM-DD 'period' or 'date'.")
        agents = day.get("agents")
        if isinstance(agents, list):
            for agent in agents:
                if not isinstance(agent, dict):
                    raise ParityInputError("Each entry in 'agents' must be an object.")
                tool = agent.get("agent")
                if not isinstance(tool, str) or not tool:
                    raise ParityInputError(f"Missing agent name on {date_str}.")
                if default_tool is not None and tool != default_tool:
                    continue
                breakdowns = agent.get("modelBreakdowns")
                if not isinstance(breakdowns, list):
                    raise ParityInputError(f"Missing modelBreakdowns for {tool} {date_str}.")
                for model in breakdowns:
                    key, row = _breakdown_to_row(tool, date_str, model)
                    _merge_entry(rows, key, row)
        else:
            tool = default_tool or day.get("agent")
            if not isinstance(tool, str) or not tool or tool == "all":
                raise ParityInputError(f"Specify tool name for per-tool ccusage output on {date_str}.")
            breakdowns = day.get("modelBreakdowns")
            if not isinstance(breakdowns, list):
                raise ParityInputError(f"Missing modelBreakdowns for {tool} {date_str}.")
            for model in breakdowns:
                key, row = _breakdown_to_row(tool, date_str, model)
                _merge_entry(rows, key, row)
    return rows


def _sqlite_ro_uri(path: Path) -> str:
    resolved = path.resolve(strict=True)
    encoded = "".join(
        ch if ch.isalnum() or ch in "/._-~" else f"%{ord(ch):02X}"
        for ch in str(resolved)
    )
    wal_exists = Path(f"{resolved}-wal").exists()
    return f"file:{encoded}?mode=ro" if wal_exists else f"file:{encoded}?mode=ro&immutable=1"


def load_openusage_sqlite(path: Path) -> tuple[dict[tuple[str, str, str], dict[str, int | None]], dict[str, set[str]]]:
    """Read local usage rows and pinned time zones from a plain SQLite OpenUsage database."""
    if not path.is_file():
        raise ParityInputError(f"Database file not found: {path.name}.")
    uri = _sqlite_ro_uri(path)
    try:
        conn = sqlite3.connect(uri, uri=True)
    except sqlite3.Error as exc:
        raise ParityInputError(f"Could not open SQLite database read-only ({exc}).") from exc
    try:
        conn.row_factory = sqlite3.Row
        tables = {row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        rows: dict[tuple[str, str, str], dict[str, int | None]] = {}
        zones: dict[str, set[str]] = {}
        if "log_sources" in tables:
            for src in conn.execute("SELECT tool, time_zone FROM log_sources"):
                if src["time_zone"]:
                    zones.setdefault(str(src["tool"]), set()).add(str(src["time_zone"]))
        if "local_usage_scopes" in tables:
            for scope in conn.execute("SELECT tool, time_zone FROM local_usage_scopes"):
                if scope["time_zone"]:
                    zones.setdefault(str(scope["tool"]), set()).add(str(scope["time_zone"]))
        if "local_usage_days" in tables:
            query = (
                "SELECT local_date, tool, model, input_tokens, output_tokens, "
                "cache_write_tokens, cache_read_tokens, total_tokens, estimated_value_usd_micros "
                "FROM local_usage_days"
            )
            for item in conn.execute(query):
                key = _row_key(item["tool"], item["local_date"], item["model"])
                _merge_entry(rows, key, {
                    "input_tokens": _parse_int(item["input_tokens"], f"{key}.input_tokens"),
                    "output_tokens": _parse_int(item["output_tokens"], f"{key}.output_tokens"),
                    "cache_write_tokens": _parse_int(item["cache_write_tokens"], f"{key}.cache_write_tokens"),
                    "cache_read_tokens": _parse_int(item["cache_read_tokens"], f"{key}.cache_read_tokens"),
                    "total_tokens": _parse_int(item["total_tokens"], f"{key}.total_tokens"),
                    "estimated_value_usd_micros": _parse_optional_int(
                        item["estimated_value_usd_micros"], f"{key}.estimated_value_usd_micros"
                    ),
                    "reasoning_tokens": None,
                })
        if "local_usage_records" in tables and "local_usage_record_models" in tables:
            query = (
                "SELECT r.tool, r.period_key AS local_date, m.model, "
                "m.input_tokens, m.output_tokens, m.cache_write_tokens, m.cache_read_tokens, "
                "m.reasoning_tokens, m.total_tokens, m.estimated_value_micros "
                "FROM local_usage_records r "
                "JOIN local_usage_record_models m ON m.record_id = r.id "
                "WHERE r.kind = 'day'"
            )
            for item in conn.execute(query):
                key = _row_key(item["tool"], item["local_date"], item["model"])
                if key in rows:
                    continue
                rows[key] = {
                    "input_tokens": _parse_int(item["input_tokens"], f"{key}.input_tokens"),
                    "output_tokens": _parse_int(item["output_tokens"], f"{key}.output_tokens"),
                    "cache_write_tokens": _parse_int(item["cache_write_tokens"], f"{key}.cache_write_tokens"),
                    "cache_read_tokens": _parse_int(item["cache_read_tokens"], f"{key}.cache_read_tokens"),
                    "total_tokens": _parse_int(item["total_tokens"], f"{key}.total_tokens"),
                    "estimated_value_usd_micros": _parse_optional_int(
                        item["estimated_value_micros"], f"{key}.estimated_value_usd_micros"
                    ),
                    "reasoning_tokens": _parse_optional_int(
                        item["reasoning_tokens"], f"{key}.reasoning_tokens"
                    ),
                }
        return rows, zones
    except sqlite3.Error as exc:
        raise ParityInputError(f"Could not read OpenUsage SQLite tables ({exc}).") from exc
    finally:
        conn.close()


def load_openusage_json(path: Path) -> tuple[dict[tuple[str, str, str], dict[str, int | None]], dict[str, set[str]]]:
    """Load pre-exported usage rows from JSON (for encrypted SQLCipher snapshots)."""
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or not isinstance(data.get("rows"), list):
        raise ParityInputError("DB JSON must be an object with a 'rows' list.")
    rows: dict[tuple[str, str, str], dict[str, int | None]] = {}
    zones: dict[str, set[str]] = {}
    raw_zones = data.get("timeZones", {})
    if isinstance(raw_zones, dict):
        for tool, zone_list in raw_zones.items():
            if isinstance(zone_list, str):
                zones.setdefault(str(tool), set()).add(zone_list)
            elif isinstance(zone_list, list):
                zones.setdefault(str(tool), set()).update(str(z) for z in zone_list if z)
    for item in data["rows"]:
        key = _row_key(item["tool"], item["local_date"], item["model"])
        _merge_entry(rows, key, {
            "input_tokens": _parse_int(item["input_tokens"], f"{key}.input_tokens"),
            "output_tokens": _parse_int(item["output_tokens"], f"{key}.output_tokens"),
            "cache_write_tokens": _parse_int(item["cache_write_tokens"], f"{key}.cache_write_tokens"),
            "cache_read_tokens": _parse_int(item["cache_read_tokens"], f"{key}.cache_read_tokens"),
            "total_tokens": _parse_int(item["total_tokens"], f"{key}.total_tokens"),
            "estimated_value_usd_micros": _parse_optional_int(
                item.get("estimated_value_usd_micros"), f"{key}.estimated_value_usd_micros"
            ),
            "reasoning_tokens": _parse_optional_int(
                item.get("reasoning_tokens"), f"{key}.reasoning_tokens"
            ),
        })
    return rows, zones


def compare_usage(
    openusage_rows: dict[tuple[str, str, str], dict[str, int | None]],
    ccusage_rows: dict[tuple[str, str, str], dict[str, int | None]],
    *,
    zones: dict[str, set[str]] | None = None,
    expected_zone: str | None = None,
    tools: set[str] | None = None,
) -> dict[str, Any]:
    """Compare OpenUsage rows to ccusage rows and return structured diffs with zero message text."""
    if tools:
        openusage_rows = {k: v for k, v in openusage_rows.items() if k[0] in tools}
        ccusage_rows = {k: v for k, v in ccusage_rows.items() if k[0] in tools}
    diffs: list[dict[str, Any]] = []
    zone_mismatches: list[dict[str, Any]] = []
    if expected_zone and zones:
        for tool in sorted(zones):
            if tools and tool not in tools:
                continue
            for actual_zone in sorted(zones[tool]):
                if actual_zone != expected_zone:
                    zone_mismatches.append({
                        "tool": tool,
                        "openusage": actual_zone,
                        "expected": expected_zone,
                    })

    all_keys = sorted(set(openusage_rows) | set(ccusage_rows))
    missing_in_openusage: list[dict[str, str]] = []
    missing_in_ccusage: list[dict[str, str]] = []
    for key in all_keys:
        tool, local_date, model = key
        ou = openusage_rows.get(key)
        cc = ccusage_rows.get(key)
        if ou is None:
            missing_in_openusage.append({"tool": tool, "date": local_date, "model": model})
            continue
        if cc is None:
            missing_in_ccusage.append({"tool": tool, "date": local_date, "model": model})
            continue
        # V9: thinking/reasoning tokens must be counted inside output/total exactly once, never dropped or doubled.
        for side_name, row in (("openusage", ou), ("ccusage", cc)):
            expected_sum = (
                row["input_tokens"]
                + row["output_tokens"]
                + row["cache_write_tokens"]
                + row["cache_read_tokens"]
            )
            if row["total_tokens"] != expected_sum:
                diffs.append({
                    "tool": tool,
                    "date": local_date,
                    "model": model,
                    "field": f"{side_name}_total_invariant",
                    "openusage": ou["total_tokens"],
                    "ccusage": cc["total_tokens"],
                    "expectedSum": expected_sum,
                })
            if row["reasoning_tokens"] is not None and row["reasoning_tokens"] > row["output_tokens"]:
                diffs.append({
                    "tool": tool,
                    "date": local_date,
                    "model": model,
                    "field": f"{side_name}_reasoning_exceeds_output",
                    "openusage": ou["reasoning_tokens"],
                    "ccusage": cc["reasoning_tokens"],
                })
        for field in ALL_FIELDS:
            ou_val = ou[field]
            cc_val = cc[field]
            if field == "reasoning_tokens" and (ou_val is None or cc_val is None):
                continue
            if ou_val != cc_val:
                diffs.append({
                    "tool": tool,
                    "date": local_date,
                    "model": model,
                    "field": field,
                    "openusage": ou_val,
                    "ccusage": cc_val,
                })

    diff_count = len(diffs) + len(missing_in_openusage) + len(missing_in_ccusage) + len(zone_mismatches)
    return {
        "rowsCompared": len(all_keys),
        "diffCount": diff_count,
        "zoneMismatches": zone_mismatches,
        "missingInOpenUsage": missing_in_openusage,
        "missingInCcusage": missing_in_ccusage,
        "diffs": diffs,
    }


def _run_ccusage(binary: Path, tool: str, timezone: str, home: Path | None) -> dict[str, Any]:
    command = [
        str(binary),
        tool,
        "daily",
        "--json",
        "--offline",
        "--mode",
        "calculate",
        "--timezone",
        timezone,
        "--no-color",
    ]
    env = {"TZ": timezone, "NO_COLOR": "1", "PATH": os.environ.get("PATH", "/usr/bin:/bin")}
    with tempfile.TemporaryDirectory(prefix="openusage-parity-home-") as empty_home:
        target_home = str(home.resolve(strict=True)) if home is not None else empty_home
        env["HOME"] = target_home
        result = subprocess.run(
            command,
            cwd=empty_home,
            env=env,
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            timeout=120,
            check=False,
        )
    if result.returncode != 0:
        raise ParityInputError(f"ccusage {tool} daily exited {result.returncode}.")
    try:
        return json.loads(result.stdout)
    except json.JSONDecodeError as exc:
        raise ParityInputError(f"ccusage {tool} daily returned invalid JSON.") from exc


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--db", type=Path, help="Plain SQLite OpenUsage database (opened read-only).")
    source.add_argument("--db-json", type=Path, help="Pre-exported OpenUsage rows JSON (for SQLCipher DBs).")
    parser.add_argument("--ccusage-json", action="append", default=[],
                        help="Path to ccusage JSON report, or TOOL=PATH for per-tool daily JSON.")
    parser.add_argument("--ccusage-bin", type=Path, help="Path to pinned ccusage binary.")
    parser.add_argument("--tool", action="append", default=[], help="Tool ID to compare (repeatable).")
    parser.add_argument("--timezone", help="IANA timezone passed to ccusage and checked against pinned zones.")
    parser.add_argument("--home", type=Path, help="Explicit synthetic or owner HOME when running --ccusage-bin.")
    args = parser.parse_args(argv)

    try:
        if args.db is not None:
            ou_rows, zones = load_openusage_sqlite(args.db)
        else:
            ou_rows, zones = load_openusage_json(args.db_json)

        cc_rows: dict[tuple[str, str, str], dict[str, int | None]] = {}
        if args.ccusage_json:
            for spec in args.ccusage_json:
                if "=" in spec:
                    tool, raw_path = spec.split("=", 1)
                    report_tool = tool or None
                else:
                    raw_path = spec
                    report_tool = None
                payload = json.loads(Path(raw_path).read_text(encoding="utf-8"))
                parsed = parse_ccusage_report(payload, default_tool=report_tool)
                for key, value in parsed.items():
                    _merge_entry(cc_rows, key, value)
        elif args.ccusage_bin is not None:
            if not args.timezone:
                raise ParityInputError("--timezone is required with --ccusage-bin.")
            selected_tools = args.tool or sorted({k[0] for k in ou_rows})
            if not selected_tools:
                raise ParityInputError("Specify at least one --tool when the database has no rows.")
            for tool in selected_tools:
                payload = _run_ccusage(args.ccusage_bin, tool, args.timezone, args.home)
                parsed = parse_ccusage_report(payload, default_tool=tool)
                for key, value in parsed.items():
                    _merge_entry(cc_rows, key, value)
        else:
            raise ParityInputError("Supply --ccusage-json or --ccusage-bin.")

        report = compare_usage(
            ou_rows,
            cc_rows,
            zones=zones,
            expected_zone=args.timezone,
            tools=set(args.tool) if args.tool else None,
        )
    except (ParityInputError, OSError, KeyError, json.JSONDecodeError) as exc:
        print(json.dumps({"error": str(exc)}, sort_keys=True), file=sys.stderr)
        return 2

    print(json.dumps(report, indent=2, sort_keys=True))
    return 0 if report["diffCount"] == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
