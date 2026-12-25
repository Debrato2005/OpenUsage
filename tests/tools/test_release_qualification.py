"""Slice 9 non-UI release qualification gates (SC-049 offline, OU-WEB-010, R16, V37)."""

from __future__ import annotations

import json
import os
import re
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
    r"""<(?:script|link|img|iframe|source|video|audio)\b[^>]*\b(?:src|href)\s*=\s*(?:["']\s*)?(?:[a-z][a-z0-9+.-]*:)?//""",
    re.IGNORECASE,
)
HTML_STYLE_BLOCK_RE = re.compile(r"""<style\b[^>]*>(.*?)</style>""", re.IGNORECASE | re.DOTALL)
CSS_EXTERNAL_IMPORT_RE = re.compile(
    r"""@import\s+(?:url\(\s*)?["']?\s*(?:[a-z][a-z0-9+.-]*:)?//""",
    re.IGNORECASE,
)
CSS_EXTERNAL_URL_RE = re.compile(
    r"""url\(\s*["']?\s*(?:[a-z][a-z0-9+.-]*:)?//""",
    re.IGNORECASE,
)

ALLOWED_CSP_DIRECTIVES = frozenset({
    "default-src",
    "script-src",
    "style-src",
    "img-src",
    "font-src",
    "connect-src",
    "object-src",
    "frame-src",
    "frame-ancestors",
    "base-uri",
    "form-action",
})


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
        for style_body in HTML_STYLE_BLOCK_RE.findall(text):
            if CSS_EXTERNAL_IMPORT_RE.search(style_body):
                violations.append(f"{path_label}: external CSS @import inside <style>")
            if CSS_EXTERNAL_URL_RE.search(style_body):
                violations.append(f"{path_label}: external CSS url() inside <style>")
    return violations


def check_csp_policy(
    label: str,
    policy: str,
    *,
    allow_ipc_localhost: bool = False,
    allow_wasm_unsafe_eval: bool = False,
    allow_img_data: bool = False,
    allow_img_blob: bool = False,
) -> list[str]:
    """Allowlist-only CSP validator (OU-WEB-010, R16)."""
    issues: list[str] = []
    directives: dict[str, list[str]] = {}
    for raw in policy.split(";"):
        parts = raw.strip().split()
        if not parts:
            continue
        name = parts[0].lower()
        if name in directives:
            issues.append(f"{label}: duplicate CSP directive {name}")
        directives[name] = parts[1:]
    if directives.get("default-src") != ["'none'"]:
        issues.append(f"{label}: default-src must be 'none'")
    if directives.get("frame-ancestors") != ["'none'"]:
        issues.append(f"{label}: frame-ancestors must be 'none'")
    for name, tokens in directives.items():
        if name not in ALLOWED_CSP_DIRECTIVES:
            issues.append(f"{label}: unexpected CSP directive {name}")
            continue
        if not tokens:
            issues.append(f"{label}: empty CSP directive {name}")
            continue
        lowered = [t.lower() for t in tokens]
        if "'none'" in lowered and len(lowered) != 1:
            issues.append(f"{label}: 'none' must stand alone in {name}")
        allowed: set[str] = {"'self'", "'none'"}
        if name == "script-src" and allow_wasm_unsafe_eval:
            allowed.add("'wasm-unsafe-eval'")
        if name == "img-src":
            if allow_img_data:
                allowed.add("data:")
            if allow_img_blob:
                allowed.add("blob:")
        if name == "connect-src" and allow_ipc_localhost:
            allowed.update({"ipc:", "http://ipc.localhost"})
        for token, low in zip(tokens, lowered):
            if low not in allowed:
                issues.append(f"{label}: disallowed CSP token {token} in {name}")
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
    for expected in ('"name": "openusage"', '"openusage-desktop"', '"openusage-ccusage"', '@openusage/{npm_name}'):
        if expected not in package_npm:
            issues.append(f"scripts/package-npm.py missing {expected}")
    if "'@openusage/linux-x64'" not in launcher or "'openusage'" not in launcher:
        issues.append("packaging/npm/openusage/bin/openusage.js missing expected package or binary name")
    return issues


class ReleaseQualificationStaticTests(unittest.TestCase):
    def test_sc049_desktop_is_private(self):
        manifest = tomllib.loads((ROOT / "desktop/src-tauri/Cargo.toml").read_text())
        self.assertIs(manifest["package"].get("publish"), False, "desktop must set publish = false")

    def test_r4_npm_readme_states_minimum_node_version(self):
        readme = (ROOT / "packaging/npm/openusage/README.md").read_text()
        self.assertRegex(readme, r"(?i)\bnode(?:\.js)?\s+(?:>=\s*v?18\b|v?18(?:\+|\s+or\s+(?:newer|later|higher)))")

    def test_v4_tool_allowlists_come_from_the_catalog(self):
        catalog = ROOT / "crates/openusage-locallogs/sources/tools.json"
        ids = set(json.loads(catalog.read_text()))
        literal = r"""["'`]([a-z0-9_-]+)["'`]"""
        sequence = re.compile(rf"{literal}(?:\s*[,|]\s*{literal})+")
        copies = []
        excluded = {"node_modules", "target", "dist", "test", "tests", "fixtures", "generated"}
        for folder in ("crates", "desktop", "website", "apps", "packaging", "scripts"):
            for directory, dirs, files in os.walk(ROOT / folder):
                dirs[:] = [name for name in dirs if name not in excluded]
                for name in files:
                    path = Path(directory, name)
                    if path == catalog or path.suffix not in {".rs", ".js", ".mjs", ".ts", ".tsx", ".json", ".py"}:
                        continue
                    source = path.read_text()
                    if path.suffix == ".rs":
                        source = source.partition("#[cfg(test)]\nmod tests")[0]
                    for match in sequence.finditer(source):
                        # A new catalog entry must not hide yesterday's list. Short provider groups are legitimate.
                        found = set(re.findall(literal, match.group()))
                        if len(ids & found) >= max(8, len(ids) // 2):
                            line = source.count("\n", 0, match.start()) + 1
                            copies.append(f"{path.relative_to(ROOT)}:{line}")
        self.assertEqual(sorted(copies), [], "derive tool IDs from tools.json")

    def test_sc049_offline_manifest_names_and_versions_are_consistent(self):
        """Offline manifest consistency only; live registry availability stays an open release step."""
        self.assertEqual(check_local_manifest_names(ROOT), [])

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
            find_third_party_asset_violations("index.html", "<script src=https://evil.example/a.js></script>")
        )
        self.assertTrue(
            find_third_party_asset_violations("index.html", "<img src=https://evil.example/a.png>")
        )
        self.assertTrue(
            find_third_party_asset_violations(
                "index.html", '<style>@import url(https://evil.example/a.css);</style>'
            )
        )
        self.assertTrue(
            find_third_party_asset_violations(
                "index.html", '<style>@import "//x.example/b.css";</style>'
            )
        )
        self.assertTrue(
            find_third_party_asset_violations("styles.css", '@import url("https://cdn.example.invalid/x.css");', is_css=True)
        )
        self.assertEqual(
            find_third_party_asset_violations("index.html", '<script type="module" src="/src/main.tsx"></script>'),
            [],
        )
        base = "default-src 'none'; frame-ancestors 'none'; "
        for bad_directive in (
            "script-src 'self' cdn.jsdelivr.net",
            "img-src 'self' *.example.com",
            "script-src 'self' //x.example",
            "connect-src 'self' wss://evil.example",
            "script-src 'self' 'unsafe-inline' *",
            "script-src 'self' 'wasm-unsafe-eval'",
            "img-src 'self' data:",
            "img-src 'self' blob:",
            "connect-src ipc: http://ipc.localhost",
            "script-src 'none' 'self'",
        ):
            self.assertTrue(check_csp_policy("bad", base + bad_directive), bad_directive)
        self.assertEqual(
            check_csp_policy(
                "overview-root",
                base + "script-src 'self' 'wasm-unsafe-eval'",
                allow_wasm_unsafe_eval=True,
            ),
            [],
        )
        self.assertTrue(
            check_ccusage_attribution("README.md", "Uses ccusage under MIT.")
        )

    def test_ou_web_010_restrictive_csp_policies_are_configured(self):
        tauri_conf = json.loads((ROOT / "desktop/src-tauri/tauri.conf.json").read_text(encoding="utf-8"))
        self.assertEqual(
            check_csp_policy(
                "tauri.conf.json",
                tauri_conf["app"]["security"]["csp"],
                allow_ipc_localhost=True,
                allow_img_blob=True,
            ),
            [],
        )
        public_page = (ROOT / "website/leaderboard/src/public-page.mjs").read_text(encoding="utf-8")
        match = re.search(r"'content-security-policy':\s*\"([^\"]+)\"", public_page)
        self.assertIsNotNone(match)
        self.assertEqual(check_csp_policy("public-page.mjs", match.group(1)), [])

        private_worker = (ROOT / "website/private-sync/src/worker.mjs").read_text(encoding="utf-8")
        worker_match = re.search(r"'content-security-policy':\s*\"([^\"]+)\"", private_worker)
        self.assertIsNotNone(worker_match)
        worker_csp = worker_match.group(1)
        self.assertEqual(check_csp_policy("private-sync/worker.mjs", worker_csp, allow_img_data=True), [])
        root_csp = worker_csp.replace("script-src 'self'", "script-src 'self' 'wasm-unsafe-eval'")
        self.assertEqual(
            check_csp_policy(
                "private-sync/worker.mjs (/)",
                root_csp,
                allow_img_data=True,
                allow_wasm_unsafe_eval=True,
            ),
            [],
        )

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


if __name__ == "__main__":
    unittest.main()
