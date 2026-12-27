//! OU-LOG-021, OU-LOG-001, OU-DUP-008. Empty marker directories suffice.
//!
//! Route                  | Expected canonical roots
//! Both override lists    | Claude and Codex once each despite aliases
//! Linked default folders | Both tools once despite two Claude defaults
//! Separate defaults      | Each tool at its own root
#![cfg(unix)]

use openusage_locallogs::detect;
use std::{
    env, fs,
    os::unix::fs::{PermissionsExt, symlink},
    process::Command,
};

#[test]
fn shared_overrides() {
    check_roots("shared_overrides", true, true);
}

#[test]
fn shared_defaults() {
    check_roots("shared_defaults", true, false);
}

#[test]
fn separate_defaults() {
    check_roots("separate_defaults", false, false);
}

fn check_roots(name: &str, shared: bool, overrides: bool) {
    if env::var("OU_SHARED_ROOT_CHILD").as_deref() == Ok(name) {
        let home = env::current_dir().unwrap();
        let claude = home.join("claude-root");
        let codex = if shared {
            claude.clone()
        } else {
            home.join("codex-root")
        };
        let mut actual: Vec<_> = detect(&home)
            .into_iter()
            .map(|row| (row.tool, row.folder))
            .collect();
        actual.sort();
        assert_eq!(
            actual,
            [
                ("claude", claude.into_os_string().into_string().unwrap()),
                ("codex", codex.into_os_string().into_string().unwrap()),
            ]
        );
        println!("roots checked");
        return;
    }

    let temp = tempfile::Builder::new()
        .permissions(fs::Permissions::from_mode(0o700))
        .tempdir()
        .unwrap();
    let home = temp.path().canonicalize().unwrap();
    let claude = home.join("claude-root");
    let codex = if shared {
        &claude
    } else {
        &home.join("codex-root")
    };
    fs::create_dir_all(claude.join("projects")).unwrap();
    fs::create_dir_all(codex.join("sessions")).unwrap();

    let mut child = Command::new(env::current_exe().unwrap());
    child
        .env_clear()
        .current_dir(&home)
        .env("HOME", &home)
        .env("OU_SHARED_ROOT_CHILD", name)
        .args(["--exact", name, "--nocapture"]);
    if overrides {
        let alias = home.join("alias");
        symlink(&claude, &alias).unwrap();
        let roots = format!("{},{}", alias.display(), claude.display());
        child
            .env("CLAUDE_CONFIG_DIR", &roots)
            .env("CODEX_HOME", &roots);
    } else {
        fs::create_dir(home.join(".config")).unwrap();
        symlink(&claude, home.join(".claude")).unwrap();
        symlink(&claude, home.join(".config/claude")).unwrap();
        symlink(codex, home.join(".codex")).unwrap();
    }
    let output = child.output().unwrap();
    assert!(
        output.status.success()
            && String::from_utf8_lossy(&output.stdout).contains("roots checked"),
        "{output:?}"
    );
}
