#!/usr/bin/env python3
"""Repeatable hosted deploy helper for OpenUsage Cloudflare Workers.

Refuses placeholder configs and never deploys unless --confirm-deploy is passed.
"""
from __future__ import annotations

import argparse
import pathlib
import subprocess
import sys
import tomllib

ROOT = pathlib.Path(__file__).resolve().parent.parent
LEADERBOARD_CFG = ROOT / "website" / "leaderboard" / "wrangler.toml"
PRIVATE_SYNC_CFG = ROOT / "website" / "private-sync" / "wrangler.toml"


def check_configs() -> list[str]:
    problems: list[str] = []
    lb = tomllib.loads(LEADERBOARD_CFG.read_text(encoding="utf-8"))
    for db in lb.get("d1_databases", []):
        db_id = str(db.get("database_id", ""))
        if not db_id or "REPLACE" in db_id:
            problems.append(f"{LEADERBOARD_CFG.relative_to(ROOT)}: d1_databases.database_id is a placeholder")
    ps = tomllib.loads(PRIVATE_SYNC_CFG.read_text(encoding="utf-8"))
    vars_map = ps.get("vars", {})
    for key in ("WEB_ORIGIN", "BOARD_ORIGIN"):
        val = str(vars_map.get(key, ""))
        if not val.startswith("https://"):
            problems.append(f"{PRIVATE_SYNC_CFG.relative_to(ROOT)}: vars.{key} must be an https:// origin")
    return problems


def run(cmd: list[str], cwd: pathlib.Path) -> None:
    print(f"+ ({cwd.relative_to(ROOT)}) {' '.join(cmd)}", flush=True)
    subprocess.run(cmd, cwd=cwd, check=True)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--confirm-deploy", action="store_true", help="Actually run wrangler migrations and deploy.")
    args = parser.parse_args()

    problems = check_configs()
    if problems:
        for problem in problems:
            print(f"ERROR: {problem}", file=sys.stderr)
        print("Fill real Cloudflare IDs and HTTPS origins locally before deploying (do not commit secrets).", file=sys.stderr)
        return 1

    if not args.confirm_deploy:
        print("Preflight OK. Dry run only — pass --confirm-deploy after owner approval to migrate and deploy.")
        return 0

    run(["wrangler", "d1", "migrations", "apply", "openusage-leaderboard", "--remote"], LEADERBOARD_CFG.parent)
    run(["wrangler", "deploy"], LEADERBOARD_CFG.parent)
    run(["wrangler", "deploy"], PRIVATE_SYNC_CFG.parent)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
