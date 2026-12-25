#![cfg(unix)]
//! AT-126 non-UI release qualification tests (OU-REL-009, backup password mismatch).
//! Uses synthetic data inside private temporary directories only; never touches user homes.

use openusage_import::{BackupError, Entry, Manifest, encrypt, prepare_restore};
use openusage_storage::{
    CURRENT_SCHEMA_VERSION, LocalUsageRow, LocalUsageScan, LogConsent, Storage, StorageError, Theme,
};
use rusqlite::{Connection, OpenFlags};
use serde_json::Value;
use std::{
    collections::BTreeMap,
    fs,
    io::Cursor,
    os::unix::fs::{DirBuilderExt, OpenOptionsExt, PermissionsExt},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    time::{SystemTime, UNIX_EPOCH},
};
use zeroize::Zeroizing;

const KEY: [u8; 32] = [0x59; 32];
const PASSWORD: &[u8] = b"OpenUsage synthetic backup restore password 2026";
const NOW: &str = "2026-12-19T12:00:00.000Z";

struct Temporary(PathBuf);
impl Temporary {
    fn new(prefix: &str) -> Self {
        let path = std::env::temp_dir().join(format!(
            "{prefix}-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::DirBuilder::new().mode(0o700).create(&path).unwrap();
        Self(path)
    }
}
impl Drop for Temporary {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn tree_snapshot(root: &Path) -> BTreeMap<PathBuf, (u32, Option<Vec<u8>>)> {
    fn visit(root: &Path, path: &Path, out: &mut BTreeMap<PathBuf, (u32, Option<Vec<u8>>)>) {
        for entry in fs::read_dir(path).unwrap() {
            let entry_path = entry.unwrap().path();
            let meta = fs::symlink_metadata(&entry_path).unwrap();
            assert!(
                !meta.file_type().is_symlink(),
                "unexpected symlink: {entry_path:?}"
            );
            out.insert(
                entry_path.strip_prefix(root).unwrap().to_path_buf(),
                (
                    meta.permissions().mode(),
                    meta.is_file().then(|| fs::read(&entry_path).unwrap()),
                ),
            );
            if meta.is_dir() {
                visit(root, &entry_path, out);
            }
        }
    }
    let mut out = BTreeMap::new();
    visit(root, root, &mut out);
    out
}

fn write_encrypted_archive(path: &Path, schema_version: u32, payload: &[u8], password: &[u8]) {
    let manifest = Manifest {
        schema_version,
        entries: vec![Entry {
            name: "records.sqlite".into(),
            size: payload.len() as u64,
        }],
    };
    let mut file = fs::OpenOptions::new()
        .create_new(true)
        .write(true)
        .mode(0o600)
        .open(path)
        .unwrap();
    encrypt(
        &manifest,
        &mut Cursor::new(payload),
        &mut file,
        password,
        u64::MAX,
    )
    .unwrap();
    file.sync_all().unwrap();
}

fn seed_live_storage(path: &Path) {
    let mut storage = Storage::create(path, &KEY).unwrap();
    storage.set_theme(Theme::Dark).unwrap();
    let source = storage
        .set_log_source(
            "claude",
            "/synthetic/claude-projects",
            LogConsent::Granted,
            NOW,
        )
        .unwrap();
    storage
        .save_local_usage_scan(&LocalUsageScan {
            log_source_ids: &[source.id],
            scanner_version: "20.0.48",
            time_zone: "UTC",
            since: None,
            scanned_at_utc: NOW,
            rows: &[LocalUsageRow {
                local_date: "2026-12-18".into(),
                tool: "claude".into(),
                model: "claude-sonnet-4-5-20250929".into(),
                input_tokens: 300,
                output_tokens: 120,
                cache_write_tokens: 50,
                cache_read_tokens: 800,
                total_tokens: 1270,
                estimated_value_usd_micros: Some(3165),
            }],
        })
        .unwrap();
    drop(storage);
}

fn set_sqlcipher_user_version(path: &Path, version: u32) {
    let connection = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_WRITE).unwrap();
    let mut encoded = Zeroizing::new(String::with_capacity(67));
    encoded.push_str("x'");
    for byte in KEY {
        use std::fmt::Write;
        write!(&mut *encoded, "{byte:02x}").unwrap();
    }
    encoded.push('\'');
    connection
        .pragma_update(None, "key", encoded.as_str())
        .unwrap();
    connection
        .pragma_update(None, "user_version", version)
        .unwrap();
}

fn cli_binary() -> Option<PathBuf> {
    if let Some(explicit) = std::env::var_os("OPENUSAGE_CLI_BIN") {
        let path = PathBuf::from(explicit);
        assert!(path.is_file(), "OPENUSAGE_CLI_BIN does not exist: {path:?}");
        return Some(path);
    }
    None
}

#[test]
fn backup_restore_wrong_password_fails_closed_and_preserves_live_state() {
    let root = Temporary::new("openusage-at126-wrong-pw");
    let staging = root.0.join("staging");
    fs::DirBuilder::new().mode(0o700).create(&staging).unwrap();
    let live_db = root.0.join("openusage.db");
    seed_live_storage(&live_db);

    let mut storage = Storage::open(&live_db, &KEY).unwrap();
    let backup_snapshot = storage.backup_snapshot().unwrap();
    drop(storage);

    let archive = root.0.join("synthetic-backup.oubackup");
    write_encrypted_archive(
        &archive,
        backup_snapshot.schema_version,
        &backup_snapshot.bytes,
        PASSWORD,
    );

    let before = tree_snapshot(&root.0);
    for (bad_password, expected) in [
        (
            &b"wrong synthetic password"[..],
            BackupError::AuthenticationFailed,
        ),
        (
            &b"OpenUsage synthetic backup restore password 2027"[..],
            BackupError::AuthenticationFailed,
        ),
        (&b""[..], BackupError::InvalidPassword),
    ] {
        let mut reader = fs::File::open(&archive).unwrap();
        let err = prepare_restore(&mut reader, bad_password, &staging, u64::MAX)
            .err()
            .expect("wrong password must fail closed");
        assert_eq!(err, expected);
        assert!(
            fs::read_dir(&staging).unwrap().next().is_none(),
            "failed authentication must leave zero staged files"
        );
        assert_eq!(
            tree_snapshot(&root.0),
            before,
            "failed restore must leave live DB, archive, staging, and modes unchanged"
        );
    }

    // Confirm the live database still holds every original row after failed attempts.
    let live = Storage::open_read_only(&live_db, &KEY).unwrap();
    assert_eq!(live.metadata().unwrap().theme, Theme::Dark);
    let sources = live.log_sources().unwrap();
    assert_eq!(sources.len(), 1);
    assert_eq!(sources[0].tool, "claude");
    let days = live.local_usage_days("2026-12-18", "2026-12-18").unwrap();
    assert_eq!(days.len(), 1);
    assert_eq!(days[0].counts.total_tokens, 1270);
    assert_eq!(days[0].counts.estimated_value_usd_micros, Some(3165));
    drop(live);

    // Matching password authenticates cleanly without altering the live DB or archive.
    let mut reader = fs::File::open(&archive).unwrap();
    let verified = prepare_restore(&mut reader, PASSWORD, &staging, u64::MAX).unwrap();
    assert_eq!(verified.manifest().schema_version, CURRENT_SCHEMA_VERSION);
    drop(verified);
    assert!(fs::read_dir(&staging).unwrap().next().is_none());
    assert_eq!(tree_snapshot(&root.0), before);
}

#[test]
fn newer_schema_database_is_refused_unchanged_without_wiping() {
    for newer_version in [CURRENT_SCHEMA_VERSION + 1, 99] {
        let root = Temporary::new("openusage-at126-newer-schema");
        let data = root.0.join("data");
        let workspace = data.join("app.openusage.desktop/workspace");
        fs::DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(&workspace)
            .unwrap();
        let db_path = workspace.join("openusage.db");
        seed_live_storage(&db_path);
        let key_path = workspace.join("database-key.file.v1");
        fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .mode(0o600)
            .open(&key_path)
            .unwrap();
        fs::write(&key_path, KEY).unwrap();

        // Sanity-check that the current schema opens read-only before bumping user_version.
        let current = Storage::open_read_only(&db_path, &KEY).unwrap();
        assert_eq!(
            current
                .local_usage_days("2026-12-18", "2026-12-18")
                .unwrap()
                .len(),
            1
        );
        drop(current);

        set_sqlcipher_user_version(&db_path, newer_version);
        let before = tree_snapshot(&root.0);

        for (label, result) in [
            ("open", Storage::open(&db_path, &KEY)),
            ("open_read_only", Storage::open_read_only(&db_path, &KEY)),
        ] {
            let err = result.err().expect("newer schema must be refused");
            assert_eq!(
                err,
                StorageError::UnsupportedSchema,
                "{label} v{newer_version}"
            );
            assert_eq!(
                err.to_string(),
                "This database requires a newer version of OpenUsage."
            );
            assert_eq!(
                tree_snapshot(&root.0),
                before,
                "{label} v{newer_version} must leave database and sidecars unchanged"
            );
        }

        if let Some(cli) = cli_binary() {
            let home = root.0.join("home");
            let config = root.0.join("config");
            let state = root.0.join("state");
            let cache = root.0.join("cache");
            for dir in [&home, &config, &state, &cache] {
                fs::DirBuilder::new().mode(0o700).create(dir).unwrap();
            }
            let with_dirs = tree_snapshot(&root.0);
            let output = Command::new(cli)
                .env_clear()
                .env("HOME", &home)
                .env("XDG_DATA_HOME", &data)
                .env("XDG_CONFIG_HOME", &config)
                .env("XDG_STATE_HOME", &state)
                .env("XDG_CACHE_HOME", &cache)
                .env("PATH", "/usr/bin:/bin")
                .env("TZ", "UTC")
                .args(["status", "--json"])
                .stdin(Stdio::null())
                .output()
                .unwrap();
            assert_eq!(
                output.status.code(),
                Some(9),
                "{}",
                String::from_utf8_lossy(&output.stderr)
            );
            let body: Value = serde_json::from_slice(&output.stdout).unwrap();
            assert_eq!(body["error"]["code"], "unsupported_schema");
            assert!(
                body["error"]["message"]
                    .as_str()
                    .is_some_and(|msg| !msg.trim().is_empty()),
                "unsupported_schema must include a recovery message: {body}"
            );
            assert_eq!(
                tree_snapshot(&root.0),
                with_dirs,
                "CLI refusal must leave newer-schema database untouched"
            );
        }
    }
}
