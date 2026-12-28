//! | Requirement | Path | Test |
//! |---|---|---|
//! | OU-LOG-021, AT-111, OU-DUP-008 | Both comma orders of direct marker link and renamed target → detect → canonical grouped scan | renamed_marker_aliases |
//! | OU-LOG-021/024 | Same Goose root, default vs explicit vs default fallback → detect → grouped scan | goose_layout_selection |
//! | OU-LOG-021 | Undetected explicit root → direct grouped request, empty vs sessions-only | goose_override_boundary |
//! | OU-LOG-021/024/028 | Desktop launch → persisted fingerprint → unchanged, preferred DB edit, fallback, fallback edit, preferred return → saved usage | goose_warm_launch |
#![cfg(all(target_os = "linux", feature = "native-test"))]

use openusage_desktop::{
    WorkspaceService, local_logs,
    local_usage::load_local_usage,
    service::Memory,
    workspace::{StorageState, Workspace},
};
use openusage_locallogs::{
    DEFAULT_MAX_OUTPUT, GroupedScanRequest, ScanError, detect, pinned_sha256_here, scan_grouped,
};
use openusage_storage::Storage;
use rusqlite::Connection;
use serde_json::{Value, json};
use std::{
    env, fs,
    os::unix::fs::{PermissionsExt, symlink},
    path::{Path, PathBuf},
    process::Command,
    sync::mpsc,
    time::Duration,
};
use zeroize::Zeroizing;

const ROOT: &str = ".local/share/goose";
const PRIMARY: &str = "sessions/sessions.db";
const FALLBACK: &str = "data/sessions/sessions.db";
const KEY: [u8; 32] = [47; 32];

fn inputs() -> Value {
    serde_json::from_str(include_str!(
        "../../../crates/openusage-locallogs/tests/fixtures/remaining-tools/inputs.json"
    ))
    .unwrap()
}

fn private_home() -> tempfile::TempDir {
    let dir = tempfile::Builder::new()
        .permissions(fs::Permissions::from_mode(0o700))
        .tempdir()
        .unwrap();
    fs::create_dir(dir.path().join("home")).unwrap();
    fs::set_permissions(dir.path().join("home"), fs::Permissions::from_mode(0o700)).unwrap();
    fs::create_dir(dir.path().join("home/data")).unwrap();
    dir
}

fn binary() -> PathBuf {
    env::var_os("OPENUSAGE_NATIVE_CCUSAGE")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("binaries/openusage-ccusage-x86_64-unknown-linux-gnu")
        })
        .canonicalize()
        .unwrap()
}

fn child(home: &Path) -> Command {
    let mut cmd = Command::new(env::current_exe().unwrap());
    cmd.args([
        "--exact",
        std::thread::current().name().unwrap(),
        "--nocapture",
    ])
    .current_dir(home)
    .env_clear()
    .env("HOME", home)
    .env("TMPDIR", home)
    .env("TZ", "UTC")
    .env("OPENUSAGE_NATIVE_CCUSAGE", binary())
    .env("OU_DISCOVERY_CHILD", "1");
    cmd
}

fn run(cmd: &mut Command) {
    let out = cmd.output().unwrap();
    assert!(
        out.status.success() && String::from_utf8_lossy(&out.stdout).contains("1 passed"),
        "{cmd:?}\n{}\n{}",
        String::from_utf8_lossy(&out.stdout),
        String::from_utf8_lossy(&out.stderr)
    );
}

fn grouped(tool: &str, folder: &Path) -> Result<u64, ScanError> {
    let empty = tempfile::Builder::new()
        .permissions(fs::Permissions::from_mode(0o700))
        .tempdir()
        .unwrap();
    let result = scan_grouped(&GroupedScanRequest {
        binary: &binary(),
        expected_sha256: pinned_sha256_here().unwrap(),
        tool,
        folders: &[folder],
        empty_home: empty.path(),
        timezone: "UTC",
        timeout: Duration::from_secs(30),
        max_output: DEFAULT_MAX_OUTPUT,
    })?;
    Ok(result.periods.iter().map(|p| p.total_tokens).sum())
}

fn detected_scan() -> bool {
    if env::var_os("OU_DISCOVERY_CHILD").is_none() {
        return false;
    }
    let home = env::current_dir().unwrap();
    let tool = env::var("OU_TOOL").unwrap();
    let found = detect(&home);
    assert_eq!(found.len(), 1, "{found:?}");
    assert_eq!(found[0].tool, tool);
    let folder = Path::new(&found[0].folder);
    assert_eq!(folder, PathBuf::from(env::var_os("OU_FOLDER").unwrap()));
    assert_eq!(
        grouped(&tool, folder).unwrap(),
        env::var("OU_TOTAL").unwrap().parse::<u64>().unwrap()
    );
    true
}

fn database(path: &Path, sql: &str) -> Connection {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    let db = Connection::open(path).unwrap();
    db.execute_batch(sql).unwrap();
    db
}

fn antigravity(path: &Path, sql: &str) {
    let db = database(path, sql);
    // The fixture stores usage, timestamp and model in a length-delimited protobuf.
    fn field(tag: u8, bytes: &[u8]) -> Vec<u8> {
        [
            vec![tag * 8 + 2, u8::try_from(bytes.len()).unwrap()],
            bytes.to_vec(),
        ]
        .concat()
    }
    let usage = field(
        4,
        b"\x10\x64\x18\x19\x20\x05\x28\x0a\x48\x05\x50\x14\x5a\x0aresponse-a",
    );
    let timestamp = field(9, &field(4, b"\x08\x80\xca\xe2\xd0\x06\x10\x00"));
    let model = b"\x9a\x01\x0egemini-2.5-pro";
    let metadata = field(1, &[usage, timestamp, model.to_vec()].concat());
    db.execute("INSERT INTO gen_metadata VALUES (1, ?)", [metadata])
        .unwrap();
}

#[test]
fn renamed_marker_aliases() {
    if detected_scan() {
        return;
    }
    let data = inputs();
    for (tool, marker, total) in [
        ("codebuff", "projects", "162"),
        ("antigravity", "conversations", "140"),
    ] {
        let temp = private_home();
        let home = temp.path().canonicalize().unwrap().join("home");
        let target = home.join("renamed");
        let link = home.join(marker);
        if tool == "codebuff" {
            for (name, value) in data[tool]["files"].as_object().unwrap() {
                let file = target.join(Path::new(name).strip_prefix(marker).unwrap());
                fs::create_dir_all(file.parent().unwrap()).unwrap();
                fs::write(file, serde_json::to_vec(value).unwrap()).unwrap();
            }
        } else {
            antigravity(
                &target.join("session-a.db"),
                data[tool]["databases"]["conversations/session-a.db"]["sql"]
                    .as_str()
                    .unwrap(),
            );
        }
        symlink(&target, &link).unwrap();
        for (a, b) in [(&target, &link), (&link, &target)] {
            run(child(&home)
                .env("OU_TOOL", tool)
                .env("OU_TOTAL", total)
                .env("OU_FOLDER", &target)
                .env(
                    data[tool]["variable"].as_str().unwrap(),
                    format!("{},{}", a.display(), b.display()),
                ));
        }
    }
}

fn goose(path: &Path, total: i64) {
    let db = database(
        path,
        inputs()["goose"]["databases"][FALLBACK]["sql"]
            .as_str()
            .unwrap(),
    );
    update(&db, total);
}

fn update(db: &Connection, total: i64) {
    assert_eq!(
        db.execute("UPDATE sessions SET accumulated_total_tokens = ?", [total])
            .unwrap(),
        1
    );
}

#[test]
fn goose_layout_selection() {
    if detected_scan() {
        return;
    }
    let temp = private_home();
    let home = temp.path().canonicalize().unwrap().join("home");
    let root = home.join(ROOT);
    goose(&root.join(PRIMARY), 161);
    goose(&root.join(FALLBACK), 271);
    let scan = |total: &str, explicit: bool| {
        let mut cmd = child(&home);
        cmd.env("OU_TOOL", "goose")
            .env("OU_FOLDER", &root)
            .env("OU_TOTAL", total);
        if explicit {
            cmd.env("GOOSE_PATH_ROOT", &root);
        }
        run(&mut cmd);
    };
    scan("161", false);
    scan("271", true);
    fs::remove_file(root.join(PRIMARY)).unwrap();
    scan("271", false);
}

#[test]
fn goose_override_boundary() {
    if env::var_os("OU_DISCOVERY_CHILD").is_some() {
        let home = env::current_dir().unwrap();
        let root = home.join(ROOT);
        assert!(detect(&home).is_empty());
        assert_eq!(grouped("goose", &root).unwrap(), 0);
        goose(&root.join(PRIMARY), 161);
        assert!(detect(&home).is_empty());
        assert!(matches!(
            grouped("goose", &root),
            Err(ScanError::InvalidRequest)
        ));
        return;
    }
    let temp = private_home();
    let home = temp.path().canonicalize().unwrap().join("home");
    fs::create_dir_all(home.join(ROOT)).unwrap();
    run(child(&home).env("GOOSE_PATH_ROOT", home.join(ROOT)));
}

fn launch() {
    let (tx, rx) = mpsc::channel();
    local_logs::on_scanned(move |changed| {
        let _ = tx.send(changed);
    });
    let svc = WorkspaceService::start(Memory::default(), false);
    let mut ws = Workspace::with_services(
        env::current_dir().unwrap().join("workspace"),
        svc.1.clone(),
        svc.2.clone(),
    )
    .unwrap();
    assert!(matches!(
        ws.bootstrap_with_key(|| Ok(Some(Zeroizing::new(KEY))))
            .storage,
        StorageState::Ready
    ));
    ws.time_zone(Some("UTC")).unwrap();
    *svc.0.lock().unwrap() = Some(ws);
    assert!(rx.recv_timeout(Duration::from_secs(60)).unwrap());
    let status = json!(local_logs::load_local_log_tool_status(Some(&json!({})), &svc).unwrap());
    assert_eq!(status["failedTools"], json!([]), "{status}");
    let row = status["tools"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["tool"] == "goose")
        .unwrap();
    assert_eq!(
        row["lastScanAtUtc"],
        env::var("OU_SCAN_AT").unwrap(),
        "{status}"
    );
    let day = "2026-11-08";
    let usage = json!(
        load_local_usage(
            Some(&json!({"since":day,"until":day,"period":"day","scope":"grouped:goose"})),
            &svc
        )
        .unwrap()
    );
    assert_eq!(usage["tools"].as_array().unwrap().len(), 1, "{usage}");
    assert_eq!(usage["tools"][0]["tool"], "goose");
    assert_eq!(
        usage["tools"][0]["totalTokens"],
        env::var("OU_TOTAL").unwrap(),
        "{usage}"
    );
    assert!(svc.quit());
}

#[test]
fn goose_warm_launch() {
    if env::var_os("OU_DISCOVERY_CHILD").is_some() {
        return launch();
    }
    let temp = private_home();
    let home = temp.path().canonicalize().unwrap().join("home");
    let workspace = home.join("workspace");
    fs::create_dir(&workspace).unwrap();
    fs::set_permissions(&workspace, fs::Permissions::from_mode(0o700)).unwrap();
    drop(Storage::create(&workspace.join("openusage.db"), &KEY).unwrap());
    let primary = home.join(ROOT).join(PRIMARY);
    let fallback = home.join(ROOT).join(FALLBACK);
    goose(&primary, 161);
    goose(&fallback, 271);
    let at = |hour: u8| format!("2026-11-09T{hour:02}:00:00.000Z");
    let check = |hour, scan_hour, total: &str| {
        run(child(&home)
            .env("XDG_DATA_HOME", home.join("data"))
            .env("XDG_CONFIG_HOME", home.join("config"))
            .env("OPENUSAGE_NATIVE_FIXTURE_ROOT", home.parent().unwrap())
            .env("OPENUSAGE_NATIVE_LOG_HOME", &home)
            .env("OPENUSAGE_NATIVE_SEED", "27")
            .env("OPENUSAGE_NATIVE_CLOCK", at(hour))
            .env("OU_SCAN_AT", at(scan_hour))
            .env("OU_TOTAL", total));
    };
    check(10, 10, "161");
    check(11, 10, "161");
    let checks: Value =
        serde_json::from_slice(&fs::read(workspace.join("log-checks.v1.json")).unwrap()).unwrap();
    let entries = checks.as_object().unwrap();
    assert_eq!(entries.len(), 1);
    let entry = entries.values().next().unwrap();
    assert_eq!(entry["scan_at_utc"], at(10));
    assert_eq!(entry["checked_at_utc"], at(11));
    update(&Connection::open(&primary).unwrap(), 211);
    check(12, 12, "211");
    fs::remove_file(&primary).unwrap();
    check(13, 13, "271");
    update(&Connection::open(&fallback).unwrap(), 321);
    check(14, 14, "321");
    goose(&primary, 371);
    check(15, 15, "371");
}
