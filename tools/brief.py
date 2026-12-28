"""Print the live OpenUsage step from local main, without loading other records."""
import argparse
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT, text=True).strip()


def section(path, heading):
    lines = git("show", f"refs/heads/main:{path}").splitlines()
    starts = [i for i, line in enumerate(lines) if line == heading]
    if len(starts) != 1:
        raise SystemExit(f"Read {path} directly: expected one heading '{heading}'")
    level = len(heading.split()[0])
    end = next((i for i in range(starts[0] + 1, len(lines))
                if re.match(rf"#{{1,{level}}} ", lines[i])), len(lines))
    return "\n".join(lines[starts[0]:end]).rstrip()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("role", nargs="?", default="status",
                        choices=("status", "recovery", "work", "dispatch"))
    parser.add_argument("ids", nargs="*", help="Requirement IDs for work, e.g. SC-048")
    args = parser.parse_args()
    if args.ids and args.role != "work":
        parser.error("use work for requirement lookups")
    print("main", git("rev-parse", "refs/heads/main"), flush=True)
    if args.role != "work" or not args.ids:
        print(section("docs/session-handoff.md", "## Next step"), flush=True)
    if args.role in ("dispatch", "recovery"):
        print(section("docs/engineering-practices.md", "### Routing"), flush=True)
    if args.ids:
        return subprocess.run([sys.executable, str(ROOT / "scripts/srs-lookup.py"), "--", *args.ids],
                              cwd=ROOT).returncode
    return 0


if __name__ == "__main__":
    sys.exit(main())
