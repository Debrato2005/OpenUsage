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
//! | `crates/openusage-storage/src/lib.rs:487-579` | `Storage::backup_snapshot` (`:487`), `backup_snapshot_for_file` (`:492`), `copy_records` (`:499`, `:504` ATTACH `openusage_backup`, `:535` `sqlcipher_export`, `:545` `DELETE` 3 sync/receipt tables, `:546` `projects::strip_copy` -> `projects.rs:217-228,248-263` `DELETE` `project_consents` + unconsented `project_days`/`project_sessions`/`projects` + group-lead `UPDATE` + `UPDATE` `local_usage_sessions.project_name`/`local_usage_records.project`, `:576` DETACH) | `DELETE`/`UPDATE` on attached `openusage_backup` increments live `connection.total_changes()` whenever stripped tables or attribution rows exist; **NOT latent**: reachable across live desktop commands holding a cached `StorageRevision` (`backup_snapshot_with_stripped_rows_must_not_stale_storage_revision`, `desktop_interleaved_backup_snapshot_must_not_stale_restore_or_profile_removal`) | **YES (active shared cause)** |
//! | `crates/openusage-storage/src/restore_state.rs:9-47` | `StorageRevision` (`:12` `total_changes`, `:17-25` `PartialEq`, `:30-46` `matches` checking `scope`, `main.data_version`, `connection.total_changes()`, `main.schema_version`, `main.user_version`) | Compares connection-wide `total_changes()` instead of `main`-only writes, so attached-DB `DELETE`/`UPDATE`s invalidate the token (`main_database_mutations_still_fail_stale_control`, `populated_stripped_tables_with_main_mutation_still_fail_stale_control`) | **YES (shared comparison)** |
//! | `crates/openusage-storage/src/restore_state.rs:68-129` | `Storage::restore_state` (`:116` reads `transaction.total_changes()`) | Captures connection-wide `total_changes()` | **YES (shared capture)** |
//! | `crates/openusage-storage/src/restore_apply.rs:114-133` | `Storage::restore_home_mappings` (`:123` `expected.matches`) | Fails `Err(RestoreError::StalePreview)` if `before.revision` crossed checkpoint/backup strip | **YES (downstream)** |
//! | `crates/openusage-storage/src/restore_apply.rs:135-177` | `Storage::replace_records_from_backup` (`:135`), `replace_records_from_checkpoint` (`:145`), `replace_records` (`:154`, `:174` `expected.matches`) | Fails `Err(RestoreError::StalePreview)` if `before.revision` crossed checkpoint/backup strip | **YES (downstream)** |
//! | `crates/openusage-storage/src/profile_removal.rs:64-82` | `Storage::remove_profile` (`:78` `expected.matches`) | Fails `Err(ProfileRemovalError::StaleTarget)` if `before.revision` crossed checkpoint/backup strip | **YES (downstream)** |
//! | `crates/openusage-storage/src/backup_validation.rs:269` | `trusted_memory_copy` (`SQLITE_LIMIT_ATTACHED = 0`) | Separate fresh in-memory `Connection`; does not touch live connection | No |
//! | `crates/openusage-storage/src/application_export.rs:125` | `write_application_export` | Reads `main` only; no ATTACH, no DML | No |
//! | `desktop/src-tauri/src/restore.rs:161-215` | `restore::prepare` (`:171` `restore_state`, `:190` `require_unchanged`, `:198` `save_checkpoint`) | Fails `Err(CommandError::StaleRestorePreview)` via `save_checkpoint` | **YES** |
//! | `desktop/src-tauri/src/restore.rs:354-452` | `restore::prepare_checkpoint` (`:363` `restore_state`, `:430` `require_unchanged`, `:431` `save_checkpoint`) | Fails `Err(CommandError::StaleRestorePreview)` via `save_checkpoint` | **YES** |
//! | `desktop/src-tauri/src/restore.rs:544-586` | `restore::save_checkpoint` (`:570` `create_encrypted_checkpoint`, `:573` `require_unchanged(before, storage)?`) | Immediately compares `before.revision` after `create_encrypted_checkpoint` -> `CommandError::StaleRestorePreview` (`private_sync_*`, `sharing_receipts_row_*`, `multipart_private_sync_queue_*`) | **YES (desktop failure site)** |
//! | `desktop/src-tauri/src/restore.rs:617-669` | `restore::apply` (`:623-625` compares `current.revision != prepared.revision`, `:665` `require_unchanged` on failure) | Cached `prepared.revision` crosses commands: `prepare_restore_preview` -> `Workspace::backup_snapshot[_with_names]` -> `apply_restore` fails `StaleRestorePreview` when `project_consents` or unconsented project rows exist (`desktop_interleaved_backup_snapshot_must_not_stale_restore_or_profile_removal`) | **YES (interleaved backup)** |
//! | `desktop/src-tauri/src/restore.rs:882` | `HeldPath::require_unchanged` | Separate file-identity/stat check (dev/ino/len/mtime/ctime), not `StorageRevision` | No (separate check) |
//! | `desktop/src-tauri/src/restore.rs:965-973` | `restore::require_unchanged` | Compares `before.revision != storage.restore_state()?.revision` | **YES (via `StorageRevision`)** |
//! | `desktop/src-tauri/src/workspace.rs:621-641` | `Workspace::backup_snapshot`, `backup_snapshot_with_names` (called by `desktop/src-tauri/src/main.rs:847-849`) | Calls `backup_snapshot_for_file`, which strips attached `openusage_backup` and breaks cached revisions held by `restore_preview`, `profile_removal`, and provider bindings | **YES (active desktop caller)** |
//! | `desktop/src-tauri/src/workspace.rs:869-940` | `Workspace::prepare_restore_preview` (`:879-885`), `prepare_checkpoint_restore_preview` (`:893`), `apply_restore` (`:909,920`) | Public entrypoints into `restore::prepare` / `prepare_checkpoint` / `apply`; cached revision crosses commands and fails on interleaved backup or checkpoint strip | **YES (preview & apply)** |
//! | `desktop/src-tauri/src/workspace/profile_removal.rs:67-71,107-110` | `Workspace::prepare_profile_removal` (`:71` caches `revision`), `apply_profile_removal` (`:109` compares `current.revision != prepared.revision`) | Cached revision crosses commands: `prepare_profile_removal` -> `Workspace::backup_snapshot[_with_names]` -> `apply_profile_removal` fails `StaleProfileRemoval` (`desktop_interleaved_backup_snapshot_must_not_stale_restore_or_profile_removal`) | **YES (interleaved backup)** |
//! | `desktop/src-tauri/src/provider.rs:217`, `desktop/src-tauri/src/workspace.rs:980-992,1197-1215` | `ProfileBinding.revision`, `require_provider_binding` / `require_provider_binding_for` (`:1215` checks `&state.revision != revision`) | Revision survives across owned provider jobs; an interleaved backup forces the fallback profile/home re-check path (no direct stale failure unless profile/home changed) | **YES (mismatch fallback)** |
//! | `desktop/src-tauri/src/workspace/multi_provider.rs:45`, `connections.rs:1348`, `monitoring/virtual_time.rs:423` | Short-lived `restore_state` / `restore_home_mappings` / `remove_profile` | No checkpoint/backup call between capture and check | No |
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
use openusage_locallogs::{AgentPeriod, AgentSession, ModelDetail, TokenDetails, UsagePeriod};
use openusage_storage::{
    BackupSnapshot, CURRENT_SCHEMA_VERSION, GroupedLocalScan, LocalSessionScan, LocalUsageRow,
    LocalUsageScan, LocalUsageSession, LogConsent, ProfileAuthMode, ProfileHistoryChoice,
    ProfileProvider, ProfileRemovalError, ProfileRemovalRequest, ProjectDay, ProjectName,
    ProjectScan, RestoreError, RestoreHomeMapping, Storage, StorageError, Theme,
};
use rusqlite::{Connection, OpenFlags};
use std::{
    cell::RefCell,
    collections::{BTreeMap, BTreeSet},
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
    // `conn` is a separate idle observer connection (not `Storage`'s connection), so checking
    // its `total_changes()` confirms only that no write went through `conn` itself.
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
    // Note: external DDL also bumps SQLite's main.data_version, so this proves fail-closed
    // rejection rather than isolating schema_version cookie comparison from data_version.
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
    // Note: writing main.user_version from another connection also bumps main.data_version, so
    // this proves fail-closed refusal rather than isolating user_version from data_version.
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

    // Case C: capture -> same-conn write -> populated checkpoint -> reuse old token.
    // Defeats a fix that resets same-connection write accounting at checkpoint time.
    let before_pre_ckpt = storage
        .restore_state()
        .expect("before pre-checkpoint write");
    storage
        .set_theme(Theme::Dark)
        .expect("same-conn write pre-checkpoint");
    storage
        .create_encrypted_checkpoint(&fixture.direct_dir.join("anti-bypass-c.sqlite"))
        .expect("checkpoint c");
    assert_ne!(
        storage
            .restore_state()
            .expect("after pre-ckpt write")
            .revision,
        before_pre_ckpt.revision
    );
    assert_eq!(
        storage.restore_home_mappings(&before_pre_ckpt.revision),
        Err(RestoreError::StalePreview)
    );
    assert_eq!(
        storage.replace_records_from_backup(
            &fixture.incoming_archive.bytes,
            fixture.incoming_archive.schema_version,
            &before_pre_ckpt.revision,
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
            &before_pre_ckpt.revision,
        ),
        Err(ProfileRemovalError::StaleTarget)
    );

    // Case D: capture -> same-conn write -> populated backup_snapshot_for_file(false) -> reuse
    // old token (with active/inactive projects and attribution also populated).
    seed_active_and_inactive_projects(&mut storage, &fixture.direct_dir);
    let before_pre_backup = storage.restore_state().expect("before pre-backup write");
    storage
        .set_theme(Theme::Light)
        .expect("same-conn write pre-backup");
    let _ = storage
        .backup_snapshot_for_file(false)
        .expect("backup_snapshot_for_file(false) in anti-bypass case d");
    assert_ne!(
        storage
            .restore_state()
            .expect("after pre-backup write")
            .revision,
        before_pre_backup.revision
    );
    assert_eq!(
        storage.restore_home_mappings(&before_pre_backup.revision),
        Err(RestoreError::StalePreview)
    );
    assert_eq!(
        storage.replace_records_from_backup(
            &fixture.incoming_archive.bytes,
            fixture.incoming_archive.schema_version,
            &before_pre_backup.revision,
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
            &before_pre_backup.revision,
        ),
        Err(ProfileRemovalError::StaleTarget)
    );
}

#[derive(Clone, Debug, Eq, PartialEq)]
struct ProjectSnapshotCounts {
    project_consents: i64,
    projects: i64,
    project_sessions: i64,
    project_days: i64,
    session_project_names: i64,
    record_projects: i64,
    claude_group_id: Option<String>,
}

fn project_snapshot_counts(conn: &Connection) -> ProjectSnapshotCounts {
    let claude_pid = "c".repeat(64);
    let claude_group_id = conn
        .query_row(
            "SELECT group_id FROM projects WHERE id=?1",
            [&claude_pid],
            |row| row.get::<_, String>(0),
        )
        .ok();
    ProjectSnapshotCounts {
        project_consents: table_count(conn, "project_consents"),
        projects: table_count(conn, "projects"),
        project_sessions: table_count(conn, "project_sessions"),
        project_days: table_count(conn, "project_days"),
        session_project_names: conn
            .query_row(
                "SELECT count(*) FROM local_usage_sessions WHERE project_name IS NOT NULL",
                [],
                |row| row.get(0),
            )
            .expect("count session project_name"),
        record_projects: conn
            .query_row(
                "SELECT count(*) FROM local_usage_records WHERE project IS NOT NULL",
                [],
                |row| row.get(0),
            )
            .expect("count record project"),
        claude_group_id,
    }
}

/// Seeds active `"claude"` (consent ON, project/session/day + raw `local_usage_sessions.project_name`),
/// revoked `"codex"` (consent OFF, retained inactive project/session/day + raw `project_name`,
/// originally linked as the group lead of `"claude"` so `temp.new_leads` + `UPDATE projects` runs
/// when `"codex"` is stripped), and ungranted `"pi"` (raw `local_usage_records.project`).
fn seed_active_and_inactive_projects(storage: &mut Storage, root: &Path) -> ProjectSnapshotCounts {
    let claude_pid = "c".repeat(64);
    let codex_pid = "d".repeat(64);

    let claude_src = storage
        .set_log_source(
            "claude",
            root.join("proj-claude-logs").to_str().expect("utf8 path"),
            LogConsent::Granted,
            NOW_UTC,
        )
        .expect("grant claude log source");
    storage
        .grant_projects("claude", None, &|_| None, NOW_UTC)
        .expect("grant claude projects");
    let claude_grant = storage.project_consents().expect("consents")["claude"].clone();
    let claude_rows = [LocalUsageRow {
        local_date: TODAY.into(),
        tool: "claude".into(),
        model: "cedar".into(),
        input_tokens: 100,
        output_tokens: 0,
        cache_write_tokens: 0,
        cache_read_tokens: 0,
        total_tokens: 100,
        estimated_value_usd_micros: None,
    }];
    let claude_sessions = [LocalUsageSession {
        tool: "claude".into(),
        session_key: "claude-session-1".into(),
        project_name: Some("raw-claude-proj".into()),
        start_utc: Some("2026-12-19T08:00:00.000Z".into()),
        end_utc: "2026-12-19T09:00:00.000Z".into(),
        input_tokens: 100,
        output_tokens: 0,
        cache_write_tokens: 0,
        cache_read_tokens: 0,
        reasoning_tokens: None,
        total_tokens: 100,
        estimated_value_usd_micros: None,
    }];
    let claude_scan = ProjectScan {
        grant_id: claude_grant,
        names: vec![ProjectName {
            id: claude_pid.clone(),
            alias: "Active Claude".into(),
        }],
        sessions: vec![("claude-session-1".into(), Some(claude_pid.clone()))],
        days: Some(vec![ProjectDay {
            project_id: claude_pid.clone(),
            local_date: TODAY.into(),
            model: "cedar".into(),
            input_tokens: 100,
            output_tokens: 0,
            cache_write_tokens: 0,
            cache_read_tokens: 0,
            total_tokens: 100,
            estimated_value_usd_micros: None,
        }]),
    };
    storage
        .save_complete_local_scan_with_projects(
            &LocalUsageScan {
                log_source_ids: std::slice::from_ref(&claude_src.id),
                scanner_version: "20.0.48",
                time_zone: "UTC",
                since: None,
                scanned_at_utc: NOW_UTC,
                rows: &claude_rows,
            },
            &LocalSessionScan {
                log_source_id: &claude_src.id,
                scanner_version: "20.0.48",
                scanned_at_utc: NOW_UTC,
                sessions: &claude_sessions,
            },
            None,
            &BTreeMap::new(),
            &[],
            Some(("claude", &claude_scan)),
        )
        .expect("save active claude scan with projects");

    let codex_src = storage
        .set_log_source(
            "codex",
            root.join("proj-codex-logs").to_str().expect("utf8 path"),
            LogConsent::Granted,
            NOW_UTC,
        )
        .expect("grant codex log source");
    storage
        .grant_projects("codex", None, &|_| None, NOW_UTC)
        .expect("grant codex projects");
    let codex_grant = storage.project_consents().expect("consents")["codex"].clone();
    let codex_rows = [LocalUsageRow {
        local_date: TODAY.into(),
        tool: "codex".into(),
        model: "oak".into(),
        input_tokens: 200,
        output_tokens: 0,
        cache_write_tokens: 0,
        cache_read_tokens: 0,
        total_tokens: 200,
        estimated_value_usd_micros: None,
    }];
    let codex_sessions = [LocalUsageSession {
        tool: "codex".into(),
        session_key: "codex-session-1".into(),
        project_name: Some("raw-codex-proj".into()),
        start_utc: None,
        end_utc: "2026-12-19T09:00:00.000Z".into(),
        input_tokens: 200,
        output_tokens: 0,
        cache_write_tokens: 0,
        cache_read_tokens: 0,
        reasoning_tokens: None,
        total_tokens: 200,
        estimated_value_usd_micros: None,
    }];
    let codex_scan = ProjectScan {
        grant_id: codex_grant,
        names: vec![ProjectName {
            id: codex_pid.clone(),
            alias: "Inactive Codex".into(),
        }],
        sessions: vec![("codex-session-1".into(), Some(codex_pid.clone()))],
        days: Some(vec![ProjectDay {
            project_id: codex_pid.clone(),
            local_date: TODAY.into(),
            model: "oak".into(),
            input_tokens: 200,
            output_tokens: 0,
            cache_write_tokens: 0,
            cache_read_tokens: 0,
            total_tokens: 200,
            estimated_value_usd_micros: None,
        }]),
    };
    storage
        .save_complete_local_scan_with_projects(
            &LocalUsageScan {
                log_source_ids: std::slice::from_ref(&codex_src.id),
                scanner_version: "20.0.48",
                time_zone: "UTC",
                since: None,
                scanned_at_utc: NOW_UTC,
                rows: &codex_rows,
            },
            &LocalSessionScan {
                log_source_id: &codex_src.id,
                scanner_version: "20.0.48",
                scanned_at_utc: NOW_UTC,
                sessions: &codex_sessions,
            },
            None,
            &BTreeMap::new(),
            &[],
            Some(("codex", &codex_scan)),
        )
        .expect("save codex scan with projects");
    storage
        .link_projects(&codex_pid, &claude_pid)
        .expect("link claude onto codex group lead");
    storage
        .revoke_projects("codex")
        .expect("revoke codex projects to retain inactive rows");

    let pi_src = storage
        .set_log_source(
            "pi",
            root.join("proj-pi-logs").to_str().expect("utf8 path"),
            LogConsent::Granted,
            NOW_UTC,
        )
        .expect("grant pi log source");
    let pi_periods = [AgentPeriod {
        period: UsagePeriod::Day(TODAY.into()),
        total_tokens: 300,
        details: TokenDetails {
            input_tokens: Some(300),
            output_tokens: Some(0),
            cache_write_tokens: Some(0),
            cache_read_tokens: Some(0),
            reasoning_tokens: None,
        },
        estimated_value_micros: None,
        models: vec![],
    }];
    let pi_sessions = [AgentSession {
        session_key: "pi-session-1".into(),
        project: Some("raw-pi-proj".into()),
        first_activity_utc: Some("2026-12-19T08:00:00.000Z".into()),
        last_activity_utc: Some("2026-12-19T09:00:00.000Z".into()),
        total_tokens: 300,
        details: TokenDetails {
            input_tokens: Some(300),
            output_tokens: Some(0),
            cache_write_tokens: Some(0),
            cache_read_tokens: Some(0),
            reasoning_tokens: None,
        },
        estimated_value_micros: None,
        models: vec![],
    }];
    storage
        .save_grouped_local_scan(&GroupedLocalScan {
            tool: "pi",
            source_ids: std::slice::from_ref(&pi_src.id),
            time_zone: Some("UTC"),
            scanner_version: "20.0.48",
            observed_at_utc: NOW_UTC,
            periods: &pi_periods,
            sessions: Some(&pi_sessions),
        })
        .expect("save ungranted pi grouped scan with raw record project");

    ProjectSnapshotCounts {
        project_consents: 1,
        projects: 2,
        project_sessions: 2,
        project_days: 2,
        session_project_names: 2,
        record_projects: 1,
        claude_group_id: Some(codex_pid),
    }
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
    // Shared root cause (`crates/openusage-storage/src/lib.rs:545-546`,
    // `crates/openusage-storage/src/projects.rs:217-228,248-263`):
    // `copy_records` runs DELETE/UPDATE on attached `openusage_backup`, incrementing live
    // `connection.total_changes()` when sync, receipt, consent, project, or attribution rows exist.
    let claude_pid = "c".repeat(64);
    let mut failures = Vec::new();
    for (tag, setup) in [
        ("backup_sync_state", 0u8),
        ("backup_sync_parts", 1u8),
        ("backup_sharing_receipt", 2u8),
        ("backup_projects_as_saved", 3u8),
        ("backup_projects_file_false", 4u8),
        ("backup_projects_file_true", 5u8),
    ] {
        let fixture = Fixture::new(tag);
        let mut storage = fixture.open_storage();
        let expected_live_projects = match setup {
            0 => {
                seed_private_sync_state(&mut storage);
                None
            }
            1 => {
                let conn = fixture.open_encrypted_conn();
                seed_private_sync_parts_only(&conn);
                None
            }
            2 => {
                seed_sharing_receipt(&mut storage);
                None
            }
            3 | 4 | 5 => Some(seed_active_and_inactive_projects(
                &mut storage,
                &fixture.direct_dir,
            )),
            _ => unreachable!(),
        };

        let live_conn = fixture.open_encrypted_conn();
        if let Some(expected_live) = &expected_live_projects {
            assert_eq!(
                &project_snapshot_counts(&live_conn),
                expected_live,
                "{tag}: live project setup"
            );
        }

        let before = storage.restore_state().expect("before");
        let snapshot = match setup {
            4 => storage
                .backup_snapshot_for_file(false)
                .expect("backup_snapshot_for_file(false)"),
            5 => storage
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
        match setup {
            3 => assert_eq!(
                project_snapshot_counts(&snap_conn),
                ProjectSnapshotCounts {
                    project_consents: 0,
                    projects: 2,
                    project_sessions: 2,
                    project_days: 2,
                    session_project_names: 2,
                    record_projects: 1,
                    claude_group_id: Some("d".repeat(64)),
                },
                "{tag}: backup_snapshot must strip consents and retain saved project records"
            ),
            4 => assert_eq!(
                project_snapshot_counts(&snap_conn),
                ProjectSnapshotCounts {
                    project_consents: 0,
                    projects: 0,
                    project_sessions: 0,
                    project_days: 0,
                    session_project_names: 0,
                    record_projects: 0,
                    claude_group_id: None,
                },
                "{tag}: backup_snapshot_for_file(false) must strip all project rows and raw attribution (OU-DATA-027)"
            ),
            5 => assert_eq!(
                project_snapshot_counts(&snap_conn),
                ProjectSnapshotCounts {
                    project_consents: 0,
                    projects: 1,
                    project_sessions: 1,
                    project_days: 1,
                    session_project_names: 1,
                    record_projects: 0,
                    claude_group_id: Some(claude_pid.clone()),
                },
                "{tag}: backup_snapshot_for_file(true) must keep only consented tool rows, repoint group_id, and clear unconsented attribution (OU-DATA-027)"
            ),
            _ => assert_eq!(table_count(&snap_conn, "project_consents"), 0),
        }

        // Live database must retain every consent, project, day, session, link, and raw field.
        if let Some(expected_live) = &expected_live_projects {
            assert_eq!(
                &project_snapshot_counts(&live_conn),
                expected_live,
                "{tag}: live project rows must remain unchanged after copy"
            );
        }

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

#[test]
fn desktop_interleaved_backup_snapshot_must_not_stale_restore_or_profile_removal() {
    // Active desktop interleaving (not latent): `create_encrypted_checkpoint` leaves
    // `project_consents` and saved project rows intact, while `Workspace::backup_snapshot[_with_names]`
    // strips them from attached `openusage_backup`, falsely invalidating cached revisions in
    // `restore_preview` (`workspace.rs:879-885,920`, `restore.rs:625`) and `profile_removal`
    // (`workspace/profile_removal.rs:71,109`).
    let mut failures = Vec::new();
    for (tag, restore_path, with_names) in [
        ("restore_interleaved_backup_false", true, false),
        ("restore_interleaved_backup_true", true, true),
        ("profile_removal_interleaved_backup_false", false, false),
        ("profile_removal_interleaved_backup_true", false, true),
    ] {
        let mut fixture = Fixture::new(tag);
        let mut storage = fixture.open_storage();
        let expected_live = seed_active_and_inactive_projects(&mut storage, &fixture.direct_dir);
        drop(storage);
        let live_conn = fixture.open_encrypted_conn();
        assert_eq!(stripped_counts(&live_conn), StrippedCounts::EMPTY);
        assert_eq!(project_snapshot_counts(&live_conn), expected_live);

        if restore_path {
            let preview = fixture
                .ws
                .prepare_restore_preview(
                    &fixture.backup_dir,
                    &fixture.archive_file,
                    Zeroizing::new(PASSWORD.to_owned()),
                )
                .expect("prepare_restore_preview succeeds with empty sync/receipt tables");
            let snapshot = if with_names {
                fixture
                    .ws
                    .backup_snapshot_with_names()
                    .expect("backup_snapshot_with_names")
            } else {
                fixture.ws.backup_snapshot().expect("backup_snapshot")
            };
            drop(snapshot);
            assert_eq!(
                project_snapshot_counts(&live_conn),
                expected_live,
                "{tag}: interleaved backup must leave live project rows unchanged"
            );
            if let Err(err) = fixture.ws.apply_restore(&preview.preview_id, true) {
                failures.push(format!(
                    "{tag}: apply_restore after interleaved backup returned {err:?}"
                ));
            }
        } else {
            let preview = fixture
                .ws
                .prepare_profile_removal(
                    &fixture.profile_id,
                    openusage_desktop::workspace::ProfileHistoryChoice::Archive,
                )
                .expect("prepare_profile_removal succeeds");
            let snapshot = if with_names {
                fixture
                    .ws
                    .backup_snapshot_with_names()
                    .expect("backup_snapshot_with_names")
            } else {
                fixture.ws.backup_snapshot().expect("backup_snapshot")
            };
            drop(snapshot);
            assert_eq!(
                project_snapshot_counts(&live_conn),
                expected_live,
                "{tag}: interleaved backup must leave live project rows unchanged"
            );
            if let Err(err) = fixture.ws.apply_profile_removal(
                &preview.approval_id,
                &fixture.profile_id,
                openusage_desktop::workspace::ProfileHistoryChoice::Archive,
                true,
            ) {
                failures.push(format!(
                    "{tag}: apply_profile_removal after interleaved backup returned {err:?}"
                ));
            }
        }
    }
    assert!(
        failures.is_empty(),
        "desktop interleaved backup revision defect(s):\n{}",
        failures.join("\n")
    );
}
