use super::*;
use crate::private_sync::{PrivateSnapshot, SnapshotInput};

const ORIGIN: &str = "https://private.example.invalid/";
const TOKEN: &str = "ou1.101.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const CAPTURED: &str = "2026-11-27T12:00:00.000Z";
const KEY: [u8; 32] = [84; 32];

fn id() -> Uuid {
    Uuid::parse_str("12345678-1234-4abc-9def-000000000001").unwrap()
}

fn packet(state: &StoredPrivateSync) -> SealedSnapshot {
    let snapshot = PrivateSnapshot::project(
        state.key().device_id(),
        state.next_revision().unwrap(),
        SnapshotInput {
            captured_at_utc: CAPTURED,
            time_zone: "UTC",
            profiles: &[],
            local_usage: None,
            leagues: None,
        },
    )
    .unwrap();
    state.key().seal_for_upload(&snapshot).unwrap()
}

#[test]
fn migration_starts_off_and_reopening_preserves_the_exact_queued_packet() {
    let directory = crate::tests::private_directory();
    let path = directory.path().join("workspace.db");
    let old = Storage::create(&path, &KEY).unwrap();
    crate::workbench::drop_tables_for_legacy_fixture(&old.connection, "main");
    old.connection
        .execute_batch("DROP TABLE private_sync_state; PRAGMA user_version=14;")
        .unwrap();
    drop(old);
    let mut storage = Storage::open(&path, &KEY).unwrap();
    assert_eq!(
        storage.metadata().unwrap().schema_version,
        crate::CURRENT_SCHEMA_VERSION
    );
    assert!(storage.private_sync_enrollment().unwrap().is_none());
    assert!(storage.pending_private_sync().unwrap().is_none());

    storage.enroll_private_sync(ORIGIN, id(), TOKEN, 1).unwrap();
    assert_eq!(
        storage.enroll_private_sync(ORIGIN, id(), TOKEN, 1),
        Err(LocalSyncError::Stale)
    );
    let state = storage.private_sync_enrollment().unwrap().unwrap();
    let sealed = packet(&state);
    assert_eq!(state.origin(), ORIGIN);
    assert_eq!(state.token(), TOKEN);
    storage.queue_private_sync(&sealed).unwrap();
    storage.defer_private_sync(id(), 1, 230_000).unwrap();
    storage.defer_private_sync(id(), 1, 220_000).unwrap();
    let next = packet(&storage.private_sync_enrollment().unwrap().unwrap());
    assert_eq!(
        storage.queue_private_sync(&next),
        Err(LocalSyncError::Pending)
    );
    assert_eq!(
        storage.accept_private_sync(id(), 2, 240_000),
        Err(LocalSyncError::Stale)
    );
    assert!(
        storage
            .private_sync_enrollment()
            .unwrap()
            .unwrap()
            .last_sync_at_ms
            .is_none()
    );
    drop(storage);
    let mut reopened = Storage::open(&path, &KEY).unwrap();
    let pending = reopened.pending_private_sync().unwrap().unwrap();
    assert_eq!(pending.packet.as_bytes(), sealed.as_bytes());
    assert_eq!(pending.retry_at_ms, Some(230_000));
    reopened.accept_private_sync(id(), 1, 250_000).unwrap();
    assert!(reopened.pending_private_sync().unwrap().is_none());
    let state = reopened.private_sync_enrollment().unwrap().unwrap();
    assert_eq!(state.next_revision().unwrap(), 2);
    assert_eq!(state.last_sync_at_ms, Some(250_000));
}

#[test]
fn a_pending_packet_must_match_the_saved_key_and_revision() {
    let directory = crate::tests::private_directory();
    let path = directory.path().join("workspace.db");
    let mut storage = Storage::create(&path, &KEY).unwrap();
    storage.enroll_private_sync(ORIGIN, id(), TOKEN, 1).unwrap();
    let state = storage.private_sync_enrollment().unwrap().unwrap();
    let pending = packet(&state);
    let mut corrupt = packet(&state);
    corrupt.bytes[45] ^= 1;
    assert_eq!(
        storage.queue_private_sync(&corrupt),
        Err(LocalSyncError::Invalid)
    );
    storage.queue_private_sync(&pending).unwrap();
    storage
        .connection
        .execute(
            "UPDATE private_sync_state SET packet=?1",
            [corrupt.as_bytes()],
        )
        .unwrap();
    assert_eq!(
        storage.pending_private_sync().err(),
        Some(LocalSyncError::Invalid)
    );
    storage.rotate_private_sync_key(id(), 1, 3).unwrap();
    assert!(storage.pending_private_sync().unwrap().is_none());
    assert_eq!(
        storage.accept_private_sync(id(), 1, 300_000),
        Err(LocalSyncError::Stale)
    );
    let rotated = storage.private_sync_enrollment().unwrap().unwrap();
    assert_eq!(rotated.key().browser_link_key().0, 3);
    assert_ne!(
        rotated.key().browser_link_key().1,
        state.key().browser_link_key().1
    );
    assert_eq!(rotated.next_revision().unwrap(), 2);
    assert_eq!(
        storage.queue_private_sync(&pending),
        Err(LocalSyncError::Stale)
    );
    storage.queue_private_sync(&packet(&rotated)).unwrap();
    storage.set_private_sync_enabled(id(), false).unwrap();
    assert!(storage.pending_private_sync().unwrap().is_none());
    assert_eq!(
        storage.accept_private_sync(id(), 2, 300_000),
        Err(LocalSyncError::Stale)
    );
    storage.set_private_sync_enabled(id(), true).unwrap();
    assert_eq!(
        storage
            .private_sync_enrollment()
            .unwrap()
            .unwrap()
            .next_revision()
            .unwrap(),
        3
    );
    storage.forget_private_sync(id()).unwrap();
    assert!(storage.private_sync_enrollment().unwrap().is_none());
}

#[test]
fn archive_checkpoint_and_export_exclude_private_sync_and_restore_pauses_it() {
    let directory = crate::tests::private_directory();
    let path = directory.path().join("workspace.db");
    let mut storage = Storage::create(&path, &KEY).unwrap();
    storage.enroll_private_sync(ORIGIN, id(), TOKEN, 1).unwrap();
    let state = storage.private_sync_enrollment().unwrap().unwrap();
    let sealed = packet(&state);
    storage.queue_private_sync(&sealed).unwrap();

    let archive = storage.backup_snapshot().unwrap();
    crate::validate_backup_snapshot(&archive.bytes, archive.schema_version).unwrap();
    let omitted = [
        TOKEN.as_bytes(),
        ORIGIN.as_bytes(),
        state.key().browser_link_key().1.as_slice(),
        &sealed.as_bytes()[70..102],
    ];
    for secret in omitted {
        assert!(
            !archive
                .bytes
                .windows(secret.len())
                .any(|candidate| candidate == secret)
        );
    }
    let mut exported = Vec::new();
    let summary = storage
        .write_application_export(&mut exported, CAPTURED)
        .unwrap();
    assert_eq!(summary.table_count, 49);
    let exported = String::from_utf8(exported).unwrap();
    assert!(!exported.contains(TOKEN));
    assert!(!exported.contains(ORIGIN));
    assert!(!exported.contains("private_sync_state"));

    #[cfg(unix)]
    {
        let checkpoint = directory.path().join("checkpoint.db");
        storage.create_encrypted_checkpoint(&checkpoint).unwrap();
        assert_eq!(
            storage
                .verify_encrypted_checkpoint(&checkpoint)
                .unwrap()
                .schema_version,
            archive.schema_version
        );
        let copy = storage.read_encrypted_checkpoint(&checkpoint).unwrap();
        crate::validate_backup_snapshot(&copy.bytes, copy.schema_version).unwrap();
        for secret in omitted {
            assert!(
                !copy
                    .bytes
                    .windows(secret.len())
                    .any(|candidate| candidate == secret)
            );
        }
    }

    let revision = storage.restore_state().unwrap().revision;
    storage
        .replace_records_from_backup(&archive.bytes, archive.schema_version, &revision, &[])
        .unwrap();
    let state = storage.private_sync_enrollment().unwrap().unwrap();
    assert!(!state.enabled);
    assert_eq!(state.token(), TOKEN);
    assert!(storage.pending_private_sync().unwrap().is_none());
    assert_eq!(
        storage.accept_private_sync(id(), 1, 300_000),
        Err(LocalSyncError::Stale)
    );
}

#[test]
fn imports_refuse_a_current_schema_archive_that_contains_an_enrollment() {
    let connection = Connection::open_in_memory().unwrap();
    for migration in crate::MIGRATIONS {
        connection.execute_batch(migration).unwrap();
    }
    connection
        .pragma_update(None, "user_version", crate::CURRENT_SCHEMA_VERSION)
        .unwrap();
    connection.execute(
        "INSERT INTO private_sync_state(singleton,origin,desktop_id,desktop_token,key_epoch,snapshot_key,enabled) \
         VALUES(1,?1,?2,?3,'1',zeroblob(32),1)",
        params![ORIGIN, id().to_string(), TOKEN],
    ).unwrap();
    let bytes = connection.serialize("main").unwrap();
    assert_eq!(
        crate::validate_backup_snapshot(&bytes, crate::CURRENT_SCHEMA_VERSION),
        Err(crate::BackupValidationError::InvalidDatabase)
    );
}
