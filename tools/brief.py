"""Read the live OpenUsage checkpoint without loading other slices or chat history."""
import argparse
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT, text=True).strip()


def section(text, heading):
    lines = text.splitlines()
    starts = [i for i, line in enumerate(lines) if re.fullmatch(heading, line)]
    if len(starts) != 1:
        raise SystemExit(f"Check the source directly: expected one heading matching {heading}")
    start = starts[0]
    level = len(lines[start].split()[0])
    end = next((i for i in range(start + 1, len(lines))
                if re.match(rf"^#{{1,{level}}} ", lines[i])), len(lines))
    return "\n".join(lines[start:end]).rstrip()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("role", choices=("status", "recovery", "work", "dispatch"))
    parser.add_argument("ids", nargs="*", help="Requirement IDs for work, e.g. SC-048")
    parser.add_argument("--topic", help="Literal assignment or commit in the live checkpoint")
    parser.add_argument("--since", help="Previous status commit, for a change-only status check")
    args = parser.parse_args()
    if args.ids and args.role != "work":
        parser.error("use work for requirement lookups")
    if args.since and (args.role != "status" or args.topic):
        parser.error("--since requires unfiltered status")
    head = git("rev-parse", "refs/heads/main")
    handoff = "docs/session-handoff.md"

    def checkpoint(rev):
        doc = git("show", f"{rev}:{handoff}")
        live = section(doc, "## Next step")
        return live.split("\n### Earlier handoffs\n")[0].rstrip()

    live = checkpoint(head)
    notice = live.split("\n### ", 1)[0]
    print(f"main {head}\n{notice}", flush=True)
    if args.role == "recovery" and re.search(r"(?im)^\*\*Owner hold\b", notice):
        return 0
    if args.since:
        if not re.fullmatch("[0-9a-fA-F]{7,40}", args.since):
            parser.error("expected a Git commit hash")
        if live == checkpoint(git("rev-parse", "--verify", args.since + "^{commit}")):
            print("Checkpoint unchanged. Live runs and uncommitted work are not checked.")
            return 0

    active = re.search(r"\*\*Active slice: (\d+) of ", live)
    if not active:
        parser.error("check the active slice on main directly")
    number = active[1]
    current = section(live, rf"### Slice {number} checkpoint")
    if args.role != "status":
        print(section(live, "### Launch gate"))
    if args.role in ("dispatch", "recovery"):
        print(section(live, "### Chain check"))
    if args.topic:
        matches = [line for line in current.splitlines() if args.topic.casefold() in line.casefold()]
        if not matches:
            parser.error("no checkpoint match; read the unfiltered checkpoint")
        print(f"Slice {number} · selected entries", *matches, sep="\n")
    else:
        print(current)
    if args.role == "dispatch":
        print(section(git("show", f"{head}:docs/engineering-practices.md"), "### Routing"))
    if args.role in ("work", "dispatch", "recovery"):
        print(section(git("show", f"{head}:docs/task-queue.md"), rf"### {number}\. .+"))
    if args.ids:
        if git("rev-parse", "HEAD") != head or git("status", "--porcelain", "--", "docs", "scripts/srs-lookup.py"):
            parser.error("run the main checkout's helper with clean docs and lookup script")
        result = subprocess.run([sys.executable, str(ROOT / "scripts/srs-lookup.py"), "--", *args.ids],
                                cwd=ROOT, text=True, stdout=subprocess.PIPE, check=True)
        print(result.stdout, end="")
        if "(no matches)" in result.stdout:
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
