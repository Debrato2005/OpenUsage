//! AT-111 / OU-LOG-021. Exercise public discovery with exactly one root present.
//! Never expose other tests or production credentials to a changed process environment.
#![cfg(unix)]
use openusage_locallogs::{MarkerKind, detect, enabled_tools};
use std::{env, fs, process::Command};

fn discovery(variable: bool, case: &str) {
    if let Some(home) = env::var_os("OU_PRIVATE_DETECTION_HOME") {
        let home = std::path::PathBuf::from(home);
        assert_eq!(env::var_os("HOME").unwrap(), home);
        let found = detect(&home);
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].tool, env::var("OU_EXPECTED_TOOL").unwrap());
        assert_eq!(found[0].folder, env::var("OU_EXPECTED_FOLDER").unwrap());
        return;
    }
    let mut failures = Vec::new();
    for tool in enabled_tools() {
        let key = tool.folder_variable.as_deref();
        if variable && key.is_none() {
            continue;
        }
        for root in &tool.roots {
            let dir = tempfile::tempdir().unwrap();
            let home = dir.path().join("home");
            fs::create_dir(&home).unwrap();
            let folder = if variable {
                dir.path().join("custom")
            } else {
                home.join(&root.path)
            };
            fs::create_dir_all(&folder).unwrap();
            let marker = folder.join(&root.marker);
            match root.kind {
                MarkerKind::Directory => fs::create_dir_all(&marker).unwrap(),
                MarkerKind::File => {
                    fs::create_dir_all(marker.parent().unwrap()).unwrap();
                    fs::write(marker, b"").unwrap();
                }
            }
            let mut cmd = Command::new(env::current_exe().unwrap());
            cmd.env_clear()
                .env("HOME", &home)
                .env("TZ", "UTC")
                .env("OU_PRIVATE_DETECTION_HOME", &home)
                .env("OU_EXPECTED_TOOL", &tool.id)
                .env("OU_EXPECTED_FOLDER", folder.canonicalize().unwrap())
                .args(["--exact", case]);
            if variable {
                cmd.env(key.unwrap(), &folder);
            }
            let output = cmd.output().unwrap();
            let log = String::from_utf8_lossy(&output.stdout);
            if !output.status.success() || !log.contains("1 passed") {
                failures.push(format!(
                    "{} {} {} {:?}",
                    tool.id, root.path, root.marker, key
                ));
            }
        }
    }
    assert!(
        failures.is_empty(),
        "undetected or wrong root: {failures:?}"
    );
}

#[test]
fn at111_every_catalog_folder() {
    discovery(false, "at111_every_catalog_folder");
}

#[test]
fn at111_every_catalog_override() {
    discovery(true, "at111_every_catalog_override");
}
