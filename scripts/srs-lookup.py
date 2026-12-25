#!/usr/bin/env python3
"""Zero-dependency lookup tool for OpenUsage SRS, SC, and acceptance traceability docs.

Examples:
  python3 scripts/srs-lookup.py OU-UI-035 SC-061 AT-042
  python3 scripts/srs-lookup.py --list-sections
  python3 scripts/srs-lookup.py --search "manual cooldown"
"""

from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path
from typing import Iterable, List, Optional, Sequence, Tuple

DEFAULT_ROOT = Path(__file__).resolve().parents[1]

DOC_ORDER = (
    "docs/SRS.md",
    "docs/srs-clarifications.md",
    "docs/archive/srs-clarifications-settled.md",
    "docs/acceptance-traceability.md",
    "docs/archive/acceptance-traceability-settled.md",
)

HEADING_RE = re.compile(r"^(#{1,4})\s+(.*)$")
MAX_SECTION_LINES = 40
MAX_LINE_CHARS = 320
# Requirements and live owner decisions are the spec, so a cut line would hide part of it.
FULL_TEXT_DOCS = {"docs/SRS.md", "docs/srs-clarifications.md"}


def truncate_line(line: str, max_chars: int = MAX_LINE_CHARS) -> str:
    clean = line.rstrip("\r\n")
    if len(clean) <= max_chars:
        return clean
    return f"{clean[:max_chars]} [CUT: {len(clean) - max_chars} more characters, read this line in the file]"


def show(line: str, rel: str) -> str:
    return line.rstrip("\r\n") if rel in FULL_TEXT_DOCS else truncate_line(line)


def id_pattern(query_id: str) -> str:
    """AT-042 and AT-42 name the same case."""
    m = re.fullmatch(r"(.*?-)0*(\d+)", query_id)
    return re.escape(m.group(1)) + "0*" + m.group(2) if m else re.escape(query_id)


def existing_docs(root: Path) -> List[Path]:
    return [root / rel for rel in DOC_ORDER if (root / rel).is_file()]


def rel_label(path: Path, root: Path) -> str:
    try:
        return path.relative_to(root).as_posix()
    except ValueError:
        return str(path)


def list_sections(root: Path) -> List[str]:
    srs = root / "docs/SRS.md"
    if not srs.is_file():
        return []
    out: List[str] = []
    for idx, line in enumerate(srs.read_text(encoding="utf-8", errors="replace").splitlines(), 1):
        m = HEADING_RE.match(line)
        if m:
            hashes, title = m.group(1), m.group(2).strip()
            out.append(f"docs/SRS.md:{idx}: {hashes} {title}")
    return out


def find_table_header(lines: Sequence[str], idx: int) -> Optional[Tuple[int, str]]:
    """Walk backward from 0-indexed table row idx to find the header row."""
    j = idx - 1
    while j >= 0 and lines[j].lstrip().startswith("|"):
        if j + 1 < len(lines) and re.match(r"^\s*\|[\s:|-]+\|\s*$", lines[j + 1]):
            return j, lines[j]
        j -= 1
    return None


def section_end(lines: Sequence[str], start_idx: int, level: int) -> int:
    for j in range(start_idx + 1, len(lines)):
        m = HEADING_RE.match(lines[j])
        if m and len(m.group(1)) <= level:
            return j
    return len(lines)


def lookup_id_in_file(
    path: Path,
    root: Path,
    query_id: str,
    max_hits: int,
) -> List[str]:
    lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
    pat = re.compile(r"(?<![A-Za-z0-9_])" + id_pattern(query_id) + r"(?![A-Za-z0-9_])", re.IGNORECASE)
    rel = rel_label(path, root)
    output: List[str] = []
    covered_until = -1
    printed_headers = set()
    hits = 0

    for i, line in enumerate(lines):
        if i <= covered_until:
            continue
        if not pat.search(line):
            continue

        m = HEADING_RE.match(line)
        if m:
            end = section_end(lines, i, len(m.group(1)))
            slice_end = min(end, i + MAX_SECTION_LINES)
            output.append(f"--- {rel}:{i + 1} ---")
            for k in range(i, slice_end):
                output.append(f"{k + 1}: {show(lines[k], rel)}")
            if end > slice_end:
                output.append(f"... ({end - slice_end} more lines in section; read {rel}:{slice_end + 1}-{end})")
            covered_until = end - 1
            hits += 1
        elif line.lstrip().startswith("|") and not re.match(r"^\s*\|[\s:|-]+\|\s*$", line):
            hdr = find_table_header(lines, i)
            output.append(f"--- {rel}:{i + 1} ---")
            if hdr and hdr[0] not in printed_headers and hdr[0] != i:
                output.append(f"{hdr[0] + 1}: {show(hdr[1], rel)}")
                printed_headers.add(hdr[0])
            output.append(f"{i + 1}: {show(line, rel)}")
            hits += 1
        else:
            output.append(f"{rel}:{i + 1}: {show(line, rel)}")
            hits += 1

        if hits >= max_hits:
            output.append(f"... (hit cap {max_hits} reached in {rel})")
            break

    return output


def lookup_ids(root: Path, ids: Sequence[str], max_hits: int) -> List[str]:
    docs = existing_docs(root)
    blocks: List[str] = []
    for query_id in ids:
        id_lines: List[str] = [f"=== {query_id} ==="]
        found = False
        for doc in docs:
            res = lookup_id_in_file(doc, root, query_id, max_hits)
            if res:
                found = True
                id_lines.extend(res)
        if not found:
            id_lines.append("(no matches)")
        blocks.extend(id_lines)
    return blocks


def search_regex(root: Path, pattern: str, max_hits: int) -> List[str]:
    compiled = re.compile(pattern, re.IGNORECASE)
    out: List[str] = []
    total = 0
    for doc in existing_docs(root):
        rel = rel_label(doc, root)
        file_hits = 0
        for idx, line in enumerate(doc.read_text(encoding="utf-8", errors="replace").splitlines(), 1):
            if compiled.search(line):
                out.append(f"{rel}:{idx}: {truncate_line(line)}")
                file_hits += 1
                total += 1
                if file_hits >= max_hits:
                    out.append(f"... (hit cap {max_hits} reached in {rel})")
                    break
    if total == 0:
        out.append("(no matches)")
    return out


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Look up SRS IDs, SC decisions, AT cases, headings, or regex matches without reading monolith docs."
    )
    parser.add_argument("ids", nargs="*", help="One or more IDs (e.g. OU-UI-035 AT-042 SC-061).")
    parser.add_argument("--list-sections", action="store_true", help="Print docs/SRS.md heading TOC with line numbers.")
    parser.add_argument("--search", metavar="REGEX", help="Bounded regex search across SRS, clarifications, and traceability (active + archive).")
    parser.add_argument("--max-hits", type=int, default=12, help="Maximum hits per file (default: 12).")
    parser.add_argument("--root", type=Path, default=DEFAULT_ROOT, help="Repository root (default: auto-detected).")
    return parser


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    root = args.root.resolve()

    if args.max_hits < 1:
        parser.error("--max-hits must be >= 1")

    actions = sum([bool(args.ids), bool(args.list_sections), args.search is not None])
    if actions == 0:
        parser.print_help(sys.stderr)
        return 2

    lines: List[str] = []
    if args.list_sections:
        sec_lines = list_sections(root)
        if not sec_lines:
            print("docs/SRS.md not found", file=sys.stderr)
            return 1
        lines.extend(sec_lines)

    if args.search is not None:
        try:
            lines.extend(search_regex(root, args.search, args.max_hits))
        except re.error as exc:
            print(f"Invalid regex: {exc}", file=sys.stderr)
            return 2

    if args.ids:
        lines.extend(lookup_ids(root, args.ids, args.max_hits))

    print("\n".join(lines))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
