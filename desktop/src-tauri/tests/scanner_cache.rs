//! V16/18/19/32 · Stale scanner cache after restore (`OU-LOG-005/011/024/028`, `SC-059`).
//!
//! External non-UI acceptance tests run in isolated subprocesses with private `0700` homes,
//! synthetic Claude Code / Codex logs, encrypted SQLCipher workspaces, and the real pinned
//! `openusage-ccusage-x86_64-unknown-linux-gnu` binary. See `scanner_cache_paths.md` for the
//! complete caller-to-test path table.
//!
//! Boundary: paused `SC-071` / `E` (`session_estimates`, `estimate_aliases`, `estimate_sources`)
//! is absent on `main` (`ccba33ba`) and stays on Rule 8 hold; E invalidation is not tested here.
//!
//! Run:
//!   cargo test -q --offline --locked -p openusage-desktop --features native-test --test scanner_cache
#![cfg(all(target_os = "linux", feature = "native-test"))]

use openusage_desktop::{
    WorkspaceService, backup,
    local_logs::{self, Schedule},
    local_usage::load_local_usage,
    private_sync::{load_private_sync, native_sync_tick},
    service::Memory,
    workspace::{StorageState, Workspace},
};
use openusage_storage::{LogConsent, LogSource, ProjectName, SavedNames, Storage};
use serde_json::{Value, json};
use std::{
    env, fs,
    io::{BufRead, BufReader},
    os::unix::ffi::OsStrExt,
    os::unix::fs::{PermissionsExt, symlink},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::mpsc,
    time::{Duration, Instant},
};
use uuid::Uuid;
use zeroize::Zeroizing;

const KEY: [u8; 32] = [0x37; 32];
const BACKUP_PASSWORD: &str = "synthetic-scanner-cache-password";
const FINGERPRINT_FILE: &str = "scanner-fingerprints.v1.json";
const CHECK_FILE: &str = "log-checks.v1.json";
const DAY: &str = "2026-12-18";
const NEXT: &str = "2026-12-19";
const T1: &str = "2026-12-19T12:00:00.000Z";
const T2: &str = "2026-12-19T15:00:00.000Z";
const T3: &str = "2026-12-19T16:00:00.000Z";
const T4: &str = "2026-12-19T17:00:00.000Z";
const T5: &str = "2026-12-19T18:00:00.000Z";
const T6: &str = "2026-12-19T19:00:00.000Z";
const DEVICE_ID: &str = "88888888-8888-4888-8888-888888888809";
const SYNC_TOKEN: &str = "ou1.809.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

const CASE_ENV: &str = "OU_SCANNER_CACHE_CASE";
const PHASE_ENV: &str = "OU_SCANNER_CACHE_PHASE";

struct ChildGuard(Child);

impl Drop for ChildGuard {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

struct ModeGuard {
    path: PathBuf,
    mode: u32,
}

impl Drop for ModeGuard {
    fn drop(&mut self) {
        let _ = fs::set_permissions(&self.path, fs::Permissions::from_mode(self.mode));
    }
}

fn require_non_root() {
    assert_ne!(
        unsafe { libc::geteuid() },
        0,
        "permission failure tests must run as an unprivileged user"
    );
}

fn pinned_ccusage() -> PathBuf {
    let path = env::var_os("OPENUSAGE_NATIVE_CCUSAGE")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("binaries/openusage-ccusage-x86_64-unknown-linux-gnu")
        });
    assert!(
        path.is_file(),
        "pinned ccusage binary missing at {} (set OPENUSAGE_NATIVE_CCUSAGE or provision desktop/src-tauri/binaries/openusage-ccusage-x86_64-unknown-linux-gnu)",
        path.display()
    );
    let expected = openusage_locallogs::pinned_sha256_here().expect("platform has pinned ccusage");
    let bytes = fs::read(&path).expect("read pinned ccusage");
    let actual = openusage_locallogs::sha256_hex(&bytes);
    assert_eq!(actual, expected, "pinned ccusage digest mismatch");
    path
}

fn new_private_root() -> (tempfile::TempDir, PathBuf) {
    let temp = tempfile::Builder::new()
        .permissions(fs::Permissions::from_mode(0o700))
        .tempdir()
        .unwrap();
    let root = temp.path().canonicalize().unwrap();
    let home = root.join("home");
    fs::create_dir_all(home.join("data")).unwrap();
    fs::create_dir_all(home.join("config")).unwrap();
    fs::create_dir_all(home.join("workspace")).unwrap();
    fs::create_dir_all(home.join("backups")).unwrap();
    fs::create_dir_all(home.join("bin")).unwrap();
    for dir in [&home, &home.join("workspace"), &home.join("backups")] {
        fs::set_permissions(dir, fs::Permissions::from_mode(0o700)).unwrap();
    }
    (temp, root)
}

fn current_case() -> String {
    std::thread::current().name().unwrap().to_owned()
}

fn in_phase() -> Option<String> {
    let name = current_case();
    if env::var(CASE_ENV).ok().as_deref() == Some(name.as_str()) {
        env::var(PHASE_ENV).ok()
    } else {
        None
    }
}

struct PhaseEnv<'a> {
    root: &'a Path,
    clock: Option<&'a str>,
    scanner: &'a Path,
    fixture: Option<&'a Path>,
    web_origin: Option<&'a str>,
}

fn run_phase(phase: &str, cfg: &PhaseEnv<'_>) {
    let name = current_case();
    let home = cfg.root.join("home");
    let mut cmd = Command::new(env::current_exe().unwrap());
    cmd.env_clear()
        .current_dir(&home)
        .env("HOME", &home)
        .env("XDG_DATA_HOME", home.join("data"))
        .env("XDG_CONFIG_HOME", home.join("config"))
        .env("OPENUSAGE_NATIVE_FIXTURE_ROOT", cfg.root)
        .env("OPENUSAGE_NATIVE_LOG_HOME", &home)
        .env("OPENUSAGE_NATIVE_SEED", "27")
        .env("OPENUSAGE_NATIVE_CCUSAGE", cfg.scanner)
        .env("TZ", "UTC")
        .env(CASE_ENV, &name)
        .env(PHASE_ENV, phase);
    if let Some(clock) = cfg.clock {
        cmd.env("OPENUSAGE_NATIVE_CLOCK", clock);
    }
    if let Some(fixture) = cfg.fixture {
        cmd.env("OPENUSAGE_NATIVE_SCANNER_FIXTURE", fixture);
    }
    if let Some(origin) = cfg.web_origin {
        cmd.env("OPENUSAGE_NATIVE_WEB_ORIGIN", origin);
        cmd.env("OPENUSAGE_PRIVATE_KEYRING_FIXTURE", cfg.root);
    }
    let output = cmd
        .args(["--exact", &name, "--nocapture"])
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "phase {phase} failed:\nstdout:\n{}\nstderr:\n{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
}

fn phase_root() -> PathBuf {
    PathBuf::from(env::var_os("OPENUSAGE_NATIVE_FIXTURE_ROOT").unwrap())
}

fn phase_home() -> PathBuf {
    phase_root().join("home")
}

fn ws_dir() -> PathBuf {
    phase_home().join("workspace")
}

fn backups_dir() -> PathBuf {
    phase_home().join("backups")
}

fn register_scan_listener() -> mpsc::Receiver<bool> {
    let (tx, rx) = mpsc::channel();
    local_logs::on_scanned(move |changed| {
        let _ = tx.send(changed);
    });
    rx
}

fn open_service_at(
    dir: PathBuf,
    start_immediately: bool,
) -> (WorkspaceService, mpsc::Receiver<bool>) {
    let rx = register_scan_listener();
    let memory = if start_immediately {
        Memory::default()
    } else {
        let mut memory = Memory::default();
        memory.scans = Some(Schedule::after_login());
        memory
    };
    let svc = WorkspaceService::start(memory, false);
    let mut ws = Workspace::with_services(dir, svc.1.clone(), svc.2.clone()).unwrap();
    let state = ws
        .bootstrap_with_key(|| Ok(Some(Zeroizing::new(KEY))))
        .storage;
    assert!(
        matches!(state, StorageState::Ready),
        "expected Ready workspace, got {state:?}"
    );
    ws.time_zone(Some("UTC")).unwrap();
    *svc.0.lock().unwrap() = Some(ws);
    (svc, rx)
}

fn open_service(start_immediately: bool) -> (WorkspaceService, mpsc::Receiver<bool>) {
    open_service_at(ws_dir(), start_immediately)
}

fn setup_workspace_db_at(ws: &Path) {
    fs::create_dir_all(ws).unwrap();
    fs::set_permissions(ws, fs::Permissions::from_mode(0o700)).unwrap();
    let storage = Storage::create(&ws.join("openusage.db"), &KEY).unwrap();
    drop(storage);
}

fn setup_workspace_db(home: &Path) {
    setup_workspace_db_at(&home.join("workspace"));
}

fn wait_scan_done(svc: &WorkspaceService, rx: &mpsc::Receiver<bool>) -> bool {
    let deadline = Instant::now() + Duration::from_secs(60);
    loop {
        let remain = deadline.saturating_duration_since(Instant::now());
        assert!(
            !remain.is_zero(),
            "timed out waiting for scan worker: {:?}",
            local_logs::load_local_logs(Some(&json!({})), svc)
        );
        let changed = rx
            .recv_timeout(remain)
            .expect("scan worker did not emit completion");
        if logs_view(svc)["scan"]["state"] != "running" {
            return changed;
        }
    }
}

fn force_scan(svc: &WorkspaceService, rx: &mpsc::Receiver<bool>) {
    local_logs::scan_local_logs(Some(&json!({})), svc).unwrap();
    assert!(
        wait_scan_done(svc, rx),
        "forced scan must emit changed=true"
    );
}

fn logs_view(svc: &WorkspaceService) -> Value {
    serde_json::to_value(local_logs::load_local_logs(Some(&json!({})), svc).unwrap()).unwrap()
}

fn tool_status(svc: &WorkspaceService) -> Value {
    serde_json::to_value(local_logs::load_local_log_tool_status(Some(&json!({})), svc).unwrap())
        .unwrap()
}

fn tool_entry(status: &Value, tool: &str) -> Value {
    status["tools"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["tool"] == tool)
        .cloned()
        .unwrap_or(Value::Null)
}

fn usage_view(svc: &WorkspaceService) -> Value {
    serde_json::to_value(
        load_local_usage(
            Some(&json!({"since": DAY, "until": NEXT, "period": "day", "scope": "combined"})),
            svc,
        )
        .unwrap(),
    )
    .unwrap()
}

fn usage_total(view: &Value, tool: &str) -> Option<String> {
    view["tools"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["tool"] == tool)
        .and_then(|row| row["totalTokens"].as_str().map(str::to_owned))
}

fn usage_logs_gone(view: &Value, tool: &str) -> bool {
    view["tools"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["tool"] == tool)
        .and_then(|row| row["logsGone"].as_bool())
        .unwrap_or(false)
}

fn rate_for(view: &Value, tool: &str) -> Option<String> {
    view["tokenRates"]
        .as_array()?
        .iter()
        .find(|row| row["tool"].as_str() == Some(tool))
        .and_then(|row| row["total"].as_str().map(str::to_owned))
}

fn expected_rate(tokens: u128, start_utc: &str, until_utc: &str) -> String {
    let from: jiff::Timestamp = start_utc.parse().unwrap();
    let until: jiff::Timestamp = until_utc.parse().unwrap();
    let ms = u128::try_from(until.as_millisecond() - from.as_millisecond()).unwrap();
    let tenths = tokens * 600_000;
    if tokens > 0 && tenths < ms {
        return "<0.1".into();
    }
    let rounded = (tenths * 2 + ms) / (2 * ms);
    format!("{}.{}", rounded / 10, rounded % 10)
}

fn read_json_file(path: &Path) -> Value {
    let bytes = fs::read(path).unwrap_or_else(|e| panic!("read {}: {e}", path.display()));
    serde_json::from_slice(&bytes).unwrap_or_else(|e| panic!("parse {}: {e}", path.display()))
}

fn assert_mode_0600(path: &Path) {
    let mode = fs::metadata(path).unwrap().permissions().mode() & 0o777;
    assert_eq!(mode, 0o600, "expected mode 0600 on {}", path.display());
}

fn write_claude_session(
    home: &Path,
    sub: &str,
    file_name: &str,
    n: usize,
    input_tokens: u64,
) -> PathBuf {
    let dir = home.join(".claude/projects").join(sub);
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join(file_name);
    let session_id = format!("50000000-0000-4000-8000-{n:012}");
    let msg_uuid = format!("50000000-0000-4000-8000-{:012}", n + 100);
    let minute = 10 + (n % 40);
    let ts = format!("{DAY}T13:{minute:02}:00.000Z");
    let line = json!({
        "type": "assistant",
        "sessionId": session_id,
        "uuid": msg_uuid,
        "cwd": "/synthetic/alpha",
        "timestamp": ts,
        "requestId": format!("req_{n}"),
        "message": {
            "id": format!("msg_{n}"),
            "type": "message",
            "role": "assistant",
            "model": "claude-sonnet-4-5-20250929",
            "content": [],
            "usage": {
                "input_tokens": input_tokens,
                "output_tokens": 0,
                "cache_creation_input_tokens": 0,
                "cache_read_input_tokens": 0
            }
        }
    });
    fs::write(&path, format!("{line}\n")).unwrap();
    path
}

fn write_codex_session(home: &Path, file_name: &str, n: usize, input_tokens: u64) -> PathBuf {
    let dir = home.join(".codex/sessions/2026/12/18");
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join(file_name);
    let session_id = format!("60000000-0000-4000-8000-{n:012}");
    let usage = json!({
        "input_tokens": input_tokens,
        "cached_input_tokens": 0,
        "output_tokens": 0,
        "reasoning_output_tokens": 0,
        "total_tokens": input_tokens
    });
    let lines = [
        json!({
            "timestamp": format!("{DAY}T12:00:00.000Z"),
            "type": "session_meta",
            "payload": {
                "id": session_id,
                "cwd": "/synthetic/beta",
                "originator": "codex_cli_rs",
                "cli_version": "0.166.0"
            }
        }),
        json!({
            "timestamp": format!("{DAY}T12:00:01.000Z"),
            "type": "turn_context",
            "payload": {"cwd": "/synthetic/beta", "model": "gpt-5-codex"}
        }),
        json!({
            "timestamp": format!("{DAY}T12:00:05.000Z"),
            "type": "event_msg",
            "payload": {
                "type": "token_count",
                "info": {
                    "total_token_usage": usage,
                    "last_token_usage": usage,
                    "model_context_window": 272000
                }
            }
        }),
    ];
    fs::write(
        &path,
        lines
            .iter()
            .map(|row| format!("{row}\n"))
            .collect::<String>(),
    )
    .unwrap();
    path
}

fn set_mtime(path: &Path, secs: i64, nsec: i64) {
    let c_path = std::ffi::CString::new(path.as_os_str().as_bytes()).unwrap();
    let times = [
        libc::timespec {
            tv_sec: secs,
            tv_nsec: nsec,
        },
        libc::timespec {
            tv_sec: secs,
            tv_nsec: nsec,
        },
    ];
    let rc = unsafe { libc::utimensat(libc::AT_FDCWD, c_path.as_ptr(), times.as_ptr(), 0) };
    assert_eq!(rc, 0, "utimensat failed on {}", path.display());
}

fn create_backup(svc: &WorkspaceService, name: &str) -> String {
    let dest = svc
        .access(|ws| {
            backup::create(
                &backups_dir(),
                ws.backup_snapshot()?,
                Zeroizing::new(BACKUP_PASSWORD.into()),
            )
        })
        .unwrap();
    fs::write(phase_root().join(name), &dest.file_name).unwrap();
    dest.file_name
}

fn restore_archive(svc: &WorkspaceService, name: &str) -> Value {
    let file_name = fs::read_to_string(phase_root().join(name)).unwrap();
    let applied = svc
        .access(|ws| {
            let preview = ws.prepare_restore_preview(
                &backups_dir(),
                &file_name,
                Zeroizing::new(BACKUP_PASSWORD.into()),
            )?;
            ws.apply_restore(&preview.preview_id, true)
        })
        .unwrap();
    assert!(applied.applied);
    serde_json::to_value(applied).unwrap()
}

fn restore_checkpoint(svc: &WorkspaceService, checkpoint_id: &str) -> Value {
    let applied = svc
        .access(|ws| {
            let preview = ws.prepare_checkpoint_restore_preview(checkpoint_id)?;
            ws.apply_restore(&preview.preview_id, true)
        })
        .unwrap();
    assert!(applied.applied);
    serde_json::to_value(applied).unwrap()
}

fn source_id(tool: &str) -> String {
    let storage = Storage::open(&ws_dir().join("openusage.db"), &KEY).unwrap();
    storage
        .log_sources()
        .unwrap()
        .into_iter()
        .find(|s| s.tool == tool)
        .unwrap_or_else(|| panic!("missing source for {tool}"))
        .id
}

fn source_row(ws_dir: &Path, tool: &str, folder: &Path) -> LogSource {
    let storage = Storage::open(&ws_dir.join("openusage.db"), &KEY).unwrap();
    let want = folder.to_str().unwrap();
    storage
        .log_sources()
        .unwrap()
        .into_iter()
        .find(|s| s.tool == tool && s.folder == want)
        .unwrap_or_else(|| panic!("missing source for {tool} at {want}"))
}

fn source_updated_at_utc(ws_dir: &Path, sid: &str) -> String {
    let conn = rusqlite::Connection::open(ws_dir.join("openusage.db")).unwrap();
    let hex: String = KEY.iter().map(|b| format!("{b:02x}")).collect();
    conn.pragma_update(None, "key", format!("x'{hex}'"))
        .unwrap();
    conn.query_row(
        "SELECT updated_at_utc FROM log_sources WHERE id = ?1",
        [sid],
        |row| row.get(0),
    )
    .unwrap()
}

fn source_total(ws_dir: &Path, sid: &str) -> u64 {
    let storage = Storage::open(&ws_dir.join("openusage.db"), &KEY).unwrap();
    storage
        .local_usage_days(DAY, DAY)
        .unwrap()
        .into_iter()
        .filter(|row| row.log_source_id == sid)
        .map(|row| row.counts.total_tokens)
        .sum()
}

fn fingerprint_for_folder(ws_dir: &Path, tool: &str, folder: &Path) -> Option<Value> {
    let path = ws_dir.join(FINGERPRINT_FILE);
    if !path.try_exists().unwrap() {
        return None;
    }
    let map = read_json_file(&path);
    let obj = map.as_object().expect("fingerprint map");
    let prefix = format!("{tool}\0");
    let want = folder.to_str().unwrap();
    let mut matches = obj
        .iter()
        .filter(|(k, _)| k.starts_with(&prefix) && k.split('\0').any(|part| part == want))
        .map(|(_, v)| v);
    let fp = matches.next()?;
    assert!(
        fp.is_object() && matches.all(|v| v == fp),
        "ambiguous {tool} fingerprints: {map}"
    );
    Some(fp.clone())
}

fn single_fingerprint_opt(ws_dir: &Path, tool: &str) -> Option<Value> {
    let path = ws_dir.join(FINGERPRINT_FILE);
    if !path.try_exists().unwrap() {
        return None;
    }
    let map = read_json_file(&path);
    let obj = map.as_object().expect("fingerprint map");
    obj.iter()
        .find(|(k, _)| k.starts_with(&format!("{tool}\0")))
        .map(|(_, v)| v.clone())
}

fn single_fingerprint(ws_dir: &Path, tool: &str) -> Value {
    single_fingerprint_opt(ws_dir, tool)
        .unwrap_or_else(|| panic!("missing fingerprint for {tool} in {}", ws_dir.display()))
}

fn read_checks(ws_dir: &Path) -> Value {
    let path = ws_dir.join(CHECK_FILE);
    if !path.try_exists().unwrap() {
        Value::Null
    } else {
        read_json_file(&path)
    }
}

fn check_for_source(ws_dir: &Path, source: &str) -> Option<Value> {
    let checks = read_checks(ws_dir);
    checks.get(source).cloned()
}

fn assert_no_check_for(ws_dir: &Path, source: &str, scan_at: &str, checked_at: &str) {
    if let Some(entry) = check_for_source(ws_dir, source) {
        assert!(
            !(entry["scan_at_utc"] == scan_at && entry["checked_at_utc"] == checked_at),
            "log-checks.v1.json falsely confirmed scan {scan_at} unchanged at {checked_at}: {entry}"
        );
    }
}

fn write_fake_executable(path: &Path, marker: &Path) {
    let body = format!("#!/bin/sh\ntouch '{}'\nexit 0\n", marker.display());
    let temp = path.with_extension("replaced");
    fs::write(&temp, body).unwrap();
    fs::set_permissions(&temp, fs::Permissions::from_mode(0o755)).unwrap();
    fs::rename(&temp, path).unwrap();
}

fn copy_real_scanner(src: &Path, dst: &Path) {
    fs::copy(src, dst).unwrap();
    fs::set_permissions(dst, fs::Permissions::from_mode(0o755)).unwrap();
}

fn copy_fixture_scanner(dst: &Path) {
    let bytes = include_bytes!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/native/fixtures/synthetic-scanner.py"
    ));
    fs::write(dst, bytes).unwrap();
    fs::set_permissions(dst, fs::Permissions::from_mode(0o700)).unwrap();
}

fn wait_for_file_contains(path: &Path, needle: &str) {
    let deadline = Instant::now() + Duration::from_secs(30);
    while Instant::now() < deadline {
        if fs::read_to_string(path).is_ok_and(|text| text.contains(needle)) {
            return;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    panic!("timed out waiting for {needle:?} in {}", path.display());
}

fn setup_refresh_service(root: &Path) -> (ChildGuard, String) {
    let made = Command::new("openssl")
        .args(
            "req -x509 -newkey rsa:2048 -nodes -sha256 -days 1 -subj /CN=127.0.0.1 -addext subjectAltName=IP:127.0.0.1 -addext basicConstraints=critical,CA:TRUE -keyout"
                .split(' '),
        )
        .arg(root.join("board-key.pem"))
        .arg("-out")
        .arg(root.join("board-ca.pem"))
        .stderr(Stdio::null())
        .status()
        .unwrap();
    assert!(made.success(), "openssl cert generation failed");
    let mut node = Command::new("node")
        .arg(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/tests/fixtures/refresh-service.mjs"
        ))
        .arg(root)
        .env_remove("NODE_OPTIONS")
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let stdout = node.stdout.take().unwrap();
    let guard = ChildGuard(node);
    let mut origin = String::new();
    BufReader::new(stdout).read_line(&mut origin).unwrap();
    (guard, origin.trim().to_owned())
}

fn enroll_sync_keys(root: &Path, origin: &str) {
    let id = Uuid::parse_str(DEVICE_ID).unwrap();
    let mut storage = Storage::open(&root.join("home/workspace/openusage.db"), &KEY).unwrap();
    storage
        .enroll_private_sync(origin, id, SYNC_TOKEN, 1)
        .unwrap();
    let hex_key = |storage: &Storage| -> String {
        let state = storage.private_sync_enrollment().unwrap().unwrap();
        let (_, bytes) = state.key().browser_link_key();
        bytes.iter().map(|b| format!("{b:02x}")).collect()
    };
    let revoked = hex_key(&storage);
    storage.rotate_private_sync_key(id, 1, 2).unwrap();
    let current = hex_key(&storage);
    let keys = json!({"desktopId": DEVICE_ID, "revoked": revoked, "current": current});
    fs::write(root.join("keys.json"), keys.to_string()).unwrap();
}

fn trigger_wake_claim(root: &Path, svc: &WorkspaceService, case: &str) {
    let shown = serde_json::to_value(load_private_sync(Some(&json!({})), svc).unwrap()).unwrap()
        ["lastRefresh"]
        .clone();
    fs::write(root.join("case"), case).unwrap();
    native_sync_tick(svc);
    let now = serde_json::to_value(load_private_sync(Some(&json!({})), svc).unwrap()).unwrap()
        ["lastRefresh"]
        .clone();
    assert_eq!(
        now["result"], "ran",
        "wake claim {case:?} did not run: {now}"
    );
    assert_ne!(
        now, shown,
        "wake claim {case:?} did not advance lastRefresh"
    );
}

// ---------------------------------------------------------------------------
// 1. Same-width edit collision on older file (RED on ccba33ba)
// ---------------------------------------------------------------------------

#[test]
fn same_width_edit_on_older_file_must_rescan() {
    if let Some(phase) = in_phase() {
        let (svc, rx) = open_service(true);
        assert!(wait_scan_done(&svc, &rx));
        let usage = usage_view(&svc);
        let status = tool_status(&svc);
        let entry = tool_entry(&status, "claude");
        if phase == "scan1" {
            assert_eq!(usage_total(&usage, "claude").as_deref(), Some("50"));
            assert_eq!(entry["lastScanAtUtc"].as_str(), Some(T1));
            assert_mode_0600(&ws_dir().join(FINGERPRINT_FILE));
            let fp = single_fingerprint(&ws_dir(), "claude");
            assert_eq!(fp["files"], 2);
            assert_eq!(fp["max_mtime_ns"], 1_000_000_200_000_000_000i64);
            fs::write(phase_root().join("fp1.json"), fp.to_string()).unwrap();
        } else {
            let sid = source_id("claude");
            assert_no_check_for(&ws_dir(), &sid, T1, T2);
            assert_eq!(
                usage_total(&usage, "claude").as_deref(),
                Some("60"),
                "OU-LOG-024/028: same-width edit of older file must rescan instead of keeping stale 50"
            );
            assert_eq!(entry["lastScanAtUtc"].as_str(), Some(T2));
        }
        assert!(svc.quit());
        return;
    }

    let (_tmp, root) = new_private_root();
    let scanner = pinned_ccusage();
    let home = root.join("home");
    setup_workspace_db(&home);
    let a = write_claude_session(&home, "-synthetic-alpha", "a.jsonl", 1, 10);
    let b = write_claude_session(&home, "-synthetic-alpha", "b.jsonl", 2, 40);
    set_mtime(&a, 1_000_000_000, 0);
    set_mtime(&b, 1_000_000_200, 0);
    let len_a_before = fs::metadata(&a).unwrap().len();
    let len_b = fs::metadata(&b).unwrap().len();

    run_phase(
        "scan1",
        &PhaseEnv {
            root: &root,
            clock: Some(T1),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );

    let edited = fs::read_to_string(&a)
        .unwrap()
        .replace("\"input_tokens\":10", "\"input_tokens\":20");
    assert_eq!(edited.len() as u64, len_a_before);
    fs::write(&a, edited).unwrap();
    set_mtime(&a, 1_000_000_100, 0);
    assert_eq!(
        fs::metadata(&a).unwrap().len() + fs::metadata(&b).unwrap().len(),
        len_a_before + len_b
    );

    run_phase(
        "scan2",
        &PhaseEnv {
            root: &root,
            clock: Some(T2),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
}

// ---------------------------------------------------------------------------
// 2. Same-width decrease on older file must record logsGone (RED on ccba33ba)
// ---------------------------------------------------------------------------

#[test]
fn same_width_decrease_on_older_file_must_record_logs_gone() {
    if let Some(phase) = in_phase() {
        let (svc, rx) = open_service(true);
        assert!(wait_scan_done(&svc, &rx));
        let usage = usage_view(&svc);
        if phase == "scan1" {
            assert_eq!(usage_total(&usage, "claude").as_deref(), Some("60"));
        } else {
            let sid = source_id("claude");
            assert_no_check_for(&ws_dir(), &sid, T1, T2);
            assert_eq!(usage_total(&usage, "claude").as_deref(), Some("60"));
            assert!(
                usage_logs_gone(&usage, "claude"),
                "OU-LOG-011: same-width decrease on older file must record logsGone"
            );
            let diffs = usage["differences"].as_array().unwrap();
            assert!(
                diffs
                    .iter()
                    .any(|d| d["savedTotalTokens"] == "60" && d["newTotalTokens"] == "50"),
                "OU-LOG-011: missing difference 60->50: {diffs:?}"
            );
        }
        assert!(svc.quit());
        return;
    }

    let (_tmp, root) = new_private_root();
    let scanner = pinned_ccusage();
    let home = root.join("home");
    setup_workspace_db(&home);
    let a = write_claude_session(&home, "-synthetic-alpha", "a.jsonl", 1, 20);
    let b = write_claude_session(&home, "-synthetic-alpha", "b.jsonl", 2, 40);
    set_mtime(&a, 1_000_000_000, 0);
    set_mtime(&b, 1_000_000_200, 0);
    let len_a = fs::metadata(&a).unwrap().len();

    run_phase(
        "scan1",
        &PhaseEnv {
            root: &root,
            clock: Some(T1),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );

    let edited = fs::read_to_string(&a)
        .unwrap()
        .replace("\"input_tokens\":20", "\"input_tokens\":10");
    assert_eq!(edited.len() as u64, len_a);
    fs::write(&a, edited).unwrap();
    set_mtime(&a, 1_000_000_100, 0);

    run_phase(
        "scan2",
        &PhaseEnv {
            root: &root,
            clock: Some(T2),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
}

// ---------------------------------------------------------------------------
// 3. Fingerprint change, deletion, corrupt/oversized cache, manual recovery (GREEN)
// ---------------------------------------------------------------------------

#[test]
fn fingerprint_change_and_manual_recovery_controls() {
    if let Some(phase) = in_phase() {
        match phase.as_str() {
            "scan1" => {
                let (svc, rx) = open_service(true);
                assert!(wait_scan_done(&svc, &rx));
                assert_eq!(
                    usage_total(&usage_view(&svc), "claude").as_deref(),
                    Some("50")
                );
                assert!(svc.quit());
            }
            "manual_recover" => {
                let (svc, rx) = open_service(false);
                force_scan(&svc, &rx);
                let usage = usage_view(&svc);
                assert_eq!(usage_total(&usage, "claude").as_deref(), Some("60"));
                assert_eq!(
                    tool_entry(&tool_status(&svc), "claude")["lastScanAtUtc"],
                    T2
                );
                assert_no_check_for(&ws_dir(), &source_id("claude"), T1, T2);
                assert!(svc.quit());
            }
            "size_and_mtime_change" => {
                let (svc, rx) = open_service(true);
                assert!(wait_scan_done(&svc, &rx));
                assert_eq!(
                    usage_total(&usage_view(&svc), "claude").as_deref(),
                    Some("420")
                );
                assert_eq!(
                    tool_entry(&tool_status(&svc), "claude")["lastScanAtUtc"],
                    T3
                );
                assert!(svc.quit());
            }
            "delete_logs_gone" => {
                let (svc, rx) = open_service(true);
                assert!(wait_scan_done(&svc, &rx));
                let usage = usage_view(&svc);
                assert_eq!(usage_total(&usage, "claude").as_deref(), Some("420"));
                assert!(usage_logs_gone(&usage, "claude"));
                assert!(
                    usage["differences"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .any(|d| d["savedTotalTokens"] == "420" && d["newTotalTokens"] == "20")
                );
                assert!(svc.quit());
            }
            "corrupt_cache" => {
                let (svc, rx) = open_service(true);
                assert!(wait_scan_done(&svc, &rx));
                assert_eq!(
                    usage_total(&usage_view(&svc), "claude").as_deref(),
                    Some("420")
                );
                assert_eq!(
                    tool_entry(&tool_status(&svc), "claude")["lastScanAtUtc"],
                    T5
                );
                let fp_bytes = fs::read(ws_dir().join(FINGERPRINT_FILE)).unwrap();
                let parsed: Value = serde_json::from_slice(&fp_bytes).unwrap();
                assert!(
                    parsed
                        .as_object()
                        .unwrap()
                        .keys()
                        .any(|k| k.starts_with("claude\0")),
                    "expected matching claude entry after corrupt_cache rebuild: {parsed}"
                );
                fs::write(phase_root().join("valid-fp.json"), &fp_bytes).unwrap();
                assert!(svc.quit());
            }
            "oversized_cache" => {
                let (svc, rx) = open_service(true);
                assert!(wait_scan_done(&svc, &rx));
                assert_eq!(
                    usage_total(&usage_view(&svc), "claude").as_deref(),
                    Some("420")
                );
                assert_eq!(
                    tool_entry(&tool_status(&svc), "claude")["lastScanAtUtc"],
                    T6
                );
                assert_no_check_for(&ws_dir(), &source_id("claude"), T5, T6);
                assert!(svc.quit());
            }
            other => panic!("unexpected phase {other}"),
        }
        return;
    }

    let (_tmp, root) = new_private_root();
    let scanner = pinned_ccusage();
    let home = root.join("home");
    setup_workspace_db(&home);
    let a = write_claude_session(&home, "-synthetic-alpha", "a.jsonl", 1, 10);
    let b = write_claude_session(&home, "-synthetic-alpha", "b.jsonl", 2, 40);
    set_mtime(&a, 1_000_000_000, 0);
    set_mtime(&b, 1_000_000_200, 0);

    run_phase(
        "scan1",
        &PhaseEnv {
            root: &root,
            clock: Some(T1),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
    let edited = fs::read_to_string(&a)
        .unwrap()
        .replace("\"input_tokens\":10", "\"input_tokens\":20");
    fs::write(&a, edited).unwrap();
    set_mtime(&a, 1_000_000_100, 0);
    run_phase(
        "manual_recover",
        &PhaseEnv {
            root: &root,
            clock: Some(T2),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
    write_claude_session(&home, "-synthetic-alpha", "b.jsonl", 2, 400);
    set_mtime(&b, 1_000_000_300, 0);
    run_phase(
        "size_and_mtime_change",
        &PhaseEnv {
            root: &root,
            clock: Some(T3),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
    fs::remove_file(&b).unwrap();
    run_phase(
        "delete_logs_gone",
        &PhaseEnv {
            root: &root,
            clock: Some(T4),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
    fs::write(home.join("workspace").join(FINGERPRINT_FILE), b"{not-json").unwrap();
    run_phase(
        "corrupt_cache",
        &PhaseEnv {
            root: &root,
            clock: Some(T5),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
    let mut padded = fs::read(root.join("valid-fp.json")).unwrap();
    let expected_parsed: Value = serde_json::from_slice(&padded).unwrap();
    assert!(padded.len() <= 256 * 1024);
    padded.resize(256 * 1024 + 1, b' ');
    let reparsed: Value =
        serde_json::from_slice(&padded).expect("padded oversized cache must remain valid JSON");
    assert_eq!(reparsed, expected_parsed);
    fs::write(home.join("workspace").join(FINGERPRINT_FILE), &padded).unwrap();
    run_phase(
        "oversized_cache",
        &PhaseEnv {
            root: &root,
            clock: Some(T6),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
}

// ---------------------------------------------------------------------------
// 4. Archive restore A after scanning B at same root (RED on ccba33ba)
// ---------------------------------------------------------------------------

#[test]
fn restore_archive_a_with_b_logs_must_rebuild_on_non_forced_pass() {
    if let Some(phase) = in_phase() {
        match phase.as_str() {
            "scan_a" => {
                let (svc, rx) = open_service(true);
                assert!(wait_scan_done(&svc, &rx));
                assert_eq!(
                    usage_total(&usage_view(&svc), "claude").as_deref(),
                    Some("10000")
                );
                assert_eq!(
                    tool_entry(&tool_status(&svc), "claude")["lastScanAtUtc"],
                    T1
                );
                assert_mode_0600(&ws_dir().join(FINGERPRINT_FILE));
                assert!(!ws_dir().join(CHECK_FILE).exists());
                create_backup(&svc, "archive_a.name");
                assert!(svc.quit());
            }
            "scan_b" => {
                let (svc, rx) = open_service(true);
                assert!(wait_scan_done(&svc, &rx));
                assert_eq!(
                    usage_total(&usage_view(&svc), "claude").as_deref(),
                    Some("35000")
                );
                assert_eq!(
                    tool_entry(&tool_status(&svc), "claude")["lastScanAtUtc"],
                    T2
                );
                assert!(svc.quit());
            }
            "restore_a" => {
                let (svc, _rx) = open_service(false);
                assert_eq!(
                    usage_total(&usage_view(&svc), "claude").as_deref(),
                    Some("35000")
                );
                restore_archive(&svc, "archive_a.name");
                assert_eq!(
                    usage_total(&usage_view(&svc), "claude").as_deref(),
                    Some("10000")
                );
                assert_eq!(
                    tool_entry(&tool_status(&svc), "claude")["lastScanAtUtc"],
                    T1
                );
                assert!(svc.quit());
            }
            "post_restore_non_forced" => {
                let (svc, rx) = open_service(true);
                assert!(wait_scan_done(&svc, &rx));
                let usage = usage_view(&svc);
                let status = tool_status(&svc);
                let sid = source_id("claude");
                assert_no_check_for(&ws_dir(), &sid, T1, T4);
                let stale_rate = expected_rate(10_000, "2026-12-18T00:00:00.000Z", T4);
                assert_ne!(
                    rate_for(&usage, "claude").as_deref(),
                    Some(stale_rate.as_str()),
                    "SC-059: post-restore pass must not advance A freshness ({stale_rate}) without rebuilding"
                );
                assert_eq!(
                    usage_total(&usage, "claude").as_deref(),
                    Some("35000"),
                    "OU-LOG-024/028: non-forced pass after restoring A must rebuild B's 35000 logs"
                );
                let rebuilt_rate = expected_rate(35_000, "2026-12-18T00:00:00.000Z", T4);
                assert_ne!(rebuilt_rate, "0.0");
                assert_eq!(
                    rate_for(&usage, "claude").as_deref(),
                    Some(rebuilt_rate.as_str()),
                    "SC-059: rebuilt B totals at T4 must report exact positive rate {rebuilt_rate}"
                );
                assert_eq!(tool_entry(&status, "claude")["lastScanAtUtc"], T4);
                assert!(svc.quit());
            }
            other => panic!("unexpected phase {other}"),
        }
        return;
    }

    let (_tmp, root) = new_private_root();
    let scanner = pinned_ccusage();
    let home = root.join("home");
    setup_workspace_db(&home);
    write_claude_session(&home, "-synthetic-alpha", "a.jsonl", 1, 10_000);
    run_phase(
        "scan_a",
        &PhaseEnv {
            root: &root,
            clock: Some(T1),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
    write_claude_session(&home, "-synthetic-alpha", "b.jsonl", 2, 25_000);
    run_phase(
        "scan_b",
        &PhaseEnv {
            root: &root,
            clock: Some(T2),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
    run_phase(
        "restore_a",
        &PhaseEnv {
            root: &root,
            clock: Some(T3),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
    run_phase(
        "post_restore_non_forced",
        &PhaseEnv {
            root: &root,
            clock: Some(T4),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
}

// ---------------------------------------------------------------------------
// 5. Legitimate unchanged check + manual recovery after restore (GREEN)
// ---------------------------------------------------------------------------

#[test]
fn restore_archive_manual_recovery_and_legitimate_unchanged_check_control() {
    if let Some(phase) = in_phase() {
        match phase.as_str() {
            "scan_a" => {
                let (svc, rx) = open_service(true);
                assert!(wait_scan_done(&svc, &rx));
                assert_eq!(
                    usage_total(&usage_view(&svc), "claude").as_deref(),
                    Some("10000")
                );
                assert!(!ws_dir().join(CHECK_FILE).exists());
                create_backup(&svc, "archive_a.name");
                assert!(svc.quit());
            }
            "unchanged_warm" => {
                let (svc, rx) = open_service(true);
                assert!(wait_scan_done(&svc, &rx));
                assert_eq!(
                    tool_entry(&tool_status(&svc), "claude")["lastScanAtUtc"],
                    T1
                );
                let check_path = ws_dir().join(CHECK_FILE);
                assert_mode_0600(&check_path);
                let checks = read_checks(&ws_dir());
                let sid = source_id("claude");
                assert_eq!(checks[&sid]["scan_at_utc"], T1);
                assert_eq!(checks[&sid]["checked_at_utc"], T2);
                let usage = usage_view(&svc);
                assert_eq!(
                    rate_for(&usage, "claude").as_deref(),
                    Some(expected_rate(10_000, "2026-12-18T00:00:00.000Z", T2).as_str())
                );
                assert!(svc.quit());
            }
            "scan_b" => {
                let (svc, rx) = open_service(true);
                assert!(wait_scan_done(&svc, &rx));
                assert_eq!(
                    usage_total(&usage_view(&svc), "claude").as_deref(),
                    Some("35000")
                );
                assert_eq!(
                    tool_entry(&tool_status(&svc), "claude")["lastScanAtUtc"],
                    T3
                );
                let usage = usage_view(&svc);
                assert_eq!(
                    rate_for(&usage, "claude").as_deref(),
                    Some(expected_rate(35_000, "2026-12-18T00:00:00.000Z", T3).as_str())
                );
                assert!(svc.quit());
            }
            "restore_and_manual_recover" => {
                let (svc, rx) = open_service(false);
                restore_archive(&svc, "archive_a.name");
                assert_eq!(
                    usage_total(&usage_view(&svc), "claude").as_deref(),
                    Some("10000")
                );
                force_scan(&svc, &rx);
                assert_eq!(
                    usage_total(&usage_view(&svc), "claude").as_deref(),
                    Some("35000")
                );
                assert_eq!(
                    tool_entry(&tool_status(&svc), "claude")["lastScanAtUtc"],
                    T4
                );
                assert_no_check_for(&ws_dir(), &source_id("claude"), T1, T4);
                assert!(svc.quit());
            }
            other => panic!("unexpected phase {other}"),
        }
        return;
    }

    let (_tmp, root) = new_private_root();
    let scanner = pinned_ccusage();
    let home = root.join("home");
    setup_workspace_db(&home);
    write_claude_session(&home, "-synthetic-alpha", "a.jsonl", 1, 10_000);
    run_phase(
        "scan_a",
        &PhaseEnv {
            root: &root,
            clock: Some(T1),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
    run_phase(
        "unchanged_warm",
        &PhaseEnv {
            root: &root,
            clock: Some(T2),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
    write_claude_session(&home, "-synthetic-alpha", "b.jsonl", 2, 25_000);
    run_phase(
        "scan_b",
        &PhaseEnv {
            root: &root,
            clock: Some(T3),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
    run_phase(
        "restore_and_manual_recover",
        &PhaseEnv {
            root: &root,
            clock: Some(T4),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
}

// ---------------------------------------------------------------------------
// 6. Checkpoint restore B with newer C logs on disk (RED on ccba33ba)
// ---------------------------------------------------------------------------

#[test]
fn restore_checkpoint_with_newer_logs_must_rebuild_on_non_forced_pass() {
    if let Some(phase) = in_phase() {
        match phase.as_str() {
            "scan_a" => {
                let (svc, rx) = open_service(true);
                assert!(wait_scan_done(&svc, &rx));
                create_backup(&svc, "archive_a.name");
                assert!(svc.quit());
            }
            "scan_b" => {
                let (svc, rx) = open_service(true);
                assert!(wait_scan_done(&svc, &rx));
                assert_eq!(
                    usage_total(&usage_view(&svc), "claude").as_deref(),
                    Some("35000")
                );
                assert_eq!(
                    tool_entry(&tool_status(&svc), "claude")["lastScanAtUtc"],
                    T2
                );
                assert!(svc.quit());
            }
            "restore_a_capture_checkpoint_b" => {
                let (svc, _rx) = open_service(false);
                let applied = restore_archive(&svc, "archive_a.name");
                let cp_id = applied["checkpoint"]["id"].as_str().unwrap();
                fs::write(phase_root().join("checkpoint_b.id"), cp_id).unwrap();
                assert!(svc.quit());
            }
            "scan_c" => {
                let (svc, rx) = open_service(true);
                assert!(wait_scan_done(&svc, &rx));
                assert_eq!(
                    usage_total(&usage_view(&svc), "claude").as_deref(),
                    Some("45000")
                );
                assert_eq!(
                    tool_entry(&tool_status(&svc), "claude")["lastScanAtUtc"],
                    T3
                );
                assert!(svc.quit());
            }
            "restore_checkpoint_b" => {
                let (svc, _rx) = open_service(false);
                let cp_id = fs::read_to_string(phase_root().join("checkpoint_b.id")).unwrap();
                restore_checkpoint(&svc, cp_id.trim());
                assert_eq!(
                    usage_total(&usage_view(&svc), "claude").as_deref(),
                    Some("35000")
                );
                assert_eq!(
                    tool_entry(&tool_status(&svc), "claude")["lastScanAtUtc"],
                    T2
                );
                assert!(svc.quit());
            }
            "post_checkpoint_non_forced" => {
                let (svc, rx) = open_service(true);
                assert!(wait_scan_done(&svc, &rx));
                let sid = source_id("claude");
                assert_no_check_for(&ws_dir(), &sid, T2, T5);
                assert_eq!(
                    usage_total(&usage_view(&svc), "claude").as_deref(),
                    Some("45000"),
                    "OU-LOG-024/028: non-forced pass after checkpoint restore B must rebuild C's 45000 logs"
                );
                assert_eq!(
                    tool_entry(&tool_status(&svc), "claude")["lastScanAtUtc"],
                    T5
                );
                assert!(svc.quit());
            }
            other => panic!("unexpected phase {other}"),
        }
        return;
    }

    let (_tmp, root) = new_private_root();
    let scanner = pinned_ccusage();
    let home = root.join("home");
    setup_workspace_db(&home);
    write_claude_session(&home, "-synthetic-alpha", "a.jsonl", 1, 10_000);
    run_phase(
        "scan_a",
        &PhaseEnv {
            root: &root,
            clock: Some(T1),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
    write_claude_session(&home, "-synthetic-alpha", "b.jsonl", 2, 25_000);
    run_phase(
        "scan_b",
        &PhaseEnv {
            root: &root,
            clock: Some(T2),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
    run_phase(
        "restore_a_capture_checkpoint_b",
        &PhaseEnv {
            root: &root,
            clock: Some(T3),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
    write_claude_session(&home, "-synthetic-alpha", "c.jsonl", 3, 10_000);
    run_phase(
        "scan_c",
        &PhaseEnv {
            root: &root,
            clock: Some(T3),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
    run_phase(
        "restore_checkpoint_b",
        &PhaseEnv {
            root: &root,
            clock: Some(T4),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
    run_phase(
        "post_checkpoint_non_forced",
        &PhaseEnv {
            root: &root,
            clock: Some(T5),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
}

// ---------------------------------------------------------------------------
// 6b. Restore different contents with equal scan timestamps (RED on ccba33ba)
// ---------------------------------------------------------------------------

#[test]
fn restore_different_contents_with_equal_scan_timestamp_must_rebuild() {
    if let Some(phase) = in_phase() {
        match phase.as_str() {
            "scan_a" => {
                let (svc, rx) = open_service(true);
                assert!(wait_scan_done(&svc, &rx));
                assert_eq!(
                    usage_total(&usage_view(&svc), "claude").as_deref(),
                    Some("10000")
                );
                assert_eq!(
                    tool_entry(&tool_status(&svc), "claude")["lastScanAtUtc"],
                    T1
                );
                create_backup(&svc, "archive_a.name");
                assert!(svc.quit());
            }
            "scan_b_same_ts" => {
                let (svc, rx) = open_service(true);
                assert!(wait_scan_done(&svc, &rx));
                assert_eq!(
                    usage_total(&usage_view(&svc), "claude").as_deref(),
                    Some("35000")
                );
                assert_eq!(
                    tool_entry(&tool_status(&svc), "claude")["lastScanAtUtc"],
                    T1
                );
                assert!(svc.quit());
            }
            "restore_a_same_ts" => {
                let (svc, _rx) = open_service(false);
                restore_archive(&svc, "archive_a.name");
                assert_eq!(
                    usage_total(&usage_view(&svc), "claude").as_deref(),
                    Some("10000")
                );
                assert_eq!(
                    tool_entry(&tool_status(&svc), "claude")["lastScanAtUtc"],
                    T1
                );
                assert!(svc.quit());
            }
            "post_restore_non_forced" => {
                let (svc, rx) = open_service(true);
                assert!(wait_scan_done(&svc, &rx));
                let usage = usage_view(&svc);
                let status = tool_status(&svc);
                let sid = source_id("claude");
                assert_no_check_for(&ws_dir(), &sid, T1, T2);
                let stale_rate = expected_rate(10_000, "2026-12-18T00:00:00.000Z", T2);
                assert_ne!(
                    rate_for(&usage, "claude").as_deref(),
                    Some(stale_rate.as_str()),
                    "SC-059: equal-timestamp restore must not advance stale A freshness ({stale_rate})"
                );
                assert_eq!(
                    usage_total(&usage, "claude").as_deref(),
                    Some("35000"),
                    "OU-LOG-024/028: restoring different content with equal last_scan_at_utc must rebuild B's 35000"
                );
                let rebuilt_rate = expected_rate(35_000, "2026-12-18T00:00:00.000Z", T2);
                assert_ne!(rebuilt_rate, "0.0");
                assert_eq!(
                    rate_for(&usage, "claude").as_deref(),
                    Some(rebuilt_rate.as_str())
                );
                assert_eq!(tool_entry(&status, "claude")["lastScanAtUtc"], T2);
                assert!(svc.quit());
            }
            other => panic!("unexpected phase {other}"),
        }
        return;
    }

    let (_tmp, root) = new_private_root();
    let scanner = pinned_ccusage();
    let home = root.join("home");
    setup_workspace_db(&home);
    write_claude_session(&home, "-synthetic-alpha", "a.jsonl", 1, 10_000);
    run_phase(
        "scan_a",
        &PhaseEnv {
            root: &root,
            clock: Some(T1),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
    write_claude_session(&home, "-synthetic-alpha", "b.jsonl", 2, 25_000);
    run_phase(
        "scan_b_same_ts",
        &PhaseEnv {
            root: &root,
            clock: Some(T1),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
    run_phase(
        "restore_a_same_ts",
        &PhaseEnv {
            root: &root,
            clock: Some(T1),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
    run_phase(
        "post_restore_non_forced",
        &PhaseEnv {
            root: &root,
            clock: Some(T2),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
}

// ---------------------------------------------------------------------------
// 7. Warm cache with missing scanner executable (RED on ccba33ba)
// ---------------------------------------------------------------------------

#[test]
fn warm_cache_missing_scanner_must_report_failure() {
    if let Some(phase) = in_phase() {
        let (svc, rx) = open_service(true);
        let changed = wait_scan_done(&svc, &rx);
        if phase == "warm" {
            assert!(changed);
            assert_eq!(
                usage_total(&usage_view(&svc), "claude").as_deref(),
                Some("10000")
            );
            assert_eq!(tool_status(&svc)["failedTools"], json!([]));
        } else {
            let sid = source_id("claude");
            assert_no_check_for(&ws_dir(), &sid, T1, T2);
            let status = tool_status(&svc);
            let usage = usage_view(&svc);
            let logs = logs_view(&svc);
            assert_eq!(
                usage_total(&usage, "claude").as_deref(),
                Some("10000"),
                "OU-LOG-011/028: missing scanner must retain saved total"
            );
            assert_eq!(
                tool_entry(&status, "claude")["lastScanAtUtc"].as_str(),
                Some(T1),
                "SC-059: missing scanner must retain source scan time T1"
            );
            assert_eq!(
                rate_for(&usage, "claude").as_deref(),
                Some(expected_rate(10_000, "2026-12-18T00:00:00.000Z", T1).as_str()),
                "SC-059: missing scanner must keep exact T1 token rate"
            );
            assert_eq!(
                status["failedTools"],
                json!(["claude"]),
                "OU-LOG-005/028: warm cache with missing scanner must report failed_tools, got {status}, scan={logs}"
            );
            assert_eq!(tool_entry(&status, "claude")["scanFailed"], true);
            assert_eq!(logs["scan"]["state"], "failed");
            assert!(
                !changed,
                "failed non-forced scan with no new observation must emit changed=false"
            );
        }
        assert!(svc.quit());
        return;
    }

    let (_tmp, root) = new_private_root();
    let home = root.join("home");
    let local_bin = home.join("bin/openusage-ccusage");
    copy_real_scanner(&pinned_ccusage(), &local_bin);
    setup_workspace_db(&home);
    write_claude_session(&home, "-synthetic-alpha", "a.jsonl", 1, 10_000);
    run_phase(
        "warm",
        &PhaseEnv {
            root: &root,
            clock: Some(T1),
            scanner: &local_bin,
            fixture: None,
            web_origin: None,
        },
    );
    fs::remove_file(&local_bin).unwrap();
    run_phase(
        "missing",
        &PhaseEnv {
            root: &root,
            clock: Some(T2),
            scanner: &local_bin,
            fixture: None,
            web_origin: None,
        },
    );
}

// ---------------------------------------------------------------------------
// 8. Warm cache with replaced/tampered scanner executable (RED on ccba33ba)
// ---------------------------------------------------------------------------

#[test]
fn warm_cache_replaced_scanner_must_fail_without_advancing_freshness() {
    if let Some(phase) = in_phase() {
        let (svc, rx) = open_service(true);
        let changed = wait_scan_done(&svc, &rx);
        if phase == "warm" {
            assert!(changed);
            assert_eq!(
                usage_total(&usage_view(&svc), "claude").as_deref(),
                Some("10000")
            );
        } else {
            let marker = phase_root().join("tampered-ran");
            assert!(!marker.exists(), "OU-LOG-005: tampered binary executed");
            let sid = source_id("claude");
            let status = tool_status(&svc);
            let usage = usage_view(&svc);
            assert_no_check_for(&ws_dir(), &sid, T1, T2);
            let stale_rate = expected_rate(10_000, "2026-12-18T00:00:00.000Z", T2);
            assert_ne!(
                rate_for(&usage, "claude").as_deref(),
                Some(stale_rate.as_str()),
                "OU-LOG-005/SC-059: replaced scanner must not advance tokenRates freshness to {T2}"
            );
            assert_eq!(
                usage_total(&usage, "claude").as_deref(),
                Some("10000"),
                "OU-LOG-011/028: replaced scanner must retain saved total"
            );
            assert_eq!(
                tool_entry(&status, "claude")["lastScanAtUtc"].as_str(),
                Some(T1),
                "SC-059: replaced scanner must retain source scan time T1"
            );
            assert_eq!(
                rate_for(&usage, "claude").as_deref(),
                Some(expected_rate(10_000, "2026-12-18T00:00:00.000Z", T1).as_str()),
                "SC-059: replaced scanner must keep exact T1 token rate"
            );
            assert_eq!(
                status["failedTools"],
                json!(["claude"]),
                "OU-LOG-005/028: warm cache with replaced scanner must report failure: {status}"
            );
            assert_eq!(tool_entry(&status, "claude")["scanFailed"], true);
            assert_eq!(logs_view(&svc)["scan"]["state"], "failed");
            assert!(
                !changed,
                "failed non-forced scan with no new observation must emit changed=false"
            );
        }
        assert!(svc.quit());
        return;
    }

    let (_tmp, root) = new_private_root();
    let home = root.join("home");
    let local_bin = home.join("bin/openusage-ccusage");
    let marker = root.join("tampered-ran");
    copy_real_scanner(&pinned_ccusage(), &local_bin);
    setup_workspace_db(&home);
    write_claude_session(&home, "-synthetic-alpha", "a.jsonl", 1, 10_000);
    run_phase(
        "warm",
        &PhaseEnv {
            root: &root,
            clock: Some(T1),
            scanner: &local_bin,
            fixture: None,
            web_origin: None,
        },
    );
    write_fake_executable(&local_bin, &marker);
    assert!(local_bin.is_file());
    run_phase(
        "replaced",
        &PhaseEnv {
            root: &root,
            clock: Some(T2),
            scanner: &local_bin,
            fixture: None,
            web_origin: None,
        },
    );
}

// ---------------------------------------------------------------------------
// 9. Forced actual launch rejects replaced and missing scanner (GREEN)
// ---------------------------------------------------------------------------

#[test]
fn forced_launch_rejects_replaced_scanner_control() {
    if let Some(phase) = in_phase() {
        if phase == "warm" {
            let (svc, rx) = open_service(true);
            assert!(wait_scan_done(&svc, &rx));
            assert_eq!(
                usage_total(&usage_view(&svc), "claude").as_deref(),
                Some("10000")
            );
            assert!(svc.quit());
        } else {
            let (svc, rx) = open_service(false);
            force_scan(&svc, &rx);
            assert!(!phase_root().join("tampered-ran").exists());
            let status = tool_status(&svc);
            assert_eq!(status["failedTools"], json!(["claude"]));
            assert_eq!(tool_entry(&status, "claude")["scanFailed"], true);
            assert_eq!(tool_entry(&status, "claude")["lastScanAtUtc"], T1);
            assert_eq!(logs_view(&svc)["scan"]["state"], "failed");
            assert_eq!(
                usage_total(&usage_view(&svc), "claude").as_deref(),
                Some("10000")
            );
            assert!(!ws_dir().join(CHECK_FILE).exists());
            assert!(svc.quit());
        }
        return;
    }

    let (_tmp, root) = new_private_root();
    let home = root.join("home");
    let local_bin = home.join("bin/openusage-ccusage");
    let marker = root.join("tampered-ran");
    copy_real_scanner(&pinned_ccusage(), &local_bin);
    setup_workspace_db(&home);
    write_claude_session(&home, "-synthetic-alpha", "a.jsonl", 1, 10_000);
    run_phase(
        "warm",
        &PhaseEnv {
            root: &root,
            clock: Some(T1),
            scanner: &local_bin,
            fixture: None,
            web_origin: None,
        },
    );
    write_fake_executable(&local_bin, &marker);
    run_phase(
        "forced_replaced",
        &PhaseEnv {
            root: &root,
            clock: Some(T2),
            scanner: &local_bin,
            fixture: None,
            web_origin: None,
        },
    );
    fs::remove_file(&local_bin).unwrap();
    run_phase(
        "forced_missing",
        &PhaseEnv {
            root: &root,
            clock: Some(T3),
            scanner: &local_bin,
            fixture: None,
            web_origin: None,
        },
    );
}

// ---------------------------------------------------------------------------
// 10. Warm cache with unreadable file (RED on ccba33ba)
// ---------------------------------------------------------------------------

#[test]
fn warm_cache_unreadable_file_must_mark_incomplete_without_advancing_check() {
    if let Some(phase) = in_phase() {
        let (svc, rx) = open_service(true);
        let changed = wait_scan_done(&svc, &rx);
        let status = tool_status(&svc);
        let usage = usage_view(&svc);
        if phase == "warm" {
            assert!(changed);
            assert_eq!(usage_total(&usage, "claude").as_deref(), Some("10000"));
            assert_ne!(tool_entry(&status, "claude")["incomplete"], true);
        } else {
            assert_eq!(
                tool_entry(&status, "claude")["incomplete"],
                true,
                "OU-LOG-027: unreadable file must mark tool incomplete"
            );
            assert_no_check_for(&ws_dir(), &source_id("claude"), T1, T2);
            assert_eq!(
                usage_total(&usage, "claude").as_deref(),
                Some("10000"),
                "OU-LOG-011/027: unreadable file must retain saved total"
            );
            assert_eq!(
                tool_entry(&status, "claude")["lastScanAtUtc"].as_str(),
                Some(T1),
                "SC-059: unreadable file must retain source scan time T1"
            );
            assert_eq!(
                rate_for(&usage, "claude").as_deref(),
                Some(expected_rate(10_000, "2026-12-18T00:00:00.000Z", T1).as_str()),
                "SC-059: unreadable file must keep exact T1 token rate"
            );
            assert!(
                !changed,
                "failed non-forced scan on unreadable file with no new observation must emit changed=false"
            );
        }
        assert!(svc.quit());
        return;
    }

    require_non_root();
    let (_tmp, root) = new_private_root();
    let scanner = pinned_ccusage();
    let home = root.join("home");
    setup_workspace_db(&home);
    let a = write_claude_session(&home, "-synthetic-alpha", "a.jsonl", 1, 10_000);
    run_phase(
        "warm",
        &PhaseEnv {
            root: &root,
            clock: Some(T1),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
    let _restore = ModeGuard {
        path: a.clone(),
        mode: 0o600,
    };
    fs::set_permissions(&a, fs::Permissions::from_mode(0o000)).unwrap();
    run_phase(
        "unreadable_file",
        &PhaseEnv {
            root: &root,
            clock: Some(T2),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
}

// ---------------------------------------------------------------------------
// 11. Unreadable directory and compressed archive controls (GREEN)
// ---------------------------------------------------------------------------

#[test]
fn unreadable_directory_and_compressed_archive_controls() {
    if let Some(phase) = in_phase() {
        let (svc, rx) = open_service(true);
        let changed = wait_scan_done(&svc, &rx);
        let status = tool_status(&svc);
        match phase.as_str() {
            "warm" => {
                assert!(changed);
                assert_eq!(
                    usage_total(&usage_view(&svc), "claude").as_deref(),
                    Some("10000")
                );
                assert_ne!(tool_entry(&status, "claude")["incomplete"], true);
            }
            "unreadable_dir" => {
                let entry = tool_entry(&status, "claude");
                assert_eq!(entry["incomplete"], true);
                let at = entry["lastScanAtUtc"].as_str().unwrap();
                assert!(matches!(at, T1 | T2));
                assert_eq!(
                    changed,
                    at == T2,
                    "only a finished directory scan moves the rate"
                );
                assert_eq!(
                    rate_for(&usage_view(&svc), "claude"),
                    Some(expected_rate(10_000, "2026-12-18T00:00:00.000Z", at))
                );
                assert_no_check_for(&ws_dir(), &source_id("claude"), T1, T2);
                assert_eq!(
                    usage_total(&usage_view(&svc), "claude").as_deref(),
                    Some("10000")
                );
            }
            "compressed_archive" => {
                assert!(changed);
                assert_eq!(tool_entry(&status, "claude")["incomplete"], true);
            }
            other => panic!("unexpected phase {other}"),
        }
        assert!(svc.quit());
        return;
    }

    require_non_root();
    let (_tmp, root) = new_private_root();
    let scanner = pinned_ccusage();
    let home = root.join("home");
    setup_workspace_db(&home);
    let a = write_claude_session(&home, "-synthetic-alpha", "a.jsonl", 1, 10_000);
    let sub = a.parent().unwrap().to_path_buf();
    run_phase(
        "warm",
        &PhaseEnv {
            root: &root,
            clock: Some(T1),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
    {
        let _restore = ModeGuard {
            path: sub.clone(),
            mode: 0o700,
        };
        fs::set_permissions(&sub, fs::Permissions::from_mode(0o000)).unwrap();
        run_phase(
            "unreadable_dir",
            &PhaseEnv {
                root: &root,
                clock: Some(T2),
                scanner: &scanner,
                fixture: None,
                web_origin: None,
            },
        );
    }
    fs::write(sub.join("archived.jsonl.gz"), [0x1f, 0x8b, 0x08, 0x00]).unwrap();
    run_phase(
        "compressed_archive",
        &PhaseEnv {
            root: &root,
            clock: Some(T3),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
}

// ---------------------------------------------------------------------------
// 12. In-memory FingerprintCache reuse across disk-cache removal & restore (RED)
// ---------------------------------------------------------------------------

#[test]
fn in_memory_cache_reuse_after_disk_cache_removed_and_restore() {
    if in_phase().is_some() {
        let root = phase_root();
        let home = phase_home();
        let (svc, rx) = open_service(true);
        assert!(wait_scan_done(&svc, &rx));
        assert_eq!(
            usage_total(&usage_view(&svc), "claude").as_deref(),
            Some("10000")
        );
        let sid = source_id("claude");
        let a_scan_at = tool_entry(&tool_status(&svc), "claude")["lastScanAtUtc"]
            .as_str()
            .unwrap()
            .to_owned();
        let fp_a = single_fingerprint_opt(&ws_dir(), "claude")
            .expect("A fingerprint must persist on disk");
        create_backup(&svc, "archive_a.name");

        // Advance logs to B and wake the same live worker (force = false) so its in-memory cache holds B.
        write_claude_session(&home, "-synthetic-alpha", "b.jsonl", 2, 25_000);
        trigger_wake_claim(&root, &svc, "valid");
        assert!(wait_scan_done(&svc, &rx));
        assert_eq!(
            usage_total(&usage_view(&svc), "claude").as_deref(),
            Some("35000")
        );
        assert_eq!(
            source_total(&ws_dir(), &sid),
            35_000,
            "B total must persist in SQLite before testing same-worker cache reuse"
        );
        let fp_b = single_fingerprint_opt(&ws_dir(), "claude")
            .expect("B fingerprint must persist on disk");
        assert_ne!(fp_b, fp_a, "B fingerprint must differ from A fingerprint");
        let b_scan_at = tool_entry(&tool_status(&svc), "claude")["lastScanAtUtc"]
            .as_str()
            .unwrap()
            .to_owned();
        assert!(
            b_scan_at > a_scan_at,
            "B scan timestamp must advance past A scan timestamp"
        );

        assert!(check_for_source(&ws_dir(), &sid).is_none());
        trigger_wake_claim(&root, &svc, "valid after restart");
        assert!(
            wait_scan_done(&svc, &rx),
            "unchanged same-worker hit must emit changed=true per SC-059"
        );
        assert_eq!(
            usage_total(&usage_view(&svc), "claude").as_deref(),
            Some("35000")
        );
        assert_eq!(
            tool_entry(&tool_status(&svc), "claude")["lastScanAtUtc"].as_str(),
            Some(b_scan_at.as_str()),
            "same-worker hit must reuse B scan timestamp without rescanning"
        );
        let check_b = check_for_source(&ws_dir(), &sid)
            .expect("same-worker unchanged hit must persist log-checks.v1.json");
        assert_eq!(check_b["scan_at_utc"].as_str(), Some(b_scan_at.as_str()));
        assert!(
            check_b["checked_at_utc"].as_str().unwrap() >= b_scan_at.as_str(),
            "same-worker check must not predate B scan: {check_b}"
        );

        // Forget private_sync_state solely around restore_archive to bypass the separate
        // checkpoint.rs:109-111 / restore_state.rs:36 StaleRestorePreview bug (#6, logged in
        // scanner_cache_paths.md).
        let fp_path = ws_dir().join(FINGERPRINT_FILE);
        let check_path = ws_dir().join(CHECK_FILE);
        assert!(fp_path.is_file());
        fs::remove_file(&fp_path).unwrap();
        assert!(!fp_path.try_exists().unwrap());
        assert!(check_path.is_file());
        fs::remove_file(&check_path).unwrap();
        assert!(!check_path.try_exists().unwrap());
        {
            let mut storage = Storage::open(&ws_dir().join("openusage.db"), &KEY).unwrap();
            let id = Uuid::parse_str(DEVICE_ID).unwrap();
            storage.forget_private_sync(id).unwrap();
        }
        restore_archive(&svc, "archive_a.name");
        assert_eq!(
            usage_total(&usage_view(&svc), "claude").as_deref(),
            Some("10000")
        );
        assert_eq!(
            tool_entry(&tool_status(&svc), "claude")["lastScanAtUtc"].as_str(),
            Some(a_scan_at.as_str())
        );
        enroll_sync_keys(&root, &env::var("OPENUSAGE_NATIVE_WEB_ORIGIN").unwrap());
        trigger_wake_claim(&root, &svc, "valid");
        assert!(wait_scan_done(&svc, &rx));

        if let Some(entry) = check_for_source(&ws_dir(), &sid) {
            assert_ne!(
                entry["scan_at_utc"].as_str(),
                Some(a_scan_at.as_str()),
                "log-checks.v1.json falsely confirmed restored A unchanged after live worker wake: {entry}"
            );
        }
        assert_eq!(
            usage_total(&usage_view(&svc), "claude").as_deref(),
            Some("35000"),
            "OU-LOG-024/028: live LocalLogWorker must not reuse stale in-memory FingerprintCache after disk cache removal and restore A"
        );
        let after_at = tool_entry(&tool_status(&svc), "claude")["lastScanAtUtc"]
            .as_str()
            .unwrap()
            .to_owned();
        assert!(
            after_at > a_scan_at,
            "post-restore wake must advance lastScanAtUtc past {a_scan_at}, got {after_at}"
        );
        assert!(svc.quit());
        return;
    }

    let (_tmp, root) = new_private_root();
    let scanner = pinned_ccusage();
    let home = root.join("home");
    setup_workspace_db(&home);
    let (_node, origin) = setup_refresh_service(&root);
    enroll_sync_keys(&root, &origin);
    write_claude_session(&home, "-synthetic-alpha", "a.jsonl", 1, 10_000);
    run_phase(
        "live_wake",
        &PhaseEnv {
            root: &root,
            clock: None,
            scanner: &scanner,
            fixture: None,
            web_origin: Some(&origin),
        },
    );
}

// ---------------------------------------------------------------------------
// 13. Same-ID withdrawal & regrant on unchanged logs without force (RED)
// ---------------------------------------------------------------------------

#[test]
fn grant_regrant_without_force_must_not_reuse_stale_fingerprint() {
    if let Some(phase) = in_phase() {
        let folder = phase_home().join(".claude");
        match phase.as_str() {
            "scan1" => {
                let (svc, rx) = open_service(true);
                assert!(wait_scan_done(&svc, &rx));
                assert_eq!(
                    usage_total(&usage_view(&svc), "claude").as_deref(),
                    Some("50")
                );
                assert_eq!(
                    tool_entry(&tool_status(&svc), "claude")["lastScanAtUtc"],
                    T1
                );
                let row = source_row(&ws_dir(), "claude", &folder);
                let updated_at_utc = source_updated_at_utc(&ws_dir(), &row.id);
                let fp1 = single_fingerprint(&ws_dir(), "claude");
                fs::write(
                    phase_root().join("before.json"),
                    json!({
                        "id": row.id,
                        "updated_at_utc": updated_at_utc,
                        "fp": fp1,
                    })
                    .to_string(),
                )
                .unwrap();
                assert!(svc.quit());
            }
            "warm_hit" => {
                let (svc, rx) = open_service(true);
                assert!(wait_scan_done(&svc, &rx));
                let before = read_json_file(&phase_root().join("before.json"));
                let sid = before["id"].as_str().unwrap();
                let usage = usage_view(&svc);
                assert_eq!(usage_total(&usage, "claude").as_deref(), Some("50"));
                assert_eq!(
                    tool_entry(&tool_status(&svc), "claude")["lastScanAtUtc"],
                    T1
                );
                let check = check_for_source(&ws_dir(), sid)
                    .expect("warm unchanged pass must write log-checks.v1.json");
                assert_eq!(check["scan_at_utc"], T1);
                assert_eq!(check["checked_at_utc"], T2);
                assert_eq!(
                    rate_for(&usage, "claude").as_deref(),
                    Some(expected_rate(50, "2026-12-18T00:00:00.000Z", T2).as_str())
                );
                assert!(svc.quit());
            }
            "regrant_log_non_forced" => {
                let before = read_json_file(&phase_root().join("before.json"));
                let sid = before["id"].as_str().unwrap();
                let updated_before = before["updated_at_utc"].as_str().unwrap();
                let fp1 = &before["fp"];
                let folder_str = folder.to_str().unwrap();
                let mut storage = Storage::open(&ws_dir().join("openusage.db"), &KEY).unwrap();
                storage
                    .save_log_choices(&[("claude", folder_str, Some(LogConsent::Withdrawn))], T3)
                    .unwrap();
                let withdrawn = source_row(&ws_dir(), "claude", &folder);
                assert_eq!(withdrawn.id, sid);
                assert_eq!(withdrawn.consent, LogConsent::Withdrawn);
                storage
                    .save_log_choices(&[("claude", folder_str, Some(LogConsent::Granted))], T4)
                    .unwrap();
                drop(storage);
                let row = source_row(&ws_dir(), "claude", &folder);
                let updated_after = source_updated_at_utc(&ws_dir(), &row.id);
                assert_eq!(row.id, sid, "regrant must keep the same log_sources.id");
                assert_eq!(row.consent, LogConsent::Granted);
                assert_eq!(updated_after, T4);
                assert_ne!(updated_after, updated_before);
                assert_eq!(row.last_scan_at_utc.as_deref(), Some(T1));
                assert_eq!(
                    single_fingerprint(&ws_dir(), "claude"),
                    *fp1,
                    "logs and cached fingerprint must be unchanged before non-forced pass"
                );
            }
            "post_regrant_non_forced" => {
                let before = read_json_file(&phase_root().join("before.json"));
                let sid = before["id"].as_str().unwrap();
                let (svc, rx) = open_service(true);
                assert!(wait_scan_done(&svc, &rx));
                assert_no_check_for(&ws_dir(), sid, T1, T5);
                let usage = usage_view(&svc);
                assert_eq!(usage_total(&usage, "claude").as_deref(), Some("50"));
                assert_eq!(
                    tool_entry(&tool_status(&svc), "claude")["lastScanAtUtc"],
                    T5,
                    "OU-LOG-028: non-forced pass after same-ID withdraw/regrant on unchanged logs must rebuild instead of reusing warm cache"
                );
                assert_eq!(
                    rate_for(&usage, "claude").as_deref(),
                    Some(expected_rate(50, "2026-12-18T00:00:00.000Z", T5).as_str())
                );
                assert!(svc.quit());
            }
            other => panic!("unexpected phase {other}"),
        }
        return;
    }

    let (_tmp, root) = new_private_root();
    let scanner = pinned_ccusage();
    let home = root.join("home");
    setup_workspace_db(&home);
    let a = write_claude_session(&home, "-synthetic-alpha", "a.jsonl", 1, 10);
    let b = write_claude_session(&home, "-synthetic-alpha", "b.jsonl", 2, 40);
    set_mtime(&a, 1_000_000_000, 0);
    set_mtime(&b, 1_000_000_200, 0);
    run_phase(
        "scan1",
        &PhaseEnv {
            root: &root,
            clock: Some(T1),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
    run_phase(
        "warm_hit",
        &PhaseEnv {
            root: &root,
            clock: Some(T2),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
    run_phase(
        "regrant_log_non_forced",
        &PhaseEnv {
            root: &root,
            clock: Some(T3),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
    run_phase(
        "post_regrant_non_forced",
        &PhaseEnv {
            root: &root,
            clock: Some(T5),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
}

// ---------------------------------------------------------------------------
// 14. Consent queue force & project consent cache key controls (GREEN)
// ---------------------------------------------------------------------------

#[test]
fn project_switch_grant_and_consent_queue_force_controls() {
    if let Some(phase) = in_phase() {
        let folder = phase_home().join(".claude");
        match phase.as_str() {
            "scan1" => {
                let (svc, rx) = open_service(true);
                assert!(wait_scan_done(&svc, &rx));
                assert_eq!(
                    usage_total(&usage_view(&svc), "claude").as_deref(),
                    Some("50")
                );
                assert_eq!(
                    tool_entry(&tool_status(&svc), "claude")["lastScanAtUtc"],
                    T1
                );
                let row = source_row(&ws_dir(), "claude", &folder);
                let fp1 = single_fingerprint(&ws_dir(), "claude");
                fs::write(
                    phase_root().join("before.json"),
                    json!({ "id": row.id, "fp": fp1 }).to_string(),
                )
                .unwrap();
                assert!(svc.quit());
            }
            "warm_hit" => {
                let before = read_json_file(&phase_root().join("before.json"));
                let sid = before["id"].as_str().unwrap();
                let (svc, rx) = open_service(true);
                assert!(wait_scan_done(&svc, &rx));
                let usage = usage_view(&svc);
                assert_eq!(usage_total(&usage, "claude").as_deref(), Some("50"));
                assert_eq!(
                    tool_entry(&tool_status(&svc), "claude")["lastScanAtUtc"],
                    T1
                );
                let check = check_for_source(&ws_dir(), sid)
                    .expect("warm unchanged pass must write log-checks.v1.json");
                assert_eq!(check["scan_at_utc"], T1);
                assert_eq!(check["checked_at_utc"], T2);
                assert_eq!(
                    rate_for(&usage, "claude").as_deref(),
                    Some(expected_rate(50, "2026-12-18T00:00:00.000Z", T2).as_str())
                );
                assert!(svc.quit());
            }
            "consent_regrant_forces" => {
                let before = read_json_file(&phase_root().join("before.json"));
                let sid = before["id"].as_str().unwrap();
                let (svc, rx) = open_service(false);
                local_logs::save_local_log_consent(
                    Some(&json!({"tools": [], "withdrawn": ["claude"]})),
                    &svc,
                )
                .unwrap();
                assert!(wait_scan_done(&svc, &rx));
                local_logs::save_local_log_consent(Some(&json!({"tools": ["claude"]})), &svc)
                    .unwrap();
                assert!(wait_scan_done(&svc, &rx));
                assert_eq!(source_row(&ws_dir(), "claude", &folder).id, sid);
                assert_no_check_for(&ws_dir(), sid, T1, T3);
                let usage = usage_view(&svc);
                assert_eq!(usage_total(&usage, "claude").as_deref(), Some("50"));
                assert_eq!(
                    tool_entry(&tool_status(&svc), "claude")["lastScanAtUtc"],
                    T3
                );
                assert_eq!(
                    rate_for(&usage, "claude").as_deref(),
                    Some(expected_rate(50, "2026-12-18T00:00:00.000Z", T3).as_str())
                );
                assert!(svc.quit());
            }
            "project_grant_key_miss" => {
                let before = read_json_file(&phase_root().join("before.json"));
                let sid = before["id"].as_str().unwrap();
                let fp1 = &before["fp"];
                assert_eq!(single_fingerprint(&ws_dir(), "claude"), *fp1);
                let grant1 = {
                    let mut storage = Storage::open(&ws_dir().join("openusage.db"), &KEY).unwrap();
                    storage
                        .grant_projects(
                            "claude",
                            Some(SavedNames::Keep),
                            &|raw| {
                                Some(ProjectName {
                                    id: openusage_locallogs::sha256_hex(raw.as_bytes()),
                                    alias: "alpha".into(),
                                })
                            },
                            T4,
                        )
                        .unwrap();
                    storage
                        .project_consents()
                        .unwrap()
                        .remove("claude")
                        .unwrap()
                };
                fs::write(phase_root().join("grant1.id"), &grant1).unwrap();
                let (svc, rx) = open_service(true);
                assert!(wait_scan_done(&svc, &rx));
                assert_eq!(source_row(&ws_dir(), "claude", &folder).id, sid);
                assert_no_check_for(&ws_dir(), sid, T3, T4);
                let usage = usage_view(&svc);
                assert_eq!(usage_total(&usage, "claude").as_deref(), Some("50"));
                assert_eq!(
                    tool_entry(&tool_status(&svc), "claude")["lastScanAtUtc"],
                    T4
                );
                assert_eq!(
                    rate_for(&usage, "claude").as_deref(),
                    Some(expected_rate(50, "2026-12-18T00:00:00.000Z", T4).as_str())
                );
                let storage = Storage::open(&ws_dir().join("openusage.db"), &KEY).unwrap();
                let saved = storage
                    .saved_projects(
                        (DAY, DAY),
                        ("2026-12-18T00:00:00.000Z", "2026-12-19T23:59:59.999Z"),
                    )
                    .unwrap();
                assert!(
                    !saved.projects.is_empty(),
                    "project grant rebuild on unchanged logs must save project rows"
                );
                assert!(svc.quit());
            }
            "project_warm_hit" => {
                let before = read_json_file(&phase_root().join("before.json"));
                let sid = before["id"].as_str().unwrap();
                let (svc, rx) = open_service(true);
                assert!(wait_scan_done(&svc, &rx));
                let row = source_row(&ws_dir(), "claude", &folder);
                assert_eq!(row.id, sid);
                assert_eq!(row.last_scan_at_utc.as_deref(), Some(T4));
                let check = check_for_source(&ws_dir(), sid).unwrap();
                assert_eq!(check["scan_at_utc"], T4);
                assert_eq!(check["checked_at_utc"], T5);
                assert_eq!(
                    usage_total(&usage_view(&svc), "claude").as_deref(),
                    Some("50")
                );
                assert!(svc.quit());
            }
            "project_regrant_key_miss" => {
                let before = read_json_file(&phase_root().join("before.json"));
                let sid = before["id"].as_str().unwrap();
                let fp1 = &before["fp"];
                let grant1 = fs::read_to_string(phase_root().join("grant1.id")).unwrap();
                assert_eq!(single_fingerprint(&ws_dir(), "claude"), *fp1);
                let grant2 = {
                    let mut storage = Storage::open(&ws_dir().join("openusage.db"), &KEY).unwrap();
                    storage.revoke_projects("claude").unwrap();
                    assert!(!storage.project_consents().unwrap().contains_key("claude"));
                    storage
                        .grant_projects(
                            "claude",
                            Some(SavedNames::Keep),
                            &|raw| {
                                Some(ProjectName {
                                    id: openusage_locallogs::sha256_hex(raw.as_bytes()),
                                    alias: "alpha".into(),
                                })
                            },
                            T6,
                        )
                        .unwrap();
                    storage
                        .project_consents()
                        .unwrap()
                        .remove("claude")
                        .unwrap()
                };
                assert_ne!(grant2, grant1);
                let (svc, rx) = open_service(true);
                assert!(wait_scan_done(&svc, &rx));
                assert_eq!(source_row(&ws_dir(), "claude", &folder).id, sid);
                assert_no_check_for(&ws_dir(), sid, T4, T6);
                let usage = usage_view(&svc);
                assert_eq!(usage_total(&usage, "claude").as_deref(), Some("50"));
                assert_eq!(
                    tool_entry(&tool_status(&svc), "claude")["lastScanAtUtc"],
                    T6
                );
                assert_eq!(
                    rate_for(&usage, "claude").as_deref(),
                    Some(expected_rate(50, "2026-12-18T00:00:00.000Z", T6).as_str())
                );
                assert!(svc.quit());
            }
            other => panic!("unexpected phase {other}"),
        }
        return;
    }

    let (_tmp, root) = new_private_root();
    let scanner = pinned_ccusage();
    let home = root.join("home");
    setup_workspace_db(&home);
    let a = write_claude_session(&home, "-synthetic-alpha", "a.jsonl", 1, 10);
    let b = write_claude_session(&home, "-synthetic-alpha", "b.jsonl", 2, 40);
    set_mtime(&a, 1_000_000_000, 0);
    set_mtime(&b, 1_000_000_200, 0);

    run_phase(
        "scan1",
        &PhaseEnv {
            root: &root,
            clock: Some(T1),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
    run_phase(
        "warm_hit",
        &PhaseEnv {
            root: &root,
            clock: Some(T2),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
    run_phase(
        "consent_regrant_forces",
        &PhaseEnv {
            root: &root,
            clock: Some(T3),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
    run_phase(
        "project_grant_key_miss",
        &PhaseEnv {
            root: &root,
            clock: Some(T4),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
    run_phase(
        "project_warm_hit",
        &PhaseEnv {
            root: &root,
            clock: Some(T5),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
    run_phase(
        "project_regrant_key_miss",
        &PhaseEnv {
            root: &root,
            clock: Some(T6),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
}

// ---------------------------------------------------------------------------
// 15. Delayed pre-restore scan repopulates restored A's cache & DB (RED)
// ---------------------------------------------------------------------------

#[test]
fn delayed_pre_restore_scan_must_not_repopulate_restored_cache() {
    if let Some(phase) = in_phase() {
        if phase == "scan_a" {
            let (svc, rx) = open_service(true);
            assert!(wait_scan_done(&svc, &rx));
            assert_eq!(
                usage_total(&usage_view(&svc), "claude").as_deref(),
                Some("10000")
            );
            assert_eq!(
                tool_entry(&tool_status(&svc), "claude")["lastScanAtUtc"],
                T1
            );
            let fp_a = single_fingerprint(&ws_dir(), "claude");
            fs::write(phase_root().join("fp_a.json"), fp_a.to_string()).unwrap();
            create_backup(&svc, "archive_a.name");
            assert!(svc.quit());
        } else if phase == "capture_b" {
            let dir = phase_home().join("workspace_b");
            setup_workspace_db_at(&dir);
            let (svc, rx) = open_service_at(dir.clone(), true);
            assert!(wait_scan_done(&svc, &rx));
            assert_eq!(
                usage_total(&usage_view(&svc), "claude").as_deref(),
                Some("35000")
            );
            fs::write(
                phase_root().join("fp_b.json"),
                single_fingerprint(&dir, "claude").to_string(),
            )
            .unwrap();
            assert!(svc.quit());
        } else {
            let claude_dir = phase_home().join(".claude");
            let events = claude_dir.join("synthetic-scanner-events.jsonl");
            let release = claude_dir.join("synthetic-scanner-release");
            let fp_a: Value = read_json_file(&phase_root().join("fp_a.json"));

            let (svc, rx) = open_service(true);
            wait_for_file_contains(&events, "\"kind\": \"held\"");

            // Restore backup A while B's pre-restore scan is held (workspace lock is released).
            restore_archive(&svc, "archive_a.name");
            assert_eq!(
                usage_total(&usage_view(&svc), "claude").as_deref(),
                Some("10000")
            );
            let path = ws_dir().join(FINGERPRINT_FILE);
            if path.try_exists().unwrap() {
                fs::remove_file(path).unwrap();
            }

            // Release the held pre-restore scan and let it finish.
            fs::write(&release, b"go").unwrap();
            wait_scan_done(&svc, &rx);

            let fp_b = read_json_file(&phase_root().join("fp_b.json"));
            assert_ne!(fp_b, fp_a);
            let after = single_fingerprint_opt(&ws_dir(), "claude");
            let repopulated_with_b = after.as_ref() == Some(&fp_b);
            assert!(
                after.is_none() || after.as_ref() == Some(&fp_a) || repopulated_with_b,
                "unrecognized fingerprint: {after:?}"
            );
            let total_after = usage_total(&usage_view(&svc), "claude");
            assert!(
                !repopulated_with_b && total_after.as_deref() == Some("10000"),
                "pre-restore delayed scan repopulated restored A: total={total_after:?}, fp_repopulated_with_b={repopulated_with_b}"
            );
            assert!(svc.quit());
        }
        return;
    }

    let (_tmp, root) = new_private_root();
    let real = pinned_ccusage();
    let home = root.join("home");
    let fixture = home.join("bin/synthetic-scanner.py");
    copy_fixture_scanner(&fixture);
    setup_workspace_db(&home);
    write_claude_session(&home, "-synthetic-alpha", "a.jsonl", 1, 10_000);
    let claude_dir = home.join(".claude");
    fs::write(
        claude_dir.join("synthetic-scanner-binary"),
        real.to_str().unwrap(),
    )
    .unwrap();
    fs::write(claude_dir.join("synthetic-scanner-mode"), "real").unwrap();

    run_phase(
        "scan_a",
        &PhaseEnv {
            root: &root,
            clock: Some(T1),
            scanner: &real,
            fixture: Some(&fixture),
            web_origin: None,
        },
    );

    write_claude_session(&home, "-synthetic-alpha", "b.jsonl", 2, 25_000);
    run_phase(
        "capture_b",
        &PhaseEnv {
            root: &root,
            clock: Some(T2),
            scanner: &real,
            fixture: Some(&fixture),
            web_origin: None,
        },
    );
    fs::write(claude_dir.join("synthetic-scanner-mode"), "hold").unwrap();
    run_phase(
        "delayed_restore_race",
        &PhaseEnv {
            root: &root,
            clock: Some(T2),
            scanner: &real,
            fixture: Some(&fixture),
            web_origin: None,
        },
    );
}

// ---------------------------------------------------------------------------
// A Linux write lease blocks the Codex scan's open, without changing the log
// or scanner. Keep SIGIO in a child so it cannot interrupt the desktop worker.
fn hold_codex(
    path: &Path,
) -> (
    ChildGuard,
    impl Iterator<Item = std::io::Result<String>> + use<>,
) {
    let mut child = ChildGuard(
        Command::new("/usr/bin/python3")
            .args([
                "-I",
                "-c",
                r#"
import fcntl, signal, sys
signal.pthread_sigmask(signal.SIG_BLOCK, {signal.SIGIO})
with open(sys.argv[1], "r+b") as log:
    fcntl.fcntl(log, fcntl.F_SETLEASE, fcntl.F_WRLCK)
    print("ready", flush=True)
    if signal.sigtimedwait({signal.SIGIO}, 30) is None:
        raise TimeoutError("Codex did not open the leased log")
    print("held", flush=True)
    sys.stdin.read()
    fcntl.fcntl(log, fcntl.F_SETLEASE, fcntl.F_UNLCK)
"#,
            ])
            .arg(path)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap(),
    );
    let mut lines = BufReader::new(child.0.stdout.take().unwrap()).lines();
    assert_eq!(lines.next().unwrap().unwrap(), "ready");
    (child, lines)
}

#[test]
fn delayed_pre_restore_scan_must_not_flush_staged_fingerprint() {
    staged_restore(false);
}

#[test]
fn delayed_pre_restore_scan_must_not_flush_staged_check() {
    staged_restore(true);
}

fn staged_restore(hit: bool) {
    const B_LOG: &str = "rollout-2026-12-18T12-00-00-60000000-0000-4000-8000-000000000002.jsonl";
    if let Some(phase) = in_phase() {
        let home = phase_home();
        let tools = [
            ("claude", home.join(".claude"), 10_000, 35_000),
            ("codex", home.join(".codex"), 4_000, 11_000),
        ];
        let ws = ws_dir();
        let state = |dir: &Path| {
            let mut result = json!({});
            for (tool, folder, _, _) in &tools {
                let row = source_row(dir, tool, folder);
                result[*tool] = json!({
                    "id": row.id,
                    "total": source_total(dir, &row.id),
                    "at": row.last_scan_at_utc,
                    "fp": fingerprint_for_folder(dir, tool, folder),
                    "check": check_for_source(dir, &row.id),
                });
            }
            result
        };
        let save =
            |name: &str, value: Value| fs::write(home.join(name), value.to_string()).unwrap();
        match phase.as_str() {
            "scan_a" | "capture_b" => {
                let a = phase == "scan_a";
                let dir = if a { ws } else { home.join("workspace_b") };
                if !a {
                    setup_workspace_db_at(&dir);
                }
                let (svc, rx) = open_service_at(dir.clone(), true);
                assert!(wait_scan_done(&svc, &rx));
                let snapshot = state(&dir);
                for (tool, _, old, new) in tools {
                    assert_eq!(snapshot[tool]["total"], if a { old } else { new });
                    assert_eq!(snapshot[tool]["at"], if a { T1 } else { T2 });
                    assert!(snapshot[tool]["fp"].is_object());
                    assert!(snapshot[tool]["check"].is_null());
                }
                save(&phase, snapshot);
                if a {
                    create_backup(&svc, "archive_a.name");
                }
                assert!(svc.quit());
            }
            "warm_claude" => {
                let (svc, rx) = open_service(true);
                assert!(wait_scan_done(&svc, &rx));
                let warm = state(&ws);
                assert_eq!(warm["claude"]["total"], 35_000);
                assert_eq!(warm["claude"]["at"], T2);
                assert_eq!(warm["codex"]["total"], 4_000);
                assert!(svc.quit());
            }
            "race" => {
                let a = read_json_file(&home.join("scan_a"));
                let b = read_json_file(&home.join("capture_b"));
                for (tool, ..) in &tools {
                    assert_ne!(a[*tool]["fp"], b[*tool]["fp"]);
                }
                let (mut lease, mut lines) =
                    hold_codex(&home.join(".codex/sessions/2026/12/18").join(B_LOG));
                let (svc, rx) = open_service(true);
                assert_eq!(lines.next().unwrap().unwrap(), "held");
                let staged = state(&ws);
                assert_eq!(staged["claude"]["total"], 35_000);
                assert_eq!(staged["claude"]["at"], if hit { T2 } else { T3 });
                assert_eq!(
                    staged["claude"]["fp"],
                    (if hit { &b } else { &a })["claude"]["fp"]
                );
                assert!(staged["claude"]["check"].is_null());
                assert_eq!(staged["codex"]["total"], 4_000);
                assert_eq!(staged["codex"]["at"], T1);
                if !hit {
                    assert!(rx.recv_timeout(Duration::from_secs(5)).unwrap());
                }
                restore_archive(&svc, "archive_a.name");
                let restored = state(&ws);
                for (tool, _, old, _) in &tools {
                    assert_eq!(restored[*tool]["total"], *old);
                    assert_eq!(restored[*tool]["at"], T1);
                    assert_eq!(restored[*tool]["id"], a[*tool]["id"]);
                }
                assert!(rx.try_recv().is_err());
                drop(lease.0.stdin.take());
                assert!(lease.0.wait().unwrap().success());
                let _ = wait_scan_done(&svc, &rx);
                save("released", state(&ws));
                assert!(svc.quit());
            }
            "recover" => {
                let (svc, rx) = open_service(true);
                assert!(wait_scan_done(&svc, &rx));
                let usage = usage_view(&svc);
                let mut recovered = state(&ws);
                for (tool, ..) in tools {
                    recovered[tool]["shown"] = json!(usage_total(&usage, tool));
                    recovered[tool]["rate"] = json!(rate_for(&usage, tool));
                }
                save("recovered", recovered);
                assert!(svc.quit());
            }
            _ => panic!("unexpected phase {phase}"),
        }
        return;
    }
    let (_tmp, root) = new_private_root();
    let scanner = pinned_ccusage();
    let home = root.join("home");
    setup_workspace_db(&home);
    let run = |phase, clock| {
        run_phase(
            phase,
            &PhaseEnv {
                root: &root,
                clock: Some(clock),
                scanner: &scanner,
                fixture: None,
                web_origin: None,
            },
        )
    };
    write_claude_session(&home, "-synthetic-alpha", "a.jsonl", 1, 10_000);
    write_codex_session(
        &home,
        "rollout-2026-12-18T12-00-00-60000000-0000-4000-8000-000000000001.jsonl",
        1,
        4_000,
    );
    run("scan_a", T1);
    write_claude_session(&home, "-synthetic-alpha", "b.jsonl", 2, 25_000);
    if hit {
        run("warm_claude", T2);
    }
    write_codex_session(&home, B_LOG, 2, 7_000);
    run("capture_b", T2);
    run("race", T3);
    run("recover", T4);
    let a = read_json_file(&home.join("scan_a"));
    let b = read_json_file(&home.join("capture_b"));
    let released = read_json_file(&home.join("released"));
    let recovered = read_json_file(&home.join("recovered"));
    let mut errors = Vec::new();
    for (tool, total) in [("claude", 35_000), ("codex", 11_000)] {
        let after = &released[tool];
        let next = &recovered[tool];
        if after["id"] != a[tool]["id"] || after["total"] != a[tool]["total"] || after["at"] != T1 {
            errors.push(format!("{tool} restored DB overwritten"));
        }
        if after["fp"] == b[tool]["fp"] || (!after["fp"].is_null() && after["fp"] != a[tool]["fp"])
        {
            errors.push(format!("{tool} stale fingerprint escaped"));
        }
        if !after["check"].is_null()
            && !(hit
                && tool == "codex"
                && after["check"]["scan_at_utc"] == T1
                && after["check"]["checked_at_utc"] == T2)
        {
            errors.push(format!("{tool} staged check escaped"));
        }
        if next["id"] != a[tool]["id"]
            || next["total"] != total as u64
            || next["at"] != T4
            || next["fp"] != b[tool]["fp"]
            || (!next["check"].is_null() && next["check"] != after["check"])
            || next["shown"] != total.to_string()
            || next["rate"] != expected_rate(total, "2026-12-18T00:00:00.000Z", T4)
        {
            errors.push(format!("{tool} non-forced recovery failed"));
        }
    }
    assert!(
        errors.is_empty(),
        "{errors:?}\nreleased={released}\nrecovered={recovered}"
    );
}

// 16. Multi-tool restore leaves changed Claude stale with false check (RED)
// ---------------------------------------------------------------------------

#[test]
fn multi_tool_restore_must_rebuild_changed_tool_without_false_check() {
    if let Some(phase) = in_phase() {
        let claude_root = phase_home().join(".claude").canonicalize().unwrap();
        let codex_root = phase_home().join(".codex").canonicalize().unwrap();
        match phase.as_str() {
            "scan_a" => {
                let (svc, rx) = open_service(true);
                assert!(wait_scan_done(&svc, &rx));
                let usage = usage_view(&svc);
                assert_eq!(usage_total(&usage, "claude").as_deref(), Some("10000"));
                assert_eq!(usage_total(&usage, "codex").as_deref(), Some("4600"));
                let fp_a_claude = fingerprint_for_folder(&ws_dir(), "claude", &claude_root)
                    .expect("claude A fingerprint must exist");
                let fp_a_codex = fingerprint_for_folder(&ws_dir(), "codex", &codex_root)
                    .expect("codex A fingerprint must exist");
                fs::write(
                    phase_root().join("fps_a.json"),
                    json!({ "claude": fp_a_claude, "codex": fp_a_codex }).to_string(),
                )
                .unwrap();
                create_backup(&svc, "archive_a.name");
                assert!(svc.quit());
            }
            "scan_b" => {
                let (svc, rx) = open_service(true);
                assert!(wait_scan_done(&svc, &rx));
                let usage = usage_view(&svc);
                assert_eq!(usage_total(&usage, "claude").as_deref(), Some("35000"));
                assert_eq!(usage_total(&usage, "codex").as_deref(), Some("4600"));
                let fp_b_claude = fingerprint_for_folder(&ws_dir(), "claude", &claude_root)
                    .expect("claude B fingerprint must exist");
                fs::write(
                    phase_root().join("fp_b_claude.json"),
                    fp_b_claude.to_string(),
                )
                .unwrap();
                let codex_check = check_for_source(&ws_dir(), &source_id("codex"))
                    .expect("unchanged codex in scan_b must record valid check");
                assert_eq!(codex_check["scan_at_utc"], T1);
                assert_eq!(codex_check["checked_at_utc"], T2);
                assert!(svc.quit());
            }
            "restore_a" => {
                let (svc, _rx) = open_service(false);
                restore_archive(&svc, "archive_a.name");
                let usage = usage_view(&svc);
                assert_eq!(usage_total(&usage, "claude").as_deref(), Some("10000"));
                assert_eq!(usage_total(&usage, "codex").as_deref(), Some("4600"));
                let status = tool_status(&svc);
                assert_eq!(tool_entry(&status, "claude")["lastScanAtUtc"], T1);
                assert_eq!(tool_entry(&status, "codex")["lastScanAtUtc"], T1);
                assert!(svc.quit());
            }
            "post_restore_non_forced" => {
                let fps_a = read_json_file(&phase_root().join("fps_a.json"));
                let fp_b_claude: Value = read_json_file(&phase_root().join("fp_b_claude.json"));
                let (svc, rx) = open_service(true);
                assert!(wait_scan_done(&svc, &rx));
                let usage = usage_view(&svc);
                let status = tool_status(&svc);
                let sid_claude = source_id("claude");
                let sid_codex = source_id("codex");
                assert_no_check_for(&ws_dir(), &sid_claude, T1, T4);
                assert_no_check_for(&ws_dir(), &sid_codex, T1, T4);
                assert_eq!(
                    usage_total(&usage, "claude").as_deref(),
                    Some("35000"),
                    "OU-LOG-028: changed Claude logs must rebuild after multi-tool restore A"
                );
                assert_eq!(usage_total(&usage, "codex").as_deref(), Some("4600"));
                assert_eq!(tool_entry(&status, "claude")["lastScanAtUtc"], T4);
                assert_eq!(tool_entry(&status, "codex")["lastScanAtUtc"], T4);
                assert_eq!(
                    fingerprint_for_folder(&ws_dir(), "claude", &claude_root).as_ref(),
                    Some(&fp_b_claude),
                    "claude fingerprint after recovery must match B"
                );
                assert_eq!(
                    fingerprint_for_folder(&ws_dir(), "codex", &codex_root).as_ref(),
                    Some(&fps_a["codex"]),
                    "codex fingerprint after recovery must match A"
                );
                let claude_rate = expected_rate(35_000, "2026-12-18T00:00:00.000Z", T4);
                assert_ne!(claude_rate, "0.0");
                assert_eq!(
                    rate_for(&usage, "claude").as_deref(),
                    Some(claude_rate.as_str())
                );
                let codex_rate = expected_rate(4_600, "2026-12-18T00:00:00.000Z", T4);
                assert_ne!(codex_rate, "0.0");
                assert_eq!(
                    rate_for(&usage, "codex").as_deref(),
                    Some(codex_rate.as_str())
                );
                assert!(svc.quit());
            }
            other => panic!("unexpected phase {other}"),
        }
        return;
    }

    let (_tmp, root) = new_private_root();
    let scanner = pinned_ccusage();
    let home = root.join("home");
    setup_workspace_db(&home);
    write_claude_session(&home, "-synthetic-alpha", "a.jsonl", 1, 10_000);
    write_codex_session(
        &home,
        "rollout-2026-12-18T12-00-00-60000000-0000-4000-8000-000000000001.jsonl",
        1,
        4_600,
    );
    run_phase(
        "scan_a",
        &PhaseEnv {
            root: &root,
            clock: Some(T1),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
    write_claude_session(&home, "-synthetic-alpha", "b.jsonl", 2, 25_000);
    run_phase(
        "scan_b",
        &PhaseEnv {
            root: &root,
            clock: Some(T2),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
    run_phase(
        "restore_a",
        &PhaseEnv {
            root: &root,
            clock: Some(T3),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
    run_phase(
        "post_restore_non_forced",
        &PhaseEnv {
            root: &root,
            clock: Some(T4),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
}

// ---------------------------------------------------------------------------
// 17. Multi-tool per-tool failure isolation control (GREEN)
// ---------------------------------------------------------------------------

#[test]
fn multi_tool_failure_isolation_control() {
    if let Some(phase) = in_phase() {
        let (svc, rx) = open_service(true);
        assert!(wait_scan_done(&svc, &rx));
        let usage = usage_view(&svc);
        let status = tool_status(&svc);
        if phase == "scan1" {
            assert_eq!(usage_total(&usage, "claude").as_deref(), Some("10000"));
            assert_eq!(usage_total(&usage, "codex").as_deref(), Some("4600"));
        } else {
            assert_eq!(status["failedTools"], json!(["claude"]));
            assert_eq!(tool_entry(&status, "claude")["scanFailed"], true);
            assert_eq!(tool_entry(&status, "claude")["lastScanAtUtc"], T1);
            assert_eq!(usage_total(&usage, "claude").as_deref(), Some("10000"));
            assert_eq!(tool_entry(&status, "codex")["scanFailed"], false);
            assert_eq!(tool_entry(&status, "codex")["lastScanAtUtc"], T2);
            assert_eq!(usage_total(&usage, "codex").as_deref(), Some("5600"));
        }
        assert!(svc.quit());
        return;
    }

    let (_tmp, root) = new_private_root();
    let scanner = pinned_ccusage();
    let home = root.join("home");
    setup_workspace_db(&home);
    write_claude_session(&home, "-synthetic-alpha", "a.jsonl", 1, 10_000);
    write_codex_session(
        &home,
        "rollout-2026-12-18T12-00-00-60000000-0000-4000-8000-000000000001.jsonl",
        1,
        4_600,
    );
    run_phase(
        "scan1",
        &PhaseEnv {
            root: &root,
            clock: Some(T1),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );

    let claude = home.join(".claude");
    let moved = root.join("moved-claude");
    fs::rename(&claude, &moved).unwrap();
    symlink(&moved, &claude).unwrap();
    write_codex_session(
        &home,
        "rollout-2026-12-18T12-00-00-60000000-0000-4000-8000-000000000002.jsonl",
        2,
        1_000,
    );
    run_phase(
        "claude_fails_codex_updates",
        &PhaseEnv {
            root: &root,
            clock: Some(T2),
            scanner: &scanner,
            fixture: None,
            web_origin: None,
        },
    );
}
