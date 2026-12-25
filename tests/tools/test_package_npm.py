"""The npm assembly: pins, no install scripts, executables, SHA256SUMS and the launcher."""

import hashlib
import json
import os
import platform
import select
import subprocess
import sys
import tarfile
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts/package-npm.py"


def script(path: Path, body: str) -> Path:
    path.write_text(f"#!/bin/sh\n{body}\n")
    path.chmod(0o755)
    return path


# The release has one platform package, @openusage/linux-x64, packed with `npm pack` on Linux.
@unittest.skipUnless(sys.platform == "linux" and platform.machine() == "x86_64", "npm packages are built for linux-x64 only")
class PackageNpmTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.dir = Path(self.temporary.name)
        bins = self.dir / "bins"
        bins.mkdir()
        self.cli = script(bins / "cli", 'echo "synthetic openusage $*"; [ "$1" = "fail" ] && exit 7; exit 0')
        self.desktop = script(bins / "desktop", "exit 0")
        self.background = script(bins / "background", "exit 0")
        self.ccusage = script(bins / "ccusage", "exit 0")
        digest = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
        self.pins = self.dir / "pins.json"
        self.pins.write_text(json.dumps({"ccusage": digest(self.ccusage)}))

    def tearDown(self):
        self.temporary.cleanup()

    def run_script(self, out: Path, pins: Path | None = None, extra: tuple[str, ...] = (), version: str = "0.0.0-test"):
        command = [sys.executable, str(SCRIPT), "--version", version, "--cli", str(self.cli), "--desktop", str(self.desktop),
                   "--background", str(self.background), "--ccusage", str(self.ccusage), "--out", str(out), "--pins", str(pins or self.pins), *extra]
        return subprocess.run(command, capture_output=True, text=True, timeout=600, check=False)

    def test_packages_have_no_scripts_keep_executables_and_the_launcher_runs_the_cli(self):
        out = self.dir / "out"
        bom = self.dir / "bom.json"
        bom.write_text('{"bomFormat": "CycloneDX"}\n')
        result = self.run_script(out, extra=("--sbom", str(bom)))
        self.assertEqual(result.returncode, 0, result.stderr)
        summary = json.loads(result.stdout)
        self.assertEqual(summary["tarballs"], ["openusage-linux-x64-0.0.0-test.tgz", "openusage-0.0.0-test.tgz"])
        sums = (out / "SHA256SUMS").read_text().splitlines()
        self.assertTrue(any(line.endswith("  openusage-0.0.0-test.tgz") for line in sums))
        bom_digest = hashlib.sha256(bom.read_bytes()).hexdigest()
        self.assertIn(f"{bom_digest}  openusage-0.0.0-test-linux-x64.cdx.json", sums)
        # Install the way npm does: each tarball's package folder in node_modules.
        modules = self.dir / "node_modules"
        for tarball, folder in ((out / summary["tarballs"][0], modules / "@openusage/linux-x64"), (out / summary["tarballs"][1], modules / "openusage")):
            with tarfile.open(tarball) as archive:
                names = archive.getnames()
                manifest = json.load(archive.extractfile("package/package.json"))
                self.assertNotIn("scripts", manifest)
                # OU-DIST-003: Codex is downloaded at first sign-in, never bundled in npm packages.
                self.assertFalse(any("openusage-codex" in name for name in names), names)
                folder.mkdir(parents=True)
                for member in archive.getmembers():
                    member.name = member.name.removeprefix("package/")
                    archive.extract(member, folder, filter="data")
        main = json.loads((modules / "openusage/package.json").read_text())
        self.assertEqual(main["optionalDependencies"], {"@openusage/linux-x64": "0.0.0-test"})
        platform = json.loads((modules / "@openusage/linux-x64/package.json").read_text())
        self.assertEqual((platform["os"], platform["cpu"]), (["linux"], ["x64"]))
        # OU-NFR-017 / SC-063: zero-webview tray requires openusage-background in the package.
        for name in ("openusage", "openusage-desktop", "openusage-background", "openusage-ccusage"):
            self.assertTrue(os.access(modules / "@openusage/linux-x64/bin" / name, os.X_OK), name)
        self.assertFalse((modules / "@openusage/linux-x64/bin/openusage-codex").exists())
        for notice in ("LICENSE", "licenses/ccusage/LICENSE"):
            self.assertTrue((modules / "@openusage/linux-x64" / notice).is_file(), notice)
        launcher = modules / "openusage/bin/openusage.js"
        ran = subprocess.run(["node", str(launcher), "report", "--yes"], capture_output=True, text=True, timeout=60, check=False)
        self.assertEqual((ran.returncode, ran.stdout), (0, "synthetic openusage report --yes\n"))
        # The CLI exit code reaches the caller unchanged.
        self.assertEqual(subprocess.run(["node", str(launcher), "fail"], capture_output=True, timeout=60, check=False).returncode, 7)

    def test_a_binary_off_its_pin_or_a_used_folder_packs_nothing(self):
        wrong = self.dir / "wrong.json"
        wrong.write_text(json.dumps({"ccusage": "0" * 64}))
        out = self.dir / "refused"
        result = self.run_script(out, wrong)
        self.assertEqual(result.returncode, 1)
        self.assertIn("does not match its pinned digest", result.stderr)
        self.assertFalse(out.exists() and any(out.iterdir()))
        used = self.dir / "used"
        used.mkdir()
        (used / "old.tgz").write_text("old")
        self.assertEqual(self.run_script(used).returncode, 1)

    def test_the_launcher_prints_the_fix_when_its_platform_package_is_missing(self):
        lone = self.dir / "lone/openusage/bin"
        lone.mkdir(parents=True)
        (lone / "openusage.js").write_text((ROOT / "packaging/npm/openusage/bin/openusage.js").read_text())
        ran = subprocess.run(["node", str(lone / "openusage.js")], capture_output=True, text=True, timeout=60, check=False)
        self.assertEqual(ran.returncode, 11)
        self.assertIn("Reinstall with: npm install -g openusage (install_incomplete)", ran.stderr)

    def test_launcher_rejects_node_below_18_with_exact_message(self):
        """OU-DIST-013: older Node exits 10 with the required version message, and docs match."""
        # Copy outside the repository's "type": "module" root, matching the packed npm layout.
        lone = self.dir / "node-version/openusage/bin"
        lone.mkdir(parents=True)
        launcher = lone / "openusage.js"
        launcher.write_text((ROOT / "packaging/npm/openusage/bin/openusage.js").read_text(encoding="utf-8"), encoding="utf-8")
        install_doc = (ROOT / "docs/install.md").read_text(encoding="utf-8")
        self.assertIn("Node.js 18 or later", install_doc)
        preload = self.dir / "old-node.cjs"
        for fake_version in ("16.20.2", "17.9.1", ""):
            expected = fake_version or "unknown"
            preload.write_text(
                "Object.defineProperty(process, 'versions', { value: { ...process.versions, node: "
                f"{json.dumps(fake_version)} }}, configurable: true }});\n",
                encoding="utf-8",
            )
            ran = subprocess.run(
                ["node", "--require", str(preload), str(launcher), "status"],
                capture_output=True,
                text=True,
                timeout=30,
                check=False,
            )
            self.assertEqual(ran.returncode, 10, fake_version)
            self.assertEqual(ran.stdout, "")
            self.assertEqual(
                ran.stderr,
                f"openusage: Node.js 18 or newer is required (found {expected}). Upgrade Node.js and retry.\n",
            )

    def test_live_npm_upgrade_hands_off_the_socket_on_restart(self):
        import socket

        home = self.dir / "home"
        home.mkdir(mode=0o700)
        workspace = home / "data/app.openusage.desktop/workspace"
        workspace.mkdir(parents=True)
        db = workspace / "openusage.db"
        original = b"synthetic workspace\x00" * 256
        db.write_bytes(original)
        prefix = self.dir / "install"
        env = {"HOME": str(home), "PATH": os.environ["PATH"], "XDG_DATA_HOME": str(home / "data"),
               "npm_config_cache": str(home / "cache")}
        packages = []
        for marker, version in (("old", "0.1.0-test"), ("new", "0.2.0-test")):
            self.background.write_text(f"""#!/usr/bin/python3
import socket, sys
with open(__file__, 'rb') as binary, open(sys.argv[1], 'rb') as db, socket.socket() as server:
    server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    server.bind(('127.0.0.1', int(sys.argv[2])))
    server.listen()
    print(server.getsockname()[1], flush=True)
    while True:
        with server.accept()[0] as client:
            if client.recv(1) == b'q':
                break
            binary.seek(0)
            db.seek(0)
            client.sendall(b'{marker}' + binary.read() + db.read())
""")
            out = self.dir / marker
            result = self.run_script(out, version=version)
            self.assertEqual(result.returncode, 0, result.stderr)
            packages.append(([out / name for name in json.loads(result.stdout)["tarballs"]],
                             self.background.read_bytes()))

        def install(index):
            subprocess.run(["npm", "install", "--global", "--prefix", prefix, "--offline",
                            "--no-audit", "--no-fund", *packages[index][0]], env=env, cwd=home,
                           check=True, timeout=60, stdout=subprocess.DEVNULL)

        installed = prefix / "lib/node_modules/@openusage/linux-x64/bin/openusage-background"
        port = 0
        install(0)
        for index, marker in enumerate((b"old", b"new")):
            with subprocess.Popen([installed, db, str(port)], env=env, cwd=home,
                                  stdout=subprocess.PIPE) as process:
                try:
                    self.assertTrue(select.select([process.stdout], [], [], 5)[0], "startup timeout")
                    bound = int(process.stdout.readline())
                    if port:
                        self.assertEqual(bound, port)
                    port = bound

                    def probe():
                        with socket.create_connection(("127.0.0.1", port), timeout=5) as client:
                            client.sendall(b'p')
                            with client.makefile("rb") as response:
                                self.assertEqual(response.read(), marker + packages[index][1] + original)
                        self.assertEqual(db.read_bytes(), original)

                    probe()
                    if index == 0:
                        install(1)
                        self.assertEqual(installed.read_bytes(), packages[1][1])
                        probe()
                    with socket.create_connection(("127.0.0.1", port), timeout=5) as client:
                        client.sendall(b'q')
                    self.assertEqual(process.wait(timeout=5), 0)
                finally:
                    if process.poll() is None:
                        process.kill()
            self.assertEqual(db.read_bytes(), original)

    def test_package_replacement_replaces_binaries_without_scripts_and_preserves_synthetic_data(self):
        """Offline package-replacement layout check (not a live running-app upgrade)."""
        import shutil

        home = self.dir / "home"
        data_dir = self.dir / "xdg-data"
        config_dir = self.dir / "xdg-config"
        workspace = data_dir / "app.openusage.desktop/workspace"
        workspace.mkdir(parents=True, mode=0o700)
        home.mkdir(mode=0o700)
        config_dir.mkdir(mode=0o700)
        sentinel_db = workspace / "openusage.db"
        sentinel_bytes = b"synthetic encrypted workspace sentinel bytes 2026"
        sentinel_db.write_bytes(sentinel_bytes)

        modules = self.dir / "upgrade" / "node_modules"
        env = {"PATH": os.environ["PATH"], "HOME": str(home), "XDG_DATA_HOME": str(data_dir),
               "XDG_CONFIG_HOME": str(config_dir), "TZ": "UTC"}
        for version, marker in (("0.1.0-test", "old"), ("0.2.0-test", "new")):
            self.cli.write_text(f'#!/bin/sh\necho "synthetic {marker} $*"\nexit 0\n')
            self.cli.chmod(0o755)
            out = self.dir / f"out-{marker}"
            result = self.run_script(out, version=version)
            self.assertEqual(result.returncode, 0, result.stderr)
            summary = json.loads(result.stdout)
            self.assertEqual(summary["version"], version)
            self.assertEqual(summary["tarballs"], [f"openusage-linux-x64-{version}.tgz", f"openusage-{version}.tgz"])
            if modules.exists():
                shutil.rmtree(modules)
            for tarball, folder in (
                (out / summary["tarballs"][0], modules / "@openusage/linux-x64"),
                (out / summary["tarballs"][1], modules / "openusage"),
            ):
                with tarfile.open(tarball) as archive:
                    manifest = json.load(archive.extractfile("package/package.json"))
                    self.assertEqual(manifest["version"], version)
                    self.assertNotIn("scripts", manifest)
                    self.assertEqual(manifest.get("engines", {"node": ">=18"})["node"], ">=18")
                    folder.mkdir(parents=True)
                    for member in archive.getmembers():
                        member.name = member.name.removeprefix("package/")
                        archive.extract(member, folder, filter="data")
            ran = subprocess.run(
                ["node", str(modules / "openusage/bin/openusage.js"), "--version"],
                env=env, capture_output=True, text=True, timeout=30, check=False,
            )
            self.assertEqual((ran.returncode, ran.stdout), (0, f"synthetic {marker} --version\n"))
            self.assertEqual(sentinel_db.read_bytes(), sentinel_bytes)


if __name__ == "__main__":
    unittest.main()
