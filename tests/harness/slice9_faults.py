"""Run under the Cargo lock. Each AT-149 fault changes only a disposable candidate."""

from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
SCAN = "at149_scan_replay_missing_input_and_withdrawal"
QUOTA = "at149_quota_stays_with_its_account_and_rejects_forged_reset_history"
FAULTS = (
    ("local_logs", "input_tokens=?4,output_tokens=?5,cache_write_tokens=?6,cache_read_tokens=?7,total_tokens=?8,\n                         estimated_value_usd_micros",
     "input_tokens=input_tokens+?4,output_tokens=output_tokens+?5,cache_write_tokens=cache_write_tokens+?6,cache_read_tokens=cache_read_tokens+?7,total_tokens=total_tokens+?8,\n                         estimated_value_usd_micros",
     SCAN, "duplicate usage"),
    ("usage_evidence", "                    (None, reads, obs.writes)",
     "                    (Some(0), reads, obs.writes)", SCAN, "missing input became zero"),
    ("local_logs", 'if consent != "granted" {', 'if consent.is_empty() {', SCAN, "revoked consent"),
    ("quota", 'SELECT collection_run_id FROM current_quota_readings WHERE profile_id=?1",\n                [profile_id]',
     'SELECT collection_run_id FROM current_quota_readings WHERE profile_id!=?1",\n                [profile_id]',
     QUOTA, "wrong account"),
    ("quota_resets", "&& current.commit.observed_at_utc >= unix_to_utc(before)", "",
     QUOTA, "false reset before deadline"),
)


def run(candidate, case, expected=None):
    result = subprocess.run(
        ["cargo", "test", "-q", "--locked", "--offline", "-p", "openusage-storage",
         "--test", "properties", "--", "--exact", case],
        cwd=candidate, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=180,
    )
    outcome = "1 passed" if expected is None else "1 failed"
    if (result.returncode != (0 if expected is None else 101) or outcome not in result.stdout
            or (expected and expected not in result.stdout)):
        raise RuntimeError(f"{case} expected {expected or 'green control'}\n{result.stdout}")
    print(expected or case, outcome, flush=True)


def main():
    with tempfile.TemporaryDirectory() as directory:
        candidate = Path(directory)
        for name in ("Cargo.toml", "Cargo.lock"):
            shutil.copyfile(ROOT / name, candidate / name)
        for name in ("crates", "desktop/src-tauri", "vendor"):
            shutil.copytree(ROOT / name, candidate / name, ignore=shutil.ignore_patterns("target", "gen"))
        for case in (SCAN, QUOTA):
            run(candidate, case)
        for module, before, after, case, expected in FAULTS:
            path = candidate / f"crates/openusage-storage/src/{module}.rs"
            original = path.read_text()
            if original.count(before) != 1:
                raise ValueError(f"Expected one injection site for {expected}")
            path.write_text(original.replace(before, after))
            try:
                run(candidate, case, expected)
            finally:
                path.write_text(original)


if __name__ == "__main__":
    main()
