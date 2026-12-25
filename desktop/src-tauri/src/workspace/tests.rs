use super::*;
use crate::keyvault::DatabaseKey;
use std::cell::RefCell;

#[cfg(unix)]
mod adapter_dispatch;
mod device_flow_lock;

struct FakeVault {
    key: RefCell<Option<DatabaseKey>>,
    available: bool,
    database: PathBuf,
}

impl FakeVault {
    fn new(directory: &Path, available: bool) -> Self {
        Self {
            key: RefCell::new(None),
            available,
            database: directory.join(DATABASE_FILE),
        }
    }
}

impl KeyVault for FakeVault {
    fn load(&self) -> Result<Option<DatabaseKey>, VaultError> {
        if !self.available {
            return Err(VaultError::Unavailable);
        }
        Ok(self.key.borrow().as_ref().map(|key| Zeroizing::new(**key)))
    }

    fn protect(&self, key: &[u8; 32]) -> Result<(), VaultError> {
        if !self.available {
            return Err(VaultError::Unavailable);
        }
        assert!(
            !self.database.exists(),
            "Key protection must precede database creation"
        );
        *self.key.borrow_mut() = Some(Zeroizing::new(*key));
        Ok(())
    }

    fn remove(&self, expected: &[u8; 32]) -> Result<(), VaultError> {
        if !self.available {
            return Err(VaultError::Unavailable);
        }
        let mut key = self.key.borrow_mut();
        if key.as_ref().is_some_and(|key| **key != *expected) {
            return Err(VaultError::InvalidKey);
        }
        *key = None;
        Ok(())
    }
}

// The first scan pins day boundaries to this zone (OU-LOG-010). A UTC default
// moved every day for users elsewhere and hid local today until UTC midnight.
#[test]
fn a_new_workspace_starts_in_the_system_time_zone() {
    for (system, expected) in [
        (Some("Asia/Kolkata"), "Asia/Kolkata"),
        (Some("Not/A_Zone"), "UTC"),
        (None, "UTC"),
    ] {
        let temporary = tempfile::tempdir().unwrap();
        let directory = temporary.path().join("workspace");
        let vault = FakeVault::new(&directory, true);
        let mut workspace = Workspace::new(directory).unwrap();
        workspace.system_zone = system.map(str::to_owned);
        workspace.setup(Ok(&vault)).unwrap();
        assert_eq!(workspace.time_zone(None).unwrap(), expected);
    }
}

#[test]
fn locked_workspace_refuses_backup_and_restore_without_creating_directories() {
    let temporary = tempfile::tempdir().unwrap();
    let directory = temporary.path().join("workspace");
    let vault = FakeVault::new(&directory, true);
    let mut workspace = Workspace::new(directory.clone()).unwrap();
    assert_eq!(
        workspace.bootstrap(Ok(&vault)).storage,
        StorageState::SetupRequired
    );
    assert!(!vault.database.exists());
    assert_eq!(
        workspace.backup_inspection_directory(),
        Err(CommandError::WorkspaceLocked)
    );
    assert!(!directory.join("backup-inspection").exists());
    assert_eq!(
        workspace
            .prepare_restore_preview(
                &temporary.path().join("missing-downloads"),
                "openusage-backup-0123456789abcdef.oubackup",
                Zeroizing::new("synthetic archive password".into()),
            )
            .err(),
        Some(CommandError::WorkspaceLocked)
    );
    assert_eq!(
        workspace
            .cancel_restore_preview("00000000-0000-4000-8000-000000000001")
            .err(),
        Some(CommandError::WorkspaceLocked)
    );
    assert!(!directory.join("restore-staging").exists());
    assert!(!directory.join("restore-checkpoints").exists());
}

#[test]
fn failed_preview_replacement_and_live_mutation_invalidate_cached_confirmation() {
    let temporary = tempfile::tempdir().unwrap();
    let directory = temporary.path().join("workspace");
    let source = temporary.path().join("Downloads/OpenUsage");
    let vault = FakeVault::new(&directory, true);
    let mut workspace = Workspace::new(directory.clone()).unwrap();
    workspace.setup(Ok(&vault)).unwrap();
    let profiles = workspace
        .create_profile("Synthetic current profile")
        .unwrap();
    let id = &profiles.profiles[0].id;
    let archive = crate::backup::create(
        &source,
        workspace.backup_snapshot().unwrap(),
        Zeroizing::new("synthetic restore password".into()),
    )
    .unwrap();
    let preview = workspace
        .prepare_restore_preview(
            &source,
            &archive.file_name,
            Zeroizing::new("synthetic restore password".into()),
        )
        .unwrap();
    assert_eq!(
        workspace.apply_restore(&preview.preview_id, false).err(),
        Some(CommandError::InvalidArguments)
    );
    assert_eq!(
        workspace
            .prepare_restore_preview(
                &source,
                "openusage-backup-0000000000000000.oubackup",
                Zeroizing::new("synthetic restore password".into()),
            )
            .err(),
        Some(CommandError::BackupNotFound)
    );
    assert!(
        !workspace
            .cancel_restore_preview(&preview.preview_id)
            .unwrap()
            .cancelled
    );
    let preview = workspace
        .prepare_restore_preview(
            &source,
            &archive.file_name,
            Zeroizing::new("synthetic restore password".into()),
        )
        .unwrap();
    workspace
        .rename_profile(id, "Synthetic changed profile")
        .unwrap();
    assert!(
        !workspace
            .cancel_restore_preview(&preview.preview_id)
            .unwrap()
            .cancelled
    );
    assert_eq!(
        workspace.list_profiles().unwrap().profiles[0].label,
        "Synthetic changed profile"
    );
    assert_eq!(
        fs::read_dir(directory.join("restore-checkpoints"))
            .unwrap()
            .count(),
        2
    );
    assert_eq!(
        fs::read_dir(directory.join("restore-staging"))
            .unwrap()
            .count(),
        0
    );
}

#[test]
#[cfg(unix)]
fn private_workspace_preserves_shared_webview_directory_permissions() {
    use std::os::unix::fs::PermissionsExt;

    let temporary = tempfile::tempdir().unwrap();
    let shared = temporary.path().join("app.openusage.desktop");
    fs::create_dir(&shared).unwrap();
    fs::set_permissions(&shared, fs::Permissions::from_mode(0o755)).unwrap();
    let directory = shared.join("workspace");
    let workspace = Workspace::new(directory.clone()).unwrap();
    assert_eq!(
        fs::metadata(&shared).unwrap().permissions().mode() & 0o777,
        0o755
    );
    assert_eq!(
        fs::metadata(&directory).unwrap().permissions().mode() & 0o777,
        0o700
    );
    drop(workspace);
}

#[test]
fn only_one_private_workspace_opens_and_existing_links_are_rejected() {
    let temporary = tempfile::tempdir().unwrap();
    let directory = temporary.path().join("workspace");
    let first = Workspace::new(directory.clone()).unwrap();
    assert!(matches!(
        Workspace::new(directory.clone()),
        Err(CommandError::WorkspaceInUse)
    ));
    drop(first);
    #[cfg(unix)]
    {
        use std::os::unix::fs::{PermissionsExt, symlink};
        assert_eq!(
            fs::metadata(&directory).unwrap().permissions().mode() & 0o777,
            0o700
        );
        let external = temporary.path().join("external");
        fs::create_dir(&external).unwrap();
        let link = temporary.path().join("linked-directory");
        symlink(&external, &link).unwrap();
        assert!(matches!(
            Workspace::new(link),
            Err(CommandError::StorageUnavailable)
        ));
        symlink(&external, directory.join(KEY_FILE)).unwrap();
        let vault = FakeVault::new(&directory, false);
        let mut workspace = Workspace::new(directory).unwrap();
        assert_eq!(
            workspace.bootstrap(Ok(&vault)).storage,
            StorageState::RecoveryRequired
        );
    }
}

#[test]
fn key_file_with_a_newer_database_schema_returns_recovery() {
    let temporary = tempfile::tempdir().unwrap();
    let directory = temporary.path().join("workspace");
    let mut workspace = Workspace::new(directory.clone()).unwrap();
    let key = [0x2a_u8; 32];
    let mut file = secure_open(&directory.join(KEY_FILE), true, true).unwrap();
    file.write_all(&key).unwrap();
    file.sync_all().unwrap();
    drop(file);
    let database = directory.join(DATABASE_FILE);
    drop(Storage::create(&database, &key).unwrap());
    let connection = rusqlite::Connection::open(&database).unwrap();
    let synthetic_raw_key = format!("x'{}'", "2a".repeat(32));
    connection
        .pragma_update(None, "key", synthetic_raw_key)
        .unwrap();
    connection.pragma_update(None, "user_version", 99).unwrap();
    drop(connection);
    let before = fs::read(&database).unwrap();
    let vault = FakeVault::new(&directory, false);
    let state = workspace.bootstrap(Ok(&vault));
    assert_eq!(state.storage, StorageState::RecoveryRequired);
    assert_eq!(state.storage_issue, Some(StorageIssue::StorageUnavailable));
    assert_eq!(fs::read(&database).unwrap(), before);
    assert_eq!(fs::read(directory.join(KEY_FILE)).unwrap(), key);
}

#[test]
fn native_profiles_use_empty_private_homes_and_survive_restart() {
    let temporary = tempfile::tempdir().unwrap();
    let directory = temporary.path().join("workspace");
    let vault = FakeVault::new(&directory, true);
    let mut workspace = Workspace::new(directory.clone()).unwrap();
    assert_eq!(
        workspace.list_profiles(),
        Err(CommandError::WorkspaceLocked)
    );
    assert_eq!(
        workspace.create_profile("Locked"),
        Err(CommandError::WorkspaceLocked)
    );
    assert!(!directory.join("profiles").exists());
    workspace.setup(Ok(&vault)).unwrap();
    let created = workspace
        .create_profile(" \u{2003} Synthetic profile\u{a0} ")
        .unwrap();
    let id = created.profiles[0].id.clone();
    assert_eq!(created.active_profiles, 1);
    assert_eq!(created.profiles[0].label, "Synthetic profile");
    assert_eq!(created.profiles[0].environment, "native");
    assert_eq!(
        created.profiles[0].connection_state,
        "authentication_required"
    );
    assert_eq!(
        uuid::Uuid::parse_str(&id).unwrap().get_version(),
        Some(uuid::Version::Random)
    );
    let home = directory.join("profiles").join(&id);
    assert!(home.is_dir());
    assert_eq!(fs::read_dir(&home).unwrap().count(), 0);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(
            fs::metadata(&home).unwrap().permissions().mode() & 0o777,
            0o700
        );
    }
    let padded_boundary = format!("{}A", " ".repeat(1023));
    assert_eq!(
        workspace
            .rename_profile(&id, &padded_boundary)
            .unwrap()
            .profiles[0]
            .label,
        "A"
    );
    let oversized = format!("{}A", " ".repeat(1024));
    assert_eq!(
        workspace.create_profile(&oversized),
        Err(CommandError::InvalidProfileLabel)
    );
    assert_eq!(
        workspace.rename_profile(&id, &oversized),
        Err(CommandError::InvalidProfileLabel)
    );
    let unicode_boundary = "é".repeat(100);
    assert_eq!(
        workspace
            .rename_profile(&id, &unicode_boundary)
            .unwrap()
            .profiles[0]
            .label,
        unicode_boundary
    );
    workspace.rename_profile(&id, "Renamed profile").unwrap();
    let second = workspace.create_profile("Second profile").unwrap();
    assert_ne!(second.profiles[0].id, second.profiles[1].id);
    let expected = workspace.set_profile_archived(&id, true).unwrap();
    assert_eq!(expected.active_profiles, 1);
    assert!(home.is_dir());
    let serialized = serde_json::to_string(&expected).unwrap();
    assert!(!serialized.contains("home"));
    assert!(!serialized.contains(directory.to_str().unwrap()));
    assert!(
        !fs::read(&vault.database)
            .unwrap()
            .starts_with(b"SQLite format 3\0")
    );
    let unkeyed = rusqlite::Connection::open(&vault.database).unwrap();
    assert!(
        unkeyed
            .query_row("SELECT count(*) FROM profiles", [], |row| row
                .get::<_, u32>(0))
            .is_err()
    );
    drop(unkeyed);
    drop(workspace);

    let mut restarted = Workspace::new(directory).unwrap();
    assert_eq!(
        restarted.list_profiles(),
        Err(CommandError::WorkspaceLocked)
    );
    assert_eq!(restarted.bootstrap(Ok(&vault)).active_profiles, Some(1));
    assert_eq!(restarted.list_profiles().unwrap(), expected);
    assert_eq!(fs::read_dir(home).unwrap().count(), 0);
}

#[test]
fn native_profile_capacity_failure_is_not_imposed_at_ten_on_create_or_restore() {
    let temporary = tempfile::tempdir().unwrap();
    let directory = temporary.path().join("workspace");
    let vault = FakeVault::new(&directory, true);
    let mut workspace = Workspace::new(directory.clone()).unwrap();
    workspace.setup(Ok(&vault)).unwrap();
    for invalid in ["", " \u{2003} ", "bad\nlabel", "bad\0label"] {
        assert_eq!(
            workspace.create_profile(invalid),
            Err(CommandError::InvalidProfileLabel)
        );
    }
    assert!(!directory.join("profiles").exists());
    for number in 1..=10 {
        workspace
            .create_profile(&format!("Synthetic profile {number}"))
            .unwrap();
    }
    let parent = directory.join("profiles");
    let original = workspace.list_profiles().unwrap();
    let id = original.profiles[0].id.clone();
    let sentinel = parent.join(&id).join("synthetic-owned-marker");
    fs::write(&sentinel, b"preserve this synthetic file").unwrap();
    let eleven = workspace.create_profile("Eleventh profile").unwrap();
    assert_eq!(eleven.active_profiles, 11);
    assert_eq!(fs::read_dir(&parent).unwrap().count(), 11);
    assert_eq!(
        workspace
            .set_profile_archived(&id, true)
            .unwrap()
            .active_profiles,
        10
    );
    assert_eq!(
        workspace
            .create_profile("New active profile")
            .unwrap()
            .active_profiles,
        11
    );
    let current = workspace.set_profile_archived(&id, false).unwrap();
    assert_eq!(current.active_profiles, 12);
    assert_eq!(current.profiles.len(), 12);
    let ids: std::collections::BTreeSet<_> =
        current.profiles.iter().map(|profile| &profile.id).collect();
    assert_eq!(ids.len(), 12);
    assert!(
        original
            .profiles
            .iter()
            .all(|profile| ids.contains(&profile.id))
    );
    drop(workspace);
    let mut workspace = Workspace::new(directory.clone()).unwrap();
    workspace.bootstrap(Ok(&vault));
    assert_eq!(workspace.list_profiles().unwrap(), current);
    assert_eq!(fs::read_dir(&parent).unwrap().count(), 12);
    for profile_id in ids {
        validate_profile_id(profile_id).unwrap();
        assert!(parent.join(profile_id).symlink_metadata().unwrap().is_dir());
    }
    assert_eq!(
        fs::read(&sentinel).unwrap(),
        b"preserve this synthetic file"
    );
    for invalid in ["../external", "ABCDEF01-0000-4000-8000-000000000000"] {
        assert_eq!(
            workspace.rename_profile(invalid, "Name"),
            Err(CommandError::InvalidProfileId)
        );
        assert_eq!(
            workspace.set_profile_archived(invalid, true),
            Err(CommandError::InvalidProfileId)
        );
    }
    assert_eq!(
        workspace.rename_profile(&id, "bad\tlabel"),
        Err(CommandError::InvalidProfileLabel)
    );
}

#[test]
fn native_profile_write_contention_preserves_records_and_cleans_new_home() {
    use std::{collections::BTreeSet, fmt::Write as _};

    let temporary = tempfile::tempdir().unwrap();
    let directory = temporary.path().join("workspace");
    let vault = FakeVault::new(&directory, true);
    let mut workspace = Workspace::new(directory.clone()).unwrap();
    workspace.setup(Ok(&vault)).unwrap();
    let original = workspace
        .create_profile("Existing synthetic profile")
        .unwrap();
    let parent = directory.join("profiles");
    let marker = parent
        .join(&original.profiles[0].id)
        .join("synthetic-marker");
    fs::write(&marker, b"preserve this existing synthetic home").unwrap();
    let homes_before: BTreeSet<_> = fs::read_dir(&parent)
        .unwrap()
        .map(|entry| entry.unwrap().file_name())
        .collect();

    let holder = rusqlite::Connection::open_with_flags(
        &vault.database,
        rusqlite::OpenFlags::SQLITE_OPEN_READ_WRITE | rusqlite::OpenFlags::SQLITE_OPEN_NOFOLLOW,
    )
    .unwrap();
    let key = vault.load().unwrap().unwrap();
    let mut raw_key = Zeroizing::new(String::with_capacity(67));
    raw_key.push_str("x'");
    for byte in key.iter() {
        write!(&mut *raw_key, "{byte:02x}").unwrap();
    }
    raw_key.push('\'');
    holder.pragma_update(None, "key", raw_key.as_str()).unwrap();
    drop(raw_key);
    drop(key);
    holder.execute_batch("BEGIN IMMEDIATE;").unwrap();

    assert_eq!(
        workspace.create_profile("Contended synthetic profile"),
        Err(CommandError::ProfileUnavailable)
    );
    assert_eq!(workspace.list_profiles().unwrap(), original);
    let homes_after: BTreeSet<_> = fs::read_dir(&parent)
        .unwrap()
        .map(|entry| entry.unwrap().file_name())
        .collect();
    assert_eq!(homes_after, homes_before);
    assert_eq!(
        fs::read(&marker).unwrap(),
        b"preserve this existing synthetic home"
    );
    assert_eq!(
        holder
            .query_row("SELECT count(*) FROM profiles", [], |row| row
                .get::<_, u32>(0))
            .unwrap(),
        1
    );

    holder.execute_batch("ROLLBACK;").unwrap();
    let recovered = workspace
        .create_profile("Retried synthetic profile")
        .unwrap();
    assert_eq!(recovered.active_profiles, 2);
    assert_eq!(recovered.profiles.len(), 2);
    assert_eq!(
        recovered
            .profiles
            .iter()
            .find(|profile| profile.id == original.profiles[0].id),
        Some(&original.profiles[0])
    );
    assert_eq!(fs::read_dir(&parent).unwrap().count(), 2);
    let new_profile = recovered
        .profiles
        .iter()
        .find(|profile| profile.id != original.profiles[0].id)
        .unwrap();
    assert_eq!(
        fs::read_dir(parent.join(&new_profile.id)).unwrap().count(),
        0
    );
    assert_eq!(
        holder
            .query_row("SELECT count(*) FROM profiles", [], |row| row
                .get::<_, u32>(0))
            .unwrap(),
        2
    );
}

#[test]
fn non_codex_profile_refuses_codex_sign_in_without_spawning() {
    // F7 / OU-ACCT-022: beginning login for Claude, Gemini, or Antigravity must never spawn codex.
    let dir = tempfile::tempdir().unwrap();
    let ws_dir = dir.path().join("workspace");
    let mut ws = Workspace::new(ws_dir).unwrap();
    let vault = crate::workspace::collection_tests::MemoryVault::default();
    ws.setup(Ok(&vault)).unwrap();
    for (provider, auth_mode) in [
        (
            openusage_storage::ProfileProvider::Claude,
            openusage_storage::ProfileAuthMode::StatusLine,
        ),
        (
            openusage_storage::ProfileProvider::Gemini,
            openusage_storage::ProfileAuthMode::LocalOnly,
        ),
        (
            openusage_storage::ProfileProvider::Antigravity,
            openusage_storage::ProfileAuthMode::Cli,
        ),
    ] {
        let view = ws.create_profile_for("Test", provider, auth_mode).unwrap();
        let id = view
            .profiles
            .iter()
            .find(|p| p.provider == provider.as_str())
            .unwrap()
            .id
            .clone();
        let approval = "22222222-2222-4222-8222-222222222222";
        assert_eq!(
            ws.begin_profile_login(&id, approval, true).unwrap_err(),
            CommandError::ProviderUnsupported
        );
        assert_eq!(
            ws.begin_profile_browser_login(&id, approval, true)
                .unwrap_err(),
            CommandError::ProviderUnsupported
        );
    }
}

#[test]
fn time_zone_follows_system_until_user_picks_one_explicitly() {
    // F4 / OU-LOG-010 (D2): relaunch under a new system zone follows it unless explicitly fixed.
    let dir = tempfile::tempdir().unwrap();
    let ws_dir = dir.path().join("workspace");
    let vault = crate::workspace::collection_tests::MemoryVault::default();
    let mut ws = Workspace::new(ws_dir.clone()).unwrap();
    ws.system_zone = Some("UTC".into());
    ws.setup(Ok(&vault)).unwrap();
    assert_eq!(ws.time_zone(None).unwrap(), "UTC");
    drop(ws);

    let mut ws = Workspace::new(ws_dir.clone()).unwrap();
    ws.system_zone = Some("Asia/Kolkata".into());
    ws.bootstrap(Ok(&vault));
    assert_eq!(ws.time_zone(None).unwrap(), "Asia/Kolkata");

    ws.time_zone(Some("America/New_York")).unwrap();
    drop(ws);

    let mut ws = Workspace::new(ws_dir).unwrap();
    ws.system_zone = Some("Asia/Kolkata".into());
    ws.bootstrap(Ok(&vault));
    assert_eq!(ws.time_zone(None).unwrap(), "America/New_York");
}

#[test]
fn apply_adapter_outcome_propagates_storage_write_failures() {
    use crate::provider::adapters::{AdapterOutcome as O, ChangeRecord};
    use openusage_storage::{ProfileAuthMode, ProfileProvider as P};
    use std::time::Duration;

    let dir = tempfile::tempdir().unwrap();
    let ws_dir = dir.path().join("workspace");
    let vault = FakeVault::new(&ws_dir, true);
    let mut ws = Workspace::new(ws_dir.clone()).unwrap();
    ws.setup(Ok(&vault)).unwrap();
    let created = ws
        .create_profile_for("DeepSeek Synthetic", P::DeepSeek, ProfileAuthMode::ApiKey)
        .unwrap();
    let id = created.profiles[0].id.clone();
    let (_, _, _, home_ref) = ws.cli_profile_context(&id).unwrap();
    let observed = "2026-12-25T00:00:00.000Z";

    // Open a second handle to inject persistent SQLite write failures via triggers.
    let raw_key = vault.key.borrow().as_ref().unwrap().clone();
    let mut encoded = Zeroizing::new(String::with_capacity(67));
    encoded.push_str("x'");
    for byte in raw_key.iter() {
        use std::fmt::Write;
        write!(&mut *encoded, "{byte:02x}").unwrap();
    }
    encoded.push('\'');
    let fault = rusqlite::Connection::open(ws_dir.join(DATABASE_FILE)).unwrap();
    fault.pragma_update(None, "key", encoded.as_str()).unwrap();
    fault.busy_timeout(Duration::from_millis(5000)).unwrap();

    let mut failures = Vec::new();
    let run_case = |label: &str,
                    ws: &mut Workspace,
                    trigger: &str,
                    drop_sql: &str,
                    outcome: O,
                    failures: &mut Vec<String>| {
        fault.execute_batch(trigger).unwrap();
        let result = ws.apply_adapter_outcome(&id, P::DeepSeek, &home_ref, observed, outcome, true);
        fault.execute_batch(drop_sql).unwrap();
        if let Ok(saved) = result {
            failures.push(format!(
                "{label} swallowed SQLite write failure and returned Ok(status={:?})",
                saved.status
            ));
        }
    };

    let fail_changes = "CREATE TRIGGER fail_adapter_changes BEFORE INSERT ON adapter_changes \
                        BEGIN SELECT RAISE(ABORT, 'forced write failure'); END;";
    let drop_changes = "DROP TRIGGER fail_adapter_changes;";

    run_case(
        "O::Reading record_adapter_change",
        &mut ws,
        fail_changes,
        drop_changes,
        O::Reading {
            quota: None,
            balance: None,
            changes: vec![ChangeRecord {
                kind: "added_field",
                fields: vec!["extra_field".into()],
            }],
            account_id: None,
        },
        &mut failures,
    );
    run_case(
        "O::Reading set_provider_account_id",
        &mut ws,
        "CREATE TRIGGER fail_account_id BEFORE INSERT ON provider_account_ids \
         BEGIN SELECT RAISE(ABORT, 'forced write failure'); END;",
        "DROP TRIGGER fail_account_id;",
        O::Reading {
            quota: None,
            balance: None,
            changes: vec![],
            account_id: Some("acct-synthetic-1".into()),
        },
        &mut failures,
    );
    run_case(
        "O::AuthRequired record_adapter_change",
        &mut ws,
        fail_changes,
        drop_changes,
        O::AuthRequired {
            changes: vec![ChangeRecord {
                kind: "changed_field",
                fields: vec!["balance".into()],
            }],
        },
        &mut failures,
    );
    if !matches!(
        ws.monitoring.entries.get(&id),
        Some(entry)
            if entry.state == monitoring::MonitoringState::Paused
                && entry.issue == Some(MonitoringIssue::SignInRequired)
    ) {
        failures.push(format!(
            "O::AuthRequired record_adapter_change failed to pause monitoring with SignInRequired (entry={:?})",
            ws.monitoring
                .entries
                .get(&id)
                .map(|entry| (entry.state, entry.issue))
        ));
    }
    // Prior O::AuthRequired case leaves connection_state='authentication_required', so reset to
    // Connected first to ensure record_profile_connection attempts the UPDATE and hits the trigger.
    ws.commit_cli_connection_state(
        &id,
        &home_ref,
        openusage_storage::ProfileConnectionState::Connected,
    )
    .expect("reset profile to connected before fail_auth_state trigger");
    run_case(
        "O::AuthRequired commit_cli_connection_state",
        &mut ws,
        "CREATE TRIGGER fail_auth_state BEFORE UPDATE ON profiles \
         WHEN NEW.connection_state = 'authentication_required' \
         BEGIN SELECT RAISE(ABORT, 'forced write failure'); END;",
        "DROP TRIGGER fail_auth_state;",
        O::AuthRequired { changes: vec![] },
        &mut failures,
    );
    let state_after_abort: String = fault
        .query_row(
            "SELECT connection_state FROM profiles WHERE id=?1",
            [&id],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(
        state_after_abort, "connected",
        "OU-REL-004: profile must remain connected after fail_auth_state aborted UPDATE"
    );
    // Seed an accepted collection_run/binding at current wall time so record_operational_failure
    // passes freshness and authorization checks and reaches INSERT INTO operational_alert_outcomes.
    let live_observed = restore::timestamp(ws.wall_time()).unwrap();
    ws.commit_cli_quota(
        &id,
        P::DeepSeek,
        &home_ref,
        crate::provider::multi::ParsedQuota {
            limits: vec![openusage_storage::QuotaLimit {
                limit_id: "deepseek".into(),
                limit_name: Some("DeepSeek".into()),
                primary: Some(openusage_storage::QuotaWindow {
                    used_percent: 10,
                    window_duration_mins: Some(300),
                    resets_at_unix: None,
                }),
                secondary: None,
                reached_type: None,
                monthly_credit_limit: None,
                spend_control_reached: None,
            }],
            provider_version: "deepseek-api".into(),
            observed_at_utc: live_observed.clone(),
            redacted_payload: b"{}".to_vec(),
            format_tag: "deepseek-test",
        },
        None,
    )
    .expect("seed accepted quota run for operational failure trigger");
    let accepted_runs: i64 = fault
        .query_row(
            "SELECT count(*) FROM collection_runs WHERE profile_id=?1 AND outcome='accepted'",
            [&id],
            |r| r.get(0),
        )
        .unwrap();
    assert!(
        accepted_runs >= 1,
        "expected an accepted collection run before operational_alert_outcomes fault test"
    );
    fault
        .execute_batch(
            "CREATE TRIGGER fail_auth_outcomes BEFORE INSERT ON operational_alert_outcomes \
             BEGIN SELECT RAISE(ABORT, 'forced write failure'); END;",
        )
        .unwrap();
    let outcome_result = ws.apply_adapter_outcome(
        &id,
        P::DeepSeek,
        &home_ref,
        &live_observed,
        O::AuthRequired { changes: vec![] },
        true,
    );
    fault
        .execute_batch("DROP TRIGGER fail_auth_outcomes;")
        .unwrap();
    if let Ok(saved) = outcome_result {
        failures.push(format!(
            "O::AuthRequired record_operational_failure swallowed SQLite write failure and returned Ok(status={:?})",
            saved.status
        ));
    }
    run_case(
        "O::MissingMethod record_adapter_change",
        &mut ws,
        fail_changes,
        drop_changes,
        O::MissingMethod {
            field: "quota".into(),
        },
        &mut failures,
    );
    run_case(
        "O::SourceChanged record_adapter_change",
        &mut ws,
        fail_changes,
        drop_changes,
        O::SourceChanged {
            fields: vec!["quota".into()],
        },
        &mut failures,
    );
    run_case(
        "O::Offline commit_cli_connection_state",
        &mut ws,
        "CREATE TRIGGER fail_offline_state BEFORE UPDATE ON profiles \
         WHEN NEW.connection_state = 'offline' \
         BEGIN SELECT RAISE(ABORT, 'forced write failure'); END;",
        "DROP TRIGGER fail_offline_state;",
        O::Offline,
        &mut failures,
    );

    assert!(
        failures.is_empty(),
        "OU-REL-004: apply_adapter_outcome swallowed persistence errors:\n- {}",
        failures.join("\n- ")
    );
}
