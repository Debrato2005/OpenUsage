//! Pre-launch security audit regression tests for `openusage widget` (OU-SEC-*).
//!
//! Covers `crates/openusage-cli/src/widget.rs:60-69`:
//! - Missing `tray.v1.json` still works with default tightest limit and no stderr noise.
//! - Symlink `tray.v1.json` is refused (never follows symlink target and never swallows error).
//! - Oversized (>16 KiB) and corrupt `tray.v1.json` are not silently swallowed to defaults.
//! - Huge sparse regular file (>16 KiB) is rejected without unbounded memory allocation.
//! - Non-regular file (FIFO) is rejected immediately without blocking on open.
//!
//! Run:
//!   cargo test --offline --locked -p openusage-cli --test prelaunch_audit
#![cfg(target_os = "linux")]

mod evidence_fixture {
    use openusage_storage as storage;
    include!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/support/reading_evidence.rs"
    ));
}

use openusage_storage::{
    ActivitySourceKind, ProfileAuthMode, ProfileBinding, ProfileBindingInput,
    ProfileConnectionState, ProfileIdentityEvidence, ProfileProvider, QuotaLimit, QuotaReading,
    QuotaWindow, Storage,
};
use serde_json::Value;
use std::{
    fs,
    os::unix::fs::{PermissionsExt, symlink},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    time::{Duration, Instant},
};

const KEY: [u8; 32] = [63; 32];

fn uuid(n: u32) -> String {
    format!("63000000-0000-4000-8000-{n:012}")
}

fn utc(ts: jiff::Timestamp) -> String {
    ts.strftime("%Y-%m-%dT%H:%M:%S%.3fZ").to_string()
}

fn setup_workspace(home: &Path) -> (PathBuf, String, String) {
    let workspace = home.join("data/app.openusage.desktop/workspace");
    let config = home.join("config/app.openusage.desktop");
    fs::create_dir_all(&workspace).unwrap();
    fs::set_permissions(&workspace, fs::Permissions::from_mode(0o700)).unwrap();
    fs::create_dir_all(&config).unwrap();
    fs::set_permissions(&config, fs::Permissions::from_mode(0o700)).unwrap();
    let key_file = workspace.join(openusage_keys::KEY_FILE);
    fs::write(&key_file, KEY).unwrap();
    fs::set_permissions(&key_file, fs::Permissions::from_mode(0o600)).unwrap();

    let mut storage = Storage::create(&workspace.join("openusage.db"), &KEY).unwrap();
    let profile_id = uuid(1);
    let home_ref = uuid(1001);
    let binding_id = uuid(2001);
    storage
        .create_profile_for(
            &profile_id,
            "Work A",
            &home_ref,
            ProfileProvider::Codex,
            ProfileAuthMode::DeviceCode,
        )
        .unwrap();
    storage
        .record_profile_connection(&profile_id, &home_ref, ProfileConnectionState::Connected)
        .unwrap();
    let now = jiff::Timestamp::now();
    let observed = utc(now.checked_sub(jiff::Span::new().seconds(60)).unwrap());
    let reset = now
        .checked_add(jiff::Span::new().seconds(3 * 3600))
        .unwrap()
        .as_second();
    let evidence = ProfileIdentityEvidence {
        email: "synthetic@example.invalid".into(),
        plan: Some("Pro".into()),
    };
    let binding = ProfileBinding {
        profile_id: profile_id.clone(),
        home_reference: home_ref.clone(),
        binding_id: binding_id.clone(),
    };
    storage
        .accept_quota(
            evidence_fixture::quota(QuotaReading {
                run_id: uuid(10_001),
                binding,
                identity_evidence: evidence.clone(),
                provider_version: "0.163.0".into(),
                source_kind: ActivitySourceKind::TestFixture,
                started_at_utc: observed.clone(),
                observed_at_utc: observed.clone(),
                completed_at_utc: observed.clone(),
                limits: vec![QuotaLimit {
                    limit_id: "codex".into(),
                    limit_name: Some("Codex".into()),
                    primary: Some(QuotaWindow {
                        used_percent: 20, // 80% remaining
                        window_duration_mins: Some(300),
                        resets_at_unix: Some(reset),
                    }),
                    secondary: Some(QuotaWindow {
                        used_percent: 60, // 40% remaining (default tightest)
                        window_duration_mins: Some(10_080),
                        resets_at_unix: Some(reset),
                    }),
                    reached_type: None,
                    monthly_credit_limit: None,
                    spend_control_reached: None,
                }],
                available_reset_credits: None,
                reset_credit_details: None,
                evidence: None,
            }),
            Some(ProfileBindingInput {
                profile_id: profile_id.clone(),
                expected_home_reference: home_ref,
                expected_previous_binding_id: None,
                new_binding_id: binding_id,
                evidence,
                observed_at_utc: observed,
            }),
        )
        .unwrap();
    drop(storage);

    let pri_key = format!("{profile_id}/codex/primary");
    (config.join("tray.v1.json"), pri_key, profile_id)
}

fn cli_command(home: &Path, args: &[&str]) -> Command {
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
        .stdin(Stdio::null())
        .args(args);
    cmd
}

fn run_widget(home: &Path, args: &[&str]) -> (i32, String, String) {
    let output = cli_command(home, args).output().unwrap();
    (
        output.status.code().unwrap_or(-1),
        String::from_utf8_lossy(&output.stdout).into_owned(),
        String::from_utf8_lossy(&output.stderr).into_owned(),
    )
}

fn run_widget_with_maxrss(home: &Path, args: &[&str]) -> (i32, String, String, i64) {
    let script = r#"
import json, os, resource, subprocess, sys
home = sys.argv[1]
exe = sys.argv[2]
args = sys.argv[3:]
env = {
    "HOME": home,
    "PATH": "/nonexistent",
    "TZ": "UTC",
    "LC_ALL": "C.UTF-8",
    "XDG_DATA_HOME": os.path.join(home, "data"),
    "XDG_CONFIG_HOME": os.path.join(home, "config"),
    "XDG_CACHE_HOME": os.path.join(home, "cache"),
}
proc = subprocess.run([exe, *args], cwd=home, env=env, stdin=subprocess.DEVNULL, capture_output=True, text=True)
rss_kib = resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss
print(json.dumps({"code": proc.returncode, "out": proc.stdout, "err": proc.stderr, "rss_kib": rss_kib}))
"#;
    let output = Command::new("/usr/bin/python3")
        .arg("-c")
        .arg(script)
        .arg(home)
        .arg(env!("CARGO_BIN_EXE_openusage"))
        .args(args)
        .output()
        .expect("python3 required to measure child ru_maxrss");
    assert!(
        output.status.success(),
        "rss wrapper failed: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    let parsed: Value = serde_json::from_slice(&output.stdout).unwrap();
    (
        parsed["code"].as_i64().unwrap() as i32,
        parsed["out"].as_str().unwrap().to_string(),
        parsed["err"].as_str().unwrap().to_string(),
        parsed["rss_kib"].as_i64().unwrap(),
    )
}

#[test]
fn widget_missing_tray_choices_uses_default_quietly() {
    let home = tempfile::tempdir().unwrap();
    let (_tray_path, _pri_key, _profile_id) = setup_workspace(home.path());
    let (code, out, err) = run_widget(home.path(), &["widget"]);
    assert_eq!((code, err.as_str()), (0, ""));
    assert!(out.contains("40%"), "expected tightest 40% default: {out}");
}

#[test]
fn widget_refuses_symlink_and_oversized_or_corrupt_tray_choices() {
    let home = tempfile::tempdir().unwrap();
    let (tray_path, pri_key, _profile_id) = setup_workspace(home.path());
    let mut failures = Vec::new();

    // 1. Symlink to a valid tray preference file choosing the 80% primary window.
    let target = home.path().join("external-tray.json");
    let target_json = serde_json::to_vec(&serde_json::json!({
        "order": [pri_key],
        "icon": pri_key,
    }))
    .unwrap();
    fs::write(&target, &target_json).unwrap();
    fs::set_permissions(&target, fs::Permissions::from_mode(0o600)).unwrap();
    symlink(&target, &tray_path).unwrap();

    let (code, out, err) = run_widget(home.path(), &["widget"]);
    if out.contains("80%") {
        failures.push(format!(
            "symlink tray.v1.json was followed in plain widget (code={code}, out={out:?}, err={err:?})"
        ));
    }
    if code == 0 && err.trim().is_empty() {
        failures.push(format!(
            "symlink tray.v1.json error was silently swallowed in plain widget (out={out:?})"
        ));
    }

    let (code, out, err) = run_widget(home.path(), &["widget", "--waybar"]);
    if code == 0
        && let Ok(body) = serde_json::from_str::<Value>(&out)
        && body["percentage"] == 80
    {
        failures.push(format!(
            "symlink tray.v1.json was followed in waybar widget: {body}"
        ));
    }
    if code == 0 && err.trim().is_empty() {
        failures.push(format!(
            "symlink tray.v1.json error was silently swallowed in waybar widget (out={out:?})"
        ));
    }
    fs::remove_file(&tray_path).unwrap();

    // 2. Oversized regular file (16 KiB + 1 byte) must not be silently swallowed to defaults.
    let mut oversized = target_json.clone();
    oversized.resize(16 * 1024 + 1, b' ');
    fs::write(&tray_path, &oversized).unwrap();
    fs::set_permissions(&tray_path, fs::Permissions::from_mode(0o600)).unwrap();
    let (code, out, err) = run_widget(home.path(), &["widget"]);
    if code == 0 && err.trim().is_empty() {
        failures.push(format!(
            "oversized 16,385-byte tray.v1.json was silently swallowed (out={out:?})"
        ));
    }
    fs::remove_file(&tray_path).unwrap();

    // 3. Corrupt JSON must not be silently swallowed to defaults.
    fs::write(&tray_path, b"{not valid json").unwrap();
    fs::set_permissions(&tray_path, fs::Permissions::from_mode(0o600)).unwrap();
    let (code, out, err) = run_widget(home.path(), &["widget"]);
    if code == 0 && err.trim().is_empty() {
        failures.push(format!(
            "corrupt tray.v1.json was silently swallowed (out={out:?})"
        ));
    }
    fs::remove_file(&tray_path).unwrap();

    // 4. Huge sparse regular file (256 MiB) must be rejected without reading unbounded bytes.
    let sparse = fs::File::create(&tray_path).unwrap();
    sparse.set_len(256 * 1024 * 1024).unwrap();
    drop(sparse);
    fs::set_permissions(&tray_path, fs::Permissions::from_mode(0o600)).unwrap();
    let (code, out, err, rss_kib) = run_widget_with_maxrss(home.path(), &["widget"]);
    if rss_kib >= 128 * 1024 {
        failures.push(format!(
            "256 MiB sparse tray.v1.json caused unbounded read (ru_maxrss={rss_kib} KiB)"
        ));
    }
    if code == 0 && err.trim().is_empty() {
        failures.push(format!(
            "256 MiB sparse tray.v1.json error was silently swallowed (out={out:?}, ru_maxrss={rss_kib} KiB)"
        ));
    }
    fs::remove_file(&tray_path).unwrap();

    // 5. Non-regular file (FIFO) must be rejected immediately without blocking on open.
    let mkfifo = Command::new("/usr/bin/mkfifo")
        .arg(&tray_path)
        .status()
        .expect("mkfifo required");
    assert!(mkfifo.success(), "mkfifo failed");
    fs::set_permissions(&tray_path, fs::Permissions::from_mode(0o600)).unwrap();
    let mut child = cli_command(home.path(), &["widget"])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    let deadline = Instant::now() + Duration::from_secs(2);
    let exited = loop {
        if let Some(status) = child.try_wait().unwrap() {
            break Some(status);
        }
        if Instant::now() >= deadline {
            let _ = child.kill();
            let _ = child.wait();
            break None;
        }
        std::thread::sleep(Duration::from_millis(20));
    };
    match exited {
        None => failures.push("widget blocked opening FIFO tray.v1.json".into()),
        Some(status) => {
            let output = child.wait_with_output().unwrap();
            let err = String::from_utf8_lossy(&output.stderr);
            if status.code() == Some(0) && err.trim().is_empty() {
                failures.push(format!(
                    "FIFO tray.v1.json error was silently swallowed (out={:?})",
                    String::from_utf8_lossy(&output.stdout)
                ));
            }
        }
    }

    assert!(
        failures.is_empty(),
        "widget tray.v1.json security regressions:\n- {}",
        failures.join("\n- ")
    );
}
