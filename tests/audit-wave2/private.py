"""Compile private Rust boundaries in a disposable test crate without exporting test APIs."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


def run(root):
    shutil.copyfile(ROOT / "Cargo.lock", root / "Cargo.lock")
    for name in ("Cargo.toml", "vendor", "crates", "tests"):
        (root / name).symlink_to(ROOT / name)
    desktop = root / "desktop/src-tauri"
    shutil.copytree(ROOT / "desktop/src-tauri", desktop,
                    ignore=shutil.ignore_patterns("target", "gen", "node_modules"))
    for module in ("sharing", "private_sync"):
        source = desktop / "src" / f"{module}.rs"
        with source.open("a") as out:
            print(f'\n#[cfg(test)]\n#[path = "{HERE / (module + ".rs")}"]\nmod wave2;', file=out)

    # Replay the actual authorization-to-enrollment gate. The test supplies the lock
    # operation so Stop wins exactly between the last pre-lock check and acquisition.
    link = (desktop / "src/private_sync.rs").read_text().split("fn run_link(", 1)[1]
    before, enroll = link.split("let enrollment = client.enroll(", 1)
    gate = before.split("drop(flow);", 1)[1]
    assert "shared.network" in gate and "enroll_private_sync(" in enroll
    (root / "gate.rs").write_text("{\n" + gate + "\nOk(())\n}\n")

    home = root / "home"
    home.mkdir(mode=0o700)
    (home / "data").mkdir(mode=0o700)
    env = {k: os.environ[k] for k in ("PATH", "CARGO_HOME", "CARGO_TARGET_DIR",
                                      "CARGO_BUILD_JOBS", "CARGO_INCREMENTAL") if k in os.environ}
    env.update(HOME=str(home), XDG_DATA_HOME=str(home / "data"), TZ="UTC",
               OPENUSAGE_NATIVE_FIXTURE_ROOT=str(root), OPENUSAGE_NATIVE_SEED="1",
               OPENUSAGE_NATIVE_CLOCK="2026-12-19T12:00:00Z",
               DBUS_SESSION_BUS_ADDRESS="unix:path=/nonexistent")
    return subprocess.run(["cargo", "test", "-q", "--locked", "--offline", "-p",
                           "openusage-desktop", "--lib", "--features", "native-test",
                           "::wave2::", "--", "--test-threads=1"],
                          cwd=root, env=env, timeout=480, check=False).returncode


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory:
        sys.exit(run(Path(directory)))
