#![cfg(all(target_os = "linux", target_arch = "x86_64"))]
#[path = "../../../tests/support/enospc/seed.rs"]
mod seed;
use std::{fs, os::unix::fs::PermissionsExt, path::Path};
#[test]
fn export_enospc() {
    let root = seed::private_home();
    for size in ["small", "large"] {
        let home = root.path().join(size);
        let workspace = home.join("data/app.openusage.desktop/workspace");
        for dir in [&workspace, &home.join("config/app.openusage.desktop")] {
            fs::create_dir_all(dir).unwrap();
            fs::set_permissions(dir, fs::Permissions::from_mode(0o700)).unwrap();
        }
        let key = workspace.join(openusage_keys::KEY_FILE);
        fs::write(&key, seed::KEY).unwrap();
        fs::set_permissions(key, fs::Permissions::from_mode(0o600)).unwrap();
        seed::seed(&workspace, size == "large");
    }
    seed::matrix(
        root.path(),
        Path::new(env!("CARGO_BIN_EXE_openusage")),
        "cli",
    );
}
