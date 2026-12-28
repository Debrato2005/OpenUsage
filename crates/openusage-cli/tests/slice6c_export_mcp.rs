//! Slice 6c. Local CSV & JSON export and conditional read-only stdio MCP.
//! AT-31, AT-42, AT-73, AT-94, AT-142, AT-148, OU-PORT-002, OU-UI-011, OU-DATA-016,
//! OU-DATA-022, OU-DATA-027, OU-HEAT-025, OU-CRYPT-009, OU-CRYPT-014, OU-SEC-012,
//! OU-SEC-018, OU-PROJ-003, OU-LOG-009, OU-SRC-007, OU-CLI-001..008, SC-048, SC-050, SC-056.
//!
//! Runs the real built `openusage` CLI binary against real encrypted SQLCipher workspaces in
//! private temporary homes with `PATH=/nonexistent` (zero collector, zero scanner, zero network).
//!
//! Run:
//!   cargo test --offline --locked -p openusage-cli --test slice6c_export_mcp
//!   cargo test --offline --locked -p openusage-cli --features native-test --test slice6c_export_mcp
#![cfg(target_os = "linux")]

use openusage_storage::Storage;
use serde_json::{Value, json};
use std::{
    fs,
    io::{BufRead, BufReader, Write},
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
    process::{Child, ChildStdin, ChildStdout, Command, Stdio},
};

const KEY: [u8; 32] = [0x6c; 32];
const MCP_GRANTS_FILE: &str = "mcp-grants.v1.json";
#[cfg(feature = "native-test")]
const LOCAL_USAGE_COLUMNS: [&str; 14] = [
    "tool",
    "scope_id",
    "scope_kind",
    "local_date",
    "time_zone",
    "metric",
    "value",
    "unit",
    "observed_at_utc",
    "source",
    "source_level",
    "coverage",
    "status",
    "inclusion_rule",
];

fn repository() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn create_key_file_workspace(home: &Path) -> (PathBuf, Storage) {
    let workspace = home.join("data/app.openusage.desktop/workspace");
    fs::create_dir_all(&workspace).unwrap();
    fs::set_permissions(&workspace, fs::Permissions::from_mode(0o700)).unwrap();
    let config = home.join("config/app.openusage.desktop");
    fs::create_dir_all(&config).unwrap();
    fs::set_permissions(&config, fs::Permissions::from_mode(0o700)).unwrap();
    let key_file = workspace.join(openusage_keys::KEY_FILE);
    fs::write(&key_file, KEY).unwrap();
    fs::set_permissions(&key_file, fs::Permissions::from_mode(0o600)).unwrap();
    let storage = Storage::create(&workspace.join("openusage.db"), &KEY).unwrap();
    (workspace, storage)
}

fn ensure_private_dir(path: &Path) {
    use std::os::unix::fs::DirBuilderExt;
    match fs::DirBuilder::new().mode(0o700).create(path) {
        Ok(()) => {}
        Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
        Err(error) => panic!("failed to create private test dir {path:?}: {error}"),
    }
    let meta = fs::symlink_metadata(path).unwrap();
    assert!(
        meta.is_dir() && !meta.file_type().is_symlink(),
        "test dir must be a real directory: {path:?}"
    );
    assert_eq!(
        meta.permissions().mode() & 0o7777,
        0o700,
        "test dir must have mode 0700: {path:?}"
    );
    assert_eq!(
        path.canonicalize().unwrap(),
        path,
        "test dir must be canonical: {path:?}"
    );
}

fn isolated_child_bus(home: &Path) -> (PathBuf, PathBuf, PathBuf, String) {
    assert!(home.is_absolute(), "test home must be absolute: {home:?}");
    let home_meta = fs::symlink_metadata(home).unwrap();
    assert!(
        home_meta.is_dir() && !home_meta.file_type().is_symlink(),
        "test home must be a real directory: {home:?}"
    );
    assert_eq!(
        home.canonicalize().unwrap(),
        home,
        "test home must be canonical: {home:?}"
    );
    // `tempfile::tempdir()` honors umask (e.g. 0755 under umask 022); tighten owned home to 0700.
    fs::set_permissions(home, fs::Permissions::from_mode(0o700)).unwrap();
    let home_meta = fs::symlink_metadata(home).unwrap();
    assert_eq!(
        home_meta.permissions().mode() & 0o7777,
        0o700,
        "test home must have mode 0700: {home:?}"
    );
    let state = home.join("state");
    let runtime = home.join("runtime");
    let tmp = home.join("tmp");
    for dir in [&state, &runtime, &tmp] {
        ensure_private_dir(dir);
        assert!(
            dir.starts_with(home) && dir != home,
            "isolated dir must stay inside test home: {dir:?}"
        );
    }
    let no_bus = runtime.join("no-session-bus");
    match fs::symlink_metadata(&no_bus) {
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        other => panic!("isolated session bus path must not exist ({no_bus:?}): {other:?}"),
    }
    let no_bus_text = no_bus
        .to_str()
        .expect("isolated session bus path must be valid UTF-8");
    assert!(
        no_bus_text
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"/_-.".contains(&b)),
        "isolated session bus path contains disallowed characters: {no_bus_text:?}"
    );
    (state, runtime, tmp, format!("unix:path={no_bus_text}"))
}

fn cli_command(home: &Path, clock: Option<&str>, args: &[&str]) -> Command {
    let (state, runtime, tmp, bus_address) = isolated_child_bus(home);
    let mut cmd = Command::new(env!("CARGO_BIN_EXE_openusage"));
    cmd.env_clear()
        .current_dir(home)
        .env("HOME", home)
        .env("PATH", "/nonexistent")
        .env("TZ", "UTC")
        .env("LC_ALL", "C.UTF-8")
        .env("XDG_DATA_HOME", home.join("data"))
        .env("XDG_CONFIG_HOME", home.join("config"))
        .env("XDG_CACHE_HOME", home.join("cache"))
        .env("XDG_STATE_HOME", state)
        .env("XDG_RUNTIME_DIR", runtime)
        .env("TMPDIR", tmp)
        .env("DBUS_SESSION_BUS_ADDRESS", bus_address)
        .args(args);
    if let Some(at) = clock {
        cmd.env("OPENUSAGE_NATIVE_CLOCK", at);
    }
    cmd
}

fn run_cli(home: &Path, clock: Option<&str>, args: &[&str]) -> (i32, String, String) {
    let output = cli_command(home, clock, args)
        .stdin(Stdio::null())
        .output()
        .unwrap();
    (
        output.status.code().unwrap(),
        String::from_utf8(output.stdout).unwrap(),
        String::from_utf8(output.stderr).unwrap(),
    )
}

fn write_grants_bytes(workspace: &Path, bytes: &[u8]) -> PathBuf {
    let path = workspace.join(MCP_GRANTS_FILE);
    let tmp = workspace.join(format!("{MCP_GRANTS_FILE}.tmp"));
    fs::write(&tmp, bytes).unwrap();
    fs::set_permissions(&tmp, fs::Permissions::from_mode(0o600)).unwrap();
    fs::rename(&tmp, &path).unwrap();
    path
}

fn write_grants_file(workspace: &Path, content: &Value) -> PathBuf {
    write_grants_bytes(workspace, &serde_json::to_vec_pretty(content).unwrap())
}

struct McpClient {
    child: Child,
    stdin: Option<ChildStdin>,
    stdout: BufReader<ChildStdout>,
}

impl McpClient {
    fn spawn(home: &Path, clock: Option<&str>) -> Self {
        let mut child = cli_command(home, clock, &["mcp"])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .expect("spawn openusage mcp");
        let stdin = child.stdin.take().unwrap();
        let stdout = BufReader::new(child.stdout.take().unwrap());
        Self {
            child,
            stdin: Some(stdin),
            stdout,
        }
    }

    fn pid(&self) -> u32 {
        self.child.id()
    }

    fn send_raw_line(&mut self, line: &str) {
        let stdin = self.stdin.as_mut().expect("stdin open");
        writeln!(stdin, "{line}").unwrap();
        stdin.flush().unwrap();
    }

    fn notify(&mut self, method: &str, params: Value) {
        let msg = json!({
            "jsonrpc": "2.0",
            "method": method,
            "params": params,
        });
        self.send_raw_line(&msg.to_string());
    }

    fn request(&mut self, id: u64, method: &str, params: Value) -> Value {
        let msg = json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": method,
            "params": params,
        });
        self.send_raw_line(&msg.to_string());
        self.read_response()
    }

    fn read_response(&mut self) -> Value {
        let mut line = String::new();
        let read = self.stdout.read_line(&mut line).unwrap();
        assert!(read > 0, "openusage mcp closed stdout unexpectedly");
        serde_json::from_str(line.trim())
            .unwrap_or_else(|e| panic!("openusage mcp emitted non-JSON stdout ({e}): {line:?}"))
    }

    fn finish(mut self) -> (i32, String) {
        drop(self.stdin.take());
        let status = self.child.wait().unwrap();
        let mut stderr = String::new();
        if let Some(mut err) = self.child.stderr.take() {
            use std::io::Read;
            let _ = err.read_to_string(&mut stderr);
        }
        (status.code().unwrap_or(-1), stderr)
    }
}

impl Drop for McpClient {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// Inspects `/proc/<pid>/fd` against `/proc/net/{tcp,tcp6,udp,udp6,unix}` to prove `openusage mcp`
/// never opens a TCP, UDP, or listening Unix socket (OU-PORT-002, AT-148).
fn assert_no_network_listener(pid: u32) {
    let mut socket_inodes = std::collections::BTreeSet::new();
    let fd_dir = format!("/proc/{pid}/fd");
    for entry in fs::read_dir(&fd_dir).unwrap() {
        let Ok(target) = fs::read_link(entry.unwrap().path()) else {
            continue;
        };
        let target = target.to_string_lossy();
        if let Some(inode) = target
            .strip_prefix("socket:[")
            .and_then(|s| s.strip_suffix(']'))
        {
            socket_inodes.insert(inode.to_owned());
        }
    }
    if socket_inodes.is_empty() {
        return;
    }
    for proc_net in [
        "/proc/net/tcp",
        "/proc/net/tcp6",
        "/proc/net/udp",
        "/proc/net/udp6",
    ] {
        if let Ok(text) = fs::read_to_string(proc_net) {
            for line in text.lines().skip(1) {
                let cols: Vec<&str> = line.split_whitespace().collect();
                if let Some(inode) = cols.get(9) {
                    assert!(
                        !socket_inodes.contains(*inode),
                        "OU-PORT-002 violation: openusage mcp holds network socket in {proc_net}: {line}"
                    );
                }
            }
        }
    }
    if let Ok(text) = fs::read_to_string("/proc/net/unix") {
        for line in text.lines().skip(1) {
            let cols: Vec<&str> = line.split_whitespace().collect();
            let flags = cols.get(3).copied().unwrap_or("");
            let inode = cols.get(6).copied().unwrap_or("");
            let path = cols.get(7).copied().unwrap_or("");
            if socket_inodes.contains(inode) && flags == "00010000" {
                panic!(
                    "OU-PORT-002 violation: openusage mcp holds listening Unix socket ({path}): {line}"
                );
            }
        }
    }
}

#[test]
fn documented_export_and_mcp_help_and_usage_errors() {
    // OU-CLI-008, OU-PORT-002, OU-UI-011: docs and help cover export and conditional MCP.
    let install = fs::read_to_string(repository().join("docs/install.md")).unwrap();
    let readme = fs::read_to_string(repository().join("crates/openusage-cli/README.md")).unwrap();
    for (name, doc) in [("docs/install.md", &install), ("cli README", &readme)] {
        for needle in [
            "openusage export",
            "openusage mcp",
            "--format",
            "--scope",
            "--output",
            "--preview",
            "--overwrite",
            "--include-identifiers",
            "read-only",
        ] {
            assert!(doc.contains(needle), "{name} must document `{needle}`");
        }
    }

    let home = tempfile::tempdir().unwrap();

    // Top-level --help lists both export and mcp and documents exit codes 19 and 20 (OU-CLI-005).
    let (code, top_help, err) = run_cli(home.path(), None, &["--help"]);
    assert_eq!((code, err.as_str()), (0, ""));
    assert!(
        top_help.contains("export"),
        "openusage --help must list export:\n{top_help}"
    );
    assert!(
        top_help.contains("mcp"),
        "openusage --help must list mcp:\n{top_help}"
    );
    let exit_section = top_help
        .split("Exit codes:")
        .nth(1)
        .unwrap_or_else(|| panic!("openusage --help must contain `Exit codes:`:\n{top_help}"));
    for (exit_code, err_code) in [("19", "file_exists"), ("20", "export_unsafe_text")] {
        assert!(
            exit_section.lines().any(|line| {
                let mut cols = line.split_whitespace();
                cols.next() == Some(exit_code)
                    && cols.next().map(|s| s.trim_end_matches(':')) == Some(err_code)
            }),
            "openusage --help must document exit code {exit_code} ({err_code}):\n{top_help}"
        );
    }

    // `openusage export --help` documents every option and exit code.
    let (code, export_help, err) = run_cli(home.path(), None, &["export", "--help"]);
    assert_eq!((code, err.as_str()), (0, ""), "export --help");
    assert!(export_help.starts_with("Usage: openusage export"));
    for needle in [
        "--format",
        "--scope",
        "--output",
        "--preview",
        "--yes",
        "--overwrite",
        "--include-identifiers",
        "--profile",
        "--provider",
        "--since",
        "--until",
        "--json",
    ] {
        assert!(
            export_help.contains(needle),
            "export --help must mention {needle}:\n{export_help}"
        );
    }

    // `openusage mcp --help` documents read-only stdio, disabled-by-default, desktop-only grants.
    let (code, mcp_help, err) = run_cli(home.path(), None, &["mcp", "--help"]);
    assert_eq!((code, err.as_str()), (0, ""), "mcp --help");
    assert!(mcp_help.starts_with("Usage: openusage mcp"));
    let lower = mcp_help.to_ascii_lowercase();
    for needle in ["read-only", "stdio", "desktop", "disabled"] {
        assert!(
            lower.contains(needle),
            "mcp --help must explain `{needle}`:\n{mcp_help}"
        );
    }

    // OU-PORT-002: grants are desktop-only and MCP has no network listener; CLI rejects flags.
    for invalid_mcp in [
        &["mcp", "--enable"][..],
        &["mcp", "--port", "8080"][..],
        &["mcp", "--host", "127.0.0.1"][..],
        &["mcp", "--listen", "127.0.0.1:8080"][..],
        &["mcp", "--profile", "6c000000-0000-4000-8000-000000000001"][..],
        &["mcp", "--fields", "status"][..],
        &["mcp", "--json"][..],
    ] {
        let (code, out, err) = run_cli(home.path(), None, invalid_mcp);
        assert_eq!(code, 2, "{invalid_mcp:?}: out={out:?} err={err:?}");
        if invalid_mcp.contains(&"--json") {
            let body: Value = serde_json::from_str(&out).unwrap();
            assert_eq!(body["schemaVersion"], 2);
            assert_eq!(body["error"]["code"], "usage");
        } else {
            assert!(
                err.contains("(usage)"),
                "{invalid_mcp:?} stderr must name usage: {err:?}"
            );
        }
    }

    // Invalid `openusage export` invocations exit 2 (OU-CLI-005).
    for invalid_export in [
        &["export"][..],
        &["export", "--format", "xml"][..],
        &["export", "--format", "json", "--scope", "bogus"][..],
        &["export", "--format", "csv", "--scope", "all", "--preview"][..],
        &[
            "export",
            "--format",
            "json",
            "--profile",
            "not-a-uuid",
            "--preview",
        ][..],
        &[
            "export",
            "--format",
            "json",
            "--provider",
            "unknown-tool",
            "--preview",
        ][..],
        &[
            "export",
            "--format",
            "json",
            "--since",
            "2026-99-99",
            "--preview",
        ][..],
        &[
            "export",
            "--format",
            "json",
            "--since",
            "2026-12-20",
            "--until",
            "2026-12-19",
            "--preview",
        ][..],
        &["export", "--format", "json", "--overwrite", "--preview"][..],
        &["export", "--format", "json", "--json", "--bogus"][..],
    ] {
        let (code, out, err) = run_cli(home.path(), None, invalid_export);
        assert_eq!(code, 2, "{invalid_export:?}: out={out:?} err={err:?}");
        if invalid_export.contains(&"--json") {
            let body: Value = serde_json::from_str(&out).unwrap();
            assert_eq!(body["schemaVersion"], 2);
            assert_eq!(body["error"]["code"], "usage");
        } else {
            assert!(
                err.contains("(usage)"),
                "{invalid_export:?} stderr must name usage: {err:?}"
            );
        }
    }
}

#[cfg(not(feature = "native-test"))]
mod production {
    use super::*;

    #[test]
    fn production_export_and_mcp_ignore_native_clock_and_have_no_webview() {
        // OU-CLI-001: no webview or GTK dependency.
        let ldd = Command::new("/usr/bin/ldd")
            .arg(env!("CARGO_BIN_EXE_openusage"))
            .output()
            .unwrap();
        assert!(ldd.status.success(), "ldd failed");
        let libs = String::from_utf8_lossy(&ldd.stdout).to_ascii_lowercase();
        for forbidden in [
            "webkit",
            "javascriptcore",
            "libgtk",
            "appindicator",
            "ayatana",
        ] {
            assert!(
                !libs.contains(forbidden),
                "OU-CLI-001 violation: openusage links {forbidden}"
            );
        }

        // Production builds must ignore OPENUSAGE_NATIVE_CLOCK for both export and mcp.
        let home = tempfile::tempdir().unwrap();
        let (workspace, mut storage) = create_key_file_workspace(home.path());
        let id = "6c100000-0000-4000-8000-000000000001";
        let home_ref = "6c100000-0000-4000-8000-000000001001";
        storage
            .create_profile_for(
                id,
                "Prod Account",
                home_ref,
                openusage_storage::ProfileProvider::Codex,
                openusage_storage::ProfileAuthMode::DeviceCode,
            )
            .unwrap();
        drop(storage);

        let out_file = home.path().join("prod-export.json");
        let (code, out, err) = run_cli(
            home.path(),
            Some("2000-01-01T00:00:00Z"),
            &[
                "export",
                "--format",
                "json",
                "--scope",
                "readings",
                "--output",
                out_file.to_str().unwrap(),
                "--yes",
                "--json",
            ],
        );
        assert_eq!((code, err.as_str()), (0, ""), "out={out:?}");
        let doc: Value = serde_json::from_str(&fs::read_to_string(&out_file).unwrap()).unwrap();
        let exported_at = doc["exportedAt"].as_str().unwrap();
        assert!(
            !exported_at.starts_with("2000-01-01"),
            "production export honored OPENUSAGE_NATIVE_CLOCK: {exported_at}"
        );

        write_grants_file(
            &workspace,
            &json!({
                "version": 1,
                "enabled": true,
                "accounts": [{ "profileId": id, "handle": "prod-1", "budgetWarnPercent": null }],
                "fields": ["status", "observation_times"]
            }),
        );
        let mut mcp = McpClient::spawn(home.path(), Some("2000-01-01T00:00:00Z"));
        let init = mcp.request(
            1,
            "initialize",
            json!({ "protocolVersion": "2024-11-05", "capabilities": {}, "clientInfo": { "name": "test", "version": "1" } }),
        );
        assert!(init["result"]["serverInfo"]["name"] == "openusage");
        mcp.notify("notifications/initialized", json!({}));
        assert_no_network_listener(mcp.pid());
        let call = mcp.request(
            2,
            "tools/call",
            json!({ "name": "get_usage_status", "arguments": {} }),
        );
        assert_eq!(call["result"]["isError"], json!(false), "{call}");
        let payload: Value =
            serde_json::from_str(call["result"]["content"][0]["text"].as_str().unwrap()).unwrap();
        let observed = payload["observedAtUtc"].as_str().unwrap();
        assert!(
            !observed.starts_with("2000-01-01"),
            "production mcp honored OPENUSAGE_NATIVE_CLOCK: {observed}"
        );
        let (exit_code, stderr) = mcp.finish();
        assert_eq!((exit_code, stderr.as_str()), (0, ""));
    }
}

#[cfg(feature = "native-test")]
mod fixed_clock {
    mod evidence_fixture {
        use openusage_storage as storage;
        include!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/support/reading_evidence.rs"
        ));
    }

    use super::*;
    use openusage_locallogs::{AgentPeriod, AgentSession, TokenDetails, UsagePeriod};
    use openusage_storage::{
        ActivityDayValue, ActivityReading, ActivitySourceKind, ActivitySummaryValues,
        BalanceEntryInput, GroupedLocalScan, LocalUsageRow, LocalUsageScan, LogConsent,
        ProfileAuthMode, ProfileBinding, ProfileBindingInput, ProfileConnectionState,
        ProfileIdentityEvidence, ProfileProvider, ProjectName, ProjectScan, QuotaLimit,
        QuotaReading, QuotaWindow, ResetAlertOverride, ThresholdAlertPreferences,
    };
    use std::{
        collections::BTreeMap,
        os::unix::fs::{MetadataExt, symlink},
    };

    const MINUTE: i64 = 60_000;
    const HOUR: i64 = 60 * MINUTE;

    fn uuid(n: u32) -> String {
        format!("6c000000-0000-4000-8000-{n:012}")
    }

    fn utc(ms: i64) -> String {
        jiff::Timestamp::from_millisecond(ms)
            .unwrap()
            .strftime("%Y-%m-%dT%H:%M:%S%.3fZ")
            .to_string()
    }

    fn workspace_snapshot(workspace: &Path) -> BTreeMap<String, Vec<u8>> {
        let mut files = BTreeMap::new();
        for entry in fs::read_dir(workspace).unwrap() {
            let entry = entry.unwrap();
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.ends_with("-shm") || name == MCP_GRANTS_FILE {
                continue;
            }
            let path = entry.path();
            if path.is_file() {
                files.insert(name, fs::read(path).unwrap());
            } else {
                files.insert(name, Vec::new());
            }
        }
        files
    }

    fn add_profile(
        storage: &mut Storage,
        n: u32,
        label: &str,
        provider: ProfileProvider,
        auth: ProfileAuthMode,
        connection: ProfileConnectionState,
    ) -> ProfileBinding {
        let profile_id = uuid(n);
        let home_ref = uuid(1000 + n);
        let binding_id = uuid(2000 + n);
        storage
            .create_profile_for(&profile_id, label, &home_ref, provider, auth)
            .unwrap();
        storage
            .record_profile_connection(&profile_id, &home_ref, connection)
            .unwrap();
        ProfileBinding {
            profile_id,
            home_reference: home_ref,
            binding_id,
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn push_quota(
        storage: &mut Storage,
        binding: &ProfileBinding,
        run_seq: u32,
        email: &str,
        provider_version: &str,
        observed_ms: i64,
        limits: Vec<QuotaLimit>,
        associate: bool,
    ) {
        let observed = utc(observed_ms);
        let evidence = ProfileIdentityEvidence {
            email: email.into(),
            plan: Some("Pro".into()),
        };
        let association = associate.then(|| ProfileBindingInput {
            profile_id: binding.profile_id.clone(),
            expected_home_reference: binding.home_reference.clone(),
            expected_previous_binding_id: None,
            new_binding_id: binding.binding_id.clone(),
            evidence: evidence.clone(),
            observed_at_utc: observed.clone(),
        });
        storage
            .accept_quota(
                evidence_fixture::quota(QuotaReading {
                    run_id: uuid(10_000 + run_seq),
                    binding: binding.clone(),
                    identity_evidence: evidence,
                    provider_version: provider_version.into(),
                    source_kind: ActivitySourceKind::TestFixture,
                    started_at_utc: observed.clone(),
                    observed_at_utc: observed.clone(),
                    completed_at_utc: observed,
                    limits,
                    available_reset_credits: None,
                    reset_credit_details: None,
                    evidence: None,
                }),
                association,
            )
            .unwrap();
    }

    /// Parse RFC-4180 CSV into header + rows of strings without external Python dependencies.
    fn parse_csv(text: &str) -> (Vec<String>, Vec<BTreeMap<String, String>>) {
        let mut records: Vec<Vec<String>> = Vec::new();
        let mut row: Vec<String> = Vec::new();
        let mut field = String::new();
        let mut chars = text.chars().peekable();
        let mut in_quotes = false;
        while let Some(c) = chars.next() {
            if in_quotes {
                if c == '"' {
                    if chars.peek() == Some(&'"') {
                        chars.next();
                        field.push('"');
                    } else {
                        in_quotes = false;
                    }
                } else {
                    field.push(c);
                }
            } else {
                match c {
                    '"' => in_quotes = true,
                    ',' => {
                        row.push(std::mem::take(&mut field));
                    }
                    '\r' => {
                        if chars.peek() == Some(&'\n') {
                            chars.next();
                        }
                        row.push(std::mem::take(&mut field));
                        records.push(std::mem::take(&mut row));
                    }
                    '\n' => {
                        row.push(std::mem::take(&mut field));
                        records.push(std::mem::take(&mut row));
                    }
                    other => field.push(other),
                }
            }
        }
        assert!(!in_quotes, "unterminated CSV quote");
        if !field.is_empty() || !row.is_empty() {
            row.push(field);
            records.push(row);
        }
        assert!(!records.is_empty(), "empty CSV");
        let headers = records.remove(0);
        let rows = records
            .into_iter()
            .map(|r| {
                assert_eq!(r.len(), headers.len(), "CSV column count mismatch");
                headers.iter().cloned().zip(r).collect()
            })
            .collect();
        (headers, rows)
    }

    fn parse_csv_rows(text: &str) -> Vec<BTreeMap<String, String>> {
        parse_csv(text).1
    }

    fn json_records_as_csv_maps(records: &[Value]) -> Vec<BTreeMap<String, String>> {
        records
            .iter()
            .map(|row| {
                row.as_object()
                    .unwrap()
                    .iter()
                    .map(|(k, v)| {
                        let s = match v {
                            Value::Null => String::new(),
                            Value::String(s) => s.clone(),
                            other => panic!(
                                "export record field {k} must be string or null, got {other}"
                            ),
                        };
                        (k.clone(), s)
                    })
                    .collect()
            })
            .collect()
    }

    fn assert_private_file(path: &Path) {
        let meta = fs::symlink_metadata(path).unwrap();
        assert!(meta.is_file() && !meta.file_type().is_symlink());
        assert_eq!(meta.permissions().mode() & 0o777, 0o600, "{path:?}");
        assert_eq!(meta.nlink(), 1, "{path:?}");
    }

    fn assert_no_pending_files(dir: &Path) {
        for entry in fs::read_dir(dir).unwrap() {
            let name = entry.unwrap().file_name().to_string_lossy().into_owned();
            assert!(
                !name.ends_with(".pending") && !name.ends_with(".tmp"),
                "leftover temporary export file in {dir:?}: {name}"
            );
        }
    }

    fn parse_mcp_tool_text(resp: &Value) -> Value {
        let text = resp["result"]["content"][0]["text"]
            .as_str()
            .unwrap_or_else(|| panic!("expected MCP text content: {resp}"));
        serde_json::from_str(text)
            .unwrap_or_else(|e| panic!("MCP text content must be valid JSON ({e}): {text}"))
    }

    #[test]
    fn cli_export_csv_and_json_cover_readings_balances_local_usage_preview_overwrite_and_safety() {
        let home = tempfile::tempdir().unwrap();
        let (workspace, mut storage) = create_key_file_workspace(home.path());
        let out_dir = home.path().join("exports");
        fs::create_dir_all(&out_dir).unwrap();
        fs::set_permissions(&out_dir, fs::Permissions::from_mode(0o700)).unwrap();

        let now = jiff::Timestamp::from_second(1_797_649_200)
            .unwrap()
            .as_millisecond(); // 2026-12-19T03:00:00Z
        let clock = utc(now);
        let reset = (now + 2 * HOUR) / 1_000;

        // Profile A: Codex with quota (measured 0 + missing reset), 64-bit activity, daily bucket,
        // email, and spreadsheet formula prefix label.
        let prof_a = add_profile(
            &mut storage,
            1,
            "=SUM(1,1) UnsafeName",
            ProfileProvider::Codex,
            ProfileAuthMode::DeviceCode,
            ProfileConnectionState::Connected,
        );
        push_quota(
            &mut storage,
            &prof_a,
            1,
            "canary-export-a@example.invalid",
            "0.163.0",
            now - 2 * MINUTE,
            vec![QuotaLimit {
                limit_id: "codex".into(),
                limit_name: Some("Codex".into()),
                primary: Some(QuotaWindow {
                    used_percent: 35,
                    window_duration_mins: Some(300),
                    resets_at_unix: Some(reset),
                }),
                secondary: Some(QuotaWindow {
                    used_percent: 0,
                    window_duration_mins: Some(10_080),
                    resets_at_unix: None,
                }),
                reached_type: None,
                monthly_credit_limit: None,
                spend_control_reached: None,
            }],
            true,
        );
        storage
            .accept_activity(evidence_fixture::activity(ActivityReading {
                run_id: uuid(10_050),
                binding: prof_a.clone(),
                identity_evidence: ProfileIdentityEvidence {
                    email: "canary-export-a@example.invalid".into(),
                    plan: Some("Pro".into()),
                },
                provider_version: "0.163.0".into(),
                source_kind: ActivitySourceKind::TestFixture,
                started_at_utc: utc(now - 2 * MINUTE),
                observed_at_utc: utc(now - 2 * MINUTE),
                completed_at_utc: utc(now - 2 * MINUTE),
                summary: ActivitySummaryValues {
                    lifetime_tokens: Some("9223372036854775807".into()),
                    peak_daily_tokens: Some("9007199254740993".into()),
                    longest_running_turn_sec: Some("0".into()),
                    current_streak_days: Some("0".into()),
                    longest_streak_days: None,
                },
                daily_usage: Some(vec![ActivityDayValue {
                    provider_date: "2026-12-19".into(),
                    tokens: "4200".into(),
                }]),
                evidence: None,
            }))
            .unwrap();

        // Profile B: OpenRouter balance-only with comma + double quote in label and measured 0.00.
        let prof_b = add_profile(
            &mut storage,
            2,
            "Work, \"Quoted\" OR",
            ProfileProvider::OpenRouter,
            ProfileAuthMode::ApiKey,
            ProfileConnectionState::Connected,
        );
        storage
            .save_profile_balance(
                &prof_b.profile_id,
                &utc(now - MINUTE),
                &[
                    BalanceEntryInput {
                        entry_key: "available_usd".into(),
                        kind: "available".into(),
                        unit: "USD".into(),
                        amount: "12.50".into(),
                    },
                    BalanceEntryInput {
                        entry_key: "grant_usd".into(),
                        kind: "grant".into(),
                        unit: "USD".into(),
                        amount: "0.00".into(),
                    },
                ],
                true,
            )
            .unwrap();

        // Profile C: Claude quota with internal `@local.invalid` sentinel email.
        let prof_c = add_profile(
            &mut storage,
            3,
            "Claude Hook",
            ProfileProvider::Claude,
            ProfileAuthMode::StatusLine,
            ProfileConnectionState::Connected,
        );
        let sentinel_email = format!("claude-{}@local.invalid", prof_c.profile_id);
        push_quota(
            &mut storage,
            &prof_c,
            3,
            &sentinel_email,
            "statusLine",
            now - 3 * MINUTE,
            vec![QuotaLimit {
                limit_id: "claude".into(),
                limit_name: Some("Five-hour".into()),
                primary: Some(QuotaWindow {
                    used_percent: 40,
                    window_duration_mins: Some(300),
                    resets_at_unix: Some(reset),
                }),
                secondary: None,
                reached_type: None,
                monthly_credit_limit: None,
                spend_control_reached: None,
            }],
            true,
        );

        // Profile D: empty (no quota, no balance).
        let prof_d = add_profile(
            &mut storage,
            4,
            "Empty Profile",
            ProfileProvider::Codex,
            ProfileAuthMode::DeviceCode,
            ProfileConnectionState::Connected,
        );

        // Profile E: archived (must stay out of default readings export and fail if selected).
        let prof_e = add_profile(
            &mut storage,
            5,
            "Archived Secret",
            ProfileProvider::Codex,
            ProfileAuthMode::DeviceCode,
            ProfileConnectionState::Connected,
        );
        storage
            .set_profile_archived(&prof_e.profile_id, true)
            .unwrap();

        // Local usage: grouped Claude (2 days, measured 0 cache_read, missing reasoning),
        // unplaced OpenCode (missing estimate), legacy Amp (missing estimate & observed_at_utc).
        let claude_src = storage
            .set_log_source(
                "claude",
                "/srv/synthetic/claude",
                LogConsent::Granted,
                &clock,
            )
            .unwrap()
            .id;
        let opencode_src = storage
            .set_log_source(
                "opencode",
                "/srv/synthetic/opencode",
                LogConsent::Granted,
                &clock,
            )
            .unwrap()
            .id;
        let amp_src = storage
            .set_log_source("amp", "/srv/synthetic/amp", LogConsent::Granted, &clock)
            .unwrap()
            .id;
        // Turn project consent ON for Claude to prove exports NEVER leak project names without explicit request.
        storage
            .grant_projects("claude", None, &|_| None, &clock)
            .unwrap();
        let grant_id = storage
            .project_consents()
            .unwrap()
            .remove("claude")
            .unwrap();
        let proj_id = "a".repeat(64);
        storage
            .save_grouped_local_scan_with_projects(
                &GroupedLocalScan {
                    tool: "claude",
                    source_ids: std::slice::from_ref(&claude_src),
                    time_zone: Some("UTC"),
                    scanner_version: "20.0.48",
                    observed_at_utc: &utc(now - MINUTE),
                    periods: &[
                        AgentPeriod {
                            period: UsagePeriod::Day("2026-12-18".into()),
                            total_tokens: 900,
                            details: TokenDetails {
                                input_tokens: Some(600),
                                output_tokens: Some(300),
                                cache_write_tokens: Some(0),
                                cache_read_tokens: Some(0),
                                reasoning_tokens: None,
                            },
                            estimated_value_micros: Some(2100),
                            models: vec![],
                        },
                        AgentPeriod {
                            period: UsagePeriod::Day("2026-12-19".into()),
                            total_tokens: 1500,
                            details: TokenDetails {
                                input_tokens: Some(1000),
                                output_tokens: Some(500),
                                cache_write_tokens: Some(0),
                                cache_read_tokens: Some(0),
                                reasoning_tokens: None,
                            },
                            estimated_value_micros: Some(4250),
                            models: vec![],
                        },
                    ],
                    sessions: Some(&[AgentSession {
                        session_key: "sess-export-1".into(),
                        first_activity_utc: Some("2026-12-19T01:00:00.000Z".into()),
                        last_activity_utc: Some("2026-12-19T02:00:00.000Z".into()),
                        project: None,
                        total_tokens: 1500,
                        details: TokenDetails::default(),
                        estimated_value_micros: Some(4250),
                        models: vec![],
                    }]),
                },
                Some(&ProjectScan {
                    grant_id,
                    names: vec![ProjectName {
                        id: proj_id.clone(),
                        alias: "SecretProjectCanary".into(),
                    }],
                    sessions: vec![("sess-export-1".into(), Some(proj_id))],
                    days: None,
                }),
            )
            .unwrap();
        storage
            .save_grouped_local_scan(&GroupedLocalScan {
                tool: "opencode",
                source_ids: std::slice::from_ref(&opencode_src),
                time_zone: Some("UTC"),
                scanner_version: "20.0.48",
                observed_at_utc: &utc(now - MINUTE),
                periods: &[AgentPeriod {
                    period: UsagePeriod::Unplaced,
                    total_tokens: 300,
                    details: TokenDetails::default(),
                    estimated_value_micros: None,
                    models: vec![],
                }],
                sessions: Some(&[]),
            })
            .unwrap();
        storage
            .save_local_usage_scan(&LocalUsageScan {
                log_source_ids: std::slice::from_ref(&amp_src),
                scanner_version: "20.0.48",
                time_zone: "UTC",
                since: None,
                scanned_at_utc: &utc(now - MINUTE),
                rows: &[LocalUsageRow {
                    local_date: "2026-12-19".into(),
                    tool: "amp".into(),
                    model: "amp-1".into(),
                    input_tokens: 80,
                    output_tokens: 20,
                    cache_write_tokens: 0,
                    cache_read_tokens: 0,
                    total_tokens: 100,
                    estimated_value_usd_micros: None,
                }],
            })
            .unwrap();
        drop(storage);

        let ws_before = workspace_snapshot(&workspace);
        let key_hex: String = KEY.iter().map(|b| format!("{b:02x}")).collect();

        // 1. Explicit consent required: writing without --yes exits 3 and writes zero files.
        let readings_json = out_dir.join("readings.json");
        let (code, out, err) = run_cli(
            home.path(),
            Some(&clock),
            &[
                "export",
                "--format",
                "json",
                "--scope",
                "readings",
                "--output",
                readings_json.to_str().unwrap(),
                "--json",
            ],
        );
        assert_eq!((code, err.as_str()), (3, ""), "out={out:?}");
        let body: Value = serde_json::from_str(&out).unwrap();
        assert_eq!(body["schemaVersion"], 2);
        assert_eq!(body["error"]["code"], "consent_required");
        assert!(!readings_json.exists());
        assert_no_pending_files(&out_dir);

        // 2. Preview (OU-UI-011): reports accounts, fields, redactions, destination, fileExists=false; writes 0 files.
        let (code, out, err) = run_cli(
            home.path(),
            Some(&clock),
            &[
                "export",
                "--format",
                "json",
                "--scope",
                "all",
                "--output",
                readings_json.to_str().unwrap(),
                "--preview",
                "--json",
            ],
        );
        assert_eq!((code, err.as_str()), (0, ""), "preview out={out:?}");
        let preview: Value = serde_json::from_str(&out).unwrap();
        assert_eq!(preview["schemaVersion"], 2);
        assert_eq!(preview["preview"], true);
        assert_eq!(preview["format"], "json");
        assert_eq!(preview["scope"], "all");
        assert_eq!(preview["period"], json!({ "since": null, "until": null }));
        let preview_fields: Vec<&str> = preview["fields"]
            .as_array()
            .expect("preview.fields must be an array")
            .iter()
            .map(|v| v.as_str().expect("preview.fields entries must be strings"))
            .collect();
        for required in [
            "source_method",
            "source",
            "source_level",
            "unit",
            "coverage",
            "status",
            "inclusion_rule",
        ] {
            assert!(
                preview_fields.contains(&required),
                "all-scope preview.fields must include `{required}`: {preview_fields:?}"
            );
        }
        assert_eq!(preview["destination"], readings_json.to_str().unwrap());
        assert_eq!(preview["fileExists"], false);
        assert_eq!(preview["profileCount"], 4);
        assert!(preview["rowCount"].as_u64().unwrap() > 0);
        assert_eq!(preview["redactions"]["identifiersIncluded"], false);
        assert_eq!(preview["redactions"]["projectNamesIncluded"], false);
        assert_eq!(preview["redactions"]["secretsIncluded"], false);
        assert_eq!(preview["unencryptedWarning"], true);
        assert!(!readings_json.exists());
        assert_no_pending_files(&out_dir);

        // 2b. Date-filtered local preview (OU-UI-011): reports period, exact 14-column fields, destination, 0 files.
        let local_preview_target = out_dir.join("local-preview.csv");
        let (code, out, err) = run_cli(
            home.path(),
            Some(&clock),
            &[
                "export",
                "--format",
                "csv",
                "--scope",
                "local",
                "--since",
                "2026-12-19",
                "--until",
                "2026-12-19",
                "--output",
                local_preview_target.to_str().unwrap(),
                "--preview",
                "--json",
            ],
        );
        assert_eq!((code, err.as_str()), (0, ""), "local preview out={out:?}");
        let local_preview: Value = serde_json::from_str(&out).unwrap();
        assert_eq!(local_preview["schemaVersion"], 2);
        assert_eq!(local_preview["preview"], true);
        assert_eq!(local_preview["format"], "csv");
        assert_eq!(local_preview["scope"], "local");
        assert_eq!(
            local_preview["period"],
            json!({ "since": "2026-12-19", "until": "2026-12-19" })
        );
        assert_eq!(local_preview["fields"], json!(LOCAL_USAGE_COLUMNS));
        assert_eq!(
            local_preview["destination"],
            local_preview_target.to_str().unwrap()
        );
        assert_eq!(local_preview["fileExists"], false);
        assert!(local_preview["rowCount"].as_u64().unwrap() > 0);
        assert_eq!(local_preview["redactions"]["projectNamesIncluded"], false);
        assert_eq!(local_preview["redactions"]["secretsIncluded"], false);
        assert_eq!(local_preview["unencryptedWarning"], true);
        assert!(!local_preview_target.exists());
        assert_no_pending_files(&out_dir);

        // 3. Readings JSON & CSV default redacted export with exact parity and multi-provider balances.
        let readings_csv = out_dir.join("readings.csv");
        for (fmt, target) in [("json", &readings_json), ("csv", &readings_csv)] {
            let (code, out, err) = run_cli(
                home.path(),
                Some(&clock),
                &[
                    "export",
                    "--format",
                    fmt,
                    "--scope",
                    "readings",
                    "--output",
                    target.to_str().unwrap(),
                    "--yes",
                    "--json",
                ],
            );
            assert_eq!((code, err.as_str()), (0, ""), "{fmt} out={out:?}");
            let receipt: Value = serde_json::from_str(&out).unwrap();
            assert_eq!(receipt["schemaVersion"], 2);
            assert_eq!(receipt["format"], fmt);
            assert_eq!(receipt["scope"], "readings");
            assert_eq!(receipt["profileCount"], 4);
            assert_eq!(receipt["identifiersIncluded"], false);
            assert_eq!(receipt["exportedAt"], clock);
            assert_private_file(target);
            assert_no_pending_files(&out_dir);
        }

        let r_json_text = fs::read_to_string(&readings_json).unwrap();
        let r_csv_text = fs::read_to_string(&readings_csv).unwrap();
        let r_doc: Value = serde_json::from_str(&r_json_text).unwrap();
        assert_eq!(r_doc["schemaVersion"], 2);
        assert_eq!(r_doc["exportedAt"], clock);
        assert_eq!(r_doc["selection"]["profileCount"], 4);
        assert_eq!(r_doc["selection"]["identifiersIncluded"], false);
        let r_records = r_doc["records"].as_array().unwrap();
        assert_eq!(
            parse_csv_rows(&r_csv_text),
            json_records_as_csv_maps(r_records),
            "readings CSV and JSON must match row-for-row"
        );
        // Exact precision, measured zero, missing != zero, multi-provider balance, statusLine, no archived.
        assert!(
            r_records.iter().any(|r| {
                r["metric"] == "lifetime_tokens" && r["value"] == "9223372036854775807"
            })
        );
        assert!(
            r_records.iter().any(|r| {
                r["metric"] == "peak_daily_tokens" && r["value"] == "9007199254740993"
            })
        );
        assert!(r_records.iter().any(|r| {
            r["metric"] == "used_percent" && r["value"] == "0" && r["status"] == "available"
        }));
        assert!(r_records.iter().any(|r| {
            r["metric"] == "longest_streak_days"
                && r["value"].is_null()
                && r["status"] == "unavailable"
        }));
        assert!(r_records.iter().any(|r| {
            r["record_kind"] == "balance"
                && r["metric"] == "available"
                && r["value"] == "12.50"
                && r["unit"] == "USD"
                && r["source_method"] == "openrouter/balance"
                && r["status"] == "available"
        }));
        assert!(r_records.iter().any(|r| {
            r["record_kind"] == "balance"
                && r["metric"] == "grant"
                && r["value"] == "0.00"
                && r["unit"] == "USD"
                && r["status"] == "available"
        }));
        assert!(r_records.iter().any(|r| r["source_method"] == "statusLine"));
        // Redaction & secret safety (AT-31, AT-42, OU-PROJ-003, OU-CRYPT-009).
        for (label, text) in [
            ("readings.json", &r_json_text),
            ("readings.csv", &r_csv_text),
        ] {
            for forbidden in [
                prof_a.profile_id.as_str(),
                prof_b.profile_id.as_str(),
                prof_c.profile_id.as_str(),
                prof_d.profile_id.as_str(),
                prof_e.profile_id.as_str(),
                "UnsafeName",
                "Quoted",
                "Archived Secret",
                "canary-export-a@example.invalid",
                &sentinel_email,
                "SecretProjectCanary",
                "/srv/synthetic",
                home.path().to_str().unwrap(),
                &key_hex,
            ] {
                assert!(
                    !text.contains(forbidden),
                    "{label} leaked forbidden string `{forbidden}`"
                );
            }
        }

        // 4. Opt-in --include-identifiers: CSV refuses spreadsheet formula prefix with exit 20 and 0 files;
        // JSON preserves original text; CSV on quoted non-formula label succeeds with RFC-4180 escaping.
        let unsafe_csv = out_dir.join("unsafe.csv");
        let (code, out, err) = run_cli(
            home.path(),
            Some(&clock),
            &[
                "export",
                "--format",
                "csv",
                "--scope",
                "readings",
                "--include-identifiers",
                "--output",
                unsafe_csv.to_str().unwrap(),
                "--yes",
                "--json",
            ],
        );
        assert_eq!((code, err.as_str()), (20, ""), "unsafe csv out={out:?}");
        let body: Value = serde_json::from_str(&out).unwrap();
        assert_eq!(body["error"]["code"], "export_unsafe_text");
        assert!(!unsafe_csv.exists());
        assert_no_pending_files(&out_dir);

        let ident_json = out_dir.join("identified.json");
        let (code, _, err) = run_cli(
            home.path(),
            Some(&clock),
            &[
                "export",
                "--format",
                "json",
                "--scope",
                "readings",
                "--include-identifiers",
                "--output",
                ident_json.to_str().unwrap(),
                "--yes",
            ],
        );
        assert_eq!((code, err.as_str()), (0, ""));
        let ident_text = fs::read_to_string(&ident_json).unwrap();
        assert!(ident_text.contains("=SUM(1,1) UnsafeName"));
        assert!(ident_text.contains("canary-export-a@example.invalid"));
        assert!(!ident_text.contains(&sentinel_email));
        assert!(!ident_text.contains("SecretProjectCanary"));

        let quoted_csv = out_dir.join("quoted-b.csv");
        let (code, _, err) = run_cli(
            home.path(),
            Some(&clock),
            &[
                "export",
                "--format",
                "csv",
                "--scope",
                "readings",
                "--profile",
                &prof_b.profile_id,
                "--include-identifiers",
                "--output",
                quoted_csv.to_str().unwrap(),
                "--yes",
            ],
        );
        assert_eq!((code, err.as_str()), (0, ""));
        let quoted_rows = parse_csv_rows(&fs::read_to_string(&quoted_csv).unwrap());
        assert!(
            quoted_rows
                .iter()
                .all(|r| r["profile_label"] == "Work, \"Quoted\" OR")
        );

        // Selecting an archived profile is rejected with zero files written.
        let archived_out = out_dir.join("archived.json");
        let (code, _, _) = run_cli(
            home.path(),
            Some(&clock),
            &[
                "export",
                "--format",
                "json",
                "--scope",
                "readings",
                "--profile",
                &prof_e.profile_id,
                "--output",
                archived_out.to_str().unwrap(),
                "--yes",
            ],
        );
        assert_ne!(code, 0);
        assert!(!archived_out.exists());

        // 5. Local usage CSV & JSON export (OU-DATA-027, OU-UI-011, AT-31, AT-94) + date/provider filtering.
        let local_json = out_dir.join("local.json");
        let local_csv = out_dir.join("local.csv");
        for (fmt, target) in [("json", &local_json), ("csv", &local_csv)] {
            let (code, out, err) = run_cli(
                home.path(),
                Some(&clock),
                &[
                    "export",
                    "--format",
                    fmt,
                    "--scope",
                    "local",
                    "--output",
                    target.to_str().unwrap(),
                    "--yes",
                    "--json",
                ],
            );
            assert_eq!((code, err.as_str()), (0, ""), "local {fmt} out={out:?}");
            assert_private_file(target);
            assert_no_pending_files(&out_dir);
        }
        let l_json_text = fs::read_to_string(&local_json).unwrap();
        let l_csv_text = fs::read_to_string(&local_csv).unwrap();
        let l_doc: Value = serde_json::from_str(&l_json_text).unwrap();
        assert_eq!(l_doc["schemaVersion"], 2);
        assert_eq!(l_doc["kind"], "local_usage");
        assert_eq!(l_doc["selection"]["projectNamesIncluded"], false);
        let l_records = l_doc["records"].as_array().unwrap();
        let (l_csv_header, l_csv_rows) = parse_csv(&l_csv_text);
        assert_eq!(
            l_csv_header, LOCAL_USAGE_COLUMNS,
            "local usage CSV header must match exact 14-column order"
        );
        let expected_local_keys: std::collections::BTreeSet<String> = LOCAL_USAGE_COLUMNS
            .iter()
            .map(|k| (*k).to_owned())
            .collect();
        for (idx, rec) in l_records.iter().enumerate() {
            let actual_keys: std::collections::BTreeSet<String> =
                rec.as_object().unwrap().keys().cloned().collect();
            assert_eq!(
                actual_keys, expected_local_keys,
                "local usage JSON record[{idx}] keys must match exact 14-column schema: {rec}"
            );
        }
        assert_eq!(
            l_csv_rows,
            json_records_as_csv_maps(l_records),
            "local usage CSV and JSON must match row-for-row"
        );
        assert!(
            l_records
                .iter()
                .filter(|r| r["scope_kind"] != "legacy")
                .all(|r| r["observed_at_utc"].is_string()),
            "non-legacy local usage rows must carry non-null observed_at_utc: {l_records:#?}"
        );
        // Claude grouped 2026-12-19: full 14-column contract, measured zero cache_read=0 available, reasoning null unavailable.
        let claude_total = l_records
            .iter()
            .find(|r| {
                r["tool"] == "claude"
                    && r["scope_kind"] == "grouped"
                    && r["local_date"] == "2026-12-19"
                    && r["metric"] == "total_tokens"
            })
            .unwrap_or_else(|| {
                panic!("missing Claude 2026-12-19 total_tokens row: {l_records:#?}")
            });
        assert!(
            claude_total["scope_id"]
                .as_str()
                .is_some_and(|s| !s.is_empty()),
            "scope_id must be a non-empty string: {claude_total}"
        );
        assert_eq!(claude_total["time_zone"], "UTC");
        assert_eq!(claude_total["value"], "1500");
        assert_eq!(claude_total["unit"], "tokens");
        assert_eq!(claude_total["observed_at_utc"], utc(now - MINUTE));
        assert_eq!(claude_total["source"], "ccusage 20.0.48");
        assert_eq!(claude_total["source_level"], "local_log");
        assert_eq!(claude_total["coverage"], "complete");
        assert_eq!(claude_total["status"], "available");
        assert_eq!(
            claude_total["inclusion_rule"],
            "separate_scope_no_aggregation"
        );
        assert!(l_records.iter().any(|r| {
            r["tool"] == "claude"
                && r["local_date"] == "2026-12-19"
                && r["metric"] == "cache_read_tokens"
                && r["value"] == "0"
                && r["status"] == "available"
        }));
        assert!(l_records.iter().any(|r| {
            r["tool"] == "claude"
                && r["local_date"] == "2026-12-19"
                && r["metric"] == "reasoning_tokens"
                && r["value"].is_null()
                && r["status"] == "unavailable"
        }));
        // Unplaced opencode and legacy amp stay separate with null missing values.
        assert!(l_records.iter().any(|r| {
            r["tool"] == "opencode"
                && r["scope_kind"] == "unplaced"
                && r["local_date"].is_null()
                && r["metric"] == "total_tokens"
                && r["value"] == "300"
        }));
        assert!(l_records.iter().any(|r| {
            r["tool"] == "amp"
                && r["scope_kind"] == "legacy"
                && r["observed_at_utc"].is_null()
                && r["metric"] == "estimated_value_usd_micros"
                && r["value"].is_null()
                && r["status"] == "unavailable"
        }));
        for forbidden in ["SecretProjectCanary", "/srv/synthetic", &key_hex] {
            assert!(
                !l_json_text.contains(forbidden),
                "local.json leaked {forbidden}"
            );
            assert!(
                !l_csv_text.contains(forbidden),
                "local.csv leaked {forbidden}"
            );
        }

        // Date + provider filter narrows local export cleanly.
        let filtered_local = out_dir.join("local-filtered.json");
        let (code, _, err) = run_cli(
            home.path(),
            Some(&clock),
            &[
                "export",
                "--format",
                "json",
                "--scope",
                "local",
                "--provider",
                "claude-code",
                "--since",
                "2026-12-19",
                "--until",
                "2026-12-19",
                "--output",
                filtered_local.to_str().unwrap(),
                "--yes",
            ],
        );
        assert_eq!((code, err.as_str()), (0, ""));
        let filtered_doc: Value =
            serde_json::from_str(&fs::read_to_string(&filtered_local).unwrap()).unwrap();
        let f_recs = filtered_doc["records"].as_array().unwrap();
        assert!(!f_recs.is_empty());
        assert!(
            f_recs
                .iter()
                .all(|r| r["tool"] == "claude" && r["local_date"] == "2026-12-19")
        );

        // Combined `--scope all --format json` writes both readings and localUsage from one snapshot.
        let combined_json = out_dir.join("combined.json");
        let (code, _, err) = run_cli(
            home.path(),
            Some(&clock),
            &[
                "export",
                "--format",
                "json",
                "--scope",
                "all",
                "--output",
                combined_json.to_str().unwrap(),
                "--yes",
            ],
        );
        assert_eq!((code, err.as_str()), (0, ""));
        assert_private_file(&combined_json);
        let c_text = fs::read_to_string(&combined_json).unwrap();
        let c_doc: Value = serde_json::from_str(&c_text).unwrap();
        assert_eq!(c_doc["schemaVersion"], 2);
        assert_eq!(c_doc["kind"], "combined");
        assert_eq!(c_doc["selection"]["profileCount"], 4);
        assert_eq!(c_doc["selection"]["identifiersIncluded"], false);
        assert_eq!(c_doc["selection"]["projectNamesIncluded"], false);
        assert_eq!(c_doc["readings"], Value::Array(r_records.clone()));
        assert_eq!(c_doc["localUsage"], Value::Array(l_records.clone()));
        assert!(!c_text.contains("SecretProjectCanary"));
        assert!(!c_text.contains(&key_hex));

        // 6. Explicit overwrite confirmation & symlink refusal (OU-UI-011, OU-SEC-018).
        let existing_bytes = fs::read(&readings_json).unwrap();
        let (code, out, err) = run_cli(
            home.path(),
            Some(&clock),
            &[
                "export",
                "--format",
                "json",
                "--scope",
                "readings",
                "--output",
                readings_json.to_str().unwrap(),
                "--yes",
                "--json",
            ],
        );
        assert_eq!((code, err.as_str()), (19, ""), "existing out={out:?}");
        let body: Value = serde_json::from_str(&out).unwrap();
        assert_eq!(body["error"]["code"], "file_exists");
        assert_eq!(fs::read(&readings_json).unwrap(), existing_bytes);
        assert_no_pending_files(&out_dir);

        // Preview on existing file reports fileExists == true without modifying it.
        let (code, out, err) = run_cli(
            home.path(),
            Some(&clock),
            &[
                "export",
                "--format",
                "json",
                "--scope",
                "readings",
                "--output",
                readings_json.to_str().unwrap(),
                "--preview",
                "--json",
            ],
        );
        assert_eq!((code, err.as_str()), (0, ""));
        assert_eq!(
            serde_json::from_str::<Value>(&out).unwrap()["fileExists"],
            true
        );
        assert_eq!(fs::read(&readings_json).unwrap(), existing_bytes);

        // With --overwrite --yes, atomically replaces regular file.
        let (code, _, err) = run_cli(
            home.path(),
            Some(&clock),
            &[
                "export",
                "--format",
                "json",
                "--scope",
                "readings",
                "--profile",
                &prof_b.profile_id,
                "--output",
                readings_json.to_str().unwrap(),
                "--overwrite",
                "--yes",
            ],
        );
        assert_eq!((code, err.as_str()), (0, ""));
        assert_private_file(&readings_json);
        assert_no_pending_files(&out_dir);
        let replaced: Value =
            serde_json::from_str(&fs::read_to_string(&readings_json).unwrap()).unwrap();
        assert_eq!(replaced["selection"]["profileCount"], 1);

        // Symlink target MUST be refused even with --overwrite --yes!
        let victim = out_dir.join("victim.txt");
        fs::write(&victim, b"do not clobber").unwrap();
        let link_path = out_dir.join("link.json");
        symlink(&victim, &link_path).unwrap();
        let (code, _, _) = run_cli(
            home.path(),
            Some(&clock),
            &[
                "export",
                "--format",
                "json",
                "--scope",
                "readings",
                "--output",
                link_path.to_str().unwrap(),
                "--overwrite",
                "--yes",
            ],
        );
        assert_ne!(code, 0, "symlink output must be refused");
        assert_eq!(fs::read(&victim).unwrap(), b"do not clobber");
        assert_no_pending_files(&out_dir);

        // 7. Read-only workspace invariant (OU-CLI-002) & locked workspace refusal (OU-CLI-006).
        assert_eq!(
            workspace_snapshot(&workspace),
            ws_before,
            "openusage export must never mutate DB, WAL, or workspace files"
        );
        let lock_marker = workspace.join("database-key.v1");
        fs::write(&lock_marker, b"locked").unwrap();
        let locked_out = out_dir.join("locked.json");
        let (code, out, err) = run_cli(
            home.path(),
            Some(&clock),
            &[
                "export",
                "--format",
                "json",
                "--scope",
                "readings",
                "--output",
                locked_out.to_str().unwrap(),
                "--yes",
                "--json",
            ],
        );
        assert_eq!((code, err.as_str()), (7, ""), "locked out={out:?}");
        assert_eq!(
            serde_json::from_str::<Value>(&out).unwrap()["error"]["code"],
            "locked"
        );
        assert!(!locked_out.exists());
    }

    #[test]
    fn mcp_stdio_default_disabled_subset_budget_lock_and_live_revocation() {
        let home = tempfile::tempdir().unwrap();
        let (workspace, mut storage) = create_key_file_workspace(home.path());

        let now = jiff::Timestamp::from_second(1_797_649_200)
            .unwrap()
            .as_millisecond(); // 2026-12-19T03:00:00Z
        let clock = utc(now);
        let reset = (now + 2 * HOUR) / 1_000;

        // Account A (approved): 85% used (exceeds user budget 75% — advisory warning, NEVER blocks!).
        let acct_a = add_profile(
            &mut storage,
            1,
            "Personal Secret Label A",
            ProfileProvider::Codex,
            ProfileAuthMode::DeviceCode,
            ProfileConnectionState::Connected,
        );
        push_quota(
            &mut storage,
            &acct_a,
            1,
            "mcp-canary-a@example.invalid",
            "0.163.0",
            now - 2 * MINUTE,
            vec![QuotaLimit {
                limit_id: "codex".into(),
                limit_name: Some("Five-hour".into()),
                primary: Some(QuotaWindow {
                    used_percent: 85,
                    window_duration_mins: Some(300),
                    resets_at_unix: Some(reset),
                }),
                secondary: None,
                reached_type: None,
                monthly_credit_limit: None,
                spend_control_reached: None,
            }],
            true,
        );
        storage
            .set_provider_account_id(&acct_a.profile_id, "acct_raw_secret_a")
            .unwrap();
        storage
            .save_threshold_alert_preferences(&ThresholdAlertPreferences {
                enabled: true,
                profile_overrides: vec![ResetAlertOverride {
                    profile_id: acct_a.profile_id.clone(),
                    enabled: true,
                }],
            })
            .unwrap();

        // Account B (EXCLUDED from MCP grants!).
        let acct_b = add_profile(
            &mut storage,
            2,
            "Excluded Label B",
            ProfileProvider::Claude,
            ProfileAuthMode::StatusLine,
            ProfileConnectionState::Connected,
        );
        push_quota(
            &mut storage,
            &acct_b,
            2,
            "mcp-canary-b@example.invalid",
            "statusLine",
            now - 2 * MINUTE,
            vec![QuotaLimit {
                limit_id: "claude".into(),
                limit_name: Some("Five-hour".into()),
                primary: Some(QuotaWindow {
                    used_percent: 20,
                    window_duration_mins: Some(300),
                    resets_at_unix: Some(reset),
                }),
                secondary: None,
                reached_type: None,
                monthly_credit_limit: None,
                spend_control_reached: None,
            }],
            true,
        );
        storage
            .set_provider_account_id(&acct_b.profile_id, "acct_raw_secret_b")
            .unwrap();

        // Account C (approved balance-only OpenRouter account).
        let acct_c = add_profile(
            &mut storage,
            3,
            "OpenRouter Secret C",
            ProfileProvider::OpenRouter,
            ProfileAuthMode::ApiKey,
            ProfileConnectionState::Connected,
        );
        storage
            .save_profile_balance(
                &acct_c.profile_id,
                &utc(now - MINUTE),
                &[BalanceEntryInput {
                    entry_key: "available_usd".into(),
                    kind: "available".into(),
                    unit: "USD".into(),
                    amount: "12.50".into(),
                }],
                true,
            )
            .unwrap();

        // Account D (approved, stale by age & offline: warningTriggered must be null, never false).
        let acct_d = add_profile(
            &mut storage,
            4,
            "Stale Offline D",
            ProfileProvider::Codex,
            ProfileAuthMode::DeviceCode,
            ProfileConnectionState::Offline,
        );
        push_quota(
            &mut storage,
            &acct_d,
            4,
            "mcp-canary-d@example.invalid",
            "0.163.0",
            now - 20 * MINUTE,
            vec![QuotaLimit {
                limit_id: "codex".into(),
                limit_name: Some("Five-hour".into()),
                primary: Some(QuotaWindow {
                    used_percent: 95,
                    window_duration_mins: Some(300),
                    resets_at_unix: Some(reset),
                }),
                secondary: None,
                reached_type: None,
                monthly_credit_limit: None,
                spend_control_reached: None,
            }],
            true,
        );

        // Account E (approved, NO saved reading at all: missing != 0).
        let acct_e = add_profile(
            &mut storage,
            5,
            "Missing Reading E",
            ProfileProvider::Codex,
            ProfileAuthMode::DeviceCode,
            ProfileConnectionState::Connected,
        );

        // Account F (archived — must NEVER be exposed even if present in grant file).
        let acct_f = add_profile(
            &mut storage,
            6,
            "Archived Secret F",
            ProfileProvider::Codex,
            ProfileAuthMode::DeviceCode,
            ProfileConnectionState::Connected,
        );
        storage
            .set_profile_archived(&acct_f.profile_id, true)
            .unwrap();

        // Plant project consent + project name (OU-PORT-002 / OU-PROJ-003: NEVER exposed via MCP!).
        let claude_src = storage
            .set_log_source(
                "claude",
                "/srv/synthetic/mcp-logs",
                LogConsent::Granted,
                &clock,
            )
            .unwrap()
            .id;
        storage
            .grant_projects("claude", None, &|_| None, &clock)
            .unwrap();
        let grant_id = storage
            .project_consents()
            .unwrap()
            .remove("claude")
            .unwrap();
        let proj_id = "b".repeat(64);
        storage
            .save_grouped_local_scan_with_projects(
                &GroupedLocalScan {
                    tool: "claude",
                    source_ids: &[claude_src],
                    time_zone: Some("UTC"),
                    scanner_version: "20.0.48",
                    observed_at_utc: &clock,
                    periods: &[AgentPeriod {
                        period: UsagePeriod::Day("2026-12-19".into()),
                        total_tokens: 400,
                        details: TokenDetails::default(),
                        estimated_value_micros: Some(1000),
                        models: vec![],
                    }],
                    sessions: Some(&[AgentSession {
                        session_key: "sess-mcp-1".into(),
                        first_activity_utc: Some(clock.clone()),
                        last_activity_utc: Some(clock.clone()),
                        project: None,
                        total_tokens: 400,
                        details: TokenDetails::default(),
                        estimated_value_micros: Some(1000),
                        models: vec![],
                    }]),
                },
                Some(&ProjectScan {
                    grant_id,
                    names: vec![ProjectName {
                        id: proj_id.clone(),
                        alias: "SecretMcpProject".into(),
                    }],
                    sessions: vec![("sess-mcp-1".into(), Some(proj_id))],
                    days: None,
                }),
            )
            .unwrap();
        drop(storage);

        // Plant a live agent_activity state file beside DB (must NEVER leak via MCP!).
        let act_dir = workspace.join(openusage_storage::agent_activity::ACTIVITY_DIRECTORY);
        fs::create_dir_all(&act_dir).unwrap();
        fs::set_permissions(&act_dir, fs::Permissions::from_mode(0o700)).unwrap();
        fs::write(
            act_dir.join("state.json"),
            r#"{"settings":"/tmp/settings.json","sessions":[{"id":"sess-secret-live","state":"working","last":1,"requests":1,"failed_turns":0,"calls":{},"agents":[]}]}"#,
        )
        .unwrap();

        let ws_before = workspace_snapshot(&workspace);
        let key_hex: String = KEY.iter().map(|b| format!("{b:02x}")).collect();
        let canaries = [
            acct_a.profile_id.as_str(),
            acct_b.profile_id.as_str(),
            acct_c.profile_id.as_str(),
            acct_d.profile_id.as_str(),
            acct_e.profile_id.as_str(),
            acct_f.profile_id.as_str(),
            "Personal Secret Label A",
            "Excluded Label B",
            "OpenRouter Secret C",
            "Stale Offline D",
            "Missing Reading E",
            "Archived Secret F",
            "mcp-canary-a@example.invalid",
            "mcp-canary-b@example.invalid",
            "mcp-canary-d@example.invalid",
            "acct_raw_secret_a",
            "acct_raw_secret_b",
            "SecretMcpProject",
            "sess-secret-live",
            "/srv/synthetic",
            home.path().to_str().unwrap(),
            &key_hex,
        ];

        // Start ONE long-lived `openusage mcp` stdio server while disabled by default (AT-148).
        let mut mcp = McpClient::spawn(home.path(), Some(&clock));

        // 1. Handshake & read-only tool catalog.
        let init = mcp.request(
            1,
            "initialize",
            json!({
                "protocolVersion": "2024-11-05",
                "capabilities": {},
                "clientInfo": { "name": "slice6c-test", "version": "1.0" }
            }),
        );
        assert_eq!(init["jsonrpc"], "2.0");
        assert_eq!(init["id"], 1);
        assert_eq!(init["result"]["serverInfo"]["name"], "openusage");
        assert!(init["result"]["capabilities"]["tools"].is_object());
        mcp.notify("notifications/initialized", json!({}));

        let ping = mcp.request(2, "ping", json!({}));
        assert_eq!(ping["id"], 2);
        assert!(ping["result"].is_object());

        let listed = mcp.request(3, "tools/list", json!({}));
        let tools = listed["result"]["tools"].as_array().unwrap();
        let tool_names: Vec<&str> = tools.iter().map(|t| t["name"].as_str().unwrap()).collect();
        assert_eq!(tool_names, vec!["get_usage_status", "get_account_status"]);
        for tool in tools {
            assert_eq!(tool["annotations"]["readOnlyHint"], true);
            assert_eq!(tool["annotations"]["destructiveHint"], false);
            assert_eq!(tool["annotations"]["openWorldHint"], false);
        }

        // Disabled by default: tools/call MUST deny with `mcp_disabled` and zero data.
        let disabled = mcp.request(
            4,
            "tools/call",
            json!({ "name": "get_usage_status", "arguments": {} }),
        );
        assert_eq!(disabled["result"]["isError"], true, "{disabled}");
        let disabled_body = parse_mcp_tool_text(&disabled);
        assert_eq!(disabled_body["error"]["code"], "mcp_disabled");
        assert_no_network_listener(mcp.pid());

        // 2. Enable subset via desktop grant file WITHOUT restarting `openusage mcp`.
        // Include A (budget 75%), C (balance), D (stale offline, budget 80%), E (missing, budget 50%),
        // and archived F (must still be excluded!). Exclude B!
        let grants_path = write_grants_file(
            &workspace,
            &json!({
                "version": 1,
                "enabled": true,
                "accounts": [
                    { "profileId": acct_a.profile_id, "handle": "alpha", "budgetWarnPercent": 75 },
                    { "profileId": acct_c.profile_id, "handle": "gamma", "budgetWarnPercent": null },
                    { "profileId": acct_d.profile_id, "handle": "delta", "budgetWarnPercent": 80 },
                    { "profileId": acct_e.profile_id, "handle": "empty", "budgetWarnPercent": 50 },
                    { "profileId": acct_f.profile_id, "handle": "archived-f", "budgetWarnPercent": null }
                ],
                "fields": [
                    "status",
                    "quota_windows",
                    "observation_times",
                    "source_states",
                    "budget_thresholds"
                ]
            }),
        );

        let all_resp = mcp.request(
            5,
            "tools/call",
            json!({ "name": "get_usage_status", "arguments": {} }),
        );
        assert_eq!(all_resp["result"]["isError"], false, "{all_resp}");
        let raw_text = all_resp.to_string();
        for canary in canaries {
            assert!(
                !raw_text.contains(canary),
                "OU-PORT-002 violation: MCP output leaked `{canary}`:\n{raw_text}"
            );
        }
        let payload = parse_mcp_tool_text(&all_resp);
        assert_eq!(payload["schemaVersion"], 1);
        assert_eq!(payload["readOnly"], true);
        assert_eq!(payload["observedAtUtc"], clock);

        let accounts = payload["accounts"].as_array().unwrap();
        let handles: Vec<&str> = accounts
            .iter()
            .map(|a| a["account"].as_str().unwrap())
            .collect();
        assert_eq!(
            handles,
            vec!["alpha", "gamma", "delta", "empty"],
            "archived and excluded accounts must stay hidden"
        );

        // Alpha: 85% used >= 75% budget -> warningTriggered=true, advisoryOnly=true, request STILL SUCCEEDS.
        let alpha = &accounts[0];
        assert_eq!(alpha["provider"], "codex");
        assert_eq!(alpha["quotaState"], "current");
        assert_eq!(alpha["observedAtUtc"], utc(now - 2 * MINUTE));
        assert_eq!(alpha["connectionState"], "connected");
        assert_eq!(alpha["source"], "codex app-server 0.163.0");
        assert_eq!(alpha["readingStatus"], "official");
        assert_eq!(alpha["sourceLevel"], "official");
        assert_eq!(alpha["quotaWindows"][0]["usedPercent"], 85);
        assert_eq!(alpha["quotaWindows"][0]["remainingPercent"], 15);
        assert_eq!(alpha["quotaWindows"][0]["durationMins"], 300);
        assert_eq!(alpha["budgetThresholds"]["warnAtUsedPercent"], 75);
        assert_eq!(
            alpha["budgetThresholds"]["alertLevels"],
            json!([80, 90, 100])
        );
        assert_eq!(alpha["budgetThresholds"]["alertsEnabled"], true);
        assert_eq!(alpha["budgetThresholds"]["warningTriggered"], true);
        assert_eq!(alpha["budgetThresholds"]["advisoryOnly"], true);

        // Gamma: OpenRouter balance-only.
        let gamma = &accounts[1];
        assert_eq!(gamma["provider"], "openrouter");
        assert_eq!(gamma["quotaState"], "not_available");
        assert_eq!(gamma["quotaWindows"], json!([]));
        assert_eq!(gamma["balances"][0]["amount"], "12.50");
        assert_eq!(gamma["balances"][0]["unit"], "USD");
        assert_eq!(gamma["balances"][0]["observedAtUtc"], utc(now - MINUTE));

        // Delta: stale offline -> warningTriggered must be null (stale data never fires live warning).
        let delta = &accounts[2];
        assert_eq!(delta["quotaState"], "stale");
        assert_eq!(delta["connectionState"], "offline");
        assert_eq!(delta["budgetThresholds"]["warningTriggered"], Value::Null);

        // Empty: no saved reading -> observedAtUtc null, quotaWindows [], warningTriggered null.
        let empty = &accounts[3];
        assert_eq!(empty["quotaState"], "not_available");
        assert_eq!(empty["observedAtUtc"], Value::Null);
        assert_eq!(empty["quotaWindows"], json!([]));
        assert_eq!(empty["budgetThresholds"]["warningTriggered"], Value::Null);

        // Single-account read for approved handle works.
        let one = mcp.request(
            6,
            "tools/call",
            json!({ "name": "get_account_status", "arguments": { "account": "alpha" } }),
        );
        assert_eq!(one["result"]["isError"], false, "{one}");
        let one_payload = parse_mcp_tool_text(&one);
        assert_eq!(one_payload["account"]["account"], "alpha");
        assert_eq!(one_payload["account"]["quotaWindows"][0]["usedPercent"], 85);

        // 3. Excluded account, raw UUIDs, archived handle, and unknown identifier ALL return
        // byte-for-byte identical generic error revealing zero roster information (AT-148).
        let denied_inputs = [
            acct_b.profile_id.as_str(),
            acct_a.profile_id.as_str(),
            "beta",
            "archived-f",
            "nonexistent-handle",
        ];
        let mut denied_texts = Vec::new();
        for (idx, candidate) in denied_inputs.iter().enumerate() {
            let resp = mcp.request(
                10 + idx as u64,
                "tools/call",
                json!({ "name": "get_account_status", "arguments": { "account": candidate } }),
            );
            assert_eq!(resp["result"]["isError"], true, "{candidate}: {resp}");
            let text = resp["result"]["content"][0]["text"]
                .as_str()
                .unwrap()
                .to_owned();
            let parsed: Value = serde_json::from_str(&text).unwrap();
            assert_eq!(parsed["error"]["code"], "account_not_authorized");
            for secret in ["alpha", "gamma", "delta", "empty", &acct_b.profile_id] {
                assert!(
                    !text.contains(secret),
                    "denied error leaked `{secret}`: {text}"
                );
            }
            denied_texts.push(text);
        }
        assert!(
            denied_texts.windows(2).all(|w| w[0] == w[1]),
            "excluded, archived, raw UUID, and unknown handles must produce identical errors: {denied_texts:#?}"
        );

        // 4. Write / control methods & disallowed tools refused with JSON-RPC errors (AT-148, SC-048).
        for (idx, method) in [
            "account/switch",
            "workspace/write",
            "sampling/createMessage",
            "resources/subscribe",
        ]
        .iter()
        .enumerate()
        {
            let resp = mcp.request(20 + idx as u64, method, json!({}));
            assert_eq!(resp["error"]["code"], -32601, "{method}: {resp}");
        }
        for (idx, bad_tool) in [
            "switch_account",
            "refresh_now",
            "save_mcp_settings",
            "delete_all_local_data",
            "export_saved_readings",
        ]
        .iter()
        .enumerate()
        {
            let resp = mcp.request(
                30 + idx as u64,
                "tools/call",
                json!({ "name": bad_tool, "arguments": {} }),
            );
            assert_eq!(resp["error"]["code"], -32602, "{bad_tool}: {resp}");
        }
        // Malformed JSON yields -32700 and server keeps running.
        mcp.send_raw_line("{not valid json");
        let parse_err = mcp.read_response();
        assert_eq!(parse_err["error"]["code"], -32700, "{parse_err}");

        // 5. Live field narrowing (status only) omits unapproved fields without restarting client.
        write_grants_file(
            &workspace,
            &json!({
                "version": 1,
                "enabled": true,
                "accounts": [{ "profileId": acct_a.profile_id, "handle": "alpha", "budgetWarnPercent": 75 }],
                "fields": ["status"]
            }),
        );
        let narrowed = mcp.request(
            40,
            "tools/call",
            json!({ "name": "get_usage_status", "arguments": {} }),
        );
        assert_eq!(narrowed["result"]["isError"], false, "{narrowed}");
        let n_payload = parse_mcp_tool_text(&narrowed);
        assert!(n_payload.get("observedAtUtc").is_none());
        let n_alpha = &n_payload["accounts"][0];
        assert_eq!(n_alpha["account"], "alpha");
        assert_eq!(n_alpha["provider"], "codex");
        assert_eq!(n_alpha["quotaState"], "current");
        for omitted in [
            "quotaWindows",
            "balances",
            "observedAtUtc",
            "connectionState",
            "source",
            "readingStatus",
            "sourceLevel",
            "budgetThresholds",
        ] {
            assert!(
                n_alpha.get(omitted).is_none(),
                "unapproved field `{omitted}` must be omitted: {n_alpha}"
            );
        }

        // 5b. Approving `quota_windows` without `observation_times` omits `observedAtUtc` on balances too.
        write_grants_file(
            &workspace,
            &json!({
                "version": 1,
                "enabled": true,
                "accounts": [{ "profileId": acct_c.profile_id, "handle": "gamma", "budgetWarnPercent": null }],
                "fields": ["status", "quota_windows"]
            }),
        );
        let no_times = mcp.request(
            401,
            "tools/call",
            json!({ "name": "get_usage_status", "arguments": {} }),
        );
        assert_eq!(no_times["result"]["isError"], false, "{no_times}");
        let nt_payload = parse_mcp_tool_text(&no_times);
        assert!(nt_payload.get("observedAtUtc").is_none());
        assert_eq!(nt_payload["accounts"][0]["balances"][0]["amount"], "12.50");
        assert!(
            nt_payload["accounts"][0]["balances"][0]
                .get("observedAtUtc")
                .is_none()
        );

        // Restore Account A grant before permission/symlink/lock checks.
        write_grants_file(
            &workspace,
            &json!({
                "version": 1,
                "enabled": true,
                "accounts": [{ "profileId": acct_a.profile_id, "handle": "alpha", "budgetWarnPercent": 75 }],
                "fields": ["status"]
            }),
        );

        // 6. Unsafe grant file permissions AND symlink grant file fail closed (OU-CRYPT-008).
        fs::set_permissions(&grants_path, fs::Permissions::from_mode(0o644)).unwrap();
        let unsafe_resp = mcp.request(
            41,
            "tools/call",
            json!({ "name": "get_usage_status", "arguments": {} }),
        );
        assert_eq!(unsafe_resp["result"]["isError"], true);
        assert_eq!(
            parse_mcp_tool_text(&unsafe_resp)["error"]["code"],
            "mcp_disabled"
        );
        let outside = home.path().join("outside-grants.json");
        fs::copy(&grants_path, &outside).unwrap();
        fs::set_permissions(&outside, fs::Permissions::from_mode(0o600)).unwrap();
        fs::remove_file(&grants_path).unwrap();
        symlink(&outside, &grants_path).unwrap();
        let link_resp = mcp.request(
            411,
            "tools/call",
            json!({ "name": "get_usage_status", "arguments": {} }),
        );
        assert_eq!(link_resp["result"]["isError"], true);
        assert_eq!(
            parse_mcp_tool_text(&link_resp)["error"]["code"],
            "mcp_disabled"
        );
        fs::remove_file(&grants_path).unwrap();

        // 6b. Invalid grant contents (truncated JSON, version 2, forbidden field) fail closed (OU-PORT-002, AT-148).
        let truncated = br#"{"version":1,"enabled":true,"accounts":["#;
        let version_2 = serde_json::to_vec_pretty(&json!({
            "version": 2,
            "enabled": true,
            "accounts": [{ "profileId": acct_a.profile_id, "handle": "alpha", "budgetWarnPercent": 75 }],
            "fields": ["status"]
        }))
        .unwrap();
        let forbidden_field = serde_json::to_vec_pretty(&json!({
            "version": 1,
            "enabled": true,
            "accounts": [{ "profileId": acct_a.profile_id, "handle": "alpha", "budgetWarnPercent": 75 }],
            "fields": ["status", "project_names"]
        }))
        .unwrap();
        for (idx, (label, bytes)) in [
            ("truncated JSON", truncated.as_slice()),
            ("version 2", version_2.as_slice()),
            ("project_names field", forbidden_field.as_slice()),
        ]
        .into_iter()
        .enumerate()
        {
            write_grants_bytes(&workspace, bytes);
            let bad_resp = mcp.request(
                412 + idx as u64,
                "tools/call",
                json!({ "name": "get_usage_status", "arguments": {} }),
            );
            assert_eq!(bad_resp["result"]["isError"], true, "{label}: {bad_resp}");
            assert_eq!(
                parse_mcp_tool_text(&bad_resp)["error"]["code"],
                "mcp_disabled",
                "{label}: {bad_resp}"
            );
            let bad_text = bad_resp.to_string();
            assert!(!bad_text.contains("alpha"), "{label} leaked handle");
            assert!(
                !bad_text.contains(&acct_a.profile_id),
                "{label} leaked profileId"
            );
            assert!(
                !bad_text.contains("SecretMcpProject"),
                "{label} leaked project name"
            );
        }
        write_grants_file(
            &workspace,
            &json!({
                "version": 1,
                "enabled": true,
                "accounts": [{ "profileId": acct_a.profile_id, "handle": "alpha", "budgetWarnPercent": 75 }],
                "fields": ["status"]
            }),
        );
        let restored_resp = mcp.request(
            415,
            "tools/call",
            json!({ "name": "get_usage_status", "arguments": {} }),
        );
        assert_eq!(restored_resp["result"]["isError"], false, "{restored_resp}");
        assert_eq!(
            parse_mcp_tool_text(&restored_resp)["accounts"][0]["account"],
            "alpha"
        );

        // 7. Database lock immediately disables MCP across all lock mechanisms (password marker,
        // pending local deletion, and missing workspace key file) without returning cached data (OU-PORT-002, AT-148).
        for (idx, marker_name) in ["database-key.v1", ".local-deletion.v1"].iter().enumerate() {
            let marker = workspace.join(marker_name);
            fs::write(&marker, b"locked").unwrap();
            let locked_resp = mcp.request(
                420 + idx as u64,
                "tools/call",
                json!({ "name": "get_usage_status", "arguments": {} }),
            );
            assert_eq!(
                locked_resp["result"]["isError"], true,
                "{marker_name}: {locked_resp}"
            );
            assert_eq!(parse_mcp_tool_text(&locked_resp)["error"]["code"], "locked");
            assert!(!locked_resp.to_string().contains("alpha"));
            fs::remove_file(&marker).unwrap();
        }
        let key_file = workspace.join(openusage_keys::KEY_FILE);
        let key_backup = home.path().join("key.bak");
        fs::rename(&key_file, &key_backup).unwrap();
        let missing_key_resp = mcp.request(
            422,
            "tools/call",
            json!({ "name": "get_usage_status", "arguments": {} }),
        );
        assert_eq!(
            missing_key_resp["result"]["isError"], true,
            "{missing_key_resp}"
        );
        assert_eq!(
            parse_mcp_tool_text(&missing_key_resp)["error"]["code"],
            "locked"
        );
        assert!(!missing_key_resp.to_string().contains("alpha"));
        fs::rename(&key_backup, &key_file).unwrap();

        // Unlocked again -> works immediately.
        let unlocked_resp = mcp.request(
            43,
            "tools/call",
            json!({ "name": "get_usage_status", "arguments": {} }),
        );
        assert_eq!(unlocked_resp["result"]["isError"], false, "{unlocked_resp}");

        // 8. Immediate revocation without restarting client (AT-148, monitoring-launch.md:122).
        write_grants_file(
            &workspace,
            &json!({
                "version": 1,
                "enabled": false,
                "accounts": [],
                "fields": []
            }),
        );
        let revoked = mcp.request(
            44,
            "tools/call",
            json!({ "name": "get_usage_status", "arguments": {} }),
        );
        assert_eq!(revoked["result"]["isError"], true, "{revoked}");
        assert_eq!(
            parse_mcp_tool_text(&revoked)["error"]["code"],
            "mcp_disabled"
        );
        assert!(!revoked.to_string().contains("alpha"));

        // 9. Zero network listeners & zero DB/WAL writes throughout the entire session.
        assert_no_network_listener(mcp.pid());
        let (exit_code, stderr) = mcp.finish();
        assert_eq!((exit_code, stderr.as_str()), (0, ""));
        assert_eq!(
            workspace_snapshot(&workspace),
            ws_before,
            "openusage mcp must never write to DB, WAL, or workspace files"
        );
    }
}

#[test]
fn export_negative_balance_csv_and_plain_text_preview_regressions() {
    let home = tempfile::tempdir().unwrap();
    fs::set_permissions(home.path(), fs::Permissions::from_mode(0o700)).unwrap();
    let (_workspace, mut storage) = create_key_file_workspace(home.path());
    let out_dir = home.path().join("exports");
    fs::create_dir_all(&out_dir).unwrap();
    fs::set_permissions(&out_dir, fs::Permissions::from_mode(0o700)).unwrap();

    let observed = "2026-12-19T08:00:00.000Z";
    let profile_id = "6c100000-0000-4000-8000-000000000001";
    let home_ref = "6c100000-0000-4000-8000-000000001001";
    storage
        .create_profile_for(
            profile_id,
            "Overdrawn OpenRouter",
            home_ref,
            openusage_storage::ProfileProvider::OpenRouter,
            openusage_storage::ProfileAuthMode::ApiKey,
        )
        .unwrap();
    storage
        .record_profile_connection(
            profile_id,
            home_ref,
            openusage_storage::ProfileConnectionState::Connected,
        )
        .unwrap();
    storage
        .save_profile_balance(
            profile_id,
            observed,
            &[
                openusage_storage::BalanceEntryInput {
                    entry_key: "available_usd".into(),
                    kind: "available".into(),
                    unit: "USD".into(),
                    amount: "-12.50".into(),
                },
                openusage_storage::BalanceEntryInput {
                    entry_key: "grant_usd".into(),
                    kind: "grant".into(),
                    unit: "USD".into(),
                    amount: "4.25".into(),
                },
            ],
            true,
        )
        .unwrap();
    let source = storage
        .set_log_source(
            "claude",
            home.path().join("claude-logs").to_str().unwrap(),
            openusage_storage::LogConsent::Granted,
            observed,
        )
        .unwrap();
    let period = openusage_locallogs::AgentPeriod {
        period: openusage_locallogs::UsagePeriod::Day("2026-12-18".into()),
        total_tokens: 1_500,
        details: openusage_locallogs::TokenDetails {
            input_tokens: Some(1_000),
            output_tokens: Some(500),
            cache_write_tokens: Some(0),
            cache_read_tokens: Some(0),
            reasoning_tokens: None,
        },
        estimated_value_micros: Some(25_000),
        models: vec![openusage_locallogs::ModelDetail {
            model: "claude-sonnet-4-5".into(),
            total_tokens: Some(1_500),
            details: openusage_locallogs::TokenDetails {
                input_tokens: Some(1_000),
                output_tokens: Some(500),
                cache_write_tokens: Some(0),
                cache_read_tokens: Some(0),
                reasoning_tokens: None,
            },
            estimated_value_micros: Some(25_000),
        }],
    };
    storage
        .save_grouped_local_scan(&openusage_storage::GroupedLocalScan {
            tool: "claude",
            source_ids: std::slice::from_ref(&source.id),
            time_zone: Some("UTC"),
            scanner_version: "20.0.48",
            observed_at_utc: observed,
            periods: std::slice::from_ref(&period),
            sessions: None,
        })
        .unwrap();
    drop(storage);

    // B2: Negative-balance CSV export preserves exact signed decimal without formula refusal.
    let neg_csv = out_dir.join("negative-balance.csv");
    let (code, _out, err) = run_cli(
        home.path(),
        Some(observed),
        &[
            "export",
            "--format",
            "csv",
            "--scope",
            "readings",
            "--output",
            neg_csv.to_str().unwrap(),
            "--yes",
        ],
    );
    assert_eq!((code, err.as_str()), (0, ""), "negative balance CSV failed");
    let csv_text = fs::read_to_string(&neg_csv).unwrap();
    let parse_row = |line: &str| -> Vec<String> {
        line.split(',')
            .map(|cell| {
                cell.strip_prefix('"')
                    .and_then(|s| s.strip_suffix('"'))
                    .unwrap_or(cell)
                    .to_owned()
            })
            .collect()
    };
    let mut lines = csv_text.lines();
    let header = parse_row(lines.next().unwrap());
    let kind_idx = header.iter().position(|c| c == "record_kind").unwrap();
    let value_idx = header.iter().position(|c| c == "value").unwrap();
    let unit_idx = header.iter().position(|c| c == "unit").unwrap();
    let status_idx = header.iter().position(|c| c == "status").unwrap();
    let has_negative_row = lines.any(|line| {
        let cols = parse_row(line);
        cols.get(kind_idx).map(String::as_str) == Some("balance")
            && cols.get(value_idx).map(String::as_str) == Some("-12.50")
            && cols.get(unit_idx).map(String::as_str) == Some("USD")
            && cols.get(status_idx).map(String::as_str) == Some("available")
    });
    assert!(
        has_negative_row,
        "expected exact -12.50 USD balance row in CSV:\n{csv_text}"
    );

    // B4: Plain-text `--preview` (without `--json`) emits full 4-line summary and writes no file.
    let all_preview_path = out_dir.join("all-preview.json");
    let (code, all_text, err) = run_cli(
        home.path(),
        Some(observed),
        &[
            "export",
            "--format",
            "json",
            "--scope",
            "all",
            "--output",
            all_preview_path.to_str().unwrap(),
            "--preview",
        ],
    );
    assert_eq!((code, err.as_str()), (0, ""), "all plain-text preview");
    let all_lines: Vec<&str> = all_text.lines().collect();
    assert_eq!(all_lines.len(), 4, "unexpected preview text:\n{all_text}");
    assert!(
        all_lines[0].starts_with("Preview: ")
            && all_lines[0].contains(&format!(
                "across 1 profiles -> {} (unencrypted, fileExists=false)",
                all_preview_path.display()
            )),
        "line 0: {}",
        all_lines[0]
    );
    assert_eq!(all_lines[1], "Period: all..all");
    let all_fields: Vec<&str> = all_lines[2]
        .strip_prefix("Fields: ")
        .expect("Fields line")
        .split(", ")
        .collect();
    for required in openusage_storage::READINGS_COLUMNS
        .iter()
        .chain(openusage_storage::LOCAL_USAGE_COLUMNS.iter())
    {
        assert!(
            all_fields.contains(required),
            "plain-text all preview missing field `{required}`: {all_fields:?}"
        );
    }
    assert_eq!(
        all_lines[3],
        "Redactions: identifiers_included=false, project_names_included=false, secrets_included=false"
    );
    assert!(!all_preview_path.exists());

    let local_preview_path = out_dir.join("local-preview.csv");
    let (code, local_text, err) = run_cli(
        home.path(),
        Some(observed),
        &[
            "export",
            "--format",
            "csv",
            "--scope",
            "local",
            "--since",
            "2026-12-18",
            "--until",
            "2026-12-19",
            "--output",
            local_preview_path.to_str().unwrap(),
            "--preview",
        ],
    );
    assert_eq!((code, err.as_str()), (0, ""), "local plain-text preview");
    let local_lines: Vec<&str> = local_text.lines().collect();
    assert_eq!(
        local_lines.len(),
        4,
        "unexpected preview text:\n{local_text}"
    );
    assert!(
        local_lines[0].starts_with("Preview: ")
            && local_lines[0].contains(&format!(
                "-> {} (unencrypted, fileExists=false)",
                local_preview_path.display()
            )),
        "line 0: {}",
        local_lines[0]
    );
    assert_eq!(local_lines[1], "Period: 2026-12-18..2026-12-19");
    let local_fields_line = local_lines[2]
        .strip_prefix("Fields: ")
        .expect("Fields line");
    assert_eq!(
        local_fields_line,
        openusage_storage::LOCAL_USAGE_COLUMNS.join(", ")
    );
    assert_eq!(
        local_lines[3],
        "Redactions: identifiers_included=false, project_names_included=false, secrets_included=false"
    );
    assert!(!local_preview_path.exists());
}
