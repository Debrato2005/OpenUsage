//! Test-only, read-only oracle for synthetic activity and quota records.
//! Never opens Storage, migrates an input, or writes plaintext database bytes to disk.
use openusage_storage::CURRENT_SCHEMA_VERSION;
use rusqlite::{Connection, OpenFlags, types::ValueRef};
use serde_json::{Map, Value, json};
use std::{
    env, fs,
    io::{self, Cursor, Read},
    path::{Path, PathBuf},
};
use zeroize::Zeroizing;

fn private_bytes(path: &Path) -> Vec<u8> {
    use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
    let mut file = fs::OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW)
        .open(path)
        .expect("Cannot read the synthetic private file.");
    let metadata = file.metadata().expect("Cannot check the synthetic file.");
    assert!(
        metadata.is_file()
            && metadata.uid() == unsafe { libc::geteuid() }
            && metadata.mode() & 0o777 == 0o600
            && metadata.nlink() == 1,
        "Unsafe synthetic private file."
    );
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes)
        .expect("Cannot read synthetic file bytes.");
    bytes
}
fn sidecar(path: &Path, suffix: &str) -> PathBuf {
    let mut value = path.as_os_str().to_owned();
    value.push(suffix);
    PathBuf::from(value)
}
fn free_bytes(path: &Path) -> u64 {
    use std::os::unix::ffi::OsStrExt;
    let name = std::ffi::CString::new(path.as_os_str().as_bytes()).unwrap();
    let mut value = std::mem::MaybeUninit::<libc::statvfs>::uninit();
    assert_eq!(
        unsafe { libc::statvfs(name.as_ptr(), value.as_mut_ptr()) },
        0
    );
    let value = unsafe { value.assume_init() };
    value.f_bavail.checked_mul(value.f_frsize).unwrap()
}
fn optional_bytes(path: &Path) -> Option<Vec<u8>> {
    match fs::symlink_metadata(path) {
        Ok(_) => Some(private_bytes(path)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => None,
        Err(_) => panic!("Cannot check the synthetic sidecar."),
    }
}
fn constrain(connection: &Connection) {
    connection
        .execute_batch(
            "PRAGMA cipher_memory_security=ON; PRAGMA temp_store=MEMORY; PRAGMA query_only=ON;",
        )
        .expect("Cannot constrain the oracle.");
    let version: String = connection
        .query_row("PRAGMA cipher_version", [], |r| r.get(0))
        .unwrap();
    assert!(version.starts_with("4."));
    assert!((2..=CURRENT_SCHEMA_VERSION).contains(&schema_version(connection)));
    assert_eq!(
        connection
            .query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0))
            .unwrap(),
        "ok"
    );
    assert!(
        !connection
            .prepare("PRAGMA foreign_key_check")
            .unwrap()
            .exists([])
            .unwrap()
    );
}
fn schema_version(connection: &Connection) -> u32 {
    connection
        .pragma_query_value(None, "user_version", |r| r.get(0))
        .unwrap()
}
fn state(connection: &Connection, include_profile_state: bool, all_tables: bool) -> Value {
    let mut tables = Map::new();
    let mut selected = vec![
        ("profile_identity_events", "id"),
        ("collection_runs", "id"),
        ("activity_summaries", "id"),
        ("current_activity", "profile_id"),
        (
            "current_activity_days",
            "profile_id,provider_date,source_scope",
        ),
        ("activity_day_history", "id"),
    ];
    if schema_version(connection) >= 3 {
        selected.extend([
            ("profile_bindings", "profile_id"),
            ("quota_snapshots", "id"),
            ("quota_limits", "collection_run_id,limit_id"),
            ("credit_snapshots", "collection_run_id,ordinal"),
            ("current_quota_readings", "profile_id"),
            ("current_quota", "profile_id,limit_id,window_role"),
        ]);
    }
    if schema_version(connection) >= 4 {
        selected.push((
            "quota_reset_assessments",
            "collection_run_id,limit_id,window_role",
        ));
    }
    if schema_version(connection) >= 5 {
        selected.push(("alert_events", "id"));
    }
    if schema_version(connection) >= 6 {
        selected.extend([
            ("reset_alert_preferences", "id"),
            ("reset_alert_overrides", "profile_id"),
            ("reset_notification_outbox", "event_id"),
            ("reset_notification_receipts", "event_key"),
        ]);
    }
    if schema_version(connection) >= 7 {
        selected.extend([
            ("threshold_alert_events", "event_id"),
            ("threshold_alert_preferences", "id"),
            ("threshold_alert_overrides", "profile_id"),
        ]);
    }
    if schema_version(connection) >= 8 {
        selected.extend([
            ("notification_event_ids", "id"),
            ("operational_alert_outcomes", "id"),
            ("operational_alert_state", "scope_key"),
            ("operational_alert_events", "id"),
            ("operational_alert_preferences", "kind"),
            ("operational_alert_overrides", "profile_id,kind"),
        ]);
    }
    if schema_version(connection) >= 9 {
        selected.push(("subscriptions", "id"));
    }
    if schema_version(connection) >= 10 {
        selected.extend([
            ("log_sources", "id"),
            ("local_usage_days", "id"),
            ("local_usage_differences", "id"),
        ]);
    }
    if schema_version(connection) >= 11 {
        selected.push(("local_usage_sessions", "id"));
    }
    if schema_version(connection) >= 12 {
        selected.push(("local_usage_hours", "id"));
    }
    if schema_version(connection) >= 13 {
        selected.extend([
            ("local_usage_scopes", "tool"),
            ("local_usage_scans", "id"),
            ("local_usage_scan_roots", "scan_id,log_source_id"),
            ("local_usage_records", "id"),
            ("local_usage_record_models", "record_id,model"),
            (
                "local_usage_scan_differences",
                "record_id,saved_total_tokens,new_total_tokens",
            ),
        ]);
    }
    if schema_version(connection) >= 14 {
        selected.extend([
            ("reading_evidence", "collection_run_id"),
            ("reading_evidence_legacy", "collection_run_id"),
        ]);
    }
    if schema_version(connection) >= 16 {
        selected.extend([
            ("reserves", "profile_id,limit_id,role"),
            ("recovery_watches", "profile_id,limit_id,role"),
            ("work_blocks", "id"),
            ("workbench_events", "id"),
            ("workbench_preferences", "profile_id"),
        ]);
    }
    if schema_version(connection) >= 24 {
        selected.extend([
            ("adapter_settings", "adapter_id"),
            ("profile_balances", "profile_id"),
            ("profile_balance_entries", "profile_id,entry_key"),
            ("adapter_changes", "id"),
            ("provider_account_ids", "profile_id"),
        ]);
    }
    if schema_version(connection) >= 25 {
        selected.push(("roster_layout", "id"));
    }
    if schema_version(connection) >= 26 {
        selected.extend([
            ("profile_identities", "profile_id"),
            ("local_session_accounts", "log_source_id,session_key"),
        ]);
    }
    if schema_version(connection) >= 27 {
        selected.extend([
            ("usage_observations", "id"),
            ("usage_prices", "model,effective_date,component"),
            ("usage_account_amounts", "kind"),
        ]);
    }
    if schema_version(connection) >= 30 {
        selected.extend([
            ("sharing_receipts", "service"),
            ("private_sync_parts", "part_index"),
        ]);
    }
    if include_profile_state {
        selected.extend([("profiles", "id"), ("settings", "id"), ("accounts", "id")]);
    }
    // Both identifiers and ordering expressions are fixed trusted test source, never request data.
    let mut queries: Vec<(String, String)> = selected
        .into_iter()
        .map(|(table, order)| {
            (
                table.into(),
                format!("SELECT * FROM {table} ORDER BY {order}"),
            )
        })
        .collect();
    if all_tables {
        // The names come from the schema of the build under test, so a table that it adds cannot stay out.
        queries = connection
            .prepare("SELECT name,printf('SELECT * FROM \"%w\"',name) FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
    }
    for (table, sql) in queries {
        let mut statement = connection
            .prepare(&sql)
            .expect("Missing persistent record table.");
        let names = statement
            .column_names()
            .into_iter()
            .map(str::to_string)
            .collect::<Vec<_>>();
        let mut query = statement.query([]).unwrap();
        let mut records = Vec::new();
        while let Some(row) = query.next().unwrap() {
            let mut record = Map::new();
            for (index, name) in names.iter().enumerate() {
                let value = match row.get_ref(index).unwrap() {
                    ValueRef::Null => Value::Null,
                    ValueRef::Integer(value) => json!(value),
                    ValueRef::Text(value) => Value::String(
                        std::str::from_utf8(value)
                            .expect("Invalid activity text.")
                            .into(),
                    ),
                    ValueRef::Real(value) if all_tables => json!(value),
                    ValueRef::Blob(value)
                        if all_tables || (table == "private_sync_parts" && name == "packet") =>
                    {
                        Value::String(value.iter().map(|byte| format!("{byte:02x}")).collect())
                    }
                    _ => panic!("Unexpected activity field encoding."),
                };
                record.insert(name.clone(), value);
            }
            records.push(Value::Object(record));
        }
        tables.insert(table, Value::Array(records));
    }
    let profiles=connection.prepare("SELECT id,approved_home_reference,archived FROM profiles ORDER BY id").unwrap().query_map([],|r|Ok(json!({"id":r.get::<_,String>(0)?,"homeReference":r.get::<_,String>(1)?,"archived":r.get::<_,bool>(2)?}))).unwrap().collect::<Result<Vec<_>,_>>().unwrap();
    let monitoring: String = connection
        .query_row("SELECT monitoring FROM settings WHERE id=1", [], |r| {
            r.get(0)
        })
        .unwrap();
    assert_eq!(monitoring, "stopped");
    let serialized = serde_json::to_string(&tables).unwrap();
    for forbidden in [
        "synthetic-private-activity-id",
        "workTokens",
        "modelCounts",
        "synthetic-private-model",
        "threadUsage",
    ] {
        assert!(
            !serialized.contains(forbidden),
            "Private provider-only field reached persistent records."
        );
    }
    let accounts: i64 = connection
        .query_row("SELECT count(*) FROM accounts", [], |r| r.get(0))
        .unwrap();
    json!({"tables":tables,"profiles":profiles,"monitoring":monitoring,"accounts":accounts})
}
fn main() {
    let args = env::args_os().collect::<Vec<_>>();
    assert!(
        args.len() == 4 || args.len() == 5,
        "Supply database|checkpoint|backup, synthetic input, protected-key path, and optional --profile-state or --all-tables."
    );
    let all_tables = args.get(4).is_some_and(|flag| flag == "--all-tables");
    let include_profile_state = args.len() == 5 && !all_tables;
    if include_profile_state {
        assert_eq!(args[4], "--profile-state", "Unknown synthetic oracle flag.");
    }
    let mode = args[1].to_str().unwrap();
    assert!(["database", "checkpoint", "backup"].contains(&mode));
    let input_path = Path::new(&args[2]);
    let envelope_path = Path::new(&args[3]);
    let original = private_bytes(input_path);
    let envelope = private_bytes(envelope_path);
    let wal_before = optional_bytes(&sidecar(input_path, "-wal"));
    let shm_before = optional_bytes(&sidecar(input_path, "-shm"));
    let mut input = Zeroizing::new(Vec::new());
    io::stdin()
        .take(1024 * 1024)
        .read_to_end(&mut input)
        .unwrap();
    let mut request: Value =
        serde_json::from_slice(&input).expect("Invalid synthetic oracle request.");
    assert!(
        request.get("passphrase").is_none(),
        "A key file workspace takes no passphrase."
    );
    let key =
        Zeroizing::new(<[u8; 32]>::try_from(&envelope[..]).expect("Invalid synthetic key file."));
    let mut payload = Zeroizing::new(Vec::new());
    let connection = if mode == "backup" {
        let password = match request
            .get_mut("backupPassword")
            .expect("Missing synthetic archive password.")
            .take()
        {
            Value::String(value) => Zeroizing::new(value),
            _ => panic!("Invalid synthetic archive password."),
        };
        let stage = input_path.parent().unwrap();
        let mut verified = openusage_import::prepare_restore(
            &mut Cursor::new(&original),
            password.as_bytes(),
            stage,
            free_bytes(stage),
        )
        .expect("Synthetic archive did not authenticate.");
        assert!((2..=CURRENT_SCHEMA_VERSION).contains(&verified.manifest().schema_version));
        assert_eq!(verified.manifest().entries.len(), 1);
        assert_eq!(verified.manifest().entries[0].name, "records.sqlite");
        verified.copy_payload(&mut *payload).unwrap();
        drop(verified);
        let mut connection = Connection::open_in_memory().unwrap();
        connection
            .execute_batch("PRAGMA cipher_memory_security=ON; PRAGMA temp_store=MEMORY;")
            .unwrap();
        connection
            .deserialize_read_exact("main", Cursor::new(payload.as_slice()), payload.len(), true)
            .expect("Cannot read authenticated records in memory.");
        connection
    } else {
        assert!(!original.starts_with(b"SQLite format 3\0"));
        // No immutable mode: the derived live copy must incorporate any existing WAL records.
        let connection = Connection::open_with_flags(
            input_path,
            OpenFlags::SQLITE_OPEN_READ_ONLY
                | OpenFlags::SQLITE_OPEN_NO_MUTEX
                | OpenFlags::SQLITE_OPEN_NOFOLLOW,
        )
        .unwrap();
        let mut encoded = Zeroizing::new(String::from("x'"));
        for byte in key.iter() {
            use std::fmt::Write;
            write!(&mut *encoded, "{byte:02x}").unwrap();
        }
        encoded.push('\'');
        connection
            .pragma_update(None, "key", encoded.as_str())
            .unwrap();
        drop(encoded);
        connection
    };
    constrain(&connection);
    if mode != "backup" {
        assert!(
            !connection
                .prepare("PRAGMA cipher_integrity_check")
                .unwrap()
                .exists([])
                .unwrap()
        );
    }
    if mode == "database" {
        assert_eq!(
            connection
                .pragma_query_value(None, "journal_mode", |r| r.get::<_, String>(0))
                .unwrap(),
            "wal"
        );
    }
    let schema_version = schema_version(&connection);
    if let Some(expected) = request.get("expectedSchemaVersion") {
        assert_eq!(
            expected.as_u64(),
            Some(u64::from(schema_version)),
            "Unexpected explicit schema version."
        );
    }
    if include_profile_state {
        assert!(
            (4..=CURRENT_SCHEMA_VERSION).contains(&schema_version),
            "Profile-state verification requires schema 4 through {CURRENT_SCHEMA_VERSION}."
        );
    }
    let actual = state(&connection, include_profile_state, all_tables);
    if let Some(expected) = request.get("expectedTables") {
        assert_eq!(
            &actual["tables"], expected,
            "Persistent record fields changed."
        );
    }
    drop(connection);
    drop(payload);
    drop(key);
    assert!(
        private_bytes(input_path) == original,
        "The oracle changed encrypted input bytes."
    );
    assert!(
        private_bytes(envelope_path) == envelope,
        "The oracle changed protected-key bytes."
    );
    let wal_after = optional_bytes(&sidecar(input_path, "-wal"));
    let empty_wal_created = wal_before.is_none() && wal_after.as_ref().is_some_and(Vec::is_empty);
    assert!(
        wal_after == wal_before || (mode == "database" && empty_wal_created),
        "The oracle changed WAL records."
    );
    if mode == "checkpoint" {
        for suffix in ["-wal", "-shm", "-journal"] {
            assert!(
                fs::symlink_metadata(sidecar(input_path, suffix)).is_err(),
                "A standalone checkpoint gained a sidecar."
            );
        }
    }
    println!(
        "{}",
        json!({"verified":true,"readOnly":true,"mode":mode,"schemaVersion":schema_version,"encryptedPagesAuthenticated":mode!="backup","archiveAuthenticated":mode=="backup","originalProtectedKeyUsed":mode!="backup","plaintextDiskStaging":false,"inputUnchanged":true,"keyEnvelopeUnchanged":true,"walRecordsUnchanged":true,"emptyWalSidecarCreated":empty_wal_created,"sharedMemoryMetadataChanged":optional_bytes(&sidecar(input_path,"-shm"))!=shm_before,"state":actual})
    );
}
