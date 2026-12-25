#!/usr/bin/env python3
"""AT-114 differential local-log parity checker (V5, V6, V9).

Compares saved OpenUsage usage rows and day/agent totals against `ccusage` daily
JSON output using exact integer token arithmetic and Decimal micro-dollar
pricing. Never reads or logs prompts, responses, or message text.

Exit codes:
  0  zero differences
  1  one or more parity differences (including one-sided missing/None fields)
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

# Match crates/openusage-locallogs/sources/tools.json modelPrefix rules.
MODEL_PREFIXES = {
    "pi": "[pi] ",
    "openclaw": "[openclaw] ",
}

Row = dict[str, int | None]
ModelKey = tuple[str, str, str]
DayKey = tuple[str, str]


class ParityInputError(Exception):
    """Raised when CLI input, JSON, or database schema is invalid."""


def normalize_model_name(tool: str, model_name: str) -> str:
    prefix = MODEL_PREFIXES.get(tool)
    if prefix and model_name.startswith(prefix):
        stripped = model_name[len(prefix):]
        if stripped:
            return stripped
    return model_name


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
    if missing_pricing or value is None:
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


def _extract_reasoning(obj: dict[str, Any], label: str) -> int | None:
    for key in ("reasoningOutputTokens", "reasoningTokens", "thinkingTokens"):
        if key in obj and obj[key] is not None:
            return _parse_int(obj[key], f"{label}.{key}")
    return None


def _extract_cost(obj: dict[str, Any], missing_pricing: bool, label: str) -> int | None:
    if "cost" in obj:
        raw = obj["cost"]
    elif "costUSD" in obj:
        raw = obj["costUSD"]
    elif "totalCost" in obj:
        raw = obj["totalCost"]
    else:
        raw = None
    return _cost_to_micros(raw, missing_pricing, f"{label}.cost")


def _add_opt(a: int | None, b: int | None) -> int | None:
    if a is None or b is None:
        return None
    return a + b


def _sum_rows(existing: Row | None, addition: Row) -> Row:
    if existing is None:
        return dict(addition)
    return {field: _add_opt(existing[field], addition[field]) for field in ALL_FIELDS}


def _merge_unique(target: dict[Any, Row], key: Any, row: Row, label: str) -> None:
    if key in target:
        raise ParityInputError(f"Duplicate row for {label}.")
    target[key] = row


def _row_from_day_object(tool: str, date_str: str, obj: dict[str, Any], *, force_unpriced: bool = False) -> Row:
    label = f"{tool}/{date_str}"
    inp = _parse_optional_int(obj.get("inputTokens"), f"{label}.inputTokens")
    out = _parse_optional_int(obj.get("outputTokens"), f"{label}.outputTokens")
    cw = _parse_optional_int(obj.get("cacheCreationTokens"), f"{label}.cacheCreationTokens")
    cr = _parse_optional_int(obj.get("cacheReadTokens"), f"{label}.cacheReadTokens")
    raw_total = obj.get("totalTokens")
    total = _parse_optional_int(raw_total, f"{label}.totalTokens")
    if total is None and None not in (inp, out, cw, cr):
        total = inp + out + cw + cr
    reasoning = _extract_reasoning(obj, label)
    micros = _extract_cost(obj, force_unpriced or bool(obj.get("missingPricing", False)), label)
    return {
        "input_tokens": inp,
        "output_tokens": out,
        "cache_write_tokens": cw,
        "cache_read_tokens": cr,
        "total_tokens": total,
        "estimated_value_usd_micros": micros,
        "reasoning_tokens": reasoning,
    }


def _breakdown_to_row(
    tool: str,
    date_str: str,
    model: dict[str, Any],
    *,
    day_fully_attributed: bool,
) -> tuple[ModelKey, Row]:
    raw_name = model.get("modelName")
    if not isinstance(raw_name, str) or not raw_name:
        raise ParityInputError(f"Missing modelName for {tool} {date_str}.")
    model_name = normalize_model_name(tool, raw_name)
    label = f"{tool}/{date_str}/{model_name}"
    inp = _parse_int(model.get("inputTokens", 0), f"{label}.inputTokens")
    out = _parse_int(model.get("outputTokens", 0), f"{label}.outputTokens")
    cw = _parse_int(model.get("cacheCreationTokens", 0), f"{label}.cacheCreationTokens")
    cr = _parse_int(model.get("cacheReadTokens", 0), f"{label}.cacheReadTokens")
    raw_total = model.get("totalTokens")
    if raw_total is not None:
        total: int | None = _parse_int(raw_total, f"{label}.totalTokens")
    elif day_fully_attributed:
        total = inp + out + cw + cr
    else:
        # Unattributed gap (e.g. Gemini/Antigravity thinking outside outputTokens) keeps per-model total NULL.
        total = None
    micros = _extract_cost(model, bool(model.get("missingPricing", False)), label)
    reasoning = _extract_reasoning(model, label)
    return (tool, date_str, model_name), {
        "input_tokens": inp,
        "output_tokens": out,
        "cache_write_tokens": cw,
        "cache_read_tokens": cr,
        "total_tokens": total,
        "estimated_value_usd_micros": micros,
        "reasoning_tokens": reasoning,
    }


def _codex_model_to_row(tool: str, date_str: str, raw_name: str, model: dict[str, Any]) -> tuple[ModelKey, Row]:
    if not isinstance(raw_name, str) or not raw_name:
        raise ParityInputError(f"Missing model key in models map for {tool} {date_str}.")
    if not isinstance(model, dict):
        raise ParityInputError(f"Expected object for models[{raw_name!r}] on {tool} {date_str}.")
    model_name = normalize_model_name(tool, raw_name)
    label = f"{tool}/{date_str}/{model_name}"
    inp = _parse_optional_int(model.get("inputTokens"), f"{label}.inputTokens")
    out = _parse_optional_int(model.get("outputTokens"), f"{label}.outputTokens")
    cw = _parse_optional_int(model.get("cacheCreationTokens"), f"{label}.cacheCreationTokens")
    cr = _parse_optional_int(model.get("cacheReadTokens"), f"{label}.cacheReadTokens")
    raw_total = model.get("totalTokens")
    total = _parse_optional_int(raw_total, f"{label}.totalTokens")
    # Pinned `ccusage codex daily --json` keeps costUSD at day level only; models entries omit cost.
    micros = _extract_cost(model, bool(model.get("missingPricing", False)), label)
    reasoning = _extract_reasoning(model, label)
    return (tool, date_str, model_name), {
        "input_tokens": inp,
        "output_tokens": out,
        "cache_write_tokens": cw,
        "cache_read_tokens": cr,
        "total_tokens": total,
        "estimated_value_usd_micros": micros,
        "reasoning_tokens": reasoning,
    }


def _parse_agent_day(
    tool: str,
    date_str: str,
    obj: dict[str, Any],
    model_rows: dict[ModelKey, Row],
    day_rows: dict[DayKey, Row],
) -> None:
    if isinstance(obj.get("modelBreakdowns"), list):
        breakdowns = obj["modelBreakdowns"]
        any_unpriced = any(bool(m.get("missingPricing", False)) for m in breakdowns if isinstance(m, dict))
        day_row = _row_from_day_object(tool, date_str, obj, force_unpriced=any_unpriced)
        _merge_unique(day_rows, (tool, date_str), day_row, f"day {tool} {date_str}")
        subtotal = 0
        for model in breakdowns:
            if not isinstance(model, dict):
                raise ParityInputError(f"Expected model object in modelBreakdowns for {tool} {date_str}.")
            subtotal += (
                _parse_int(model.get("inputTokens", 0), f"{tool}/{date_str}.inputTokens")
                + _parse_int(model.get("outputTokens", 0), f"{tool}/{date_str}.outputTokens")
                + _parse_int(model.get("cacheCreationTokens", 0), f"{tool}/{date_str}.cacheCreationTokens")
                + _parse_int(model.get("cacheReadTokens", 0), f"{tool}/{date_str}.cacheReadTokens")
            )
        fully_attributed = day_row["total_tokens"] is not None and subtotal == day_row["total_tokens"]
        for model in breakdowns:
            key, row = _breakdown_to_row(tool, date_str, model, day_fully_attributed=fully_attributed)
            _merge_unique(model_rows, key, row, f"{key[0]} {key[1]} {key[2]}")
    elif isinstance(obj.get("models"), dict):
        day_row = _row_from_day_object(tool, date_str, obj)
        _merge_unique(day_rows, (tool, date_str), day_row, f"day {tool} {date_str}")
        for raw_name, model in obj["models"].items():
            key, row = _codex_model_to_row(tool, date_str, raw_name, model)
            _merge_unique(model_rows, key, row, f"{key[0]} {key[1]} {key[2]}")
    else:
        raise ParityInputError(f"Missing modelBreakdowns or models map for {tool} {date_str}.")


def parse_ccusage_report(
    payload: dict[str, Any],
    default_tool: str | None = None,
) -> tuple[dict[ModelKey, Row], dict[DayKey, Row]]:
    """Parse `ccusage daily --json --by-agent`, `ccusage <tool> daily --json`, or Codex `models`-map JSON."""
    if not isinstance(payload, dict) or not isinstance(payload.get("daily"), list):
        raise ParityInputError("ccusage JSON must be an object with a 'daily' list.")
    model_rows: dict[ModelKey, Row] = {}
    day_rows: dict[DayKey, Row] = {}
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
                _parse_agent_day(tool, date_str, agent, model_rows, day_rows)
        else:
            tool = default_tool or day.get("agent")
            if not isinstance(tool, str) or not tool or tool == "all":
                raise ParityInputError(f"Specify tool name for per-tool ccusage output on {date_str}.")
            _parse_agent_day(tool, date_str, day, model_rows, day_rows)
    return model_rows, day_rows


def _sqlite_ro_uri(path: Path) -> str:
    resolved = path.resolve(strict=True)
    encoded = "".join(
        ch if ch.isalnum() or ch in "/._-~" else f"%{ord(ch):02X}"
        for ch in str(resolved)
    )
    wal_exists = Path(f"{resolved}-wal").exists()
    return f"file:{encoded}?mode=ro" if wal_exists else f"file:{encoded}?mode=ro&immutable=1"


def load_openusage_sqlite(path: Path) -> tuple[dict[ModelKey, Row], dict[DayKey, Row], dict[str, set[str]]]:
    """Read local usage rows, day totals, and pinned zones from a plain SQLite OpenUsage database."""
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
        model_rows: dict[ModelKey, Row] = {}
        day_rows: dict[DayKey, Row] = {}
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
                tool = str(item["tool"])
                local_date = str(item["local_date"])
                model = str(item["model"])
                key: ModelKey = (tool, local_date, model)
                row: Row = {
                    "input_tokens": _parse_int(item["input_tokens"], f"{key}.input_tokens"),
                    "output_tokens": _parse_int(item["output_tokens"], f"{key}.output_tokens"),
                    "cache_write_tokens": _parse_int(item["cache_write_tokens"], f"{key}.cache_write_tokens"),
                    "cache_read_tokens": _parse_int(item["cache_read_tokens"], f"{key}.cache_read_tokens"),
                    "total_tokens": _parse_int(item["total_tokens"], f"{key}.total_tokens"),
                    "estimated_value_usd_micros": _parse_optional_int(
                        item["estimated_value_usd_micros"], f"{key}.estimated_value_usd_micros"
                    ),
                    "reasoning_tokens": None,
                }
                # schema_v10.sql is unique per (log_source_id, local_date, model); sum across folders.
                model_rows[key] = _sum_rows(model_rows.get(key), row)
                day_key: DayKey = (tool, local_date)
                day_rows[day_key] = _sum_rows(day_rows.get(day_key), row)
        if "local_usage_records" in tables and "local_usage_record_models" in tables:
            record_cols = {row[1] for row in conn.execute("PRAGMA table_info(local_usage_records)")}
            if {"input_tokens", "output_tokens", "cache_write_tokens", "cache_read_tokens",
                "reasoning_tokens", "total_tokens", "estimated_value_micros"}.issubset(record_cols):
                day_query = (
                    "SELECT tool, period_key AS local_date, "
                    "input_tokens, output_tokens, cache_write_tokens, cache_read_tokens, "
                    "reasoning_tokens, total_tokens, estimated_value_micros "
                    "FROM local_usage_records WHERE kind = 'day'"
                )
                for item in conn.execute(day_query):
                    day_key = (str(item["tool"]), str(item["local_date"]))
                    if day_key in day_rows:
                        continue
                    day_rows[day_key] = {
                        "input_tokens": _parse_optional_int(item["input_tokens"], f"{day_key}.input_tokens"),
                        "output_tokens": _parse_optional_int(item["output_tokens"], f"{day_key}.output_tokens"),
                        "cache_write_tokens": _parse_optional_int(item["cache_write_tokens"], f"{day_key}.cache_write_tokens"),
                        "cache_read_tokens": _parse_optional_int(item["cache_read_tokens"], f"{day_key}.cache_read_tokens"),
                        "total_tokens": _parse_optional_int(item["total_tokens"], f"{day_key}.total_tokens"),
                        "estimated_value_usd_micros": _parse_optional_int(
                            item["estimated_value_micros"], f"{day_key}.estimated_value_micros"
                        ),
                        "reasoning_tokens": _parse_optional_int(
                            item["reasoning_tokens"], f"{day_key}.reasoning_tokens"
                        ),
                    }
            model_query = (
                "SELECT r.tool, r.period_key AS local_date, m.model, "
                "m.input_tokens, m.output_tokens, m.cache_write_tokens, m.cache_read_tokens, "
                "m.reasoning_tokens, m.total_tokens, m.estimated_value_micros "
                "FROM local_usage_records r "
                "JOIN local_usage_record_models m ON m.record_id = r.id "
                "WHERE r.kind = 'day'"
            )
            for item in conn.execute(model_query):
                key = (str(item["tool"]), str(item["local_date"]), str(item["model"]))
                if key in model_rows:
                    continue
                # schema_v13.sql allows NULL token counts in local_usage_record_models.
                row = {
                    "input_tokens": _parse_optional_int(item["input_tokens"], f"{key}.input_tokens"),
                    "output_tokens": _parse_optional_int(item["output_tokens"], f"{key}.output_tokens"),
                    "cache_write_tokens": _parse_optional_int(item["cache_write_tokens"], f"{key}.cache_write_tokens"),
                    "cache_read_tokens": _parse_optional_int(item["cache_read_tokens"], f"{key}.cache_read_tokens"),
                    "total_tokens": _parse_optional_int(item["total_tokens"], f"{key}.total_tokens"),
                    "estimated_value_usd_micros": _parse_optional_int(
                        item["estimated_value_micros"], f"{key}.estimated_value_usd_micros"
                    ),
                    "reasoning_tokens": _parse_optional_int(
                        item["reasoning_tokens"], f"{key}.reasoning_tokens"
                    ),
                }
                model_rows[key] = row
        return model_rows, day_rows, zones
    except sqlite3.Error as exc:
        raise ParityInputError(f"Could not read OpenUsage SQLite tables ({exc}).") from exc
    finally:
        conn.close()


def load_openusage_json(path: Path) -> tuple[dict[ModelKey, Row], dict[DayKey, Row], dict[str, set[str]]]:
    """Load pre-exported usage rows from JSON (for encrypted SQLCipher snapshots)."""
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or not isinstance(data.get("rows"), list):
        raise ParityInputError("DB JSON must be an object with a 'rows' list.")
    model_rows: dict[ModelKey, Row] = {}
    day_rows: dict[DayKey, Row] = {}
    zones: dict[str, set[str]] = {}
    raw_zones = data.get("timeZones", {})
    if isinstance(raw_zones, dict):
        for tool, zone_list in raw_zones.items():
            if isinstance(zone_list, str):
                zones.setdefault(str(tool), set()).add(zone_list)
            elif isinstance(zone_list, list):
                zones.setdefault(str(tool), set()).update(str(z) for z in zone_list if z)
    for item in data["rows"]:
        tool = str(item["tool"])
        local_date = str(item["local_date"])
        model = str(item["model"])
        key: ModelKey = (tool, local_date, model)
        row: Row = {
            "input_tokens": _parse_optional_int(item.get("input_tokens"), f"{key}.input_tokens"),
            "output_tokens": _parse_optional_int(item.get("output_tokens"), f"{key}.output_tokens"),
            "cache_write_tokens": _parse_optional_int(item.get("cache_write_tokens"), f"{key}.cache_write_tokens"),
            "cache_read_tokens": _parse_optional_int(item.get("cache_read_tokens"), f"{key}.cache_read_tokens"),
            "total_tokens": _parse_optional_int(item.get("total_tokens"), f"{key}.total_tokens"),
            "estimated_value_usd_micros": _parse_optional_int(
                item.get("estimated_value_usd_micros"), f"{key}.estimated_value_usd_micros"
            ),
            "reasoning_tokens": _parse_optional_int(
                item.get("reasoning_tokens"), f"{key}.reasoning_tokens"
            ),
        }
        model_rows[key] = _sum_rows(model_rows.get(key), row)
        if not isinstance(data.get("days"), list):
            day_key: DayKey = (tool, local_date)
            day_rows[day_key] = _sum_rows(day_rows.get(day_key), row)
    if isinstance(data.get("days"), list):
        for item in data["days"]:
            day_key = (str(item["tool"]), str(item["local_date"]))
            row = {
                "input_tokens": _parse_optional_int(item.get("input_tokens"), f"{day_key}.input_tokens"),
                "output_tokens": _parse_optional_int(item.get("output_tokens"), f"{day_key}.output_tokens"),
                "cache_write_tokens": _parse_optional_int(item.get("cache_write_tokens"), f"{day_key}.cache_write_tokens"),
                "cache_read_tokens": _parse_optional_int(item.get("cache_read_tokens"), f"{day_key}.cache_read_tokens"),
                "total_tokens": _parse_optional_int(item.get("total_tokens"), f"{day_key}.total_tokens"),
                "estimated_value_usd_micros": _parse_optional_int(
                    item.get("estimated_value_usd_micros"), f"{day_key}.estimated_value_usd_micros"
                ),
                "reasoning_tokens": _parse_optional_int(
                    item.get("reasoning_tokens"), f"{day_key}.reasoning_tokens"
                ),
            }
            _merge_unique(day_rows, day_key, row, f"day {day_key[0]} {day_key[1]}")
    return model_rows, day_rows, zones


def _check_row_invariants(
    identity: dict[str, str],
    ou: Row,
    cc: Row,
    diffs: list[dict[str, Any]],
) -> None:
    # V9: when all token buckets and total are present, verify total consistency and reasoning bounds.
    for side_name, row in (("openusage", ou), ("ccusage", cc)):
        buckets = (
            row["input_tokens"],
            row["output_tokens"],
            row["cache_write_tokens"],
            row["cache_read_tokens"],
        )
        total = row["total_tokens"]
        if total is not None and all(v is not None for v in buckets):
            expected_sum = sum(v for v in buckets if v is not None)
            if total != expected_sum and (
                row["reasoning_tokens"] is not None or total < expected_sum
            ):
                diffs.append({
                    **identity,
                    "field": f"{side_name}_total_invariant",
                    "openusage": ou["total_tokens"],
                    "ccusage": cc["total_tokens"],
                    "expectedSum": expected_sum,
                })
        if (
            row["reasoning_tokens"] is not None
            and row["output_tokens"] is not None
            and row["reasoning_tokens"] > row["output_tokens"]
        ):
            diffs.append({
                **identity,
                "field": f"{side_name}_reasoning_exceeds_output",
                "openusage": ou["reasoning_tokens"],
                "ccusage": cc["reasoning_tokens"],
            })


def _compare_pair(identity: dict[str, str], ou: Row, cc: Row, diffs: list[dict[str, Any]]) -> None:
    _check_row_invariants(identity, ou, cc, diffs)
    for field in ALL_FIELDS:
        ou_val = ou[field]
        cc_val = cc[field]
        if ou_val != cc_val:
            entry: dict[str, Any] = {
                **identity,
                "field": field,
                "openusage": ou_val,
                "ccusage": cc_val,
            }
            if ou_val is None or cc_val is None:
                entry["oneSidedNone"] = True
            diffs.append(entry)


def compare_usage(
    openusage_rows: dict[ModelKey, Row],
    ccusage_rows: dict[ModelKey, Row],
    *,
    openusage_days: dict[DayKey, Row] | None = None,
    ccusage_days: dict[DayKey, Row] | None = None,
    zones: dict[str, set[str]] | None = None,
    expected_zone: str | None = None,
    tools: set[str] | None = None,
) -> dict[str, Any]:
    """Compare OpenUsage model rows and day totals against ccusage with zero message text."""
    if tools:
        openusage_rows = {k: v for k, v in openusage_rows.items() if k[0] in tools}
        ccusage_rows = {k: v for k, v in ccusage_rows.items() if k[0] in tools}
        if openusage_days is not None:
            openusage_days = {k: v for k, v in openusage_days.items() if k[0] in tools}
        if ccusage_days is not None:
            ccusage_days = {k: v for k, v in ccusage_days.items() if k[0] in tools}

    diffs: list[dict[str, Any]] = []
    day_diffs: list[dict[str, Any]] = []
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
        _compare_pair({"tool": tool, "date": local_date, "model": model}, ou, cc, diffs)

    missing_days_in_openusage: list[dict[str, str]] = []
    missing_days_in_ccusage: list[dict[str, str]] = []
    ou_day_map = openusage_days or {}
    cc_day_map = ccusage_days or {}
    all_day_keys = sorted(set(ou_day_map) | set(cc_day_map))
    for day_key in all_day_keys:
        tool, local_date = day_key
        ou = ou_day_map.get(day_key)
        cc = cc_day_map.get(day_key)
        if ou is None:
            missing_days_in_openusage.append({"tool": tool, "date": local_date})
            continue
        if cc is None:
            missing_days_in_ccusage.append({"tool": tool, "date": local_date})
            continue
        _compare_pair({"tool": tool, "date": local_date}, ou, cc, day_diffs)

    diff_count = (
        len(diffs)
        + len(day_diffs)
        + len(missing_in_openusage)
        + len(missing_in_ccusage)
        + len(missing_days_in_openusage)
        + len(missing_days_in_ccusage)
        + len(zone_mismatches)
    )
    return {
        "rowsCompared": len(all_keys),
        "daysCompared": len(all_day_keys),
        "diffCount": diff_count,
        "zoneMismatches": zone_mismatches,
        "missingInOpenUsage": missing_in_openusage,
        "missingInCcusage": missing_in_ccusage,
        "missingDaysInOpenUsage": missing_days_in_openusage,
        "missingDaysInCcusage": missing_days_in_ccusage,
        "diffs": diffs,
        "dayDiffs": day_diffs,
    }


def _run_ccusage(binary: Path, tool: str, timezone: str, home: Path | None) -> dict[str, Any]:
    command = [
        str(binary.resolve(strict=True)),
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
            ou_rows, ou_days, zones = load_openusage_sqlite(args.db)
        else:
            ou_rows, ou_days, zones = load_openusage_json(args.db_json)

        cc_rows: dict[ModelKey, Row] = {}
        cc_days: dict[DayKey, Row] = {}
        if args.ccusage_json:
            for spec in args.ccusage_json:
                if "=" in spec:
                    tool, raw_path = spec.split("=", 1)
                    report_tool = tool or None
                else:
                    raw_path = spec
                    report_tool = None
                payload = json.loads(Path(raw_path).read_text(encoding="utf-8"))
                parsed_models, parsed_days = parse_ccusage_report(payload, default_tool=report_tool)
                for key, value in parsed_models.items():
                    _merge_unique(cc_rows, key, value, f"{key[0]} {key[1]} {key[2]}")
                for day_key, value in parsed_days.items():
                    _merge_unique(cc_days, day_key, value, f"day {day_key[0]} {day_key[1]}")
        elif args.ccusage_bin is not None:
            if not args.timezone:
                raise ParityInputError("--timezone is required with --ccusage-bin.")
            selected_tools = args.tool or sorted({k[0] for k in ou_rows} | {k[0] for k in ou_days})
            if not selected_tools:
                raise ParityInputError("Specify at least one --tool when the database has no rows.")
            for tool in selected_tools:
                payload = _run_ccusage(args.ccusage_bin, tool, args.timezone, args.home)
                parsed_models, parsed_days = parse_ccusage_report(payload, default_tool=tool)
                for key, value in parsed_models.items():
                    _merge_unique(cc_rows, key, value, f"{key[0]} {key[1]} {key[2]}")
                for day_key, value in parsed_days.items():
                    _merge_unique(cc_days, day_key, value, f"day {day_key[0]} {day_key[1]}")
        else:
            raise ParityInputError("Supply --ccusage-json or --ccusage-bin.")

        report = compare_usage(
            ou_rows,
            cc_rows,
            openusage_days=ou_days,
            ccusage_days=cc_days,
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
