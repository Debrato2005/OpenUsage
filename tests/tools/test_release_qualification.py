"""Slice 9 non-UI release qualification gates (SC-049, OU-WEB-010, R16, V37, OU-DIST-012)."""

from __future__ import annotations

import json
import os
import re
import subprocess
import tempfile
import tomllib
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

FORBIDDEN_THIRD_PARTY_DOMAINS = (
    "fonts.googleapis.com",
    "fonts.gstatic.com",
    "cdn.jsdelivr.net",
    "unpkg.com",
    "cdnjs.cloudflare.com",
    "googletagmanager.com",
    "google-analytics.com",
    "plausible.io",
    "posthog.com",
    "sentry.io",
    "segment.io",
    "mixpanel.com",
    "amplitude.com",
    "cloudflareinsights.com",
)

EXTERNAL_ASSET_HTML_RE = re.compile(
    r"""<(?:script|link|img|iframe|source|video|audio)\b[^>]*\b(?:src|href)\s*=\s*["']\s*(?:https?:)?//""",
    re.IGNORECASE,
)
CSS_EXTERNAL_IMPORT_RE = re.compile(
    r"""@import\s+(?:url\(\s*)?["']?\s*(?:https?:)?//""",
    re.IGNORECASE,
)
CSS_EXTERNAL_URL_RE = re.compile(
    r"""url\(\s*["']?\s*(?:https?:)?//""",
    re.IGNORECASE,
)


def find_third_party_asset_violations(path_label: str, text: str, *, is_css: bool = False) -> list[str]:
    violations: list[str] = []
    lower = text.lower()
    for domain in FORBIDDEN_THIRD_PARTY_DOMAINS:
        if domain in lower:
            violations.append(f"{path_label}: forbidden third-party domain {domain}")
    if is_css:
        if CSS_EXTERNAL_IMPORT_RE.search(text):
            violations.append(f"{path_label}: external CSS @import")
        if CSS_EXTERNAL_URL_RE.search(text):
            violations.append(f"{path_label}: external CSS url()")
    else:
        if EXTERNAL_ASSET_HTML_RE.search(text):
            violations.append(f"{path_label}: external HTML asset src/href")
    return violations


def check_csp_policy(label: str, policy: str, *, allow_ipc_localhost: bool = False) -> list[str]:
    issues: list[str] = []
    directives: dict[str, list[str]] = {}
    for raw in policy.split(";"):
        parts = raw.strip().split()
        if not parts:
            continue
        directives[parts[0].lower()] = parts[1:]
    if directives.get("default-src") != ["'none'"]:
        issues.append(f"{label}: default-src must be 'none'")
    if directives.get("frame-ancestors") != ["'none'"]:
        issues.append(f"{label}: frame-ancestors must be 'none'")
    for name, tokens in directives.items():
        for token in tokens:
            low = token.lower()
            if low in ("'unsafe-inline'", "'unsafe-eval'", "*"):
                issues.append(f"{label}: forbidden CSP token {token} in {name}")
            if low.startswith(("http:", "https:")):
                if allow_ipc_localhost and name == "connect-src" and low == "http://ipc.localhost":
                    continue
                issues.append(f"{label}: external origin {token} in {name}")
    return issues


def check_ccusage_attribution(label: str, text: str) -> list[str]:
    issues: list[str] = []
    if "https://github.com/ryoppippi/ccusage" not in text:
        issues.append(f"{label}: missing ccusage repository link")
    if not re.search(r"\bMIT\b", text):
        issues.append(f"{label}: missing MIT license mention")
    if not re.search(r"\bmodified\b|\bown\s+\[patches\]", text, re.IGNORECASE):
        issues.append(f"{label}: missing modified-with-patches notice")
    if "patches/ccusage" not in text:
        issues.append(f"{label}: missing patches/ccusage link")
    return issues


def check_local_manifest_names(root: Path) -> list[str]:
    """SC-049 local pre-flight: verify package, binary, identifier, and version consistency."""
    issues: list[str] = []
    pkg_json = json.loads((root / "package.json").read_text(encoding="utf-8"))
    tauri_conf = json.loads((root / "desktop/src-tauri/tauri.conf.json").read_text(encoding="utf-8"))
    cli_cargo = tomllib.loads((root / "crates/openusage-cli/Cargo.toml").read_text(encoding="utf-8"))
    desk_cargo = tomllib.loads((root / "desktop/src-tauri/Cargo.toml").read_text(encoding="utf-8"))
    package_npm = (root / "scripts/package-npm.py").read_text(encoding="utf-8")
    launcher = (root / "packaging/npm/openusage/bin/openusage.js").read_text(encoding="utf-8")

    versions = {
        "package.json": pkg_json.get("version"),
        "desktop/src-tauri/tauri.conf.json": tauri_conf.get("version"),
        "crates/openusage-cli/Cargo.toml": cli_cargo["package"]["version"],
        "desktop/src-tauri/Cargo.toml": desk_cargo["package"]["version"],
    }
    if len(set(versions.values())) != 1:
        issues.append(f"version mismatch across manifests: {versions}")

    if pkg_json.get("name") != "openusage":
        issues.append(f"package.json name must be 'openusage', got {pkg_json.get('name')!r}")
    if tauri_conf.get("productName") != "OpenUsage":
        issues.append(f"tauri.conf.json productName mismatch: {tauri_conf.get('productName')!r}")
    if tauri_conf.get("identifier") != "app.openusage.desktop":
        issues.append(f"tauri.conf.json identifier mismatch: {tauri_conf.get('identifier')!r}")
    cli_bins = [entry.get("name") for entry in cli_cargo.get("bin", [])]
    root_cargo = tomllib.loads((root / "Cargo.toml").read_text(encoding="utf-8"))
    members = set(root_cargo.get("workspace", {}).get("members", []))
    for required_member in ("desktop/src-tauri", "crates/openusage-cli"):
        if required_member not in members:
            issues.append(f"Cargo.toml missing workspace member {required_member}")
    if cli_bins != ["openusage"]:
        issues.append(f"crates/openusage-cli/Cargo.toml bin names mismatch: {cli_bins}")
    if cli_cargo["package"].get("publish") is not False:
        issues.append("crates/openusage-cli/Cargo.toml must keep publish = false until owner approval")
    if desk_cargo["package"].get("name") != "openusage-desktop":
        issues.append(f"desktop/src-tauri/Cargo.toml name mismatch: {desk_cargo['package'].get('name')!r}")
    for expected in ('"name": "openusage"', '"openusage-desktop"', '"openusage-ccusage"', '"openusage-codex"', '@openusage/{npm_name}'):
        if expected not in package_npm:
            issues.append(f"scripts/package-npm.py missing {expected}")
    if "'@openusage/linux-x64'" not in launcher or "'openusage'" not in launcher:
        issues.append("packaging/npm/openusage/bin/openusage.js missing expected package or binary name")
    return issues


def evaluate_collision_probe(report: dict[str, object]) -> list[str]:
    """SC-049 helper for evaluating live registry/binary probe output once owner checks run."""
    issues: list[str] = []
    for key in ("npm", "aur", "cratesIo", "installedBinary"):
        entry = report.get(key)
        if not isinstance(entry, dict):
            issues.append(f"{key}: missing probe entry")
            continue
        status = entry.get("status")
        if status == "collision":
            issues.append(f"{key}: name collision detected ({entry.get('owner') or 'unknown'})")
        elif status != "available":
            issues.append(f"{key}: unresolved probe status {status!r}")
    return issues


def locate_cli_binary() -> Path | None:
    explicit = os.environ.get("OPENUSAGE_CLI_BIN")
    if explicit:
        path = Path(explicit)
        if not path.is_file():
            raise FileNotFoundError(f"OPENUSAGE_CLI_BIN not found: {path}")
        return path
    for candidate in (
        ROOT / "target/debug/openusage",
        ROOT / ".tools/build-target/debug/openusage",
    ):
        if candidate.is_file() and os.access(candidate, os.X_OK):
            return candidate
    return None


class ReleaseQualificationStaticTests(unittest.TestCase):
    def test_sc049_manifest_names_and_versions_are_consistent(self):
        self.assertEqual(check_local_manifest_names(ROOT), [])

    def test_sc049_collision_probe_evaluator_flags_conflicts_and_accepts_clear(self):
        clear = {
            "npm": {"status": "available"},
            "aur": {"status": "available"},
            "cratesIo": {"status": "available"},
            "installedBinary": {"status": "available"},
        }
        self.assertEqual(evaluate_collision_probe(clear), [])
        colliding = {**clear, "installedBinary": {"status": "collision", "owner": "other-package"}}
        issues = evaluate_collision_probe(colliding)
        self.assertEqual(issues, ["installedBinary: name collision detected (other-package)"])

    def test_ou_web_010_zero_third_party_assets_in_html_css_and_public_pages(self):
        html_files = [
            ROOT / "desktop/index.html",
            ROOT / "desktop/panel.html",
            ROOT / "apps/web/index.html",
            ROOT / "website/leaderboard/src/public-page.mjs",
        ]
        css_files = sorted(
            path
            for base in (ROOT / "desktop/src", ROOT / "apps/web/src", ROOT / "website")
            if base.exists()
            for path in base.rglob("*.css")
        )
        self.assertGreater(len(css_files), 0)
        violations: list[str] = []
        for path in html_files:
            violations.extend(find_third_party_asset_violations(str(path.relative_to(ROOT)), path.read_text(encoding="utf-8")))
        for path in css_files:
            violations.extend(
                find_third_party_asset_violations(str(path.relative_to(ROOT)), path.read_text(encoding="utf-8"), is_css=True)
            )
        self.assertEqual(violations, [])

    def test_ou_web_010_static_scanner_catches_injected_external_assets_and_bad_csp(self):
        self.assertTrue(
            find_third_party_asset_violations(
                "index.html", '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter">'
            )
        )
        self.assertTrue(
            find_third_party_asset_violations("index.html", '<script src="//cdn.example.invalid/a.js"></script>')
        )
        self.assertTrue(
            find_third_party_asset_violations("styles.css", '@import url("https://cdn.example.invalid/x.css");', is_css=True)
        )
        self.assertTrue(
            check_csp_policy("bad", "default-src 'self'; script-src 'self' 'unsafe-inline' *")
        )
        self.assertTrue(
            check_ccusage_attribution("README.md", "Uses ccusage under MIT.")
        )

    def test_ou_web_010_restrictive_csp_policies_are_configured(self):
        tauri_conf = json.loads((ROOT / "desktop/src-tauri/tauri.conf.json").read_text(encoding="utf-8"))
        self.assertEqual(
            check_csp_policy("tauri.conf.json", tauri_conf["app"]["security"]["csp"], allow_ipc_localhost=True),
            [],
        )
        public_page = (ROOT / "website/leaderboard/src/public-page.mjs").read_text(encoding="utf-8")
        match = re.search(r"'content-security-policy':\s*\"([^\"]+)\"", public_page)
        self.assertIsNotNone(match)
        self.assertEqual(check_csp_policy("public-page.mjs", match.group(1)), [])

        private_worker = (ROOT / "website/private-sync/src/worker.mjs").read_text(encoding="utf-8")
        worker_match = re.search(r"'content-security-policy':\s*\"([^\"]+)\"", private_worker)
        self.assertIsNotNone(worker_match)
        self.assertEqual(check_csp_policy("private-sync/worker.mjs", worker_match.group(1)), [])

    def test_v37_licenses_and_ccusage_credit_with_modified_notice(self):
        root_license = (ROOT / "LICENSE").read_text(encoding="utf-8")
        self.assertIn("Apache License", root_license)
        self.assertIn("Version 2.0", root_license)
        ccusage_license = (ROOT / "packaging/licenses/ccusage/LICENSE").read_text(encoding="utf-8")
        self.assertIn("MIT License", ccusage_license)
        issues: list[str] = []
        for rel in (
            "README.md",
            "desktop/src/settings/privacy.tsx",
            "apps/web/src/main.tsx",
            "website/leaderboard/src/public-page.mjs",
        ):
            issues.extend(check_ccusage_attribution(rel, (ROOT / rel).read_text(encoding="utf-8")))
        self.assertEqual(issues, [])


class UninstallIntegrationsCliTests(unittest.TestCase):
    def test_ou_dist_012_uninstall_removes_owned_integrations_and_keeps_data_and_user_files(self):
        binary = locate_cli_binary()
        if binary is None:
            self.skipTest("Set OPENUSAGE_CLI_BIN (or build openusage) to run the real CLI uninstall test.")
        with tempfile.TemporaryDirectory(prefix="openusage-at126-uninstall-") as tmp:
            root = Path(tmp)
            home = root / "home"
            data = root / "xdg-data"
            config = root / "xdg-config"
            state = root / "xdg-state"
            cache = root / "xdg-cache"
            runtime = root / "xdg-runtime"
            claude = home / ".claude"
            apps = data / "applications"
            autostart = config / "autostart"
            workspace = data / "app.openusage.desktop/workspace"
            for directory in (home, data, config, state, cache, runtime, claude, apps, autostart, workspace):
                directory.mkdir(parents=True, exist_ok=True, mode=0o700)

            owned_launcher = apps / "app.openusage.desktop.desktop"
            owned_launcher.write_text("[Desktop Entry]\nName=OpenUsage\nX-OpenUsage-Launcher=1\n", encoding="utf-8")
            unmarked_desktop = apps / "user-custom.desktop"
            unmarked_desktop.write_text("[Desktop Entry]\nName=Custom\n", encoding="utf-8")
            owned_autostart = autostart / "app.openusage.desktop.desktop"
            owned_autostart.write_text("[Desktop Entry]\nName=OpenUsage\nX-OpenUsage-Autostart=1\n", encoding="utf-8")

            original_settings = b'{ "theme": "dark", "statusLine": { "type": "command", "command": "/bin/cat" } }\n'
            (claude / ".openusage-settings.raw.backup").write_bytes(original_settings)
            (claude / ".openusage-claude-hook-backup.json").write_text(
                '{"type":"command","command":"/bin/cat"}', encoding="utf-8"
            )
            (claude / "settings.json").write_text(
                json.dumps({
                    "theme": "dark",
                    "statusLine": {
                        "type": "command",
                        "command": "/usr/bin/openusage capture claude --profile default --chain /bin/cat",
                    },
                }),
                encoding="utf-8",
            )
            sentinel_db = workspace / "openusage.db"
            sentinel_bytes = b"synthetic saved workspace bytes preserved on uninstall"
            sentinel_db.write_bytes(sentinel_bytes)

            env = {
                "PATH": "/usr/bin:/bin",
                "HOME": str(home),
                "XDG_DATA_HOME": str(data),
                "XDG_CONFIG_HOME": str(config),
                "XDG_STATE_HOME": str(state),
                "XDG_CACHE_HOME": str(cache),
                "XDG_RUNTIME_DIR": str(runtime),
                "CLAUDE_CONFIG_DIR": str(claude),
                "TZ": "UTC",
            }
            first = subprocess.run(
                [str(binary), "uninstall", "--integrations", "--json"],
                env=env, capture_output=True, text=True, timeout=20, check=False,
            )
            self.assertEqual(first.returncode, 0, first.stderr)
            payload = json.loads(first.stdout)
            self.assertTrue(payload["dataPreserved"])
            self.assertEqual(len(payload["removed"]), 3)
            self.assertFalse(owned_launcher.exists())
            self.assertFalse(owned_autostart.exists())
            self.assertTrue(unmarked_desktop.exists())
            self.assertEqual((claude / "settings.json").read_bytes(), original_settings)
            self.assertFalse((claude / ".openusage-settings.raw.backup").exists())
            self.assertFalse((claude / ".openusage-claude-hook-backup.json").exists())
            self.assertEqual(sentinel_db.read_bytes(), sentinel_bytes)

            second = subprocess.run(
                [str(binary), "uninstall", "--integrations", "--json"],
                env=env, capture_output=True, text=True, timeout=20, check=False,
            )
            self.assertEqual(second.returncode, 0, second.stderr)
            self.assertEqual(json.loads(second.stdout), {"removed": [], "dataPreserved": True})
            self.assertEqual(sentinel_db.read_bytes(), sentinel_bytes)


if __name__ == "__main__":
    unittest.main()
