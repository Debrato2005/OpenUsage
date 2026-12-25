#![cfg(target_os = "linux")]

use openusage_locallogs::{DEFAULT_MAX_OUTPUT, ScanRequest, scan, sha256_hex};
use std::{env, fs, path::Path, process::Command, time::Duration};

#[test]
fn scanner_exits_within_five_seconds_of_parent_death() {
    if let Some(root) = env::var_os("OPENUSAGE_TEST_SCAN_PARENT") {
        let root = Path::new(&root);
        let binary = root.join("scanner");
        let result = scan(&ScanRequest {
            binary: &binary,
            expected_sha256: &sha256_hex(&fs::read(&binary).unwrap()),
            tool: "codex",
            folder: &root.join("logs"),
            empty_home: &root.join("home"),
            timezone: "UTC",
            since: None,
            timeout: Duration::from_secs(30),
            max_output: DEFAULT_MAX_OUTPUT,
        });
        panic!("scan ended before parent was killed: {result:?}");
    }
    let dir = tempfile::tempdir().unwrap();
    let status = Command::new("/usr/bin/python3")
        .env_clear()
        .env("HOME", dir.path())
        .current_dir(dir.path())
        .args(["-I", "-c", include_str!("scan_lifetime.py")])
        .arg(env::current_exe().unwrap())
        .status()
        .unwrap();
    assert!(status.success(), "OU-REL-011 scanner lifetime");
}
