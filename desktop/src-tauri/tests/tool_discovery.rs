//! External desktop integration acceptance tests for tool discovery (`V1` / `V31` / `OU-LOG-001`),
//! per-root detection & scanner parity (`V2` / `OU-LOG-021` / `AT-111`), and Antigravity symlink
//! overlap deduplication (`AT-111/112` / `OU-DUP-008`).
//!
//! # Path table
//!
//! | Area / file | Existing tests | New tests (this slice) |
//! |---|---|---|
//! | `crates/openusage-locallogs/sources/tools.json` (18 tools, 31 roots) | `tools.rs` inline test; `catalog_discovery.rs` | `discovery_roots.rs` (`v2_*`, `v4_*`); `tool_discovery.rs` (`v1_*`, `v2_*`, `antigravity_symlink_*`) |
//! | `crates/openusage-locallogs/src/detect.rs` (`detect`, `honor_env_overrides`, `override_folders`, `marker_exists`, `push_resolved`) | `detect.rs` inline tests; `catalog_discovery.rs` (31 default + 31 single overrides) | `discovery_roots.rs::v2_comma_list_and_single_env_override_modes`, `v2_env_override_isolation_and_negative_markers`; `tool_discovery.rs::v2_antigravity_all_six_roots_detect_and_ingest_alone`, `v2_scanner_supported_roots_missing_from_catalog`, `antigravity_symlink_overlap_across_six_roots_dedupes_and_preserves_records` |
//! | `crates/openusage-locallogs/src/runner.rs` (`scan`, `scan_sessions`, `scan_hours`, `run_roots`, `valid_resolved_folder`) | `runner.rs` inline tests; `pinned_binary.rs` (claude/codex) | `tool_discovery.rs::v1_all_18_tools_auto_discover_and_ingest_without_consent_click` |
//! | `crates/openusage-locallogs/src/grouped.rs` (`scan_grouped`, `scan_grouped_with_cancellation`) | `grouped/tests.rs`; `pinned_binary.rs` (empty dir markers) | `tool_discovery.rs::v1_all_18_tools_auto_discover_and_ingest_without_consent_click`, `v2_antigravity_all_six_roots_detect_and_ingest_alone`, `antigravity_symlink_overlap_across_six_roots_dedupes_and_preserves_records` |
//! | `desktop/src-tauri/src/local_logs.rs` (`user_home`, `detect_user_home`, `load_local_logs`, `load_local_log_tool_status`, `LocalLogWorker`, `inspect_group_paths`) | `local_logs.rs` inline tests (claude/codex consent & fingerprint) | `tool_discovery.rs::v1_all_18_tools_auto_discover_and_ingest_without_consent_click`, `v1_grouped_tools_report_last_scan_at_utc_after_auto_scan`, `antigravity_symlink_overlap_across_six_roots_dedupes_and_preserves_records` |
//! | `desktop/src-tauri/src/workspace/local_logs.rs` (`register_new_log_tools`, `discovered_log_plan`, `scan_groups`, `validate_sources`) | `workspace/local_logs/tests.rs` | `tool_discovery.rs::v1_all_18_tools_auto_discover_and_ingest_without_consent_click` |
//! | `desktop/src-tauri/src/local_usage/scopes.rs` (`load_local_usage` combined + per-tool scopes) | `local_usage/scopes/tests.rs`; `launch_reads.rs` | `tool_discovery.rs::v1_all_18_tools_auto_discover_and_ingest_without_consent_click`, `antigravity_symlink_overlap_across_six_roots_dedupes_and_preserves_records` |
//! | `crates/openusage-cli/src/{doctor,report}.rs` | `doctor.rs` & `report.rs` inline tests (call `locallogs::detect` / `scan_grouped` / `scan_daily_roots`) | Covered via shared `locallogs::detect` + `scan_grouped` contracts |
//! | `crates/openusage-locallogs/src/capabilities.rs` (hardcoded 18 local-log tool entries) | none enforcing catalog derivation | `discovery_roots.rs::v4_no_hardcoded_local_log_tool_lists_outside_catalog` (expected RED) |
//! | `crates/openusage-board/src/protocol.rs:13` & `website/leaderboard/src/worker.mjs:10` | `tests/tools/test_release_qualification.py::test_v4_tool_allowlists_come_from_the_catalog` (now derive from `tools.json`) | `discovery_roots.rs::v4_no_hardcoded_local_log_tool_lists_outside_catalog` |
//! | `desktop/src-tauri/src/projects.rs:17` & `desktop/src/local-tools.ts:4-11` | none | Diagnostic inventory in `discovery_roots.rs::v4_no_hardcoded_local_log_tool_lists_outside_catalog` |
//! | Ordinary HOME → detect → scan_daily_roots / scan_grouped | catalog_discovery.rs marker checks | v2_isolated_catalog_ingestion (each default and override), v2_scanner_supported_roots_missing_from_catalog (four raw controls, including Goose sessions vs GOOSE_PATH_ROOT/data/sessions) |
//! | V31 Overview and AT-112 withdrawal | tests/native/local-log-consent.mjs:120, workspace/tests/consent_restart.rs:93,98 and repair #2 | v1_all_18_tools_auto_discover_and_ingest_without_consent_click checks first launch and restart |
//! | Grouped persistence → fingerprint → status | local_periods.rs:837–855 inserts scan roots without stamping log_sources, local_logs.rs:883,2093 consumes those stamps. OU-UI-031 concerns refresh. | v1_grouped_tools_report_last_scan_at_utc_after_auto_scan checks every saved source including two distinct Antigravity roots |
//! | Capability registration when tools.json grows | provider records may name provider IDs | discovery_roots.rs::v4_capabilities_follow_catalog_growth |
//!
//! Keep separate from paused `SC-071` (Rule 8 hold unchanged).
#![cfg(all(unix, feature = "native-test"))]

use openusage_desktop::{
    local_logs::{load_local_log_tool_status, load_local_logs},
    local_usage::load_local_usage,
    service::{Memory, Operation, WorkspaceService},
};
use openusage_locallogs::{
    DEFAULT_MAX_OUTPUT, GroupedScanRequest, detect, enabled_tools, pinned_sha256_here,
    scan_grouped, sha256_hex, tool as catalog_tool,
};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, BTreeSet},
    env, fs,
    os::unix::fs::{PermissionsExt, symlink},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant},
};

const CHILD_ENV: &str = "OU_TOOL_DISCOVERY_CHILD";

const HOME_ENV: &str = "OU_TOOL_DISCOVERY_HOME";
const DATA_ENV: &str = "OU_TOOL_DISCOVERY_DATA";
const RANGE_SINCE: &str = "2026-05-01";
const RANGE_UNTIL: &str = "2026-11-30";

fn fixtures_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../crates/openusage-locallogs/tests/fixtures")
}

fn pinned_binary() -> PathBuf {
    let raw = env::var_os("OPENUSAGE_NATIVE_CCUSAGE")
        .or_else(|| env::var_os("OPENUSAGE_CCUSAGE_BIN"))
        .expect("acceptance requires OPENUSAGE_NATIVE_CCUSAGE or OPENUSAGE_CCUSAGE_BIN");
    let path = PathBuf::from(raw);
    assert!(
        path.is_absolute(),
        "scanner path must be absolute: {path:?}"
    );
    let expected = pinned_sha256_here().expect("pinned digest required on Linux x86_64");
    let bytes = fs::read(&path).expect("read pinned scanner binary");
    assert_eq!(
        sha256_hex(&bytes),
        expected,
        "OPENUSAGE_NATIVE_CCUSAGE does not match pinned digest"
    );
    path
}

fn private_tempdir() -> tempfile::TempDir {
    tempfile::Builder::new()
        .permissions(fs::Permissions::from_mode(0o700))
        .tempdir()
        .unwrap()
}

fn copy_tree(from: &Path, to: &Path) {
    fs::create_dir_all(to).unwrap();
    for entry in fs::read_dir(from).unwrap() {
        let entry = entry.unwrap();
        let target = to.join(entry.file_name());
        if entry.file_type().unwrap().is_dir() {
            copy_tree(&entry.path(), &target);
        } else {
            fs::copy(entry.path(), &target).unwrap();
        }
    }
}

fn pb_varint(mut value: u64, out: &mut Vec<u8>) {
    while value > 127 {
        out.push(((value & 0x7f) as u8) | 0x80);
        value >>= 7;
    }
    out.push(value as u8);
}

fn pb_num(field: u64, value: u64) -> Vec<u8> {
    let mut out = Vec::new();
    pb_varint(field << 3, &mut out);
    pb_varint(value, &mut out);
    out
}

fn pb_blob(field: u64, bytes: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    pb_varint((field << 3) | 2, &mut out);
    pb_varint(bytes.len() as u64, &mut out);
    out.extend_from_slice(bytes);
    out
}

fn write_antigravity_db(path: &Path, response_id: &str) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    let conn = rusqlite::Connection::open(path).unwrap();
    conn.execute_batch(
        "CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB NOT NULL);
         CREATE TABLE steps (idx INTEGER PRIMARY KEY, metadata BLOB);
         CREATE TABLE trajectory_metadata_blob (data BLOB);",
    )
    .unwrap();
    let mut usage = Vec::new();
    usage.extend(pb_num(
        2,
        if response_id == "response-b" {
            157
        } else {
            100
        },
    ));
    usage.extend(pb_num(3, 25));
    usage.extend(pb_num(4, 5));
    usage.extend(pb_num(5, 10));
    usage.extend(pb_num(9, 5));
    usage.extend(pb_num(10, 20));
    usage.extend(pb_blob(11, response_id.as_bytes()));
    let mut ts = Vec::new();
    ts.extend(pb_num(1, 1_780_000_000));
    ts.extend(pb_num(2, 0));
    let mut inner = Vec::new();
    inner.extend(pb_blob(4, &usage));
    inner.extend(pb_blob(9, &pb_blob(4, &ts)));
    inner.extend(pb_blob(19, b"gemini-2.5-pro"));
    let metadata = pb_blob(1, &inner);
    conn.execute(
        "INSERT INTO gen_metadata VALUES (?, ?)",
        rusqlite::params![1i64, metadata],
    )
    .unwrap();
}

fn remaining_inputs() -> Value {
    let raw = fs::read(fixtures_dir().join("remaining-tools/inputs.json")).unwrap();
    serde_json::from_slice(&raw).unwrap()
}

fn remaining_expected() -> Value {
    let raw = fs::read(fixtures_dir().join("remaining-tools/expected.json")).unwrap();
    serde_json::from_slice(&raw).unwrap()
}

fn populate_agent_fixture(folder: &Path, fixture: &Value) {
    fs::create_dir_all(folder).unwrap();
    for (rel, content) in fixture["files"].as_object().unwrap() {
        let dest = folder.join(rel);
        fs::create_dir_all(dest.parent().unwrap()).unwrap();
        fs::write(
            dest,
            format!("{}\n", serde_json::to_string(content).unwrap()),
        )
        .unwrap();
    }
    for (rel, db_spec) in fixture["databases"].as_object().unwrap() {
        let dest = folder.join(rel);
        if db_spec.get("protobuf").and_then(Value::as_bool) == Some(true) {
            write_antigravity_db(&dest, "response-a");
            continue;
        }
        fs::create_dir_all(dest.parent().unwrap()).unwrap();
        let conn = rusqlite::Connection::open(&dest).unwrap();
        conn.execute_batch(db_spec["sql"].as_str().unwrap())
            .unwrap();
        if let Some(message) = db_spec.get("message") {
            let text = serde_json::to_string(message).unwrap();
            conn.execute(
                "INSERT INTO message VALUES (?, ?, ?)",
                rusqlite::params!["message-z", "session-z", text],
            )
            .unwrap();
        }
    }
}

fn expected_all_18_totals() -> BTreeMap<String, u128> {
    let mut totals = BTreeMap::new();
    let legacy_raw = fs::read(fixtures_dir().join("ccusage-20.0.48-daily-by-agent.json")).unwrap();
    let legacy: Value = serde_json::from_slice(&legacy_raw).unwrap();
    for day in legacy["daily"].as_array().unwrap() {
        for agent in day["agents"].as_array().unwrap() {
            let id = agent["agent"].as_str().unwrap().to_owned();
            let tokens = u128::from(agent["totalTokens"].as_u64().unwrap());
            *totals.entry(id).or_default() += tokens;
        }
    }
    let expected = remaining_expected();
    for (id, data) in expected.as_object().unwrap() {
        let tokens = u128::from(data["daily"]["totals"]["totalTokens"].as_u64().unwrap());
        totals.insert(id.clone(), tokens);
    }
    assert_eq!(totals.len(), 18);
    totals
}

fn populate_all_18_default_home(home: &Path) {
    let fixtures = fixtures_dir();
    copy_tree(&fixtures.join("home/.claude"), &home.join(".claude"));
    copy_tree(&fixtures.join("codex"), &home.join(".codex"));
    let inputs = remaining_inputs();
    for tool in enabled_tools() {
        if let Some(fixture) = inputs.get(&tool.id) {
            let folder = home.join(&tool.roots[0].path);
            populate_agent_fixture(&folder, fixture);
        }
    }
}

fn complete_child() {
    println!("OU_COMPLETED:{}", thread::current().name().unwrap());
}

fn check_child(test_name: &str, output: std::process::Output) {
    let stdout = String::from_utf8_lossy(&output.stdout);
    assert!(
        output.status.success()
            && stdout
                .lines()
                .any(|l| l == format!("OU_COMPLETED:{test_name}")),
        "{test_name} did not complete: {stdout} {}",
        String::from_utf8_lossy(&output.stderr)
    );
    eprintln!("completed {test_name}: {stdout}");
}

fn run_desktop_child(test_name: &str, binary: &Path, home: &Path, data: &Path, expected: u64) {
    let bus_dir = private_tempdir();
    let no_bus = format!("unix:path={}/no-bus", bus_dir.path().display());
    let output = Command::new(env::current_exe().unwrap())
        .env_clear()
        .current_dir(home)
        .env("HOME", home)
        .env("TZ", "UTC")
        .env("XDG_RUNTIME_DIR", bus_dir.path())
        .env("DBUS_SESSION_BUS_ADDRESS", &no_bus)
        .env("XDG_DATA_HOME", bus_dir.path().join("data"))
        .env("XDG_CONFIG_HOME", bus_dir.path().join("config"))
        .env("XDG_CACHE_HOME", bus_dir.path().join("cache"))
        .env("OPENUSAGE_NATIVE_LOG_HOME", home)
        .env("OPENUSAGE_NATIVE_CCUSAGE", binary)
        .env(CHILD_ENV, "1")
        .env("OU_AG_EXPECTED", expected.to_string())
        .env(HOME_ENV, home)
        .env(DATA_ENV, data)
        .args(["--exact", test_name, "--nocapture"])
        .output()
        .unwrap();
    check_child(test_name, output);
}

fn wait_for_auto_scan(service: &WorkspaceService, deadline: Duration) -> (Value, Value) {
    let start = Instant::now();
    let mut transitions = Vec::new();
    let mut last_key = String::new();
    loop {
        let logs =
            serde_json::to_value(load_local_logs(Some(&json!({})), service).unwrap()).unwrap();
        let status =
            serde_json::to_value(load_local_log_tool_status(None, service).unwrap()).unwrap();
        let state = logs["scan"]["state"].as_str().unwrap_or("");
        let finished = logs["scan"]["lastScanAtUtc"].is_string();
        let failed = status["failedTools"].as_array().unwrap();
        let scanned = status["tools"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|entry| entry["lastScanAtUtc"].is_string())
            .count();
        let key = format!("{state}|{finished}|{scanned}|{}", failed.len());
        if key != last_key {
            transitions.push(format!("{:.2}s:{key}", start.elapsed().as_secs_f32()));
            last_key = key;
        }
        if state != "running" && (finished || !failed.is_empty()) {
            return (logs, status);
        }
        let idle_stuck = state == "idle"
            && !finished
            && failed.is_empty()
            && start.elapsed() > Duration::from_secs(15);
        assert!(
            !idle_stuck && start.elapsed() < deadline,
            "timed out waiting for automatic scan (state={state}, finished={finished}, transitions={transitions:?}, logs={logs}, status={status})"
        );
        thread::sleep(Duration::from_millis(100));
    }
}

fn run_pinned_raw_daily(binary: &Path, empty_home: &Path, env_pairs: &[(&str, &str)]) -> u64 {
    let mut cmd = Command::new(binary);
    cmd.args([
        "daily",
        "--json",
        "--offline",
        "--by-agent",
        "--no-color",
        "--mode",
        "calculate",
        "--timezone",
        "UTC",
    ])
    .env_clear()
    .current_dir(empty_home)
    .env("HOME", empty_home)
    .env("TZ", "UTC")
    .env("NO_COLOR", "1")
    .stdin(Stdio::null())
    .stderr(Stdio::piped())
    .stdout(Stdio::piped());
    for (k, v) in env_pairs {
        cmd.env(k, v);
    }
    let output = cmd.output().unwrap();
    assert!(
        output.status.success(),
        "pinned scanner exited {:?}: {}",
        output.status,
        String::from_utf8_lossy(&output.stderr)
    );
    let report: Value = serde_json::from_slice(&output.stdout).unwrap();
    report["totals"]["totalTokens"].as_u64().unwrap()
}

fn scan_antigravity(binary: &Path, folders: &[&Path]) -> u64 {
    scan_product(binary, "antigravity", folders)
}

fn scan_product(binary: &Path, tool: &str, folders: &[&Path]) -> u64 {
    // The production runner rejects simultaneous requests within one process.
    static SCAN: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _guard = SCAN.lock().unwrap();
    let empty = private_tempdir();
    if matches!(tool, "claude" | "codex") {
        let request = openusage_locallogs::ScanRequest {
            binary,
            expected_sha256: pinned_sha256_here().unwrap(),
            tool,
            folder: folders[0],
            empty_home: empty.path(),
            timezone: "UTC",
            since: None,
            timeout: Duration::from_secs(60),
            max_output: DEFAULT_MAX_OUTPUT,
        };
        return openusage_locallogs::scan_daily_roots(&request, folders)
            .unwrap()
            .iter()
            .map(|r| r.total_tokens)
            .sum();
    }
    let result = scan_grouped(&GroupedScanRequest {
        binary,
        expected_sha256: pinned_sha256_here().unwrap(),
        tool,
        folders,
        empty_home: empty.path(),
        timezone: "UTC",
        timeout: Duration::from_secs(60),
        max_output: DEFAULT_MAX_OUTPUT,
    })
    .unwrap();
    result.periods.iter().map(|p| p.total_tokens).sum()
}

fn tool_totals_map(view: &Value) -> BTreeMap<String, u128> {
    let totals: BTreeMap<_, _> = view["tools"]
        .as_array()
        .unwrap()
        .iter()
        .map(|entry| {
            let id = entry["tool"].as_str().unwrap().to_owned();
            let total = entry["totalTokens"]
                .as_str()
                .unwrap()
                .parse::<u128>()
                .unwrap();
            (id, total)
        })
        .collect();
    assert_eq!(
        totals.len(),
        view["tools"].as_array().unwrap().len(),
        "duplicate tool rows"
    );
    totals
}

/// `V1` / `V31` / `OU-LOG-001`: A brand-new workspace launched on a private `0700` synthetic home
/// containing minimal valid logs for all 18 catalog tools must require no consent click, grant
/// every detected tool automatically, scan all 18 without failure, ingest exact non-zero totals
/// matching the pinned fixtures, and preserve that state across restart.
#[test]
fn v1_all_18_tools_auto_discover_and_ingest_without_consent_click() {
    if env::var_os(CHILD_ENV).is_some() {
        let data = PathBuf::from(env::var_os(DATA_ENV).unwrap());
        let expected = expected_all_18_totals();
        let expected_ids: BTreeSet<String> = expected.keys().cloned().collect();
        let expected_sum: u128 = expected.values().sum();

        let service = WorkspaceService::start(Memory::default(), false);
        let bootstrap =
            serde_json::to_value(service.run(&data, Operation::Start, |_| {}).unwrap()).unwrap();
        assert_eq!(
            bootstrap["storage"].as_str(),
            Some("ready"),
            "workspace bootstrap must succeed: {bootstrap}"
        );
        assert_eq!(
            bootstrap["keyProtection"].as_str(),
            Some("key_file"),
            "isolated test must use private key file, never host keyring: {bootstrap}"
        );

        // First launch: zero calls to save_local_log_consent.
        let initial =
            serde_json::to_value(load_local_logs(Some(&json!({})), &service).unwrap()).unwrap();
        assert_eq!(
            initial["consentRequired"].as_bool(),
            Some(false),
            "OU-LOG-001 / V31: first launch must not require a consent screen: {initial}"
        );
        let initial_tools: BTreeMap<String, (bool, bool)> = initial["tools"]
            .as_array()
            .unwrap()
            .iter()
            .map(|t| {
                (
                    t["tool"].as_str().unwrap().to_owned(),
                    (
                        t["detected"].as_bool().unwrap(),
                        t["granted"].as_bool().unwrap(),
                    ),
                )
            })
            .collect();
        assert_eq!(initial_tools.len(), 18, "all 18 catalog tools must appear");
        for id in &expected_ids {
            assert_eq!(
                initial_tools.get(id).copied(),
                Some((true, true)),
                "tool {id} must be detected and granted automatically"
            );
        }

        let (logs_after, status) = wait_for_auto_scan(&service, Duration::from_secs(180));
        assert!(
            logs_after["scan"]["lastScanAtUtc"].is_string(),
            "automatic scan must record scan.lastScanAtUtc: {logs_after}"
        );
        assert_eq!(
            status["failedTools"].as_array().unwrap(),
            &Vec::<Value>::new(),
            "automatic scan reported failed tools: {status}"
        );

        let range_req = json!({
            "since": RANGE_SINCE,
            "until": RANGE_UNTIL,
            "period": "day",
            "scope": "combined"
        });
        let combined =
            serde_json::to_value(load_local_usage(Some(&range_req), &service).unwrap()).unwrap();
        assert_eq!(combined["available"].as_bool(), Some(true));
        assert_eq!(combined["scope"], "combined");
        let got = tool_totals_map(&combined);
        assert_eq!(
            got, expected,
            "combined view must contain exact non-zero totals for all 18 tools"
        );
        assert_eq!(
            got.values().sum::<u128>(),
            expected_sum,
            "combined exact integer sum must match sum of all 18 tools"
        );

        // Check each per-tool scope matches individually too.
        let scopes: BTreeMap<String, String> = combined["scopes"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|s| {
                let kind = s["kind"].as_str()?;
                let tool = s["tool"].as_str()?;
                let id = s["id"].as_str()?;
                if kind == "grouped" || kind == "legacy" {
                    Some((tool.to_owned(), id.to_owned()))
                } else {
                    None
                }
            })
            .collect();
        for (tool, expected_total) in &expected {
            let scope_id = scopes
                .get(tool)
                .unwrap_or_else(|| panic!("missing scope for {tool} in {scopes:?}"));
            let single = serde_json::to_value(
                load_local_usage(
                    Some(&json!({
                        "since": RANGE_SINCE,
                        "until": RANGE_UNTIL,
                        "period": "day",
                        "scope": scope_id
                    })),
                    &service,
                )
                .unwrap(),
            )
            .unwrap();
            assert_eq!(single["scope"], scope_id.as_str());
            let single_map = tool_totals_map(&single);
            assert_eq!(single_map.len(), 1);
            assert_eq!(
                single_map.get(tool).copied(),
                Some(*expected_total),
                "per-tool scope {scope_id} mismatch"
            );
            assert!(*expected_total > 0, "{tool} fixture total must be non-zero");
        }
        assert!(service.quit(), "service must quit cleanly before restart");

        // Reopen: still no consent screen and all 18 totals persist.
        let reopened = WorkspaceService::start(Memory::default(), false);
        reopened.run(&data, Operation::Start, |_| {}).unwrap();
        let after =
            serde_json::to_value(load_local_logs(Some(&json!({})), &reopened).unwrap()).unwrap();
        assert_eq!(after["consentRequired"].as_bool(), Some(false));
        let persisted =
            serde_json::to_value(load_local_usage(Some(&range_req), &reopened).unwrap()).unwrap();
        assert_eq!(persisted["scope"], "combined");
        assert_eq!(tool_totals_map(&persisted), expected);
        assert!(reopened.quit(), "reopened service must quit cleanly");
        complete_child();
        return;
    }

    let binary = pinned_binary();
    let root = private_tempdir();
    let home = root.path().join("home");
    let data = root.path().join("app-data");
    fs::create_dir_all(&home).unwrap();
    fs::create_dir_all(&data).unwrap();
    fs::set_permissions(&data, fs::Permissions::from_mode(0o700)).unwrap();
    populate_all_18_default_home(&home);
    run_desktop_child(
        "v1_all_18_tools_auto_discover_and_ingest_without_consent_click",
        &binary,
        &home,
        &data,
        0,
    );
}

/// A single tool-level maximum must not hide a missing timestamp on a sibling root.
#[test]
fn v1_grouped_tools_report_last_scan_at_utc_after_auto_scan() {
    if env::var_os(CHILD_ENV).is_some() {
        let data = PathBuf::from(env::var_os(DATA_ENV).unwrap());
        let service = WorkspaceService::start(Memory::default(), false);
        let bootstrap =
            serde_json::to_value(service.run(&data, Operation::Start, |_| {}).unwrap()).unwrap();
        assert_eq!(bootstrap["storage"].as_str(), Some("ready"));
        assert_eq!(bootstrap["keyProtection"].as_str(), Some("key_file"));
        let (logs, status) = wait_for_auto_scan(&service, Duration::from_secs(180));
        assert!(logs["scan"]["lastScanAtUtc"].is_string());
        assert_eq!(
            status["failedTools"].as_array().unwrap(),
            &Vec::<Value>::new()
        );
        assert!(service.quit());
        let workspace = data.join("workspace");
        let key = openusage_keys::load_file_key(&workspace).unwrap().unwrap();
        let db = openusage_storage::Storage::open_read_only(&workspace.join("openusage.db"), &key)
            .unwrap();
        let sources = db.log_sources().unwrap();
        let home = PathBuf::from(env::var_os(HOME_ENV).unwrap());
        let expected: BTreeSet<_> = detect(&home)
            .into_iter()
            .map(|d| (d.tool.to_owned(), d.folder))
            .collect();
        assert_eq!(expected.len(), 19);
        assert_eq!(sources.len(), expected.len());
        assert_eq!(
            sources
                .iter()
                .map(|s| (s.tool.clone(), s.folder.clone()))
                .collect::<BTreeSet<_>>(),
            expected
        );
        let entries = status["tools"].as_array().unwrap();
        assert_eq!(entries.len(), 18);
        let finish = logs["scan"]["lastScanAtUtc"]
            .as_str()
            .unwrap()
            .parse::<jiff::Timestamp>()
            .unwrap();
        let scopes = db.local_tool_scopes().unwrap();
        assert_eq!(scopes.len(), 16);
        let mut missing = Vec::new();
        let mut latest = None;
        for source in sources {
            let entry = entries.iter().find(|e| e["tool"] == source.tool).unwrap();
            let stamp = source.last_scan_at_utc.as_deref();
            let observed = if matches!(source.tool.as_str(), "claude" | "codex") {
                stamp
            } else {
                let scan = &scopes
                    .iter()
                    .find(|s| s.tool == source.tool)
                    .unwrap()
                    .latest_scan;
                assert!(scan.source_ids.contains(&source.id));
                scan.observed_at_utc.parse::<jiff::Timestamp>().unwrap();
                Some(scan.observed_at_utc.as_str())
            };
            if stamp.is_none() || stamp != observed || stamp != entry["lastScanAtUtc"].as_str() {
                missing.push((source.tool, source.folder));
                continue;
            }
            let stamp = stamp.unwrap().parse::<jiff::Timestamp>().unwrap();
            latest = latest.max(Some(stamp));
        }
        assert!(
            missing.is_empty(),
            "missing or mismatched source/status timestamps: {missing:?}"
        );
        assert_eq!(latest, Some(finish));
        complete_child();
        return;
    }

    let binary = pinned_binary();
    let root = private_tempdir();
    let home = root.path().join("home");
    let data = private_tempdir();
    populate_all_18_default_home(&home);
    write_antigravity_db(
        &home.join(".gemini/antigravity-ide/conversations/session-b.db"),
        "response-b",
    );
    run_desktop_child(
        "v1_grouped_tools_report_last_scan_at_utc_after_auto_scan",
        &binary,
        &home,
        data.path(),
        0,
    );
}

/// `V2` / `OU-LOG-021` / `AT-111`: Each of the 6 Antigravity roots declared in `tools.json`
/// alone in its own synthetic home is detected and ingests exact non-zero usage via the pinned
/// scanner.
#[test]
fn v2_antigravity_all_six_roots_detect_and_ingest_alone() {
    let binary = pinned_binary();
    let antigravity = catalog_tool("antigravity").unwrap();
    assert_eq!(antigravity.roots.len(), 6);
    for root_spec in &antigravity.roots {
        let dir = private_tempdir();
        let home = dir.path().join("home");
        let root_path = home.join(&root_spec.path);
        write_antigravity_db(&root_path.join("conversations/session-a.db"), "response-a");
        let found = detect(&home);
        let canonical = root_path.canonicalize().unwrap();
        assert_eq!(
            found.len(),
            1,
            "root {} alone should yield 1 entry, got {found:?}",
            root_spec.path
        );
        assert_eq!(found[0].tool, "antigravity");
        assert_eq!(found[0].folder, canonical.to_str().unwrap());
        assert_eq!(
            scan_antigravity(&binary, &[canonical.as_path()]),
            140,
            "root {} alone should ingest 140 tokens",
            root_spec.path
        );
    }
}

fn isolated_child() -> bool {
    if env::var_os(CHILD_ENV).is_none() {
        return false;
    }
    assert!(env::var_os("OPENUSAGE_NATIVE_LOG_HOME").is_none());
    let home = PathBuf::from(env::var_os("HOME").unwrap());
    let folder = PathBuf::from(env::var_os("OU_FOLDER").unwrap())
        .canonicalize()
        .unwrap();
    let tool = env::var("OU_TOOL").unwrap();
    let expected = env::var("OU_TOTAL").unwrap().parse::<u64>().unwrap();
    let binary = pinned_binary();
    let found = detect(&home);
    // Exercise the runner even if discovery is broken, so a detection-only fix
    // cannot hide a mismatch between default and override layouts.
    let resolved = found
        .first()
        .map(|row| Path::new(&row.folder))
        .unwrap_or(&folder);
    let total = scan_product(&binary, &tool, &[resolved]);
    println!("{tool} detected={found:?} product={total} expected={expected}");
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].tool, tool);
    assert_eq!(Path::new(&found[0].folder), folder);
    assert_eq!(total, expected);
    complete_child();
    true
}

fn isolated_case(
    home: &Path,
    tool: &str,
    folder: &Path,
    variable: Option<(&str, &Path)>,
    expected: u64,
    raw: bool,
) -> Result<(), String> {
    let binary = pinned_binary();
    let current = thread::current();
    let name = current.name().unwrap();
    let mut child = Command::new(env::current_exe().unwrap());
    child
        .env_clear()
        .current_dir(home)
        .env("HOME", home)
        .env("TZ", "UTC")
        .env("OPENUSAGE_NATIVE_CCUSAGE", &binary)
        .env(CHILD_ENV, "1")
        .env("OU_FOLDER", folder)
        .env("OU_TOOL", tool)
        .env("OU_TOTAL", expected.to_string())
        .args(["--exact", name, "--nocapture"]);
    let mut overrides = Vec::new();
    if let Some((key, value)) = variable {
        child.env(key, value);
        overrides.push((key, value.to_str().unwrap()));
    }
    let control = raw.then(|| run_pinned_raw_daily(&binary, home, &overrides));
    let output = child.output().unwrap();
    let stdout = String::from_utf8_lossy(&output.stdout);
    let evidence = format!("{tool} {folder:?} {variable:?} raw={control:?} {stdout}");
    eprintln!("{evidence}");
    if !output.status.success()
        || !stdout.lines().any(|l| l == format!("OU_COMPLETED:{name}"))
        || control.is_some_and(|n| n != expected)
    {
        return Err(format!(
            "{evidence} {}",
            String::from_utf8_lossy(&output.stderr)
        ));
    }
    Ok(())
}

#[test]
fn v2_isolated_catalog_ingestion() {
    if isolated_child() {
        return;
    }
    let inputs = remaining_inputs();
    let totals = expected_all_18_totals();
    let mut gaps = Vec::new();
    for tool in enabled_tools() {
        for root in &tool.roots {
            for custom in [false, true] {
                let home = private_tempdir();
                let folder = home.path().join(if custom { "custom" } else { &root.path });
                match tool.id.as_str() {
                    "claude" => copy_tree(&fixtures_dir().join("home/.claude"), &folder),
                    "codex" => copy_tree(&fixtures_dir().join("codex"), &folder),
                    "opencode" if root.marker == "opencode.db" => {
                        let mut fixture = inputs["kilo"].clone();
                        let db = fixture["databases"]
                            .as_object_mut()
                            .unwrap()
                            .remove("kilo.db")
                            .unwrap();
                        fixture["databases"]["opencode.db"] = db;
                        populate_agent_fixture(&folder, &fixture);
                    }
                    id => populate_agent_fixture(&folder, &inputs[id]),
                }
                assert!(folder.join(&root.marker).exists());
                let variable =
                    custom.then(|| (tool.folder_variable.as_deref().unwrap(), folder.as_path()));
                if let Err(gap) = isolated_case(
                    home.path(),
                    &tool.id,
                    &folder,
                    variable,
                    totals[&tool.id].try_into().unwrap(),
                    custom && tool.id == "goose",
                ) {
                    gaps.push(gap);
                }
            }
        }
    }
    assert!(gaps.is_empty(), "{}", gaps.join("\n"));
}

#[test]
fn v2_scanner_supported_roots_missing_from_catalog() {
    if isolated_child() {
        return;
    }
    let inputs = remaining_inputs();
    let mut gaps = Vec::new();
    for (tool, relative, key, expected) in [
        ("goose", ".local/share/goose", None, 161),
        ("opencode", "xdg/opencode", Some("XDG_DATA_HOME"), 173),
        (
            "antigravity",
            "direct/conversations",
            Some("ANTIGRAVITY_DATA_DIR"),
            140,
        ),
        ("codebuff", "cb/projects", Some("CODEBUFF_DATA_DIR"), 162),
    ] {
        let home = private_tempdir();
        let folder = home.path().join(relative);
        let base = match tool {
            "antigravity" | "codebuff" => folder.parent().unwrap(),
            _ => &folder,
        };
        populate_agent_fixture(base, &inputs[tool]);
        if tool == "goose" {
            fs::rename(folder.join("data/sessions"), folder.join("sessions")).unwrap();
        }
        let variable = key.map(|k| {
            (
                k,
                if tool == "opencode" {
                    folder.parent().unwrap()
                } else {
                    folder.as_path()
                },
            )
        });
        if let Err(gap) = isolated_case(home.path(), tool, &folder, variable, expected, true) {
            gaps.push(gap);
        }
    }
    assert!(gaps.is_empty(), "{}", gaps.join("\n"));
}

/// `AT-111/112` / `OU-DUP-008`: Symlink overlap across the 6 Antigravity roots must neither
/// double-count nor falsely drop records in `detect()`, `scan_grouped()`, or desktop ingestion.
#[test]
fn antigravity_symlink_overlap_across_six_roots_dedupes_and_preserves_records() {
    if env::var_os(CHILD_ENV).is_some() {
        let data = PathBuf::from(env::var_os(DATA_ENV).unwrap());
        let expected_total: u128 = env::var("OU_AG_EXPECTED").unwrap().parse().unwrap();
        let service = WorkspaceService::start(Memory::default(), false);
        let bootstrap =
            serde_json::to_value(service.run(&data, Operation::Start, |_| {}).unwrap()).unwrap();
        assert_eq!(
            bootstrap["storage"].as_str(),
            Some("ready"),
            "workspace bootstrap must succeed: {bootstrap}"
        );
        assert_eq!(
            bootstrap["keyProtection"].as_str(),
            Some("key_file"),
            "isolated test must use private key file, never host keyring: {bootstrap}"
        );
        let initial =
            serde_json::to_value(load_local_logs(Some(&json!({})), &service).unwrap()).unwrap();
        assert_eq!(initial["consentRequired"].as_bool(), Some(false));
        assert!(
            initial["tools"].as_array().unwrap().iter().any(|t| {
                t["tool"] == "antigravity" && t["detected"] == true && t["granted"] == true
            }),
            "antigravity must be detected and granted automatically: {initial}"
        );
        let (_, status) = wait_for_auto_scan(&service, Duration::from_secs(90));
        assert_eq!(
            status["failedTools"].as_array().unwrap(),
            &Vec::<Value>::new(),
            "desktop scan failed: {status}"
        );
        let usage = serde_json::to_value(
            load_local_usage(
                Some(&json!({
                    "since": RANGE_SINCE,
                    "until": RANGE_UNTIL,
                    "period": "day",
                    "scope": "grouped:antigravity"
                })),
                &service,
            )
            .unwrap(),
        )
        .unwrap();
        assert_eq!(usage["scope"], "grouped:antigravity");
        let map = tool_totals_map(&usage);
        assert_eq!(map.len(), 1);
        assert_eq!(
            map.get("antigravity").copied(),
            Some(expected_total),
            "desktop antigravity total mismatch: {usage}"
        );
        assert!(service.quit());
        complete_child();
        return;
    }

    let binary = pinned_binary();
    let roots: Vec<&str> = catalog_tool("antigravity")
        .unwrap()
        .roots
        .iter()
        .map(|r| r.path.as_str())
        .collect();
    assert_eq!(roots.len(), 6);

    let run_desktop_ag = |home: &Path, expected_total: u64| {
        let data_dir = private_tempdir();
        run_desktop_child(
            "antigravity_symlink_overlap_across_six_roots_dedupes_and_preserves_records",
            &binary,
            home,
            data_dir.path(),
            expected_total,
        );
    };

    // Case A: All 5 sibling roots are symlinks pointing to `.gemini/antigravity`.
    {
        let dir = private_tempdir();
        let home = dir.path().join("home");
        let primary = home.join(roots[0]);
        write_antigravity_db(&primary.join("conversations/session-a.db"), "response-a");
        for sibling in &roots[1..] {
            let link = home.join(sibling);
            fs::create_dir_all(link.parent().unwrap()).unwrap();
            symlink(&primary, &link).unwrap();
        }
        let found = detect(&home);
        assert_eq!(
            found.len(),
            1,
            "sibling root symlinks must collapse to 1 canonical entry: {found:?}"
        );
        assert_eq!(
            found[0].folder,
            primary.canonicalize().unwrap().to_str().unwrap()
        );
        let folder_paths: Vec<&Path> = found.iter().map(|d| Path::new(&d.folder)).collect();
        assert_eq!(scan_antigravity(&binary, &folder_paths), 140);
        run_desktop_ag(&home, 140);
    }

    // Case B: 4 sibling roots are real dirs whose `conversations/` subdir symlinks to primary,
    //         while `.gemini/antigravity-ide/conversations/session-b.db` holds a distinct record.
    {
        let dir = private_tempdir();
        let home = dir.path().join("home");
        let primary = home.join(roots[0]);
        let primary_conv = primary.join("conversations");
        write_antigravity_db(&primary_conv.join("session-a.db"), "response-a");
        let ide_root = home.join(roots[2]);
        write_antigravity_db(&ide_root.join("conversations/session-b.db"), "response-b");
        for sibling in [roots[1], roots[3], roots[4], roots[5]] {
            let sib_root = home.join(sibling);
            fs::create_dir_all(&sib_root).unwrap();
            symlink(&primary_conv, sib_root.join("conversations")).unwrap();
        }
        let found = detect(&home);
        let found_set: BTreeSet<&str> = found.iter().map(|d| d.folder.as_str()).collect();
        assert!(found_set.contains(primary.canonicalize().unwrap().to_str().unwrap()));
        assert!(found_set.contains(ide_root.canonicalize().unwrap().to_str().unwrap()));
        let folder_paths: Vec<&Path> = found.iter().map(|d| Path::new(&d.folder)).collect();
        assert_eq!(
            scan_antigravity(&binary, &folder_paths),
            337,
            "symlinked conversations/ subdirs must neither double-count session-a nor drop session-b"
        );
        run_desktop_ag(&home, 337);
    }

    // Case C: Sibling real `conversations/alias.db` symlinked to primary `session-a.db`.
    {
        let dir = private_tempdir();
        let home = dir.path().join("home");
        let primary = home.join(roots[0]);
        let primary_db = primary.join("conversations/session-a.db");
        write_antigravity_db(&primary_db, "response-a");
        let sibling = home.join(roots[1]);
        let sib_conv = sibling.join("conversations");
        fs::create_dir_all(&sib_conv).unwrap();
        symlink(&primary_db, sib_conv.join("alias.db")).unwrap();
        let found = detect(&home);
        assert_eq!(found.len(), 2);
        let folder_paths: Vec<&Path> = found.iter().map(|d| Path::new(&d.folder)).collect();
        assert_eq!(
            scan_antigravity(&binary, &folder_paths),
            140,
            "symlinked DB file inside sibling root must not double-count or drop records"
        );
        run_desktop_ag(&home, 140);
    }
}
