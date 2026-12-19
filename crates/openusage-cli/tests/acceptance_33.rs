//! Linux acceptance contracts. No process inherits the operator's credentials or home.
#![cfg(target_os = "linux")]
use serde_json::{Value, json};
use std::{fs, os::unix::fs::PermissionsExt, path::Path, process::Command};

fn cli(home: &Path) -> Command {
    let mut cmd = Command::new(env!("CARGO_BIN_EXE_openusage"));
    cmd.env_clear()
        .current_dir(home)
        .env("HOME", home)
        .env("PATH", "/usr/bin:/bin")
        .env("TZ", "UTC")
        .env("CLAUDE_CONFIG_DIR", home.join(".claude"));
    cmd
}

#[test]
fn at136_version_matches_the_shipping_package_without_setup() {
    let home = tempfile::tempdir().unwrap();
    let output = cli(home.path()).arg("--version").output().unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let text = String::from_utf8(output.stdout).unwrap();
    assert!(
        text.split_whitespace()
            .any(|s| s.trim_start_matches('v') == env!("CARGO_PKG_VERSION")),
        "{text}"
    );
}

fn check_chain(input: &[u8], code: i32) {
    let dir = tempfile::tempdir().unwrap();
    let home = dir.path();
    let script = home.join("original");
    fs::write(
        &script,
        format!(
            "#!/bin/sh\nprintf x >> calls\ncat > received\nprintf 'original\\n'\nexit {code}\n"
        ),
    )
    .unwrap();
    fs::set_permissions(&script, fs::Permissions::from_mode(0o700)).unwrap();
    fs::write(home.join("stdin"), input).unwrap();
    let output = cli(home)
        .args(["capture", "claude", "--chain"])
        .arg(script)
        .stdin(fs::File::open(home.join("stdin")).unwrap())
        .output()
        .unwrap();
    assert_eq!(
        output.status.code(),
        Some(code),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    assert_eq!(output.stdout, b"original\n");
    assert_eq!(fs::read(home.join("calls")).unwrap(), b"x");
    let received = fs::read(home.join("received")).unwrap();
    assert_eq!(received.len(), input.len());
    assert!(received == input, "the original command got changed input");
}

#[test]
fn at119_invalid_capture_preserves_original_output_and_exit() {
    for code in [0, 7, 126, 127] {
        check_chain(b"not JSON\n", code);
    }
}

#[test]
fn at119_large_capture_must_still_run_the_original_once() {
    check_chain(&vec![b'x'; 2 * 1024 * 1024], 7);
}

fn uninstall(edited: bool) {
    let dir = tempfile::tempdir().unwrap();
    let home = dir.path();
    let config = home.join(".claude");
    fs::create_dir(&config).unwrap();
    // Existing installation fixture, including its pre-installation byte backup.
    let original = b"{ \"theme\":\"light\", \"statusLine\":{\"type\":\"command\",\"command\":\"/bin/cat\"} }\n";
    let mut expected: Value = serde_json::from_slice(original).unwrap();
    fs::write(config.join(".openusage-settings.raw.backup"), original).unwrap();
    fs::write(
        config.join(".openusage-claude-hook-backup.json"),
        expected["statusLine"].to_string(),
    )
    .unwrap();
    if edited {
        expected["theme"] = json!("dark");
        expected["language"] = json!("fr");
    }
    let mut current = expected.clone();
    current["statusLine"]["command"] = json!(
        "/usr/bin/openusage capture claude --profile 11111111-1111-4111-8111-111111111111 --chain /bin/cat"
    );
    let settings = config.join("settings.json");
    fs::write(&settings, current.to_string()).unwrap();
    for _ in 0..2 {
        let out = cli(home)
            .args(["uninstall", "--integrations"])
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "{}",
            String::from_utf8_lossy(&out.stderr)
        );
        let bytes = fs::read(&settings).unwrap();
        assert_eq!(serde_json::from_slice::<Value>(&bytes).unwrap(), expected);
        if !edited {
            assert_eq!(bytes, original);
        }
    }
}

#[test]
fn at119_uninstall_restores_exact_bytes_and_is_idempotent() {
    uninstall(false)
}
#[test]
fn at126_uninstall_preserves_later_unrelated_edits() {
    uninstall(true)
}

#[test]
fn at124_client_accepts_400_complete_rows_without_rewriting_preview() {
    let rows: Vec<_> = (0..400)
        .map(|i| {
            json!({
                "date":"2026-12-18","tool":"codex","model":format!("model-{i}"),
                "inputTokens":10,"outputTokens":7,"cacheReadTokens":2,"cacheWriteTokens":1,
                "totalTokens":20,"estimatedValueMicros":100
            })
        })
        .collect();
    let body =
        serde_json::to_vec(&json!({"deviceId":"11111111-1111-4111-8111-111111111111","rows":rows}))
            .unwrap();
    let approved = openusage_board::ApprovedSyncBody::from_json(
        body.clone(),
        "2026-12-19T12:00:00Z".parse().unwrap(),
    )
    .unwrap();
    assert_eq!(approved.row_count(), 400);
    assert_eq!(approved.as_bytes(), body);
}
