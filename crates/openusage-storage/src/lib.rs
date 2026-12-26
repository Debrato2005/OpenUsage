use rusqlite::{Connection, OpenFlags, OptionalExtension, TransactionBehavior};
use std::{fmt, fs, path::Path, sync::Arc, time::Duration};
use zeroize::Zeroizing;

mod adapters;
pub mod agent_activity;
mod identity;
pub use identity::{
    CombinedAccount, CombinedAccountsSummary, LogAllocation, ProfileIdentityInput,
    local_log_provider, provider_family, valid_account_id,
};
mod usage_evidence;
pub use usage_evidence::{
    CacheHitReason, ChannelCostSummary, MoneyAmount, NormalizedObservation, RawUsageObservation,
    UsageCostSummary, UsageEvidenceBatch, UsageEvidenceSummary, UsageModelSummary, UsagePriceEntry,
    UsageToolSummary, compute_cache_hit_rate, normalize_observation,
};
pub mod pace;
pub use adapters::{
    AdapterChangeRecord, BalanceEntryInput, BalanceEntryRecord, ProfileBalanceRecord,
    valid_decimal_string,
};
mod backup_validation;
mod checkpoint;
pub mod keywrap;
pub mod workbench;
pub use backup_validation::{
    BackupContentSummary, BackupValidationError, validate_backup_snapshot,
    validate_native_restore_snapshot,
};
pub use checkpoint::{CheckpointError, CheckpointMetadata, CheckpointVerification};
mod time_zone;
pub use time_zone::valid_time_zone;
mod leaderboard;
mod local_logs;
mod local_periods;
mod local_usage_read;
pub use leaderboard::BoardUploadError;
pub use local_logs::{
    LocalHourScan, LocalLogError, LocalSessionScan, LocalUsageCoverage, LocalUsageDay,
    LocalUsageDifference, LocalUsageHour, LocalUsageRow, LocalUsageScan, LocalUsageScanSummary,
    LocalUsageSession, LogConsent, LogSource, SavedLocalHour, SavedLocalSession,
};
pub use local_periods::{
    GroupedLocalScan, LocalScanDifference, LocalScanProvenance, LocalToolScope, LocalUsageKey,
    SavedGroupedSession, SavedLocalPeriod,
};
pub use local_usage_read::{
    GroupedUsageRead, LegacyUsageRead, LocalModelTotal, LocalPeriodTotal, LocalTokenDetails,
    LocalUsageRead, LocalUsageSnapshot, LocalUsageWindow,
};
mod currency_scales;
pub mod private_sync;
#[cfg(test)]
mod private_sync_tests;
mod profile_removal;
mod profiles;
pub use profile_removal::{
    ProfileHistoryChoice, ProfileRemovalError, ProfileRemovalOutcome, ProfileRemovalRequest,
};
pub mod sign_in;
mod subscriptions;
pub use profiles::{
    ProfileAuthMode, ProfileConnectionState, ProfileEnvironment, ProfileError, ProfileProvider,
    ProfileSummary,
};
pub use subscriptions::{
    SubscriptionError, SubscriptionInput, SubscriptionInterval, SubscriptionPage,
    SubscriptionRecord, subscription_currencies,
};
mod quota;
mod reading_evidence;
mod reading_views;
pub use reading_evidence::{
    EvidenceLocation, EvidenceMethod, EvidenceUnusedField, ReadingEvidenceAvailability,
    ReadingEvidenceCheck, ReadingEvidenceContext, ReadingEvidenceCoverage, ReadingEvidenceInput,
    ReadingEvidenceRecord, ReadingEvidenceTarget, ResponseEvidenceInput,
};
pub use reading_views::{
    AuditedActivityDay, AuditedHistoryEntry, CurrentActivityView, CurrentQuotaView, ReadingAudit,
};
mod quota_history;
pub use quota_history::QuotaHistoryPage;
mod alerts;
mod operational_alerts;
mod reset_notifications;
mod threshold_alerts;
pub use operational_alerts::{
    OperationalAlertEvent, OperationalAlertHistory, OperationalAlertKind,
    OperationalAlertPreferences, OperationalFailure, OperationalFailureKind,
    OperationalNotification, PendingNotification,
};
pub use reset_notifications::{
    AlertQuietHours, NotificationOutcome, ResetAlertOverride, ResetAlertPreferences,
    ResetNotification,
};
pub use threshold_alerts::ThresholdAlertPreferences;
mod quota_resets;
mod quota_validation;
pub use alerts::{AlertDeliveryState, AlertEvent, AlertHistory};
pub use quota::*;
pub use quota_resets::{QuotaResetAssessment, QuotaResetState, QuotaWindowRole};
mod collection;
pub use collection::{CollectionCommit, ReadingTransaction};
mod activity;
pub use activity::*;
mod activity_history;
pub use activity_history::ActivityHistoryPage;
mod projects;
pub use projects::{
    ProjectDay, ProjectName, ProjectScan, SavedNames, SavedProject, SavedProjectDay,
    SavedProjectSession, SavedProjects, valid_project_alias,
};
mod readings_export;
pub use readings_export::{
    CombinedExport, ExportError, READINGS_COLUMNS, ReadingsExport, is_readings_csv_numeric_value,
};
mod local_usage_export;
pub use local_usage_export::{LOCAL_USAGE_COLUMNS, LocalUsageExport, LocalUsageExportFilter};
mod application_export;
pub mod mcp_grants;
pub use application_export::{ApplicationExportError, ApplicationExportSummary};
mod restore_apply;
pub use restore_apply::{
    CheckpointRestoreMetadata, RestoreError, RestoreHomeMapping, RestoreInputMetadata,
    validate_checkpoint_restore_input, validate_restore_input,
};
#[cfg(all(test, unix))]
mod restore_crash;
mod restore_state;
pub use restore_state::{RestoreState, StorageRevision};

const MIGRATIONS: &[&str] = &[
    include_str!("schema.sql"),
    include_str!("schema_v2.sql"),
    include_str!("schema_v3.sql"),
    include_str!("schema_v4.sql"),
    include_str!("schema_v5.sql"),
    include_str!("schema_v6.sql"),
    include_str!("schema_v7.sql"),
    include_str!("schema_v8.sql"),
    include_str!("schema_v9.sql"),
    include_str!("schema_v10.sql"),
    include_str!("schema_v11.sql"),
    include_str!("schema_v12.sql"),
    include_str!("schema_v13.sql"),
    include_str!("schema_v14.sql"),
    include_str!("schema_v15.sql"),
    include_str!("schema_v16.sql"),
    include_str!("schema_v17.sql"),
    include_str!("schema_v18.sql"),
    include_str!("schema_v19.sql"),
    include_str!("schema_v20.sql"),
    include_str!("schema_v21.sql"),
    include_str!("schema_v22.sql"),
    include_str!("schema_v23.sql"),
    include_str!("schema_v24.sql"),
    include_str!("schema_v25.sql"),
    include_str!("schema_v26.sql"),
    include_str!("schema_v27.sql"),
    include_str!("schema_v28.sql"),
    include_str!("schema_v29.sql"),
    include_str!("schema_v30.sql"),
    include_str!("schema_v31.sql"),
    include_str!("schema_v32.sql"),
];
pub const CURRENT_SCHEMA_VERSION: u32 = MIGRATIONS.len() as u32;
const MAX_BACKUP_SNAPSHOT_SIZE: u64 = 5 * 1024 * 1024 * 1024;

/// All records from the current schema, without credential homes, key files, or retained evidence.
/// The SQLite image exists only in Rust memory. Feed it directly to the authenticated archive codec.
pub struct BackupSnapshot {
    pub schema_version: u32,
    pub bytes: Zeroizing<Vec<u8>>,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Theme {
    System,
    Light,
    Dark,
}

impl Theme {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::System => "system",
            Self::Light => "light",
            Self::Dark => "dark",
        }
    }
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct StorageMetadata {
    pub schema_version: u32,
    pub profile_count: u32,
    pub theme: Theme,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum StorageError {
    InvalidPath,
    InvalidAlertPreferences,
    InvalidAlertEvidence,
    CreateFailed,
    OpenFailed,
    EncryptionUnavailable,
    UnlockFailed,
    ConfigurationFailed,
    UnsupportedSchema,
    MigrationFailed,
    ReadFailed,
    WriteFailed,
    SnapshotFailed,
    SnapshotTooLarge,
}

impl fmt::Display for StorageError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::InvalidAlertEvidence => {
                "The alert evidence does not match the current account operation."
            }
            Self::InvalidAlertPreferences => {
                "Use valid alert preferences and an available IANA time zone."
            }
            Self::InvalidPath => {
                "Use a regular database file inside a private application directory."
            }
            Self::CreateFailed => {
                "The database could not be created. Existing files were preserved."
            }
            Self::OpenFailed => "The existing database could not be opened. No database was reset.",
            Self::EncryptionUnavailable => "SQLCipher 4 encryption is unavailable.",
            Self::UnlockFailed => {
                "The database could not be unlocked. Keep the database and recover its key."
            }
            Self::ConfigurationFailed => {
                "The database could not enable the required storage protections."
            }
            Self::UnsupportedSchema => "This database requires a newer version of OpenUsage.",
            Self::MigrationFailed => {
                "The database migration failed. The previous data was preserved."
            }
            Self::ReadFailed => "The database records could not be read.",
            Self::WriteFailed => "The database change could not be saved.",
            Self::SnapshotFailed => "The database backup snapshot could not be created.",
            Self::SnapshotTooLarge => {
                "The database backup snapshot exceeds the 5 GiB restored-size limit."
            }
        })
    }
}

impl std::error::Error for StorageError {}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum ReadOnlyOpenError {
    OlderSchema,
    NewerSchema,
    Storage(StorageError),
}

impl fmt::Display for ReadOnlyOpenError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::OlderSchema => f.write_str("Open the desktop app once to update the saved data."),
            Self::NewerSchema => {
                f.write_str("This database requires a newer version of OpenUsage.")
            }
            Self::Storage(error) => error.fmt(f),
        }
    }
}

impl std::error::Error for ReadOnlyOpenError {}

pub struct Storage {
    connection: Connection,
    revision_scope: Arc<()>,
}

impl Storage {
    /// The caller must first protect the random key with the OS store or passphrase wrapper.
    /// The caller must select its managed local application directory outside cloud-sync folders.
    pub fn create(path: &Path, key: &[u8; 32]) -> Result<Self, StorageError> {
        validate_path(path)?;
        let mut options = fs::OpenOptions::new();
        options.read(true).write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let file = options.open(path).map_err(|_| StorageError::CreateFailed)?;
        drop(file);
        Self::connect(path, key)
    }

    /// Opening never creates, replaces, repairs, or deletes a database.
    pub fn open(path: &Path, key: &[u8; 32]) -> Result<Self, StorageError> {
        validate_path(path)?;
        let metadata = fs::symlink_metadata(path).map_err(|_| StorageError::OpenFailed)?;
        if !metadata.is_file() || metadata.len() == 0 {
            return Err(StorageError::OpenFailed);
        }
        Self::connect(path, key)
    }

    /// Opens an existing database for reading only: no migration and no write (OU-CLI-002).
    /// A database at another schema version is refused, so only the desktop app migrates it.
    pub fn open_read_only(path: &Path, key: &[u8; 32]) -> Result<Self, StorageError> {
        Self::open_read_only_checked(path, key).map_err(|error| match error {
            ReadOnlyOpenError::OlderSchema | ReadOnlyOpenError::NewerSchema => {
                StorageError::UnsupportedSchema
            }
            ReadOnlyOpenError::Storage(error) => error,
        })
    }

    /// Opens an existing database for reading only, distinguishing older and newer schemas.
    /// Neither mismatch migrates or modifies the database (OU-CLI-002, OU-REL-009).
    pub fn open_read_only_checked(path: &Path, key: &[u8; 32]) -> Result<Self, ReadOnlyOpenError> {
        use std::cmp::Ordering;
        validate_path(path).map_err(ReadOnlyOpenError::Storage)?;
        let metadata = fs::symlink_metadata(path)
            .map_err(|_| ReadOnlyOpenError::Storage(StorageError::OpenFailed))?;
        if !metadata.is_file() || metadata.len() == 0 {
            return Err(ReadOnlyOpenError::Storage(StorageError::OpenFailed));
        }
        let text = path
            .to_str()
            .ok_or(ReadOnlyOpenError::Storage(StorageError::InvalidPath))?;
        let mut uri = String::from("file:");
        for byte in text.bytes() {
            if byte.is_ascii_alphanumeric() || b"/._-~".contains(&byte) {
                uri.push(byte as char);
            } else {
                uri.push_str(&format!("%{byte:02X}"));
            }
        }
        uri.push_str("?mode=ro");
        // With the app closed there is no WAL. An immutable open then creates no -shm or -wal file.
        // If the app starts during the read, SQLCipher's page check fails rather than give old data.
        if !Path::new(&format!("{text}-wal")).exists() {
            uri.push_str("&immutable=1");
        }
        let flags = OpenFlags::SQLITE_OPEN_READ_ONLY
            | OpenFlags::SQLITE_OPEN_NO_MUTEX
            | OpenFlags::SQLITE_OPEN_NOFOLLOW
            | OpenFlags::SQLITE_OPEN_URI;
        start_sqlcipher();
        let connection = Connection::open_with_flags(&uri, flags)
            .map_err(|_| ReadOnlyOpenError::Storage(StorageError::OpenFailed))?;
        match unlock(&connection, key)
            .map_err(ReadOnlyOpenError::Storage)?
            .cmp(&CURRENT_SCHEMA_VERSION)
        {
            Ordering::Less => return Err(ReadOnlyOpenError::OlderSchema),
            Ordering::Greater => return Err(ReadOnlyOpenError::NewerSchema),
            Ordering::Equal => {}
        }
        connection
            .busy_timeout(Duration::from_millis(5000))
            .and_then(|()| connection.pragma_update(None, "query_only", true))
            .and_then(|()| connection.pragma_update(None, "temp_store", "MEMORY"))
            .map_err(|_| ReadOnlyOpenError::Storage(StorageError::ConfigurationFailed))?;
        Ok(Self {
            connection,
            revision_scope: Arc::new(()),
        })
    }

    /// Keeps several reads on one committed snapshot of a query-only connection.
    /// The callback must not open another transaction. It cannot write through this connection.
    pub fn read_snapshot<T>(&self, read: impl FnOnce(&Self) -> T) -> Result<T, StorageError> {
        let query_only: bool = self
            .connection
            .query_row("PRAGMA query_only", [], |row| row.get(0))
            .map_err(|_| StorageError::ReadFailed)?;
        if !query_only {
            return Err(StorageError::ReadFailed);
        }
        let transaction = self
            .connection
            .unchecked_transaction()
            .map_err(|_| StorageError::ReadFailed)?;
        let result = read(self);
        transaction.commit().map_err(|_| StorageError::ReadFailed)?;
        Ok(result)
    }

    fn connect(path: &Path, key: &[u8; 32]) -> Result<Self, StorageError> {
        let flags = OpenFlags::SQLITE_OPEN_READ_WRITE
            | OpenFlags::SQLITE_OPEN_NO_MUTEX
            | OpenFlags::SQLITE_OPEN_NOFOLLOW
            | OpenFlags::SQLITE_OPEN_URI;
        start_sqlcipher();
        let mut connection =
            Connection::open_with_flags(path, flags).map_err(|_| StorageError::OpenFailed)?;
        if unlock(&connection, key)? as usize > MIGRATIONS.len() {
            return Err(StorageError::UnsupportedSchema);
        }

        connection
            .busy_timeout(Duration::from_millis(5000))
            .and_then(|()| connection.pragma_update(None, "foreign_keys", true))
            .and_then(|()| connection.pragma_update(None, "synchronous", "FULL"))
            .and_then(|()| connection.pragma_update(None, "temp_store", "MEMORY"))
            .map_err(|_| StorageError::ConfigurationFailed)?;
        let journal: String = connection
            .query_row("PRAGMA journal_mode=WAL", [], |row| row.get(0))
            .map_err(|_| StorageError::ConfigurationFailed)?;
        let foreign_keys: bool = connection
            .pragma_query_value(None, "foreign_keys", |row| row.get(0))
            .map_err(|_| StorageError::ConfigurationFailed)?;
        let synchronous: i64 = connection
            .pragma_query_value(None, "synchronous", |row| row.get(0))
            .map_err(|_| StorageError::ConfigurationFailed)?;
        let busy_timeout: i64 = connection
            .pragma_query_value(None, "busy_timeout", |row| row.get(0))
            .map_err(|_| StorageError::ConfigurationFailed)?;
        let memory_security: String = connection
            .pragma_query_value(None, "cipher_memory_security", |row| row.get(0))
            .map_err(|_| StorageError::ConfigurationFailed)?;
        let temporary_storage: i64 = connection
            .pragma_query_value(None, "temp_store", |row| row.get(0))
            .map_err(|_| StorageError::ConfigurationFailed)?;
        if journal != "wal"
            || !foreign_keys
            || synchronous != 2
            || busy_timeout != 5000
            || memory_security != "1"
            || temporary_storage != 2
        {
            return Err(StorageError::ConfigurationFailed);
        }
        migrate_data_connection(&mut connection)?;
        Ok(Self {
            connection,
            revision_scope: Arc::new(()),
        })
    }

    pub fn metadata(&self) -> Result<StorageMetadata, StorageError> {
        self.connection
            .query_row(
                "SELECT (SELECT user_version FROM pragma_user_version), \
                 (SELECT count(*) FROM profiles WHERE archived = 0), theme \
                 FROM settings WHERE id = 1",
                [],
                |row| {
                    let theme = match row.get::<_, String>(2)?.as_str() {
                        "system" => Theme::System,
                        "light" => Theme::Light,
                        "dark" => Theme::Dark,
                        _ => return Err(rusqlite::Error::InvalidQuery),
                    };
                    Ok(StorageMetadata {
                        schema_version: row.get(0)?,
                        profile_count: row.get(1)?,
                        theme,
                    })
                },
            )
            .map_err(|_| StorageError::ReadFailed)
    }

    pub fn set_theme(&mut self, theme: Theme) -> Result<(), StorageError> {
        let changed = self.connection
            .execute(
                "UPDATE settings SET theme = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 1",
                [theme.as_str()],
            )
            .map_err(|_| StorageError::WriteFailed)?;
        if changed != 1 {
            return Err(StorageError::WriteFailed);
        }
        Ok(())
    }

    /// Copy a consistent, WAL-aware view into an attached memory database with SQLCipher's export API.
    /// This current-schema operation holds the storage service until the memory snapshot is complete.
    /// Large-history memory use and performance require separate acceptance tests.
    /// It holds every record as saved, so a file for the person needs `backup_snapshot_for_file`.
    pub fn backup_snapshot(&mut self) -> Result<BackupSnapshot, StorageError> {
        self.copy_records(projects::CopiedNames::AsSaved)
    }

    /// Project names stay out, or with `project_names` only those of a tool that is on (OU-DATA-027).
    pub fn backup_snapshot_for_file(
        &mut self,
        project_names: bool,
    ) -> Result<BackupSnapshot, StorageError> {
        self.copy_records(projects::CopiedNames::chosen(project_names))
    }

    fn copy_records(
        &mut self,
        names: projects::CopiedNames,
    ) -> Result<BackupSnapshot, StorageError> {
        self.connection
            .execute_batch("ATTACH DATABASE ':memory:' AS openusage_backup KEY '';")
            .map_err(|_| StorageError::SnapshotFailed)?;
        let result = (|| {
            self.connection
                .execute_batch(
                    "PRAGMA openusage_backup.page_size = 4096; \
                     PRAGMA openusage_backup.max_page_count = 1310720;",
                )
                .map_err(|_| StorageError::SnapshotFailed)?;
            let page_limit: i64 = self
                .connection
                .pragma_query_value(Some("openusage_backup"), "max_page_count", |row| row.get(0))
                .map_err(|_| StorageError::SnapshotFailed)?;
            let page_size: i64 = self
                .connection
                .pragma_query_value(Some("openusage_backup"), "page_size", |row| row.get(0))
                .map_err(|_| StorageError::SnapshotFailed)?;
            if page_limit.checked_mul(page_size) != Some(MAX_BACKUP_SNAPSHOT_SIZE as i64) {
                return Err(StorageError::SnapshotFailed);
            }
            let transaction = self
                .connection
                .transaction()
                .map_err(|_| StorageError::SnapshotFailed)?;
            let schema_version: u32 = transaction
                .pragma_query_value(Some("main"), "user_version", |row| row.get(0))
                .map_err(|_| StorageError::SnapshotFailed)?;
            if schema_version as usize != MIGRATIONS.len() {
                return Err(StorageError::UnsupportedSchema);
            }
            transaction
                .execute_batch("SELECT sqlcipher_export('openusage_backup', 'main');")
                .map_err(|error| match error {
                    rusqlite::Error::SqliteFailure(error, _)
                        if error.code == rusqlite::ErrorCode::DiskFull =>
                    {
                        StorageError::SnapshotTooLarge
                    }
                    _ => StorageError::SnapshotFailed,
                })?;
            transaction
                .execute_batch("PRAGMA openusage_backup.secure_delete=ON; DELETE FROM openusage_backup.private_sync_parts; DELETE FROM openusage_backup.private_sync_state; DELETE FROM openusage_backup.sharing_receipts;")
                .and_then(|()| projects::strip_copy(&transaction, "openusage_backup", names))
                .map_err(|_| StorageError::SnapshotFailed)?;
            // sqlcipher_export does not copy user_version, so preserve it explicitly.
            transaction
                .pragma_update(Some("openusage_backup"), "user_version", schema_version)
                .map_err(|_| StorageError::SnapshotFailed)?;
            transaction
                .commit()
                .map_err(|_| StorageError::SnapshotFailed)?;
            let serialized = self
                .connection
                .serialize("openusage_backup")
                .map_err(|_| StorageError::SnapshotFailed)?;
            if serialized.len() as u64 > MAX_BACKUP_SNAPSHOT_SIZE {
                return Err(StorageError::SnapshotTooLarge);
            }
            let mut bytes = Zeroizing::new(Vec::new());
            bytes
                .try_reserve_exact(serialized.len())
                .map_err(|_| StorageError::SnapshotFailed)?;
            bytes.extend_from_slice(&serialized);
            // cipher_memory_security wipes SQLite-owned buffers when serialize data and the attachment close.
            drop(serialized);
            Ok(BackupSnapshot {
                schema_version,
                bytes,
            })
        })();
        let detached = self
            .connection
            .execute_batch("DETACH DATABASE openusage_backup;");
        detached.map_err(|_| StorageError::SnapshotFailed)?;
        result
    }
    /// Reads the last accepted send timestamp (ms) for a sharing service (`"rank"` or `"weather"`).
    pub fn sharing_last_sent(&self, service: &str) -> Result<Option<u64>, StorageError> {
        if !matches!(service, "rank" | "weather") {
            return Err(StorageError::ReadFailed);
        }
        let value: Option<i64> = self
            .connection
            .query_row(
                "SELECT last_sent_at_ms FROM sharing_receipts WHERE service = ?1",
                [service],
                |row| row.get(0),
            )
            .optional()
            .map_err(|_| StorageError::ReadFailed)?;
        Ok(value.map(|ms| ms as u64))
    }

    /// Persists the last accepted send timestamp (ms) for `"rank"` or `"weather"`.
    pub fn record_sharing_sent(&mut self, service: &str, at_ms: u64) -> Result<(), StorageError> {
        if !matches!(service, "rank" | "weather") || !(1..=9_007_199_254_740_991).contains(&at_ms) {
            return Err(StorageError::WriteFailed);
        }
        self.connection
            .execute(
                "INSERT INTO sharing_receipts (service, last_sent_at_ms) VALUES (?1, ?2) \
                 ON CONFLICT(service) DO UPDATE SET last_sent_at_ms = excluded.last_sent_at_ms",
                rusqlite::params![service, at_ms as i64],
            )
            .map_err(|_| StorageError::WriteFailed)?;
        Ok(())
    }

    /// Clears one persisted sharing send receipt (`"rank"` or `"weather"`).
    pub fn clear_sharing_receipt(&mut self, service: &str) -> Result<(), StorageError> {
        if !matches!(service, "rank" | "weather") {
            return Err(StorageError::WriteFailed);
        }
        self.connection
            .execute("DELETE FROM sharing_receipts WHERE service = ?1", [service])
            .map_err(|_| StorageError::WriteFailed)?;
        Ok(())
    }

    /// Clears persisted sharing send receipts (used on Stop all sharing).
    pub fn clear_sharing_receipts(&mut self) -> Result<(), StorageError> {
        self.connection
            .execute("DELETE FROM sharing_receipts", [])
            .map_err(|_| StorageError::WriteFailed)?;
        Ok(())
    }
}

/// Opens an existing file without following symlinks or blocking on FIFOs on every Unix target.
#[cfg(unix)]
pub fn open_no_follow(path: &Path, write: bool) -> std::io::Result<fs::File> {
    use std::os::unix::fs::OpenOptionsExt;
    let mut options = fs::OpenOptions::new();
    options.read(!write).write(write);
    options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    options.open(path)
}

#[cfg(not(unix))]
pub fn open_no_follow(path: &Path, write: bool) -> std::io::Result<fs::File> {
    fs::OpenOptions::new().read(!write).write(write).open(path)
}

/// Starts SQLCipher once, before the first database of the process opens. SQLite lets a second thread
/// open a database while SQLCipher still starts, and that database then refuses its key.
/// The log level stops one warning for each allocation when the system refuses to lock memory.
fn start_sqlcipher() {
    static STARTED: std::sync::Once = std::sync::Once::new();
    STARTED.call_once(|| {
        let _ = Connection::open_in_memory()
            .and_then(|connection| connection.pragma_update(None, "cipher_log_level", "ERROR"));
    });
}

// Only constructor-owned live connections or private validated RAM copies call this function.
// No failed migration connection may be published to application operations.
/// Applies the raw key, checks SQLCipher 4, authenticates the file and returns its schema version.
fn unlock(connection: &Connection, key: &[u8; 32]) -> Result<u32, StorageError> {
    // SQLCipher raw keys use a 64-digit hexadecimal string inside x'...'.
    let mut encoded = Zeroizing::new(String::with_capacity(67));
    encoded.push_str("x'");
    for byte in key {
        use std::fmt::Write;
        write!(&mut *encoded, "{byte:02x}").map_err(|_| StorageError::UnlockFailed)?;
    }
    encoded.push('\'');
    connection
        .pragma_update(None, "key", encoded.as_str())
        .map_err(|_| StorageError::UnlockFailed)?;
    drop(encoded);

    let cipher_version: String = connection
        .query_row("PRAGMA cipher_version", [], |row| row.get(0))
        .map_err(|_| StorageError::EncryptionUnavailable)?;
    if !cipher_version.starts_with("4.") {
        return Err(StorageError::EncryptionUnavailable);
    }
    connection
        .pragma_update(None, "cipher_memory_security", true)
        .map_err(|_| StorageError::ConfigurationFailed)?;
    // Key assignment alone does not authenticate an existing encrypted database.
    connection
        .query_row("SELECT count(*) FROM sqlite_schema", [], |row| {
            row.get::<_, i64>(0)
        })
        .map_err(|_| StorageError::UnlockFailed)?;
    connection
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .map_err(|_| StorageError::UnlockFailed)
}

impl Storage {
    pub fn load_roster_layout(&self) -> Result<Option<String>, StorageError> {
        use rusqlite::OptionalExtension;
        self.connection
            .query_row(
                "SELECT layout_json FROM roster_layout WHERE id=1",
                [],
                |r| r.get(0),
            )
            .optional()
            .map_err(|_| StorageError::ReadFailed)
    }

    pub fn save_roster_layout(&mut self, layout_json: Option<&str>) -> Result<(), StorageError> {
        match layout_json {
            None => {
                self.connection
                    .execute("DELETE FROM roster_layout WHERE id=1", [])
                    .map_err(|_| StorageError::WriteFailed)?;
            }
            Some(json) => {
                if !(2..=65_536).contains(&json.len()) {
                    return Err(StorageError::WriteFailed);
                }
                self.connection
                    .execute(
                        "INSERT INTO roster_layout(id, layout_json, updated_at) \
                         VALUES(1, ?1, strftime('%Y-%m-%dT%H:%M:%fZ','now')) \
                         ON CONFLICT(id) DO UPDATE SET layout_json=excluded.layout_json, updated_at=excluded.updated_at",
                        [json],
                    )
                    .map_err(|_| StorageError::WriteFailed)?;
            }
        }
        Ok(())
    }
}

fn migrate(connection: &mut Connection, migrations: &[&str]) -> Result<(), StorageError> {
    let failed = |_| StorageError::MigrationFailed;
    let version: u32 = connection
        .pragma_query_value(None, "user_version", |r| r.get(0))
        .map_err(failed)?;
    if version as usize > migrations.len() {
        return Err(StorageError::UnsupportedSchema);
    }
    if version as usize == migrations.len() {
        return Ok(());
    }
    // SQLite's documented table-rebuild procedure requires this before BEGIN, never inside SQL.
    let result = (|| {
        connection
            .pragma_update(None, "foreign_keys", false)
            .map_err(failed)?;
        if connection
            .pragma_query_value(None, "foreign_keys", |r| r.get::<_, bool>(0))
            .map_err(failed)?
        {
            return Err(StorageError::MigrationFailed);
        }
        let transaction = connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(failed)?;
        for (index, migration) in migrations.iter().enumerate().skip(version as usize) {
            transaction.execute_batch(migration).map_err(failed)?;
            transaction
                .pragma_update(None, "user_version", (index + 1) as u32)
                .map_err(failed)?;
            if index == 6 {
                crate::reset_notifications::backfill_window_keys(&transaction).map_err(failed)?;
            }
        }
        let invalid: bool = transaction
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM pragma_foreign_key_check)",
                [],
                |r| r.get(0),
            )
            .map_err(failed)?;
        if invalid {
            return Err(StorageError::MigrationFailed);
        }
        transaction.commit().map_err(failed)
    })();
    // Transaction drop rolls back errors before FK enforcement is restored. On cleanup failure the
    // owning constructor discards this connection rather than returning a usable Storage handle.
    let rollback = if !connection.is_autocommit() {
        connection.execute_batch("ROLLBACK")
    } else {
        Ok(())
    };
    let enabled = connection.pragma_update(None, "foreign_keys", true);
    let checked = connection.pragma_query_value(None, "foreign_keys", |r| r.get::<_, bool>(0));
    if rollback.is_err() || enabled.is_err() || checked != Ok(true) {
        return Err(StorageError::MigrationFailed);
    }
    result
}

/// Apply only trusted application migrations to an already hardened private connection.
/// Callers authenticate and validate legacy input before copying known rows into this connection.
pub(crate) fn migrate_data_connection(connection: &mut Connection) -> Result<(), StorageError> {
    migrate(connection, MIGRATIONS)
}

fn validate_path(path: &Path) -> Result<(), StorageError> {
    if !path.is_absolute()
        || path.file_name().is_none()
        || path
            .components()
            .any(|part| matches!(part, std::path::Component::ParentDir))
    {
        return Err(StorageError::InvalidPath);
    }
    for ancestor in path.ancestors().skip(1) {
        let metadata = fs::symlink_metadata(ancestor).map_err(|_| StorageError::InvalidPath)?;
        if !metadata.is_dir() || metadata.file_type().is_symlink() {
            return Err(StorageError::InvalidPath);
        }
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let parent = path.parent().ok_or(StorageError::InvalidPath)?;
        let mode = fs::metadata(parent)
            .map_err(|_| StorageError::InvalidPath)?
            .permissions()
            .mode();
        if mode & 0o077 != 0 {
            return Err(StorageError::InvalidPath);
        }
    }
    for suffix in ["", "-wal", "-shm", "-journal"] {
        let mut name = path.as_os_str().to_os_string();
        name.push(suffix);
        match fs::symlink_metadata(&name) {
            Ok(metadata) if !metadata.is_file() || metadata.file_type().is_symlink() => {
                return Err(StorageError::InvalidPath);
            }
            Ok(_) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(_) => return Err(StorageError::InvalidPath),
        }
    }
    Ok(())
}

#[cfg(test)]
mod read_only_tests;

#[cfg(test)]
#[path = "../tests/support/legacy.rs"]
mod legacy;

#[cfg(test)]
mod tests {
    use super::*;

    const KEY: [u8; 32] = [0x2a; 32];

    pub(super) fn private_directory() -> tempfile::TempDir {
        let mut builder = tempfile::Builder::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            builder.permissions(fs::Permissions::from_mode(0o700));
        }
        builder.tempdir().unwrap()
    }

    #[test]
    fn encrypted_database_and_wal_reopen_without_losing_settings() {
        let directory = private_directory();
        let path = directory.path().join("usage.db");
        let mut storage = Storage::create(&path, &KEY).unwrap();
        storage.set_theme(Theme::Dark).unwrap();
        assert_eq!(storage.metadata().unwrap().profile_count, 0);

        for file in [path.clone(), path.with_file_name("usage.db-wal")] {
            let bytes = fs::read(file).unwrap();
            assert!(!bytes.starts_with(b"SQLite format 3\0"));
            let schema_marker = b"CREATE TABLE settings";
            assert!(
                !bytes
                    .windows(schema_marker.len())
                    .any(|part| part == schema_marker)
            );
        }
        let unkeyed = Connection::open(&path).unwrap();
        assert!(
            unkeyed
                .query_row("SELECT count(*) FROM sqlite_schema", [], |row| row
                    .get::<_, i64>(0))
                .is_err()
        );
        drop(unkeyed);
        drop(storage);

        let reopened = Storage::open(&path, &KEY).unwrap();
        assert_eq!(
            reopened.metadata().unwrap(),
            StorageMetadata {
                schema_version: CURRENT_SCHEMA_VERSION,
                profile_count: 0,
                theme: Theme::Dark,
            }
        );
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(
                fs::metadata(path).unwrap().permissions().mode() & 0o777,
                0o600
            );
        }
    }

    #[test]
    fn wrong_key_or_missing_database_never_creates_or_resets_records() {
        let directory = private_directory();
        let path = directory.path().join("usage.db");
        let mut storage = Storage::create(&path, &KEY).unwrap();
        storage.set_theme(Theme::Light).unwrap();
        drop(storage);
        let before = fs::read(&path).unwrap();
        assert!(matches!(
            Storage::open(&path, &[0x17; 32]),
            Err(StorageError::UnlockFailed)
        ));
        assert_eq!(fs::read(&path).unwrap(), before);
        assert_eq!(
            Storage::open(&path, &KEY)
                .unwrap()
                .metadata()
                .unwrap()
                .theme,
            Theme::Light
        );
        assert!(matches!(
            Storage::create(&path, &KEY),
            Err(StorageError::CreateFailed)
        ));
        let missing = directory.path().join("missing.db");
        assert!(matches!(
            Storage::open(&missing, &KEY),
            Err(StorageError::OpenFailed)
        ));
        assert!(!missing.exists());
    }

    #[test]
    fn failed_migration_rolls_back_changes_and_version() {
        let directory = private_directory();
        let path = directory.path().join("usage.db");
        let mut storage = Storage::create(&path, &KEY).unwrap();
        storage.set_theme(Theme::Dark).unwrap();
        let mut migrations = MIGRATIONS.to_vec();
        migrations.push("UPDATE settings SET theme = 'light'; CREATE TABLE pending(id INTEGER PRIMARY KEY); SELECT missing_column FROM settings;");
        assert_eq!(
            migrate(&mut storage.connection, &migrations),
            Err(StorageError::MigrationFailed)
        );
        assert_eq!(storage.metadata().unwrap().theme, Theme::Dark);
        assert_eq!(
            storage.metadata().unwrap().schema_version,
            CURRENT_SCHEMA_VERSION
        );
        let pending: i64 = storage
            .connection
            .query_row(
                "SELECT count(*) FROM sqlite_schema WHERE name = 'pending'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(pending, 0);
        drop(storage);
        assert_eq!(
            Storage::open(&path, &KEY)
                .unwrap()
                .metadata()
                .unwrap()
                .theme,
            Theme::Dark
        );
    }

    #[test]
    fn newer_schema_and_malicious_path_links_preserve_existing_files() {
        let directory = private_directory();
        let path = directory.path().join("usage.db");
        let storage = Storage::create(&path, &KEY).unwrap();
        storage
            .connection
            .pragma_update(None, "user_version", 99)
            .unwrap();
        drop(storage);
        let before = fs::read(&path).unwrap();
        assert!(matches!(
            Storage::open(&path, &KEY),
            Err(StorageError::UnsupportedSchema)
        ));
        assert_eq!(fs::read(&path).unwrap(), before);
        #[cfg(unix)]
        {
            let link = directory.path().join("link.db");
            std::os::unix::fs::symlink(&path, &link).unwrap();
            assert!(matches!(
                Storage::open(&link, &KEY),
                Err(StorageError::InvalidPath)
            ));
            let wal_link = directory.path().join("new.db-wal");
            std::os::unix::fs::symlink(&path, wal_link).unwrap();
            assert!(matches!(
                Storage::create(&directory.path().join("new.db"), &KEY),
                Err(StorageError::InvalidPath)
            ));
            assert_eq!(fs::read(&path).unwrap(), before);
        }
    }

    #[test]
    fn memory_snapshot_includes_active_wal_records_and_reopens_at_the_same_point_in_time() {
        let directory = private_directory();
        let path = directory.path().join("usage.db");
        let mut storage = Storage::create(&path, &KEY).unwrap();
        storage
            .connection
            .pragma_update(None, "wal_autocheckpoint", 0)
            .unwrap();
        storage.set_theme(Theme::Dark).unwrap();
        storage.connection.execute(
            "INSERT INTO profiles(id,account_id,name,environment,approved_home_reference,connection_state,archived,created_at,updated_at) VALUES (?1,NULL,'Synthetic profile','native','synthetic-home','authentication_required',0,'2026-10-18T00:00:00Z','2026-10-18T00:00:00Z')",
            ["00000000-0000-0000-0000-000000000001"],
        ).unwrap();
        let page_count: i64 = storage
            .connection
            .pragma_query_value(None, "page_count", |row| row.get(0))
            .unwrap();
        let page_size: String = storage
            .connection
            .pragma_query_value(None, "page_size", |row| row.get(0))
            .unwrap();
        let page_size = page_size.parse::<i64>().unwrap();
        assert!(fs::metadata(&path).unwrap().len() < (page_count * page_size) as u64);
        assert!(
            fs::metadata(path.with_file_name("usage.db-wal"))
                .unwrap()
                .len()
                > 0
        );

        let snapshot = storage.backup_snapshot().unwrap();
        assert_eq!(snapshot.schema_version, CURRENT_SCHEMA_VERSION);
        assert!(snapshot.bytes.starts_with(b"SQLite format 3\0"));
        assert_eq!(fs::read_dir(directory.path()).unwrap().count(), 3);
        storage.set_theme(Theme::Light).unwrap();
        let mut restored = Connection::open_in_memory().unwrap();
        restored
            .deserialize_read_exact(
                "main",
                std::io::Cursor::new(snapshot.bytes.as_slice()),
                snapshot.bytes.len(),
                true,
            )
            .unwrap();
        let theme: String = restored
            .query_row("SELECT theme FROM settings WHERE id=1", [], |row| {
                row.get(0)
            })
            .unwrap();
        let profiles: i64 = restored
            .query_row("SELECT count(*) FROM profiles", [], |row| row.get(0))
            .unwrap();
        let version: u32 = restored
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .unwrap();
        assert_eq!(theme, "dark");
        assert_eq!(profiles, 1);
        assert_eq!(version, CURRENT_SCHEMA_VERSION);
        assert_eq!(storage.metadata().unwrap().theme, Theme::Light);
        assert!(storage.backup_snapshot().is_ok());
    }
}
