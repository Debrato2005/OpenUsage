use super::{install_claude_hook, uninstall_claude_hook};
use serde_json::Value;
use std::{
    fs,
    io::Write,
    os::unix::fs::PermissionsExt,
    process::{Command, Stdio},
};

// Exercise the command actually written to Claude's settings. The CLI contract is
// tested separately by acceptance_33. This fixture isolates the wrapper's exit handling.
fn run_installed_hook(installed: bool, exit: i32) {
    let dir = tempfile::tempdir().unwrap();
    let home = dir.path();
    fs::set_permissions(home, fs::Permissions::from_mode(0o700)).unwrap();
    let settings = home.join("settings.json");
    let original =
        br#"{ "theme": "dark", "statusLine": {"type":"command","command":"fixture-status"} }
"#;
    fs::write(&settings, original).unwrap();
    let executable = |name: &str, body: &str| {
        let path = home.join(name);
        fs::write(&path, body).unwrap();
        fs::set_permissions(path, fs::Permissions::from_mode(0o700)).unwrap();
    };
    executable(
        "fixture-status",
        "#!/bin/sh\necho called >> calls\ncat\nexit \"$FIXTURE_EXIT\"\n",
    );
    if installed {
        executable("openusage", "#!/bin/sh\nexec fixture-status\n");
    }
    let id = "11111111-1111-4111-8111-111111111111";
    let hook = install_claude_hook(home, id, &home.join("openusage"), true).unwrap();
    assert!(hook.hook_installed && hook.hook_chained);
    let config: Value = serde_json::from_slice(&fs::read(&settings).unwrap()).unwrap();
    let mut child = Command::new("/bin/sh")
        .arg("-c")
        .arg(config["statusLine"]["command"].as_str().unwrap())
        .current_dir(home)
        .env_clear()
        .env("HOME", home)
        .env("PATH", format!("{}:/usr/bin:/bin", home.display()))
        .env("FIXTURE_EXIT", exit.to_string())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let input = b"synthetic broken JSON\n";
    child.stdin.take().unwrap().write_all(input).unwrap();
    let result = child.wait_with_output().unwrap();
    assert_eq!(result.status.code(), Some(exit));
    assert_eq!(result.stdout, input);
    assert_eq!(fs::read(home.join("calls")).unwrap(), b"called\n");
    uninstall_claude_hook(home, home, id).unwrap();
    assert_eq!(fs::read(settings).unwrap(), original);
}

#[test]
fn at119_installed_wrapper_survives_missing_cli_and_undo() {
    run_installed_hook(false, 7);
}

#[test]
fn at119_installed_wrapper_never_replays_original_exit_126() {
    run_installed_hook(true, 126);
}

#[test]
fn at119_installed_wrapper_never_replays_original_exit_127() {
    run_installed_hook(true, 127);
}
