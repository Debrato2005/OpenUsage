//! Checkpoint `StaleRestorePreview` external acceptance tests (`OU-DATA-027`, `OU-REL-009`, `AT-126`).
//!
//! Synthetic data in private `0700` temporary homes only. Zero live credentials, personal logs,
//! external network traffic, or UI coupling.
//!
//! ## Caller & path map at `87e492799b5feaa3535229951975bde182ecb5c1`
//!
//! | Path | Symbol / line | Interaction with `total_changes` / `StorageRevision` | Affected? |
//! | --- | --- | --- | --- |
//! | `crates/openusage-storage/src/checkpoint.rs:48-167` | `Storage::create_encrypted_checkpoint` (`:91` ATTACH, `:107` `sqlcipher_export`, `:109-111` `DELETE FROM openusage_checkpoint.{private_sync_parts,private_sync_state,sharing_receipts}`, `:113` `user_version`, `:125` DETACH) | `DELETE` on attached `openusage_checkpoint` increments live `connection.total_changes()` whenever any of the 3 stripped tables has >= 1 row | **YES (root trigger)** |
//! | `crates/openusage-storage/src/checkpoint.rs:582-660` | `Storage::with_verified_checkpoint` (`:595` read-only immutable ATTACH, `:656` DETACH) | Read-only (`query_only=true`, defensive configs, no DML) | No |
//! | `crates/openusage-storage/src/lib.rs:487-579` | `Storage::backup_snapshot` (`:487`), `backup_snapshot_for_file` (`:492`), `copy_records` (`:499`, `:504` ATTACH `openusage_backup`, `:535` `sqlcipher_export`, `:545` `DELETE` 3 sync/receipt tables, `:546` `projects::strip_copy` -> `projects.rs:248-263` `DELETE` `project_consents` + unconsented project fields, `:576` DETACH) | `DELETE`/`UPDATE` on attached `openusage_backup` increments live `connection.total_changes()` whenever stripped tables have >= 1 row (no desktop caller holds a `StorageRevision` across it today; latent storage-API defect) | **YES (latent shared cause)** |
//! | `crates/openusage-storage/src/restore_state.rs:9-47` | `StorageRevision` (`:12` `total_changes`, `:17-25` `PartialEq`, `:30-46` `matches` checking `scope`, `main.data_version`, `connection.total_changes()`, `main.schema_version`, `main.user_version`) | Compares connection-wide `total_changes()` instead of `main`-only writes, so attached-DB `DELETE`s invalidate the token | **YES (shared comparison)** |
//! | `crates/openusage-storage/src/restore_state.rs:68-129` | `Storage::restore_state` (`:116` reads `transaction.total_changes()`) | Captures connection-wide `total_changes()` | **YES (shared capture)** |
//! | `crates/openusage-storage/src/restore_apply.rs:114-133` | `Storage::restore_home_mappings` (`:123` `expected.matches`) | Fails `Err(RestoreError::StalePreview)` if `before.revision` crossed checkpoint/backup strip | **YES (downstream)** |
//! | `crates/openusage-storage/src/restore_apply.rs:135-177` | `Storage::replace_records_from_backup` (`:135`), `replace_records_from_checkpoint` (`:145`), `replace_records` (`:154`, `:174` `expected.matches`) | Fails `Err(RestoreError::StalePreview)` if `before.revision` crossed checkpoint/backup strip | **YES (downstream)** |
//! | `crates/openusage-storage/src/profile_removal.rs:64-82` | `Storage::remove_profile` (`:78` `expected.matches`) | Fails `Err(ProfileRemovalError::StaleTarget)` if `before.revision` crossed checkpoint/backup strip | **YES (downstream)** |
//! | `crates/openusage-storage/src/backup_validation.rs:269` | `trusted_memory_copy` (`SQLITE_LIMIT_ATTACHED = 0`) | Separate fresh in-memory `Connection`; does not touch live connection | No |
//! | `crates/openusage-storage/src/application_export.rs:125` | `write_application_export` | Reads `main` only; no ATTACH, no DML | No |
//! | `desktop/src-tauri/src/restore.rs:161-215` | `restore::prepare` (`:171` `restore_state`, `:190` `require_unchanged`, `:198` `save_checkpoint`) | Fails `Err(CommandError::StaleRestorePreview)` via `save_checkpoint` | **YES** |
//! | `desktop/src-tauri/src/restore.rs:354-452` | `restore::prepare_checkpoint` (`:363` `restore_state`, `:430` `require_unchanged`, `:431` `save_checkpoint`) | Fails `Err(CommandError::StaleRestorePreview)` via `save_checkpoint` | **YES** |
//! | `desktop/src-tauri/src/restore.rs:544-586` | `restore::save_checkpoint` (`:570` `create_encrypted_checkpoint`, `:573` `require_unchanged(before, storage)?`) | Immediately compares `before.revision` after `create_encrypted_checkpoint` -> `CommandError::StaleRestorePreview` | **YES (desktop failure site)** |
//! | `desktop/src-tauri/src/restore.rs:617-669` | `restore::apply` (`:623-625` compares `current.revision != prepared.revision`, `:665` `require_unchanged` on failure) | Does not call `create_encrypted_checkpoint`; relies on `StorageRevision` for genuine drift | Control path |
//! | `desktop/src-tauri/src/restore.rs:965-973` | `restore::require_unchanged` | Compares `before.revision != storage.restore_state()?.revision` | **YES (via `StorageRevision`)** |
//! | `desktop/src-tauri/src/workspace.rs:621-641` | `Workspace::backup_snapshot`, `backup_snapshot_with_names` (called by `desktop/src-tauri/src/main.rs:847-849`) | No `StorageRevision` held across call today | Latent via `copy_records` |
//! | `desktop/src-tauri/src/workspace.rs:869-940` | `Workspace::prepare_restore_preview` (`:869`), `prepare_checkpoint_restore_preview` (`:893`), `apply_restore` (`:909`) | Public entrypoints into `restore::prepare` / `prepare_checkpoint` / `apply` | **YES (preview)** |
//! | `desktop/src-tauri/src/workspace.rs:980-992,1197-1213` | `require_provider_binding` / `require_provider_binding_for` | No checkpoint/backup call between revision capture and check | No |
//! | `desktop/src-tauri/src/workspace/multi_provider.rs:45`, `connections.rs:1348`, `profile_removal.rs:37,107`, `monitoring/virtual_time.rs:423` | Short-lived `restore_state` / `restore_home_mappings` / `remove_profile` | No checkpoint/backup call between capture and check | No |
//! | `sqlite3_backup` / `backup_init` | (none) | Zero matches in `crates/` and `desktop/` | None |
//!
//! Note on line numbers: the task queue cited `restore.rs:581` and `restore_state.rs:36`; on
//! `87e49279` the exact lines are `checkpoint.rs:109-111`, `restore.rs:570-573`, and
//! `restore_state.rs:39`.
//!
//! Existing tests that masked this bug by leaving the 3 stripped tables empty:
//! `crates/openusage-storage/src/restore_state.rs:207-212` and
//! `desktop/src-tauri/tests/slice6c_hygiene.rs:93-120`.
//!
//! Inline `total_changes()` checks (intentional write/read assertions, not bugs):
//! `crates/openusage-storage/src/restore_apply.rs:571,582,732,743` and
//! `crates/openusage-storage/src/leaderboard/tests.rs:64,69`.
//!
//! Run:
//!   cargo test -q --offline --locked -p openusage-desktop --test checkpoint_stale_preview -- --test-threads=1

#![cfg(unix)]

use jiff::{Span, civil::Date};
use openusage_desktop::{
    backup,
    keyvault::{KeyVault, VaultError},
    provider::ProviderCoordinator,
    restore::RestoreCache,
    workspace::{CommandError, Workspace},
};
use openusage_locallogs::{AgentPeriod, ModelDetail, TokenDetails, UsagePeriod};
use openusage_storage::{
    BackupSnapshot, CURRENT_SCHEMA_VERSION, GroupedLocalScan, LogConsent, ProfileAuthMode,
    ProfileHistoryChoice, ProfileProvider, ProfileRemovalError, ProfileRemovalRequest,
    RestoreError, RestoreHomeMapping, Storage, StorageError, Theme,
};
use rusqlite::{Connection, OpenFlags};
use std::{
    cell::RefCell,
    collections::BTreeSet,
    fmt::Write as _,
    fs,
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
};
use uuid::Uuid;
use zeroize::Zeroizing;

const SYNC_ORIGIN: &str = "https://private.example.invalid/";
const SYNC_TOKEN: &str = "ou1.901.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const SYNC_DEVICE_ID: &str = "99999999-9999-4999-8999-999999999901";
const INCOMING_KEY: [u8; 32] = [0x42; 32];
const FRESH_HOME_REF: &str = "00000000-0000-4000-8000-000000000777";
const RECEIPT_MS: u64 = 1_700_000_000_000;
const NOW_UTC: &str = "2026-12-19T12:00:00.000Z";
const TODAY: &str = "2026-12-19";
const PASSWORD: &str = "synthetic-checkpoint-stale-preview-password";

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
struct StrippedCounts {
    private_sync_state: i64,
    private_sync_parts: i64,
    sharing_receipts: i64,
}

impl StrippedCounts {
    const EMPTY: Self = Self {
        private_sync_state: 0,
        private_sync_parts: 0,
        sharing_receipts: 0,
    };
}

struct MemoryVault(RefCell<Option<Zeroizing<[u8; 32]>>>);

impl MemoryVault {
    fn new() -> Self {
        Self(RefCell::new(None))
    }

    fn key(&self) -> [u8; 32] {
        **self.0.borrow().as_ref().expect("vault key initialized")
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

struct Fixture {
    _root: tempfile::TempDir,
    ws_dir: PathBuf,
    backup_dir: PathBuf,
    direct_dir: PathBuf,
    vault: MemoryVault,
    ws: Workspace,
    archive_file: String,
    baseline_checkpoint_id: String,
    profile_id: String,
    profile_home: String,
    incoming_archive: BackupSnapshot,
}

impl Fixture {
    fn new(label: &str) -> Self {
        let root = private_tempdir();
        let ws_dir = root.path().join("workspace");
        let backup_dir = root.path().join("backups");
        let direct_dir = root.path().join("direct");
        make_private_dir(&backup_dir);
        make_private_dir(&direct_dir);

        let vault = MemoryVault::new();
        let mut ws = Workspace::with_services(
            ws_dir.clone(),
            RestoreCache::default(),
            ProviderCoordinator::default(),
        )
        .expect("create workspace");
        ws.setup(Ok(&vault)).expect("setup workspace");
        let profile = ws
            .create_profile_for(label, ProfileProvider::Codex, ProfileAuthMode::DeviceCode)
            .expect("create synthetic profile");
        let profile_id = profile.profiles[0].id.clone();

        let incoming_archive = ws.backup_snapshot().expect("snapshot for archive");
        let archive = backup::create(
            &backup_dir,
            ws.backup_snapshot().expect("snapshot for archive file"),
            Zeroizing::new(PASSWORD.to_owned()),
        )
        .expect("create synthetic encrypted backup");

        // Publish one valid baseline checkpoint while all 3 stripped tables are empty.
        let baseline_preview = ws
            .prepare_restore_preview(
                &backup_dir,
                &archive.file_name,
                Zeroizing::new(PASSWORD.to_owned()),
            )
            .expect("baseline restore preview with empty stripped tables");
        let baseline_checkpoint_id = baseline_preview.checkpoint.id.clone();
        ws.cancel_restore_preview(&baseline_preview.preview_id)
            .expect("cancel baseline preview");

        let db_path = ws_dir.join("openusage.db");
        let mut storage = Storage::open(&db_path, &vault.key()).expect("open db for home ref");
        let rev = storage.restore_state().expect("restore_state").revision;
        let profile_home = storage
            .restore_home_mappings(&rev)
            .expect("restore_home_mappings")[0]
            .managed_home_reference
            .clone();
        drop(storage);

        Self {
            _root: root,
            ws_dir,
            backup_dir,
            direct_dir,
            vault,
            ws,
            archive_file: archive.file_name,
            baseline_checkpoint_id,
            profile_id,
            profile_home,
            incoming_archive,
        }
    }

    fn db_path(&self) -> PathBuf {
        self.ws_dir.join("openusage.db")
    }

    fn key(&self) -> [u8; 32] {
        self.vault.key()
    }

    fn open_storage(&self) -> Storage {
        Storage::open(&self.db_path(), &self.key()).expect("open storage")
    }

    fn open_encrypted_conn(&self) -> Connection {
        open_encrypted_connection(&self.db_path(), &self.key())
    }

    fn checkpoint_dir(&self) -> PathBuf {
        self.ws_dir.join("restore-checkpoints")
    }

    fn pending_checkpoint_files(&self) -> Vec<String> {
        let Ok(entries) = fs::read_dir(self.checkpoint_dir()) else {
            return Vec::new();
        };
        entries
            .flatten()
            .filter_map(|entry| entry.file_name().into_string().ok())
            .filter(|name| name.ends_with(".pending"))
            .collect()
    }
}

fn private_tempdir() -> tempfile::TempDir {
    tempfile::Builder::new()
        .prefix("ou-ckpt-test-")
        .permissions(fs::Permissions::from_mode(0o700))
        .tempdir()
        .expect("create 0700 tempdir")
}

fn make_private_dir(path: &Path) {
    fs::create_dir(path).expect("create dir");
    fs::set_permissions(path, fs::Permissions::from_mode(0o700)).expect("chmod 0700");
}

fn open_encrypted_connection(path: &Path, key: &[u8; 32]) -> Connection {
    let flags = OpenFlags::SQLITE_OPEN_READ_WRITE
        | OpenFlags::SQLITE_OPEN_NO_MUTEX
        | OpenFlags::SQLITE_OPEN_NOFOLLOW;
    let conn = Connection::open_with_flags(path, flags).expect("open sqlcipher file");
    let mut encoded = Zeroizing::new(String::with_capacity(67));
    encoded.push_str("x'");
    for byte in key {
        write!(&mut *encoded, "{byte:02x}").expect("hex encode key");
    }
    encoded.push('\'');
    conn.pragma_update(None, "key", encoded.as_str())
        .expect("apply sqlcipher raw key");
    let _: i64 = conn
        .query_row("SELECT count(*) FROM sqlite_schema", [], |row| row.get(0))
        .expect("verify sqlcipher key");
    conn
}

fn stripped_counts(conn: &Connection) -> StrippedCounts {
    StrippedCounts {
        private_sync_state: table_count(conn, "private_sync_state"),
        private_sync_parts: table_count(conn, "private_sync_parts"),
        sharing_receipts: table_count(conn, "sharing_receipts"),
    }
}

fn table_count(conn: &Connection, table: &str) -> i64 {
    conn.query_row(&format!("SELECT count(*) FROM {table}"), [], |row| {
        row.get(0)
    })
    .unwrap_or_else(|err| panic!("count {table}: {err}"))
}

fn pragma_u32(conn: &Connection, name: &str) -> u32 {
    conn.pragma_query_value(Some("main"), name, |row| row.get(0))
        .unwrap_or_else(|err| panic!("pragma main.{name}: {err}"))
}

fn seed_private_sync_state(storage: &mut Storage) {
    let sync_id = Uuid::parse_str(SYNC_DEVICE_ID).expect("valid synthetic uuid");
    storage
        .enroll_private_sync(SYNC_ORIGIN, sync_id, SYNC_TOKEN, 1)
        .expect("enroll synthetic private sync");
}

fn seed_private_sync_parts_only(conn: &Connection) {
    let snapshot_id = "a".repeat(64);
    let packet = vec![0x5au8; 64];
    for index in 0..2i64 {
        conn.execute(
            "INSERT INTO private_sync_parts(part_index,revision,part_count,snapshot_id,packet) \
             VALUES(?1,'1',2,?2,?3)",
            rusqlite::params![index, snapshot_id, packet],
        )
        .expect("insert synthetic private_sync_parts row");
    }
}

fn seed_sharing_receipt(storage: &mut Storage) {
    storage
        .record_sharing_sent("rank", RECEIPT_MS)
        .expect("record synthetic sharing receipt");
}

fn pseudo_model(seed: &mut u64) -> String {
    const ALPHABET: &[u8] = b"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    let mut out = String::with_capacity(116);
    out.push_str("m-");
    for _ in 0..114 {
        let mut x = *seed;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        *seed = x;
        out.push(ALPHABET[(x as usize) % ALPHABET.len()] as char);
    }
    out
}

fn seed_real_multipart_private_sync(storage: &mut Storage, root: &Path) {
    let source = storage
        .set_log_source(
            "claude",
            root.join("synthetic-logs").to_str().expect("utf8 path"),
            LogConsent::Granted,
            NOW_UTC,
        )
        .expect("grant synthetic log source");
    let end_date: Date = TODAY.parse().expect("valid date");
    let start_date = end_date
        .checked_sub(Span::new().days(29))
        .expect("start date");
    let mut seed: u64 = 0x9e37_79b9_7f4a_7c15;
    let mut periods = Vec::with_capacity(30);
    for offset in 0..30 {
        let day = start_date
            .checked_add(Span::new().days(offset))
            .expect("period date")
            .to_string();
        let mut models = Vec::with_capacity(480);
        let mut total = 0u64;
        for _ in 0..480 {
            let model = pseudo_model(&mut seed);
            let tokens = 100 + (seed % 900);
            total += tokens;
            models.push(ModelDetail {
                model,
                total_tokens: Some(tokens),
                details: TokenDetails {
                    input_tokens: Some(tokens),
                    output_tokens: Some(0),
                    cache_write_tokens: Some(0),
                    cache_read_tokens: Some(0),
                    reasoning_tokens: None,
                },
                estimated_value_micros: Some(tokens * 2),
            });
        }
        periods.push(AgentPeriod {
            period: UsagePeriod::Day(day),
            total_tokens: total,
            details: TokenDetails {
                input_tokens: Some(total),
                output_tokens: Some(0),
                cache_write_tokens: Some(0),
                cache_read_tokens: Some(0),
                reasoning_tokens: None,
            },
            estimated_value_micros: Some(total * 2),
            models,
        });
    }
    storage
        .save_grouped_local_scan(&GroupedLocalScan {
            tool: "claude",
            source_ids: std::slice::from_ref(&source.id),
            time_zone: Some("UTC"),
            scanner_version: "20.0.48",
            observed_at_utc: NOW_UTC,
            periods: &periods,
            sessions: None,
        })
        .expect("save synthetic grouped scan");
    let sync_id = Uuid::parse_str(SYNC_DEVICE_ID).expect("valid synthetic uuid");
    storage
        .enroll_private_sync(SYNC_ORIGIN, sync_id, SYNC_TOKEN, 1)
        .expect("enroll synthetic private sync");
    storage
        .set_private_sync_sharing(sync_id, &BTreeSet::new())
        .expect("enable synthetic sharing");
    let rev = storage
        .queue_private_sync_snapshot(NOW_UTC, "UTC", TODAY)
        .expect("queue synthetic multipart snapshot");
    assert_eq!(rev, 1);
}

fn open_plaintext_snapshot(snapshot: &BackupSnapshot, dir: &Path, name: &str) -> Connection {
    assert!(
        snapshot.bytes.starts_with(b"SQLite format 3\0"),
        "expected plaintext sqlite image"
    );
    let path = dir.join(name);
    fs::write(&path, snapshot.bytes.as_slice()).expect("write synthetic snapshot");
    fs::set_permissions(&path, fs::Permissions::from_mode(0o600)).expect("chmod 0600");
    Connection::open_with_flags(
        &path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NOFOLLOW,
    )
    .expect("open plaintext snapshot read-only")
}

fn seed_counts(fixture: &Fixture, counts: StrippedCounts) {
    match counts {
        StrippedCounts {
            private_sync_state: 1,
            private_sync_parts: 0,
            sharing_receipts: 0,
        } => {
            let mut s = fixture.open_storage();
            seed_private_sync_state(&mut s);
        }
        StrippedCounts {
            private_sync_state: 0,
            private_sync_parts: 2,
            sharing_receipts: 0,
        } => {
            let c = fixture.open_encrypted_conn();
            seed_private_sync_parts_only(&c);
        }
        StrippedCounts {
            private_sync_state: 0,
            private_sync_parts: 0,
            sharing_receipts: 1,
        } => {
            let mut s = fixture.open_storage();
            seed_sharing_receipt(&mut s);
        }
        other => panic!("unexpected StrippedCounts in seed_counts: {other:?}"),
    }
}

fn assert_direct_checkpoint_strips_and_preserves_revision(
    fixture: &Fixture,
    tag: &str,
    expected_live: StrippedCounts,
    failures: &mut Vec<String>,
) {
    let mut storage = fixture.open_storage();
    let conn = fixture.open_encrypted_conn();
    assert_eq!(stripped_counts(&conn), expected_live, "{tag}: live setup");
    let total_before = conn.total_changes();
    let data_version_before = pragma_u32(&conn, "data_version");
    let schema_cookie_before = pragma_u32(&conn, "schema_version");
    let user_version_before = pragma_u32(&conn, "user_version");

    let before = storage.restore_state().expect("restore_state before");
    let direct_path = fixture.direct_dir.join(format!("{tag}.sqlite"));
    storage
        .create_encrypted_checkpoint(&direct_path)
        .expect("direct create_encrypted_checkpoint");

    // Resulting checkpoint MUST strip all 3 tables to 0 rows.
    let ckpt_conn = open_encrypted_connection(&direct_path, &fixture.key());
    assert_eq!(
        stripped_counts(&ckpt_conn),
        StrippedCounts::EMPTY,
        "{tag}: checkpoint must strip private_sync_state, private_sync_parts, and sharing_receipts"
    );
    drop(ckpt_conn);

    // Live DB must still retain its original rows and main header versions.
    assert_eq!(
        stripped_counts(&conn),
        expected_live,
        "{tag}: live DB must remain untouched"
    );
    assert_eq!(pragma_u32(&conn, "data_version"), data_version_before);
    assert_eq!(pragma_u32(&conn, "schema_version"), schema_cookie_before);
    assert_eq!(pragma_u32(&conn, "user_version"), user_version_before);
    assert_eq!(conn.total_changes(), total_before);

    let after = storage.restore_state().expect("restore_state after");
    if after.revision != before.revision {
        failures.push(format!(
            "{tag}: Storage::restore_state revision changed after create_encrypted_checkpoint \
             despite unchanged main DB (live={expected_live:?})"
        ));
    }
    if let Err(err) = storage.restore_home_mappings(&before.revision) {
        failures.push(format!(
            "{tag}: Storage::restore_home_mappings(&before.revision) returned {err:?}"
        ));
    }
    if let Err(err) = storage.replace_records_from_backup(
        &fixture.incoming_archive.bytes,
        fixture.incoming_archive.schema_version,
        &before.revision,
        &[RestoreHomeMapping {
            profile_id: fixture.profile_id.clone(),
            managed_home_reference: FRESH_HOME_REF.into(),
        }],
    ) {
        failures.push(format!(
            "{tag}: Storage::replace_records_from_backup(&before.revision) returned {err:?}"
        ));
    }
    drop(conn);
    drop(storage);

    // Run replace_records_from_checkpoint on its own seeded fixture so an earlier successful
    // replace_records_from_backup (post-fix) cannot clear the stripped tables first.
    let ckpt_fixture = Fixture::new(&format!("Checkpoint Replace {tag}"));
    seed_counts(&ckpt_fixture, expected_live);
    let mut storage2 = ckpt_fixture.open_storage();
    let ckpt_path2 = ckpt_fixture.direct_dir.join(format!("{tag}-src.sqlite"));
    let before2 = storage2.restore_state().expect("restore_state before2");
    storage2
        .create_encrypted_checkpoint(&ckpt_path2)
        .expect("checkpoint for replace_records_from_checkpoint");
    let ckpt_bytes = storage2
        .read_encrypted_checkpoint(&ckpt_path2)
        .expect("read_encrypted_checkpoint");
    if let Err(err) = storage2.replace_records_from_checkpoint(
        &ckpt_bytes.bytes,
        ckpt_bytes.schema_version,
        &before2.revision,
        &[RestoreHomeMapping {
            profile_id: ckpt_fixture.profile_id.clone(),
            managed_home_reference: ckpt_fixture.profile_home.clone(),
        }],
    ) {
        failures.push(format!(
            "{tag}: Storage::replace_records_from_checkpoint(&before.revision) returned {err:?}"
        ));
    }
    drop(storage2);

    // Run remove_profile on its own seeded fixture for the same isolation reason.
    let rm_fixture = Fixture::new(&format!("Remove Profile {tag}"));
    seed_counts(&rm_fixture, expected_live);
    let mut storage3 = rm_fixture.open_storage();
    let before3 = storage3.restore_state().expect("restore_state before3");
    let ckpt_path3 = rm_fixture.direct_dir.join(format!("{tag}-rm.sqlite"));
    storage3
        .create_encrypted_checkpoint(&ckpt_path3)
        .expect("checkpoint for remove_profile");
    if let Err(err) = storage3.remove_profile(
        ProfileRemovalRequest {
            profile_id: rm_fixture.profile_id.clone(),
            expected_home_reference: rm_fixture.profile_home.clone(),
            history: ProfileHistoryChoice::Archive,
        },
        &before3.revision,
    ) {
        failures.push(format!(
            "{tag}: Storage::remove_profile(&before.revision) returned {err:?}"
        ));
    }
    drop(storage3);

    // Confirm desktop restore preview entrypoints (archive and checkpoint) both fail/pass.
    let mut ws_fixture = Fixture::new(&format!("Preview {tag}"));
    seed_counts(&ws_fixture, expected_live);
    let live_conn = ws_fixture.open_encrypted_conn();
    assert_eq!(stripped_counts(&live_conn), expected_live);
    match ws_fixture.ws.prepare_restore_preview(
        &ws_fixture.backup_dir,
        &ws_fixture.archive_file,
        Zeroizing::new(PASSWORD.to_owned()),
    ) {
        Ok(preview) => {
            ws_fixture
                .ws
                .cancel_restore_preview(&preview.preview_id)
                .expect("cancel archive preview");
        }
        Err(err) => {
            failures.push(format!(
                "{tag}: Workspace::prepare_restore_preview returned {err:?}"
            ));
        }
    }
    match ws_fixture
        .ws
        .prepare_checkpoint_restore_preview(&ws_fixture.baseline_checkpoint_id)
    {
        Ok(preview) => {
            ws_fixture
                .ws
                .cancel_restore_preview(&preview.preview_id)
                .expect("cancel checkpoint preview");
        }
        Err(err) => {
            failures.push(format!(
                "{tag}: Workspace::prepare_checkpoint_restore_preview returned {err:?}"
            ));
        }
    }
    assert!(
        ws_fixture.pending_checkpoint_files().is_empty(),
        "{tag}: failed preview must not leak .pending checkpoint files"
    );
    assert_eq!(
        stripped_counts(&live_conn),
        expected_live,
        "{tag}: preview must leave live stripped tables untouched"
    );
}

#[test]
fn private_sync_state_row_must_not_stale_restore_previews() {
    let fixture = Fixture::new("Sync State Only");
    let mut storage = fixture.open_storage();
    seed_private_sync_state(&mut storage);
    drop(storage);

    let mut failures = Vec::new();
    assert_direct_checkpoint_strips_and_preserves_revision(
        &fixture,
        "private_sync_state",
        StrippedCounts {
            private_sync_state: 1,
            private_sync_parts: 0,
            sharing_receipts: 0,
        },
        &mut failures,
    );
    assert!(
        failures.is_empty(),
        "private_sync_state defect(s):\n{}",
        failures.join("\n")
    );
}

#[test]
fn private_sync_parts_only_row_must_not_stale_restore_previews() {
    let fixture = Fixture::new("Sync Parts Only");
    let conn = fixture.open_encrypted_conn();
    seed_private_sync_parts_only(&conn);
    drop(conn);

    let mut failures = Vec::new();
    assert_direct_checkpoint_strips_and_preserves_revision(
        &fixture,
        "private_sync_parts",
        StrippedCounts {
            private_sync_state: 0,
            private_sync_parts: 2,
            sharing_receipts: 0,
        },
        &mut failures,
    );
    assert!(
        failures.is_empty(),
        "private_sync_parts defect(s):\n{}",
        failures.join("\n")
    );
}

#[test]
fn sharing_receipts_row_must_not_stale_restore_previews() {
    let fixture = Fixture::new("Sharing Receipts Only");
    let mut storage = fixture.open_storage();
    seed_sharing_receipt(&mut storage);
    drop(storage);

    let mut failures = Vec::new();
    assert_direct_checkpoint_strips_and_preserves_revision(
        &fixture,
        "sharing_receipts",
        StrippedCounts {
            private_sync_state: 0,
            private_sync_parts: 0,
            sharing_receipts: 1,
        },
        &mut failures,
    );
    assert!(
        failures.is_empty(),
        "sharing_receipts defect(s):\n{}",
        failures.join("\n")
    );
}

#[test]
fn multipart_private_sync_queue_and_all_three_tables_must_allow_preview_and_apply() {
    let mut fixture = Fixture::new("All Three Stripped");
    let mut storage = fixture.open_storage();
    seed_real_multipart_private_sync(&mut storage, &fixture.direct_dir);
    seed_sharing_receipt(&mut storage);
    let live_conn = fixture.open_encrypted_conn();
    let live_counts = stripped_counts(&live_conn);
    assert_eq!(live_counts.private_sync_state, 1);
    assert!(
        live_counts.private_sync_parts >= 2,
        "real multipart queue must populate >= 2 private_sync_parts rows, got {}",
        live_counts.private_sync_parts
    );
    assert_eq!(live_counts.sharing_receipts, 1);

    let direct_path = fixture.direct_dir.join("all-three.sqlite");
    let before = storage.restore_state().expect("restore_state before");
    storage
        .create_encrypted_checkpoint(&direct_path)
        .expect("direct checkpoint with all 3 tables");
    let ckpt_conn = open_encrypted_connection(&direct_path, &fixture.key());
    assert_eq!(
        stripped_counts(&ckpt_conn),
        StrippedCounts::EMPTY,
        "checkpoint with all 3 tables populated must strip all 3 tables to 0 rows"
    );
    drop(ckpt_conn);
    let after = storage.restore_state().expect("restore_state after");
    drop(storage);

    let mut failures = Vec::new();
    if after.revision != before.revision {
        failures.push(format!(
            "all_three: Storage::restore_state revision changed across checkpoint ({live_counts:?})"
        ));
    }
    match fixture
        .ws
        .prepare_checkpoint_restore_preview(&fixture.baseline_checkpoint_id)
    {
        Ok(preview) => {
            fixture
                .ws
                .cancel_restore_preview(&preview.preview_id)
                .expect("cancel checkpoint preview");
        }
        Err(err) => failures.push(format!(
            "all_three: Workspace::prepare_checkpoint_restore_preview returned {err:?}"
        )),
    }
    match fixture.ws.prepare_restore_preview(
        &fixture.backup_dir,
        &fixture.archive_file,
        Zeroizing::new(PASSWORD.to_owned()),
    ) {
        Ok(preview) => {
            let applied = fixture
                .ws
                .apply_restore(&preview.preview_id, true)
                .expect("apply archive restore after preview");
            assert!(applied.applied);
            let published = fixture
                .checkpoint_dir()
                .join(format!("{}.sqlite", applied.checkpoint.id));
            let published_conn = open_encrypted_connection(&published, &fixture.key());
            assert_eq!(stripped_counts(&published_conn), StrippedCounts::EMPTY);
        }
        Err(err) => failures.push(format!(
            "all_three: Workspace::prepare_restore_preview returned {err:?}"
        )),
    }
    assert!(
        fixture.pending_checkpoint_files().is_empty(),
        "failed preview must not leak .pending checkpoint files"
    );
    assert!(
        failures.is_empty(),
        "all_three defect(s):\n{}",
        failures.join("\n")
    );
}

#[test]
fn empty_stripped_tables_allow_checkpoint_preview_and_apply_control() {
    let mut fixture = Fixture::new("Empty Control");
    let conn = fixture.open_encrypted_conn();
    assert_eq!(stripped_counts(&conn), StrippedCounts::EMPTY);

    let mut storage = fixture.open_storage();
    let before = storage.restore_state().expect("restore_state before");
    let direct_path = fixture.direct_dir.join("empty-control.sqlite");
    storage
        .create_encrypted_checkpoint(&direct_path)
        .expect("create checkpoint with empty stripped tables");
    let after = storage.restore_state().expect("restore_state after");
    assert_eq!(
        after.revision, before.revision,
        "sqlcipher_export alone must not change StorageRevision when stripped tables are empty"
    );
    assert_eq!(
        stripped_counts(&open_encrypted_connection(&direct_path, &fixture.key())),
        StrippedCounts::EMPTY
    );
    drop(storage);

    let preview = fixture
        .ws
        .prepare_restore_preview(
            &fixture.backup_dir,
            &fixture.archive_file,
            Zeroizing::new(PASSWORD.to_owned()),
        )
        .expect("archive restore preview succeeds when stripped tables are empty");
    let applied = fixture
        .ws
        .apply_restore(&preview.preview_id, true)
        .expect("archive restore apply succeeds");
    assert!(applied.applied);
    let published = fixture
        .checkpoint_dir()
        .join(format!("{}.sqlite", applied.checkpoint.id));
    assert_eq!(
        stripped_counts(&open_encrypted_connection(&published, &fixture.key())),
        StrippedCounts::EMPTY
    );

    let ckpt_preview = fixture
        .ws
        .prepare_checkpoint_restore_preview(&fixture.baseline_checkpoint_id)
        .expect("checkpoint restore preview succeeds when stripped tables are empty");
    let ckpt_applied = fixture
        .ws
        .apply_restore(&ckpt_preview.preview_id, true)
        .expect("checkpoint restore apply succeeds");
    assert!(ckpt_applied.applied);
    assert!(fixture.pending_checkpoint_files().is_empty());
}

#[test]
fn main_database_mutations_still_fail_stale_control() {
    // 1. Same-connection main DML (does not change main.data_version in SQLite).
    {
        let fixture = Fixture::new("Same Conn Write");
        let mut storage = fixture.open_storage();
        let before = storage.restore_state().expect("before");
        storage.set_theme(Theme::Dark).expect("same-conn write");
        let after = storage.restore_state().expect("after");
        assert_ne!(after.revision, before.revision);
        assert_eq!(
            storage.restore_home_mappings(&before.revision),
            Err(RestoreError::StalePreview)
        );
        assert_eq!(
            storage.replace_records_from_backup(
                &fixture.incoming_archive.bytes,
                fixture.incoming_archive.schema_version,
                &before.revision,
                &[RestoreHomeMapping {
                    profile_id: fixture.profile_id.clone(),
                    managed_home_reference: FRESH_HOME_REF.into(),
                }],
            ),
            Err(RestoreError::StalePreview)
        );
        assert_eq!(
            storage.remove_profile(
                ProfileRemovalRequest {
                    profile_id: fixture.profile_id.clone(),
                    expected_home_reference: fixture.profile_home.clone(),
                    history: ProfileHistoryChoice::Archive,
                },
                &before.revision,
            ),
            Err(ProfileRemovalError::StaleTarget)
        );
    }

    // 2. External connection DML changing main.data_version.
    {
        let mut fixture = Fixture::new("External Data Version");
        let preview = fixture
            .ws
            .prepare_restore_preview(
                &fixture.backup_dir,
                &fixture.archive_file,
                Zeroizing::new(PASSWORD.to_owned()),
            )
            .expect("prepare preview");
        let mut storage = fixture.open_storage();
        let observer = fixture.open_encrypted_conn();
        let dv_before = pragma_u32(&observer, "data_version");
        let before = storage.restore_state().expect("before");
        let mut external = fixture.open_storage();
        external
            .set_time_zone("Asia/Kolkata")
            .expect("external data write");
        drop(external);
        let dv_after = pragma_u32(&observer, "data_version");
        assert_ne!(dv_after, dv_before, "expected main.data_version change");
        assert_ne!(
            storage.restore_state().expect("after").revision,
            before.revision
        );
        assert_eq!(
            storage.restore_home_mappings(&before.revision),
            Err(RestoreError::StalePreview)
        );
        assert_eq!(
            storage.remove_profile(
                ProfileRemovalRequest {
                    profile_id: fixture.profile_id.clone(),
                    expected_home_reference: fixture.profile_home.clone(),
                    history: ProfileHistoryChoice::Archive,
                },
                &before.revision,
            ),
            Err(ProfileRemovalError::StaleTarget)
        );
        assert_eq!(
            fixture.ws.apply_restore(&preview.preview_id, true).err(),
            Some(CommandError::StaleRestorePreview)
        );
    }

    // 3. External connection DDL changing main.schema_version (schema cookie).
    {
        let mut fixture = Fixture::new("External Schema Cookie");
        let preview = fixture
            .ws
            .prepare_restore_preview(
                &fixture.backup_dir,
                &fixture.archive_file,
                Zeroizing::new(PASSWORD.to_owned()),
            )
            .expect("prepare preview");
        let mut storage = fixture.open_storage();
        let observer = fixture.open_encrypted_conn();
        let cookie_before = pragma_u32(&observer, "schema_version");
        let before = storage.restore_state().expect("before");
        let external = fixture.open_encrypted_conn();
        external
            .execute_batch(
                "CREATE TABLE __ckpt_cookie_probe(id INTEGER); \
                 DROP TABLE __ckpt_cookie_probe;",
            )
            .expect("external DDL cookie bump");
        drop(external);
        let cookie_after = pragma_u32(&observer, "schema_version");
        assert_ne!(
            cookie_after, cookie_before,
            "expected main.schema_version cookie change"
        );
        assert_ne!(
            storage.restore_state().expect("after").revision,
            before.revision
        );
        assert_eq!(
            storage.restore_home_mappings(&before.revision),
            Err(RestoreError::StalePreview)
        );
        assert_eq!(
            storage.replace_records_from_backup(
                &fixture.incoming_archive.bytes,
                fixture.incoming_archive.schema_version,
                &before.revision,
                &[RestoreHomeMapping {
                    profile_id: fixture.profile_id.clone(),
                    managed_home_reference: FRESH_HOME_REF.into(),
                }],
            ),
            Err(RestoreError::StalePreview)
        );
        assert_eq!(
            fixture.ws.apply_restore(&preview.preview_id, true).err(),
            Some(CommandError::StaleRestorePreview)
        );
    }

    // 4. External connection changing main.user_version (OU-REL-009, AT-126).
    {
        let mut fixture = Fixture::new("External User Version");
        let preview = fixture
            .ws
            .prepare_restore_preview(
                &fixture.backup_dir,
                &fixture.archive_file,
                Zeroizing::new(PASSWORD.to_owned()),
            )
            .expect("prepare preview");
        let mut storage = fixture.open_storage();
        let before = storage.restore_state().expect("before");
        let external = fixture.open_encrypted_conn();
        let newer = CURRENT_SCHEMA_VERSION + 1;
        external
            .pragma_update(Some("main"), "user_version", newer)
            .expect("bump main.user_version");
        assert_eq!(pragma_u32(&external, "user_version"), newer);
        assert_eq!(
            storage.restore_state(),
            Err(StorageError::UnsupportedSchema)
        );
        assert_eq!(
            storage.restore_home_mappings(&before.revision),
            Err(RestoreError::StalePreview)
        );
        assert_eq!(
            storage.replace_records_from_backup(
                &fixture.incoming_archive.bytes,
                fixture.incoming_archive.schema_version,
                &before.revision,
                &[RestoreHomeMapping {
                    profile_id: fixture.profile_id.clone(),
                    managed_home_reference: FRESH_HOME_REF.into(),
                }],
            ),
            Err(RestoreError::StalePreview)
        );
        assert_eq!(
            storage.remove_profile(
                ProfileRemovalRequest {
                    profile_id: fixture.profile_id.clone(),
                    expected_home_reference: fixture.profile_home.clone(),
                    history: ProfileHistoryChoice::Archive,
                },
                &before.revision,
            ),
            Err(ProfileRemovalError::StaleTarget)
        );
        assert_eq!(
            fixture.ws.apply_restore(&preview.preview_id, true).err(),
            Some(CommandError::StorageUnavailable)
        );
        // Newer-schema database must remain untouched.
        assert_eq!(pragma_u32(&external, "user_version"), newer);
    }

    // 5. Reopened Storage changes revision scope.
    {
        let fixture = Fixture::new("Reopen Scope");
        let mut storage = fixture.open_storage();
        let before = storage.restore_state().expect("before");
        drop(storage);
        let mut reopened = fixture.open_storage();
        assert_ne!(
            reopened.restore_state().expect("after reopen").revision,
            before.revision
        );
        assert_eq!(
            reopened.restore_home_mappings(&before.revision),
            Err(RestoreError::StalePreview)
        );
    }
}

#[test]
fn populated_stripped_tables_with_main_mutation_still_fail_stale_control() {
    // Anti-bypass: even when the 3 stripped tables are populated (the bug condition),
    // a genuine main mutation alongside checkpoint creation MUST still invalidate the token.
    let fixture = Fixture::new("Anti Bypass");
    let mut storage = fixture.open_storage();
    seed_private_sync_state(&mut storage);
    seed_sharing_receipt(&mut storage);
    let conn = fixture.open_encrypted_conn();
    seed_private_sync_parts_only(&conn);
    drop(conn);

    // Case A: external main.data_version mutation after checkpoint.
    let before = storage.restore_state().expect("before external");
    storage
        .create_encrypted_checkpoint(&fixture.direct_dir.join("anti-bypass-a.sqlite"))
        .expect("checkpoint a");
    let mut external = fixture.open_storage();
    external
        .set_time_zone("Asia/Kolkata")
        .expect("external main write");
    drop(external);
    assert_ne!(
        storage.restore_state().expect("after external").revision,
        before.revision
    );
    assert_eq!(
        storage.restore_home_mappings(&before.revision),
        Err(RestoreError::StalePreview)
    );
    assert_eq!(
        storage.remove_profile(
            ProfileRemovalRequest {
                profile_id: fixture.profile_id.clone(),
                expected_home_reference: fixture.profile_home.clone(),
                history: ProfileHistoryChoice::Archive,
            },
            &before.revision,
        ),
        Err(ProfileRemovalError::StaleTarget)
    );

    // Case B: same-connection main DML mutation after checkpoint.
    let before_local = storage.restore_state().expect("before local");
    storage
        .create_encrypted_checkpoint(&fixture.direct_dir.join("anti-bypass-b.sqlite"))
        .expect("checkpoint b");
    storage.set_theme(Theme::Light).expect("same-conn write");
    assert_ne!(
        storage.restore_state().expect("after local").revision,
        before_local.revision
    );
    assert_eq!(
        storage.restore_home_mappings(&before_local.revision),
        Err(RestoreError::StalePreview)
    );
}

#[test]
fn backup_snapshot_empty_tables_preserves_revision_control() {
    let fixture = Fixture::new("Backup Empty Control");
    let mut storage = fixture.open_storage();
    let before = storage.restore_state().expect("before");
    let snapshot = storage.backup_snapshot().expect("backup_snapshot");
    let file_snapshot = storage
        .backup_snapshot_for_file(false)
        .expect("backup_snapshot_for_file(false)");
    assert_eq!(
        storage.restore_state().expect("after").revision,
        before.revision,
        "backup_snapshot with empty stripped tables must not change StorageRevision"
    );
    let snap_conn = open_plaintext_snapshot(&snapshot, &fixture.direct_dir, "empty-snap.sqlite");
    assert_eq!(stripped_counts(&snap_conn), StrippedCounts::EMPTY);
    let file_conn = open_plaintext_snapshot(
        &file_snapshot,
        &fixture.direct_dir,
        "empty-file-snap.sqlite",
    );
    assert_eq!(stripped_counts(&file_conn), StrippedCounts::EMPTY);
}

#[test]
fn backup_snapshot_with_stripped_rows_must_not_stale_storage_revision() {
    // Shared root cause audit (`crates/openusage-storage/src/lib.rs:545-546`,
    // `crates/openusage-storage/src/projects.rs:248-263`):
    // `copy_records` runs DELETE on attached `openusage_backup`, incrementing live
    // `connection.total_changes()` when sync, receipt, or project_consents rows exist.
    let mut failures = Vec::new();
    for (tag, setup) in [
        ("backup_sync_state", 0u8),
        ("backup_sync_parts", 1u8),
        ("backup_sharing_receipt", 2u8),
        ("backup_project_consents_false", 3u8),
        ("backup_project_consents_true", 4u8),
    ] {
        let fixture = Fixture::new(tag);
        let mut storage = fixture.open_storage();
        match setup {
            0 => seed_private_sync_state(&mut storage),
            1 => {
                let conn = fixture.open_encrypted_conn();
                seed_private_sync_parts_only(&conn);
            }
            2 => seed_sharing_receipt(&mut storage),
            3 | 4 => storage
                .grant_projects("claude", None, &|_| None, NOW_UTC)
                .expect("grant synthetic project consent"),
            _ => unreachable!(),
        }

        let before = storage.restore_state().expect("before");
        let snapshot = match setup {
            3 => storage
                .backup_snapshot_for_file(false)
                .expect("backup_snapshot_for_file(false)"),
            4 => storage
                .backup_snapshot_for_file(true)
                .expect("backup_snapshot_for_file(true)"),
            _ => storage.backup_snapshot().expect("backup_snapshot"),
        };
        let snap_conn =
            open_plaintext_snapshot(&snapshot, &fixture.direct_dir, &format!("{tag}.sqlite"));
        assert_eq!(
            stripped_counts(&snap_conn),
            StrippedCounts::EMPTY,
            "{tag}: backup snapshot must strip sync and receipt tables"
        );
        assert_eq!(
            table_count(&snap_conn, "project_consents"),
            0,
            "{tag}: backup snapshot must strip project_consents"
        );
        let after = storage.restore_state().expect("after");
        if after.revision != before.revision {
            failures.push(format!(
                "{tag}: Storage::restore_state revision changed across copy_records"
            ));
        }
        if let Err(err) = storage.restore_home_mappings(&before.revision) {
            failures.push(format!(
                "{tag}: Storage::restore_home_mappings(&before.revision) returned {err:?}"
            ));
        }
    }
    assert!(
        failures.is_empty(),
        "backup_snapshot/copy_records attached-DB total_changes defect(s):\n{}",
        failures.join("\n")
    );
}
