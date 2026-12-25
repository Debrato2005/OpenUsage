#![cfg(all(target_os = "linux", feature = "native-test"))]

#[path = "../../../tests/support/audit_wave2.rs"]
mod fixture;
use fixture::*;
use serde_json::{Value, json};
use std::os::unix::fs::PermissionsExt;
use std::{
    fs,
    io::Write,
    path::Path,
    process::{Command, Stdio},
};

fn cli(home: &Path) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_openusage"));
    command
        .env_clear()
        .current_dir(home)
        .env("HOME", home)
        .env("XDG_DATA_HOME", home.join("data"))
        .env("XDG_CONFIG_HOME", home.join("config"))
        .env("TZ", "UTC")
        .env("OPENUSAGE_NATIVE_CLOCK", NOW);
    command
}

#[test]
fn mcp_only_current_evidence_can_trigger_a_budget_warning() {
    let mut failures = vec![];
    for case in [
        "fresh",
        "offline",
        "auth",
        "unauthorized",
        "error",
        "unsupported",
        "due",
        "moved",
    ] {
        let home = tempfile::Builder::new()
            .permissions(fs::Permissions::from_mode(0o700))
            .tempdir()
            .unwrap();
        let dir = seed(home.path(), case);
        let grants = json!({"version":1,"enabled":true,
            "accounts":[{"profileId":ID,"handle":"alpha","budgetWarnPercent":75}],
            "fields":["status","quota_windows","source_states","budget_thresholds"]});
        private_file(
            &dir.join("mcp-grants.v1.json"),
            grants.to_string().as_bytes(),
        );
        let mut child = cli(home.path())
            .arg("mcp")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let request = json!({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_usage_status","arguments":{}}});
        writeln!(child.stdin.take().unwrap(), "{request}").unwrap();
        let output = child.wait_with_output().unwrap();
        assert!(output.status.success());
        let rpc: Value = serde_json::from_slice(&output.stdout).unwrap();
        let body: Value =
            serde_json::from_str(rpc["result"]["content"][0]["text"].as_str().unwrap()).unwrap();
        let account = &body["accounts"][0];
        assert_eq!(account["quotaWindows"][0]["remainingPercent"], 15);
        let state = account["quotaState"].as_str().unwrap();
        let warning = account["budgetThresholds"].get("warningTriggered").unwrap();
        if case == "fresh" {
            assert_eq!((state, warning), ("current", &json!(true)));
        } else if state == "current" || !warning.is_null() {
            failures.push(format!("{case}: {state}, warning={warning}"));
        }
    }
    assert!(failures.is_empty(), "{failures:?}");
}

#[test]
fn damaged_presentation_settings_hide_labels_on_every_cli_surface() {
    let home = tempfile::Builder::new()
        .permissions(fs::Permissions::from_mode(0o700))
        .tempdir()
        .unwrap();
    seed(home.path(), "fresh");
    let path = home
        .path()
        .join("config/app.openusage.desktop/surfaces.v1.json");
    let mut leaks = vec![];
    for args in [
        &["status", "--json"][..],
        &["status"],
        &["statusline"],
        &["widget"],
        &["widget", "--waybar"],
    ] {
        let visible = || {
            let out = cli(home.path()).args(args).output().unwrap();
            assert!(out.status.success(), "{args:?}: {out:?}");
            String::from_utf8(out.stdout).unwrap().contains(LABEL)
        };
        assert!(visible(), "absent settings control: {args:?}");
        private_file(&path, br#"{"presentationMode":true,"surfaces":[]}"#);
        assert!(!visible());
        for bytes in [b"{".as_slice(), b"{}", b"\xff"] {
            private_file(&path, bytes);
            if visible() {
                leaks.push((args, "corrupt"));
            }
        }
        fs::remove_file(&path).unwrap();
        fs::create_dir(&path).unwrap();
        if visible() {
            leaks.push((args, "non-file"));
        }
        fs::remove_dir(&path).unwrap();
    }
    assert!(leaks.is_empty(), "{leaks:?}");
}
