#![cfg(target_os = "linux")]

use openusage_storage::{ProfileAuthMode, ProfileProvider, Storage};
use std::{
    fs,
    io::Write,
    os::unix::fs::{DirBuilderExt, OpenOptionsExt},
    process::Command,
};

#[test]
fn plasma_status_hides_private_labels_only_while_presenting() {
    let root = tempfile::tempdir().unwrap();
    let home = root.path().join("home");
    let data = home.join("data");
    let config = home.join("config");
    let settings = config.join("app.openusage.desktop");
    let workspace = data.join("app.openusage.desktop/workspace");
    for dir in [&workspace, &settings] {
        fs::DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(dir)
            .unwrap();
    }
    let key = [42; 32];
    let mut db = Storage::create(&workspace.join("openusage.db"), &key).unwrap();
    let id = "12345678-1111-4111-8111-111111111111";
    let label = "synthetic@example.invalid";
    db.create_profile_for(
        id,
        label,
        id,
        ProfileProvider::Codex,
        ProfileAuthMode::DeviceCode,
    )
    .unwrap();
    drop(db);
    fs::OpenOptions::new()
        .create_new(true)
        .write(true)
        .mode(0o600)
        .open(workspace.join("database-key.file.v1"))
        .unwrap()
        .write_all(&key)
        .unwrap();
    let read = |enabled: bool| {
        let file = fs::OpenOptions::new()
            .create(true)
            .truncate(true)
            .write(true)
            .mode(0o600)
            .open(settings.join("surfaces.v1.json"))
            .unwrap();
        serde_json::to_writer(
            file,
            &serde_json::json!({"presentationMode":enabled,"surfaces":[]}),
        )
        .unwrap();
        let result = Command::new(env!("CARGO_BIN_EXE_openusage"))
            .env_clear()
            .env("HOME", &home)
            .env("XDG_DATA_HOME", &data)
            .env("XDG_CONFIG_HOME", &config)
            .env("TZ", "UTC")
            .args(["status", "--json"])
            .output()
            .unwrap();
        assert!(
            result.status.success(),
            "{}",
            String::from_utf8_lossy(&result.stderr)
        );
        let status: serde_json::Value = serde_json::from_slice(&result.stdout).unwrap();
        assert_eq!(status["profiles"][0]["id"], id);
        status
    };
    assert_eq!(read(false)["profiles"][0]["label"], label);
    assert!(
        !read(true).to_string().contains(label),
        "Plasma received a private label during presentation"
    );
    assert_eq!(read(false)["profiles"][0]["label"], label);
}
