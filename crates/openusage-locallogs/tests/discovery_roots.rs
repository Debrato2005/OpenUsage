//! External integration tests for catalog-driven local-log discovery rules (`V2` / `OU-LOG-021`)
//! and single-source catalog enforcement (`V4` / `OU-DES-011`).
//!
//! Existing coverage reused (not duplicated here):
//! - `crates/openusage-locallogs/tests/catalog_discovery.rs`: each of the 31 default roots and
//!   each single-folder `folderVariable` override alone (empty markers).
//! - `crates/openusage-locallogs/tests/pinned_binary.rs`: Claude/Codex ingestion, folder boundary
//!   refusals, empty-folder grouped scans for directory-marker agent tools.
//! - `tests/tools/test_release_qualification.py::test_v4_tool_allowlists_come_from_the_catalog`:
//!   contiguous literal sequence check (`>= max(8, len/2)`).
//!
//! This file adds:
//! - `RootMode::CommaList` vs `RootMode::Single` env-override parsing, trimming, dedup,
//!   relative-path rejection, and empty/whitespace/comma-only fallback across all 18 tools.
//! - Isolation checks: `OPENUSAGE_NATIVE_LOG_HOME` disables overrides; `home != $HOME` never
//!   inherits operator variables; missing or wrong-kind markers are never detected.
//! - V4 checks registration with a larger catalog and inventories production literals,
//!   including lists split across files. Provider-specific records may name their tools.
#![cfg(unix)]

use openusage_locallogs::{
    MarkerKind, detect, enabled_tools,
    tools::{Root, RootMode},
};
use std::{
    collections::{BTreeMap, BTreeSet},
    env, fs,
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
    process::Command,
};

fn private_tempdir() -> tempfile::TempDir {
    tempfile::Builder::new()
        .permissions(fs::Permissions::from_mode(0o700))
        .tempdir()
        .unwrap()
}

fn create_marker(folder: &Path, root: &Root) {
    fs::create_dir_all(folder).unwrap();
    if root.marker == "." {
        return;
    }
    let marker = folder.join(&root.marker);
    match root.kind {
        MarkerKind::Directory => fs::create_dir_all(&marker).unwrap(),
        MarkerKind::File => {
            fs::create_dir_all(marker.parent().unwrap()).unwrap();
            fs::write(&marker, b"").unwrap();
        }
    }
}

fn create_wrong_kind_marker(folder: &Path, root: &Root) {
    fs::create_dir_all(folder).unwrap();
    if root.marker == "." {
        return;
    }
    let marker = folder.join(&root.marker);
    fs::create_dir_all(marker.parent().unwrap()).unwrap();
    match root.kind {
        MarkerKind::Directory => fs::write(&marker, b"").unwrap(),
        MarkerKind::File => fs::create_dir_all(&marker).unwrap(),
    }
}

fn run_detect_child(
    test_name: &str,
    home: &Path,
    extra_env: &[(&str, &std::ffi::OsStr)],
) -> Vec<(String, String)> {
    let mut cmd = Command::new(env::current_exe().unwrap());
    cmd.env_clear()
        .current_dir(home)
        .env("HOME", home)
        .env("TZ", "UTC")
        .env("OU_DISCOVERY_CHILD", "1")
        .args(["--exact", test_name, "--nocapture"]);
    for (key, value) in extra_env {
        cmd.env(key, value);
    }
    let output = cmd.output().unwrap();
    assert!(
        output.status.success(),
        "child failed for {test_name}:\nstdout:\n{}\nstderr:\n{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    let stdout = String::from_utf8_lossy(&output.stdout);
    let line = stdout
        .lines()
        .find_map(|line| line.strip_prefix("OU_DETECT_JSON:"))
        .unwrap_or_else(|| panic!("missing OU_DETECT_JSON in child output:\n{stdout}"));
    serde_json::from_str(line).unwrap()
}

fn maybe_emit_child_detect() -> bool {
    if env::var_os("OU_DISCOVERY_CHILD").is_none() {
        return false;
    }
    let home = PathBuf::from(
        env::var_os("OU_DETECT_TARGET").unwrap_or_else(|| env::var_os("HOME").unwrap()),
    );
    let rows: Vec<(String, String)> = detect(&home)
        .into_iter()
        .map(|d| (d.tool.to_owned(), d.folder))
        .collect();
    println!("OU_DETECT_JSON:{}", serde_json::to_string(&rows).unwrap());
    true
}

#[test]
fn v2_comma_list_and_single_env_override_modes() {
    if maybe_emit_child_detect() {
        return;
    }
    let test_name = "v2_comma_list_and_single_env_override_modes";
    let mut failures = Vec::new();
    for tool in enabled_tools() {
        let var = tool.folder_variable.as_deref().unwrap();
        let root = &tool.roots[0];

        // 1. Empty, whitespace-only, and comma-only overrides fall back to catalog defaults.
        let dir = private_tempdir();
        let home = dir.path().join("home");
        let default_folder = home.join(&root.path);
        create_marker(&default_folder, root);
        let default_canon = default_folder
            .canonicalize()
            .unwrap()
            .to_str()
            .unwrap()
            .to_owned();
        let fallback_values: &[&str] = match tool.root_mode {
            RootMode::CommaList => &["", "   ", " , , "],
            RootMode::Single => &["", "   "],
        };
        for raw in fallback_values {
            let found = run_detect_child(test_name, &home, &[(var, raw.as_ref())]);
            let expected = vec![(tool.id.clone(), default_canon.clone())];
            if found != expected {
                failures.push(format!(
                    "{} fallback {var}={raw:?}: got {found:?}, expected {expected:?}",
                    tool.id
                ));
            }
        }

        // 2. CommaList splits, trims, skips empty/relative entries, and deduplicates canonical paths.
        //    Single keeps comma-containing values literally without splitting.
        let first = dir.path().join("root-a");
        let second = dir.path().join("root-b");
        create_marker(&first, root);
        create_marker(&second, root);
        create_marker(&home.join("relative/ignored"), root);
        let relative = run_detect_child(test_name, &home, &[(var, "relative/ignored".as_ref())]);
        assert!(
            relative.is_empty(),
            "{} accepted a relative folder: {relative:?}",
            tool.id
        );
        let joined = format!(
            "  {} , , relative/ignored , {} , {}  ",
            first.display(),
            second.display(),
            first.display()
        );
        let found = run_detect_child(test_name, &home, &[(var, joined.as_ref())]);
        match tool.root_mode {
            RootMode::CommaList => {
                let mut got: Vec<String> = found
                    .iter()
                    .filter(|(id, _)| id == &tool.id)
                    .map(|(_, path)| path.clone())
                    .collect();
                got.sort();
                let mut expected = vec![
                    first.canonicalize().unwrap().to_str().unwrap().to_owned(),
                    second.canonicalize().unwrap().to_str().unwrap().to_owned(),
                ];
                expected.sort();
                if got != expected || found.len() != 2 {
                    failures.push(format!(
                        "{} comma_list {var}: got {found:?}, expected {expected:?}",
                        tool.id
                    ));
                }
            }
            RootMode::Single => {
                if !found.is_empty() {
                    failures.push(format!(
                        "{} single {var} must not split commas: got {found:?}",
                        tool.id
                    ));
                }
                let literal = dir.path().join("literal,root");
                create_marker(&literal, root);
                let found_literal =
                    run_detect_child(test_name, &home, &[(var, literal.as_os_str())]);
                let expected = vec![(
                    tool.id.clone(),
                    literal.canonicalize().unwrap().to_str().unwrap().to_owned(),
                )];
                if found_literal != expected {
                    failures.push(format!(
                        "{} single literal comma {var}: got {found_literal:?}, expected {expected:?}",
                        tool.id
                    ));
                }
            }
        }
    }
    assert!(
        failures.is_empty(),
        "env-override mode failures:\n{}",
        failures.join("\n")
    );
}

#[test]
fn v2_env_override_isolation_and_negative_markers() {
    if maybe_emit_child_detect() {
        return;
    }
    let test_name = "v2_env_override_isolation_and_negative_markers";
    let mut failures = Vec::new();
    for tool in enabled_tools() {
        let var = tool.folder_variable.as_deref().unwrap();
        let root = &tool.roots[0];
        let dir = private_tempdir();
        let home = dir.path().join("home");
        let other_home = dir.path().join("other-home");
        let custom = dir.path().join("custom");
        fs::create_dir_all(&home).unwrap();
        fs::create_dir_all(&other_home).unwrap();
        create_marker(&custom, root);

        // OPENUSAGE_NATIVE_LOG_HOME set must disable env overrides.
        let found_native = run_detect_child(
            test_name,
            &home,
            &[
                (var, custom.as_os_str()),
                ("OPENUSAGE_NATIVE_LOG_HOME", home.as_os_str()),
            ],
        );
        if !found_native.is_empty() {
            failures.push(format!(
                "{} honored {var} despite OPENUSAGE_NATIVE_LOG_HOME: {found_native:?}",
                tool.id
            ));
        }

        // detect(other_home) when other_home != $HOME must never inherit operator env overrides.
        let found_other = run_detect_child(
            test_name,
            &home,
            &[
                (var, custom.as_os_str()),
                ("OU_DETECT_TARGET", other_home.as_os_str()),
            ],
        );
        if !found_other.is_empty() {
            failures.push(format!(
                "{} leaked {var} into non-HOME target: {found_other:?}",
                tool.id
            ));
        }

        // Missing marker and wrong-kind marker must not be detected.
        for candidate in &tool.roots {
            if candidate.marker == "." {
                continue;
            }
            let neg_dir = private_tempdir();
            let neg_home = neg_dir.path().join("home");
            let folder = neg_home.join(&candidate.path);
            fs::create_dir_all(&folder).unwrap();
            let found_empty = run_detect_child(test_name, &neg_home, &[]);
            if !found_empty.is_empty() {
                failures.push(format!(
                    "{} detected without marker {}: {found_empty:?}",
                    tool.id, candidate.marker
                ));
            }
            create_wrong_kind_marker(&folder, candidate);
            let found_wrong = run_detect_child(test_name, &neg_home, &[]);
            if !found_wrong.is_empty() {
                failures.push(format!(
                    "{} detected with wrong-kind marker {}: {found_wrong:?}",
                    tool.id, candidate.marker
                ));
            }
        }
    }
    assert!(
        failures.is_empty(),
        "isolation/marker failures:\n{}",
        failures.join("\n")
    );
}

fn strip_rust_inline_tests(source: &str) -> &str {
    let mut cut = source.len();
    for needle in [
        "\n#[cfg(test)]\nmod tests",
        "\n#[cfg(all(test, unix))]\nmod tests",
        "\n#[cfg(all(test, not(",
    ] {
        if let Some(pos) = source.find(needle) {
            cut = cut.min(pos);
        }
    }
    &source[..cut]
}

fn extract_quoted_literals(line: &str, ext: &str) -> Vec<String> {
    let bytes = line.as_bytes();
    let mut out = Vec::new();
    let mut i = 0;
    while i < bytes.len() {
        let quote = bytes[i];
        let is_quote = if ext == "rs" {
            quote == b'"'
        } else {
            quote == b'"' || quote == b'\'' || quote == b'`'
        };
        if is_quote {
            let start = i + 1;
            i += 1;
            while i < bytes.len() {
                if bytes[i] == b'\\' {
                    i += 2;
                    continue;
                }
                if bytes[i] == quote {
                    if let Ok(token) = std::str::from_utf8(&bytes[start..i]) {
                        out.push(token.to_owned());
                    }
                    i += 1;
                    break;
                }
                i += 1;
            }
        } else {
            i += 1;
        }
    }
    out
}

fn is_comment_line(trimmed: &str, ext: &str) -> bool {
    if ext == "py" {
        trimmed.starts_with('#')
    } else {
        trimmed.starts_with("//") || trimmed.starts_with("/*") || trimmed.starts_with('*')
    }
}

fn walk_prod_files(dir: &Path, catalog: &Path, out: &mut Vec<PathBuf>) {
    let excluded = [
        "node_modules",
        "target",
        "dist",
        "test",
        "tests",
        "fixtures",
        "generated",
        ".git",
        ".tools",
    ];
    if dir.is_symlink() {
        return;
    }
    let entries = fs::read_dir(dir).unwrap();
    let mut paths: Vec<PathBuf> = entries.map(|e| e.unwrap().path()).collect();
    paths.sort();
    for path in paths {
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if path.is_symlink() {
            continue;
        }
        if path.is_dir() {
            if !excluded.contains(&name) {
                walk_prod_files(&path, catalog, out);
            }
            continue;
        }
        if !path.is_file() || path == catalog || name == "tests.rs" {
            continue;
        }
        let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("");
        if matches!(ext, "rs" | "js" | "mjs" | "ts" | "tsx" | "json" | "py") {
            out.push(path);
        }
    }
}

// Compile the real capability builder against one extra catalog entry. This exercises
// registration even when a hand-maintained list is split across helper functions.
mod tools {
    use openusage_locallogs::Tool;
    use std::sync::LazyLock;

    pub fn tools() -> &'static [Tool] {
        static GROWN: LazyLock<Vec<Tool>> = LazyLock::new(|| {
            let mut definitions: std::collections::BTreeMap<String, serde_json::Value> =
                serde_json::from_str(include_str!("../sources/tools.json")).unwrap();
            let mut extra = definitions["amp"].clone();
            extra["name"] = "Synthetic discovery".into();
            extra["order"] = 250.into();
            extra["folderVariable"] = "SYNTHETIC_DISCOVERY_DIR".into();
            extra["roots"][0]["path"] = ".synthetic-discovery".into();
            definitions.insert("synthetic-discovery".into(), extra);
            let mut all: Vec<Tool> = definitions
                .into_iter()
                .map(|(id, v)| {
                    let mut tool: Tool = serde_json::from_value(v).unwrap();
                    tool.id = id;
                    tool
                })
                .collect();
            all.sort_by_key(|t| t.order);
            all
        });
        &GROWN
    }

    pub fn enabled_tools() -> impl Iterator<Item = &'static Tool> {
        tools().iter().filter(|t| t.enabled)
    }

    pub fn tool(id: &str) -> Option<&'static Tool> {
        tools().iter().find(|t| t.id == id)
    }
}

#[path = "../src/capabilities.rs"]
#[allow(dead_code)]
mod capabilities;

#[test]
fn v4_capabilities_follow_catalog_growth() {
    let record = capabilities::capability_record();
    let mut sources: Vec<_> = record
        .providers
        .iter()
        .flat_map(|p| p.log_sources.iter().map(String::as_str))
        .collect();
    sources.sort();
    let mut expected: Vec<_> = tools::enabled_tools().map(|t| t.id.as_str()).collect();
    expected.sort();
    assert_eq!(sources, expected);
    for tool in tools::enabled_tools() {
        let provider = record
            .providers
            .iter()
            .find(|p| p.log_sources.contains(&tool.id))
            .unwrap();
        let adapters: Vec<_> = provider
            .adapters
            .iter()
            .filter(|a| a.level == "local_log" && a.id == format!("{}-local-log", tool.id))
            .collect();
        assert_eq!(adapters.len(), 1, "{}", tool.id);
        assert_eq!(
            adapters[0].folders,
            tool.roots
                .iter()
                .map(|r| r.path.clone())
                .collect::<Vec<_>>()
        );
    }
}

#[test]
fn v4_no_hardcoded_local_log_tool_lists_outside_catalog() {
    let repo_root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap();
    let catalog = repo_root.join("crates/openusage-locallogs/sources/tools.json");
    let catalog_map: BTreeMap<String, serde_json::Value> =
        serde_json::from_str(&fs::read_to_string(&catalog).unwrap()).unwrap();
    let ids: BTreeSet<String> = catalog_map.into_keys().collect();
    // These IDs also identify independently defined providers. A provider record
    // is not evidence of a duplicated local-source registry.
    let providers = [
        "claude",
        "codex",
        "gemini",
        "antigravity",
        "copilot",
        "opencode",
        "grok",
        "kimi",
        "qwen",
        "droid",
    ];

    let mut files = Vec::new();
    for folder in [
        "crates",
        "desktop",
        "website",
        "apps",
        "packaging",
        "scripts",
    ] {
        walk_prod_files(&repo_root.join(folder), &catalog, &mut files);
    }

    let mut violations = Vec::new();
    let mut inventory = Vec::new();
    for path in files {
        let raw = fs::read_to_string(&path).unwrap();
        let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("");
        let source = if ext == "rs" {
            strip_rust_inline_tests(&raw)
        } else {
            &raw
        };
        let rel = path.strip_prefix(repo_root).unwrap().display().to_string();
        let mut by_id: BTreeMap<String, usize> = BTreeMap::new();
        for (idx, line) in source.lines().enumerate() {
            if is_comment_line(line.trim_start(), ext) {
                continue;
            }
            for token in extract_quoted_literals(line, ext) {
                if ids.contains(&token) {
                    by_id.entry(token.clone()).or_insert(idx + 1);
                    if providers.contains(&token.as_str()) {
                        continue;
                    }
                    // Parsing a known format or qualifying Pi does not register a source.
                    let usage = line.trim();
                    if token == "pi"
                        && [
                            "== \"pi\"",
                            "!= \"pi\"",
                            "\"pi\" =>",
                            "tool(\"pi\")",
                            "parse_agent_periods(\"pi\",",
                            "parse_agent_sessions(\"pi\",",
                        ]
                        .iter()
                        .any(|pattern| usage.contains(pattern))
                    {
                        continue;
                    }
                    if rel == "desktop/src-tauri/src/projects.rs"
                        && usage.starts_with("const TOOLS:")
                        && matches!(token.as_str(), "pi" | "zcode")
                    {
                        continue;
                    }
                    violations.push(format!("{rel}:{} manual local source {token}", idx + 1));
                }
            }
        }
        if by_id.len() >= 3 {
            let lines: Vec<String> = by_id
                .iter()
                .map(|(id, line)| format!("{id}@L{line}"))
                .collect();
            inventory.push(format!("{rel}: {} IDs: {}", by_id.len(), lines.join(", ")));
        }
    }

    let inventory_text = inventory.join("\n  ");
    assert!(
        violations.is_empty(),
        "OU-DES-011 / V4: hardcoded local-log tool lists outside tools.json:\n  {}\n\nClassified smaller (>=3 catalog IDs) production files for review:\n  {inventory_text}",
        violations.join("\n  ")
    );
}
