//! Slice 8a acceptance tests for Compare layout (`roster_layout`) across encrypted backup restore,
//! pre-restore checkpoint undo, legacy migration and empty-layout clearing (OU-FLEET-001, OU-BACKUP-001,
//! OU-BACKUP-008). Uses synthetic data in private temporary directories only.
use openusage_storage::{
    RestoreHomeMapping, Storage, validate_checkpoint_restore_input, validate_restore_input,
};
use rusqlite::Connection;
use std::fs;
use tempfile::TempDir;

const KEY: [u8; 32] = [0x5c; 32];

fn id(n: u32) -> String {
    format!("{n:08x}-0000-4000-8000-000000000000")
}

fn private_dir() -> TempDir {
    let dir = tempfile::tempdir().unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(dir.path(), fs::Permissions::from_mode(0o700)).unwrap();
    }
    dir
}

fn fresh_homes(profile_ids: &[String], base: u32) -> Vec<RestoreHomeMapping> {
    profile_ids
        .iter()
        .enumerate()
        .map(|(index, profile_id)| RestoreHomeMapping {
            profile_id: profile_id.clone(),
            managed_home_reference: id(base + index as u32),
        })
        .collect()
}

fn layout_json(hidden: &[u32], order: &[u32], direction: &str) -> String {
    serde_json::json!({
        "hidden": hidden.iter().map(|n| id(*n)).collect::<Vec<_>>(),
        "order": order.iter().map(|n| id(*n)).collect::<Vec<_>>(),
        "direction": direction,
    })
    .to_string()
}

#[test]
fn backup_restore_and_checkpoint_preserve_and_clear_roster_layout() {
    let layout_a = layout_json(&[3], &[2, 1, 3], "used");
    let layout_b = layout_json(&[1], &[3, 2, 1], "left");

    // Source A has three profiles and a saved Compare layout (hidden, custom order, used direction).
    let src_a_dir = private_dir();
    let mut src_a = Storage::create(&src_a_dir.path().join("src-a.db"), &KEY).unwrap();
    for (n, label) in [(1, "Alpha"), (2, "Beta"), (3, "Gamma")] {
        src_a.create_profile(&id(n), label, &id(n)).unwrap();
    }
    src_a.save_roster_layout(Some(&layout_a)).unwrap();
    assert_eq!(
        src_a.load_roster_layout().unwrap().as_deref(),
        Some(layout_a.as_str())
    );
    let backup_with_layout = src_a.backup_snapshot().unwrap();
    let meta_a =
        validate_restore_input(&backup_with_layout.bytes, backup_with_layout.schema_version)
            .unwrap();

    // Source Empty has the same three profiles but no saved Compare layout (default layout).
    let src_empty_dir = private_dir();
    let mut src_empty = Storage::create(&src_empty_dir.path().join("src-empty.db"), &KEY).unwrap();
    for (n, label) in [(1, "Alpha"), (2, "Beta"), (3, "Gamma")] {
        src_empty.create_profile(&id(n), label, &id(n)).unwrap();
    }
    assert_eq!(src_empty.load_roster_layout().unwrap(), None);
    let backup_without_layout = src_empty.backup_snapshot().unwrap();
    let meta_empty = validate_restore_input(
        &backup_without_layout.bytes,
        backup_without_layout.schema_version,
    )
    .unwrap();

    // 1. New computer (empty workspace, no prior layout) restores Backup A -> exact layout A appears.
    let target_dir = private_dir();
    let target_path = target_dir.path().join("target.db");
    let mut target = Storage::create(&target_path, &KEY).unwrap();
    assert_eq!(target.load_roster_layout().unwrap(), None);
    let rev = target.restore_state().unwrap().revision;
    target
        .replace_records_from_backup(
            &backup_with_layout.bytes,
            backup_with_layout.schema_version,
            &rev,
            &fresh_homes(&meta_a.profile_ids, 100),
        )
        .unwrap();
    assert_eq!(
        target.load_roster_layout().unwrap().as_deref(),
        Some(layout_a.as_str()),
        "restoring into a new workspace must preserve saved Compare layout"
    );

    // Reopening from disk keeps the restored layout.
    drop(target);
    let mut target = Storage::open(&target_path, &KEY).unwrap();
    assert_eq!(
        target.load_roster_layout().unwrap().as_deref(),
        Some(layout_a.as_str())
    );

    // 2. Live workspace changes to layout B, snapshots checkpoint B, then restores Backup A ->
    //    layout A replaces layout B; checkpoint restore brings layout B back.
    target.save_roster_layout(Some(&layout_b)).unwrap();
    let checkpoint_b = target.backup_snapshot().unwrap();
    let checkpoint_b_meta =
        validate_checkpoint_restore_input(&checkpoint_b.bytes, checkpoint_b.schema_version)
            .unwrap();

    let rev = target.restore_state().unwrap().revision;
    target
        .replace_records_from_backup(
            &backup_with_layout.bytes,
            backup_with_layout.schema_version,
            &rev,
            &fresh_homes(&meta_a.profile_ids, 200),
        )
        .unwrap();
    assert_eq!(
        target.load_roster_layout().unwrap().as_deref(),
        Some(layout_a.as_str()),
        "restoring a backup with layout A must replace existing layout B"
    );

    let rev = target.restore_state().unwrap().revision;
    target
        .replace_records_from_checkpoint(
            &checkpoint_b.bytes,
            checkpoint_b.schema_version,
            &rev,
            &checkpoint_b_meta.homes,
        )
        .unwrap();
    assert_eq!(
        target.load_roster_layout().unwrap().as_deref(),
        Some(layout_b.as_str()),
        "checkpoint undo must restore pre-restore layout B"
    );

    // 3. Restoring a backup with no saved layout clears stale layout B -> None.
    let rev = target.restore_state().unwrap().revision;
    target
        .replace_records_from_backup(
            &backup_without_layout.bytes,
            backup_without_layout.schema_version,
            &rev,
            &fresh_homes(&meta_empty.profile_ids, 300),
        )
        .unwrap();
    assert_eq!(
        target.load_roster_layout().unwrap(),
        None,
        "restoring a backup with no saved layout must clear stale layout"
    );

    // 4. Checkpoint undo to an empty-layout checkpoint also clears a later saved layout.
    let checkpoint_empty = target.backup_snapshot().unwrap();
    let checkpoint_empty_meta =
        validate_checkpoint_restore_input(&checkpoint_empty.bytes, checkpoint_empty.schema_version)
            .unwrap();
    target.save_roster_layout(Some(&layout_b)).unwrap();
    assert_eq!(
        target.load_roster_layout().unwrap().as_deref(),
        Some(layout_b.as_str())
    );
    let rev = target.restore_state().unwrap().revision;
    target
        .replace_records_from_checkpoint(
            &checkpoint_empty.bytes,
            checkpoint_empty.schema_version,
            &rev,
            &checkpoint_empty_meta.homes,
        )
        .unwrap();
    assert_eq!(
        target.load_roster_layout().unwrap(),
        None,
        "checkpoint restore with no saved layout must clear stale layout"
    );
}

#[test]
fn legacy_v1_backup_clears_stale_layout_and_v25_backup_preserves_layout_across_migration() {
    let layout_saved = layout_json(&[2], &[2, 1], "used");
    let layout_stale = layout_json(&[1], &[1, 2], "left");

    // Schema v1 snapshot predates roster_layout (v25).
    let legacy_v1 = Connection::open_in_memory().unwrap();
    legacy_v1
        .execute_batch(include_str!("../src/schema.sql"))
        .unwrap();
    legacy_v1.pragma_update(None, "user_version", 1).unwrap();
    legacy_v1
        .execute(
            "INSERT INTO profiles(id,name,environment,approved_home_reference,connection_state,created_at,updated_at) \
             VALUES (?1,'Legacy Alpha','native',?1,'connected','2024-02-29T00:00:00Z','2024-02-29T00:00:00Z')",
            [id(1)],
        )
        .unwrap();
    let v1_bytes = legacy_v1.serialize("main").unwrap().to_vec();

    // Schema v25 snapshot introduces roster_layout and must survive trusted_memory_copy migration.
    let legacy_v25 = Connection::open_in_memory().unwrap();
    let v25_migrations: &[&str] = &[
        include_str!("../src/schema.sql"),
        include_str!("../src/schema_v2.sql"),
        include_str!("../src/schema_v3.sql"),
        include_str!("../src/schema_v4.sql"),
        include_str!("../src/schema_v5.sql"),
        include_str!("../src/schema_v6.sql"),
        include_str!("../src/schema_v7.sql"),
        include_str!("../src/schema_v8.sql"),
        include_str!("../src/schema_v9.sql"),
        include_str!("../src/schema_v10.sql"),
        include_str!("../src/schema_v11.sql"),
        include_str!("../src/schema_v12.sql"),
        include_str!("../src/schema_v13.sql"),
        include_str!("../src/schema_v14.sql"),
        include_str!("../src/schema_v15.sql"),
        include_str!("../src/schema_v16.sql"),
        include_str!("../src/schema_v17.sql"),
        include_str!("../src/schema_v18.sql"),
        include_str!("../src/schema_v19.sql"),
        include_str!("../src/schema_v20.sql"),
        include_str!("../src/schema_v21.sql"),
        include_str!("../src/schema_v22.sql"),
        include_str!("../src/schema_v23.sql"),
        include_str!("../src/schema_v24.sql"),
        include_str!("../src/schema_v25.sql"),
    ];
    for sql in v25_migrations {
        legacy_v25.execute_batch(sql).unwrap();
    }
    legacy_v25.pragma_update(None, "user_version", 25).unwrap();
    for (n, label) in [(1, "V25 Alpha"), (2, "V25 Beta")] {
        legacy_v25
            .execute(
                "INSERT INTO profiles(id,name,environment,approved_home_reference,connection_state,created_at,updated_at) \
                 VALUES (?1,?2,'native',?1,'connected','2026-12-01T00:00:00Z','2026-12-01T00:00:00Z')",
                rusqlite::params![id(n), label],
            )
            .unwrap();
    }
    legacy_v25
        .execute(
            "INSERT INTO roster_layout(id, layout_json, updated_at) VALUES (1, ?1, '2026-12-01T00:00:00.000Z')",
            [&layout_saved],
        )
        .unwrap();
    let v25_bytes = legacy_v25.serialize("main").unwrap().to_vec();

    let dir = private_dir();
    let mut live = Storage::create(&dir.path().join("live.db"), &KEY).unwrap();
    live.create_profile(&id(10), "Live Alpha", &id(10)).unwrap();
    live.save_roster_layout(Some(&layout_stale)).unwrap();

    // Restoring pre-v25 backup clears stale roster_layout.
    let rev = live.restore_state().unwrap().revision;
    live.replace_records_from_backup(
        &v1_bytes,
        1,
        &rev,
        &[RestoreHomeMapping {
            profile_id: id(1),
            managed_home_reference: id(50),
        }],
    )
    .unwrap();
    assert_eq!(
        live.load_roster_layout().unwrap(),
        None,
        "pre-v25 legacy restore must clear stale roster_layout"
    );

    // Restoring v25 backup preserves roster_layout through trusted_memory_copy + migration.
    live.save_roster_layout(Some(&layout_stale)).unwrap();
    let rev = live.restore_state().unwrap().revision;
    live.replace_records_from_backup(
        &v25_bytes,
        25,
        &rev,
        &[
            RestoreHomeMapping {
                profile_id: id(1),
                managed_home_reference: id(60),
            },
            RestoreHomeMapping {
                profile_id: id(2),
                managed_home_reference: id(61),
            },
        ],
    )
    .unwrap();
    assert_eq!(
        live.load_roster_layout().unwrap().as_deref(),
        Some(layout_saved.as_str()),
        "v25 backup restore must preserve roster_layout across migration"
    );
}
