//! Pre-launch security audit regression tests for `openusage-desktop` (OU-SEC-*).
//!
//! Covers `desktop/src-tauri/src/workspace.rs:498-503`:
//! - Explicit time-zone marker write must never fall back to symlink-following `std::fs::write`
//!   when `secure_open` fails.
//!
//! Run:
//!   cargo test --offline --locked -p openusage-desktop --test prelaunch_audit
#![cfg(unix)]

use openusage_desktop::{
    keyvault::{KeyVault, VaultError},
    provider::ProviderCoordinator,
    restore::RestoreCache,
    workspace::Workspace,
};
use std::cell::RefCell;
use std::fs;
use std::os::unix::fs::{PermissionsExt, symlink};
use std::path::PathBuf;
use zeroize::Zeroizing;

struct MemoryVault(RefCell<Option<Zeroizing<[u8; 32]>>>);

impl MemoryVault {
    fn new() -> Self {
        Self(RefCell::new(None))
    }
}

impl KeyVault for MemoryVault {
    fn load(&self) -> Result<Option<Zeroizing<[u8; 32]>>, VaultError> {
        Ok(self.0.borrow().clone())
    }

    fn protect(&self, key: &[u8; 32]) -> Result<(), VaultError> {
        *self.0.borrow_mut() = Some(Zeroizing::new(*key));
        Ok(())
    }

    fn remove(&self, expected: &[u8; 32]) -> Result<(), VaultError> {
        let mut slot = self.0.borrow_mut();
        if slot.as_ref().is_some_and(|k| **k != *expected) {
            return Err(VaultError::InvalidKey);
        }
        *slot = None;
        Ok(())
    }
}

fn open_workspace(dir: PathBuf) -> Workspace {
    Workspace::with_services(dir, RestoreCache::default(), ProviderCoordinator::default()).unwrap()
}

#[test]
fn time_zone_marker_never_follows_symlink_fallback() {
    let dir = tempfile::tempdir().unwrap();
    let ws_dir = dir.path().join("workspace");
    let vault = MemoryVault::new();
    let mut ws = open_workspace(ws_dir.clone());
    ws.setup(Ok(&vault)).unwrap();

    // Plant a dangling symlink at the marker target path: `Path::exists()` returns false,
    // `secure_open(..., create=true, exclusive=true)` fails with O_NOFOLLOW/EEXIST, and the
    // buggy `std::fs::write` fallback follows the symlink and creates the canary file.
    let marker = ws_dir.join("time-zone-choice.v1");
    let canary = dir.path().join("canary");
    symlink(&canary, &marker).unwrap();

    let _ = ws.time_zone(Some("America/New_York"));

    assert!(
        !canary.exists(),
        "OU-SEC: time-zone marker write followed symlink and created canary file at {}",
        canary.display()
    );
    assert!(
        fs::symlink_metadata(&marker)
            .expect("marker symlink must remain untouched")
            .file_type()
            .is_symlink(),
        "marker symlink must not be replaced"
    );

    // Sanity guard: a normal workspace without a symlink still creates a regular 0o600 marker.
    let clean_dir = dir.path().join("clean-workspace");
    let clean_vault = MemoryVault::new();
    let mut clean_ws = open_workspace(clean_dir.clone());
    clean_ws.setup(Ok(&clean_vault)).unwrap();
    assert_eq!(
        clean_ws.time_zone(Some("America/New_York")).unwrap(),
        "America/New_York"
    );
    let clean_meta = fs::symlink_metadata(clean_dir.join("time-zone-choice.v1")).unwrap();
    assert!(clean_meta.is_file());
    assert_eq!(clean_meta.permissions().mode() & 0o777, 0o600);
}
