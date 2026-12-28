use crate::keyvault::{DatabaseKey, KeyVault, VaultError};
use crate::provider::{self, ProviderCoordinator};
use crate::restore::{self, Cancelled, RestoreCache, RestorePreview};
use openusage_keys::{KEY_FILE, load_file_key};
use openusage_storage::{
    ProfileConnectionState, ProfileEnvironment, ProfileError, Storage, StorageError, Theme, keywrap,
};
use serde::Serialize;
use std::{
    fs::{self, File, OpenOptions},
    io::Write,
    path::{Path, PathBuf},
};
use zeroize::Zeroizing;

mod activity_storage;
pub mod agent_activity;
mod alert_history;
mod collection_storage;
pub mod connections;
mod identity;
pub use identity::AccountIdentitiesView;
mod local_deletion;
pub(crate) use local_deletion::LocalCredentialErasure;
#[cfg(all(test, unix))]
#[path = "workspace/tests/consent_restart.rs"]
mod consent_restart;
pub(crate) mod local_logs;
mod monitoring;
pub mod multi_provider;
mod operational_alerts;
mod profile_plan;
mod profile_removal;
mod quota_history;
mod quota_storage;
mod reading_evidence;
mod reset_notifications;
mod roster;
mod sign_out;
pub(crate) mod subscriptions;
mod tray_summary;
pub mod workbench;
pub use activity_storage::{
    ActivityDashboard, CombinedHeatmapEligibility, ProfileActivityHistory, ProfileHeatmap,
    ReadAssociationReview, SavedProfileActivity,
};
pub use alert_history::SavedAlertHistory;
#[cfg(test)]
use monitoring::MonitoringState;
pub use monitoring::{MonitoringIssue, MonitoringStatus, Session};
pub use profile_plan::SavedProfilePlan;
pub use profile_removal::{ProfileHistoryChoice, ProfileRemovalPreview};
pub use quota_history::ProfileQuotaHistory;
pub use quota_storage::SavedProfileQuota;
pub use reading_evidence::ProfileReadingEvidence;
pub use reset_notifications::{NotificationPreferences, ResetNotificationPreferences};
pub use roster::RosterLayout;
pub(crate) use tray_summary::{PaceReading, TrayLimit, TraySummary, TrayTool, WindowReading};

const DATABASE_FILE: &str = "openusage.db";
const TIME_ZONE_CHOICE_FILE: &str = "time-zone-choice.v1";
const RANK_LEAVE_PENDING_FILE: &str = ".rank-leave-pending.v1";
const PRIVATE_SYNC_STOP_PENDING_FILE: &str = ".private-sync-stop-pending.v1";

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum StorageState {
    SetupRequired,
    Locked,
    Ready,
    RecoveryRequired,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum KeyProtection {
    OsStore,
    KeyFile,
    Unavailable,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum StorageIssue {
    KeyStoreUnavailable,
    MissingKey,
    MissingDatabase,
    InvalidKey,
    StorageUnavailable,
    WorkspaceInUse,
    LocalDeletionIncomplete,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum CommandError {
    InvalidSubscription,
    SubscriptionChanged,
    SubscriptionUnavailable,
    LocalDeletionFailed,
    LocalDeletionBusy,
    LocalDeletionCoordinationUnavailable,
    LocalDeletionUnsafe,
    LocalDeletionUnsupported,
    KeyStoreUnavailable,
    InvalidArguments,
    DisplayScaleUnavailable,
    ProviderPlanUnavailable,
    StorageUnavailable,
    WorkspaceInUse,
    AlreadyInitialized,
    InvalidPassphrase,
    PassphraseTooShort,
    PassphraseTooLong,
    WorkspaceLocked,
    BackupUnavailable,
    ExportUnavailable,
    ExportFileExists,
    ExportTooLarge,
    ExportUnsafeText,
    StaleSharePreview,
    InvalidExportSelection,
    BackupNotFound,
    InvalidBackup,
    BackupAuthenticationFailed,
    InsufficientSpace,
    InvalidProfileId,
    InvalidProfileLabel,
    ProfileCapacityReached,
    ProfileNotFound,
    ProfileUnavailable,
    StaleProfileRemoval,
    ProfileRemovalFailed,
    UnsupportedBackupContents,
    InvalidBackupContents,
    RestoreCheckpointFailed,
    StaleRestorePreview,
    RestoreFailed,
    CheckpointNotFound,
    RestoreHomeUnavailable,
    InvalidProviderExecutable,
    ProviderExecutableNotApproved,
    ProviderSourceUnverified,
    StaleProviderApproval,
    ProviderUnavailable,
    ProviderUnsupported,
    ProviderAuthenticationRequired,
    ProviderCheckInProgress,
    ProviderCapacityReached,
    ProviderRefreshCooldown,
    ProviderRefreshBackoff,
    ProviderCheckCancelled,
    ProviderCheckTimedOut,
    ProviderProtocolFailed,
    ProviderCleanupFailed,
    ProviderHomeUnavailable,
    ProviderCredentialStoreUnavailable,
    ProviderProfileArchived,
    ProviderShuttingDown,
    ProviderLoginNotFound,
    ProviderLoginInProgress,
    ProviderLoginPromptPending,
    ProviderLoginCancelled,
    ProviderLoginTimedOut,
    ProviderLoginFailed,
    ProviderBrowserUnavailable,
    ProviderDiscoveryUnavailable,
    ProviderSetupUnavailable,
    ProviderActivityNotFound,
    ProviderActivityInProgress,
    ProviderActivityCancelled,
    ProviderActivityTimedOut,
    ProviderActivityFailed,
    ProviderActivitySaveFailed,
    ProviderActivityAssociationChanged,
    ProviderActivityReviewUnavailable,
    ProviderActivityLoadFailed,
    ProviderEvidenceLoadFailed,
    ProviderQuotaNotFound,
    ProviderQuotaInProgress,
    ProviderQuotaCancelled,
    ProviderQuotaTimedOut,
    ProviderQuotaFailed,
    ProviderQuotaSaveFailed,
    ProviderQuotaLoadFailed,
    ProviderQuotaAssociationChanged,
    ProviderQuotaReviewUnavailable,
    ProviderCollectionNotFound,
    ProviderCollectionInProgress,
    ProviderCollectionCancelled,
    ProviderCollectionSaveFailed,
    ProviderSignOutSaveFailed,
    ProviderCollectionAssociationChanged,
    ProviderCollectionReviewUnavailable,
    ProviderAccountChanged,
    ProviderAccountIdentityUnavailable,
    ProviderIncompatibleQuotaScope,
    ProviderLoginPortBusy,
    ProviderLoginUnavailable,
    MonitoringNotEligible,
    ProviderDisabled,
    ToolCommandMissing,
    ToolSettingsUnreadable,
    ToolSettingsNotSaved,
}

#[derive(Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileView {
    pub profiles: Vec<ProfileRecord>,
    pub active_profiles: u32,
}

#[derive(Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileRecord {
    pub id: String,
    pub label: String,
    pub environment: &'static str,
    pub connection_state: &'static str,
    pub archived: bool,
    pub provider: &'static str,
    pub auth_mode: &'static str,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub possible_duplicate: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub returned_email: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Bootstrap {
    pub storage: StorageState,
    pub theme: &'static str,
    pub schema_version: Option<u32>,
    pub active_profiles: Option<u32>,
    pub monitoring: &'static str,
    pub provider: &'static str,
    pub key_protection: KeyProtection,
    pub storage_issue: Option<StorageIssue>,
}

impl Bootstrap {
    fn unavailable(
        storage: StorageState,
        protection: KeyProtection,
        issue: Option<StorageIssue>,
    ) -> Self {
        Self {
            storage,
            theme: "system",
            schema_version: None,
            active_profiles: None,
            monitoring: "stopped",
            provider: "not_configured",
            key_protection: protection,
            storage_issue: issue,
        }
    }

    pub fn blocked(error: CommandError) -> Self {
        let issue = if error == CommandError::WorkspaceInUse {
            StorageIssue::WorkspaceInUse
        } else {
            StorageIssue::StorageUnavailable
        };
        Self::unavailable(
            StorageState::RecoveryRequired,
            KeyProtection::Unavailable,
            Some(issue),
        )
    }
}

pub struct Workspace {
    directory: PathBuf,
    _lock: File,
    storage: Option<Storage>,
    protection: KeyProtection,
    local_deletion_pending: bool,
    restore_preview: RestoreCache,
    pub(crate) scan_generation: std::sync::Arc<()>,
    profile_removal: Option<profile_removal::PreparedRemoval>,
    provider: ProviderCoordinator,
    activity_sessions: std::collections::BTreeMap<String, (String, Option<std::time::Instant>)>,
    quota_sessions: std::collections::BTreeMap<String, (String, Option<std::time::Instant>)>,
    past_warnings: quota_storage::PastWarnings,
    quota_requests: std::collections::BTreeMap<String, String>,
    activity_requests: std::collections::BTreeMap<String, String>,
    activity_reviews: std::collections::BTreeMap<String, activity_storage::CachedAssociationReview>,
    monitoring: monitoring::RuntimeMonitoring,
    connections: connections::Connections,
    /// The IANA name of the system time zone, read once. A new workspace starts in it.
    system_zone: Option<String>,
}

fn export_error(error: openusage_storage::ExportError) -> CommandError {
    match error {
        openusage_storage::ExportError::InvalidSelection => CommandError::InvalidExportSelection,
        openusage_storage::ExportError::TooLarge => CommandError::ExportTooLarge,
        openusage_storage::ExportError::ReadFailed => CommandError::ExportUnavailable,
    }
}

fn connection_state(state: ProfileConnectionState) -> &'static str {
    match state {
        ProfileConnectionState::Connected => "connected",
        ProfileConnectionState::AuthenticationRequired => "authentication_required",
        ProfileConnectionState::Unauthorized => "unauthorized",
        ProfileConnectionState::Offline => "offline",
        ProfileConnectionState::Unsupported => "unsupported",
        ProfileConnectionState::Error => "error",
    }
}

impl Workspace {
    #[cfg(test)]
    pub fn new(directory: PathBuf) -> Result<Self, CommandError> {
        Self::with_restore_cache(directory, RestoreCache::default())
    }

    #[cfg(test)]
    pub fn with_restore_cache(
        directory: PathBuf,
        restore_preview: RestoreCache,
    ) -> Result<Self, CommandError> {
        Self::with_services(directory, restore_preview, ProviderCoordinator::default())
    }

    pub fn with_services(
        directory: PathBuf,
        restore_preview: RestoreCache,
        provider: ProviderCoordinator,
    ) -> Result<Self, CommandError> {
        prepare_directory(&directory)?;
        let lock_path = directory.join(".instance.lock");
        let lock = secure_open(&lock_path, true, false)?;
        lock.try_lock().map_err(|error| match error {
            std::fs::TryLockError::WouldBlock => CommandError::WorkspaceInUse,
            _ => CommandError::StorageUnavailable,
        })?;
        provider::remove_interrupted_downloads(&directory);
        provider.mark_sign_ins_in(&directory);
        Ok(Self {
            directory,
            _lock: lock,
            storage: None,
            protection: KeyProtection::Unavailable,
            local_deletion_pending: false,
            monitoring: monitoring::RuntimeMonitoring::new(provider.start_gate())?,
            connections: connections::Connections::default(),
            restore_preview,
            scan_generation: Default::default(),
            profile_removal: None,
            provider,
            activity_sessions: Default::default(),
            activity_requests: Default::default(),
            quota_sessions: Default::default(),
            past_warnings: Default::default(),
            quota_requests: Default::default(),
            activity_reviews: Default::default(),
            system_zone: jiff::tz::TimeZone::system().iana_name().map(str::to_owned),
        })
    }

    pub fn bootstrap(&mut self, vault: Result<&impl KeyVault, VaultError>) -> Bootstrap {
        self.bootstrap_with_key(|| vault.and_then(KeyVault::load))
    }

    pub fn bootstrap_with_key(
        &mut self,
        load_os_key: impl FnOnce() -> Result<Option<DatabaseKey>, VaultError>,
    ) -> Bootstrap {
        if self.local_deletion_pending || local_deletion::pending(&self.directory) {
            return self.recovery(StorageIssue::LocalDeletionIncomplete);
        }
        if self.storage.is_some() {
            return self.ready();
        }
        let database = self.directory.join(DATABASE_FILE);
        let database_exists = match regular_file_exists(&database) {
            Ok(exists) => exists,
            Err(_) => return self.recovery(StorageIssue::StorageUnavailable),
        };
        let key_file_exists = match regular_file_exists(&self.directory.join(KEY_FILE)) {
            Ok(exists) => exists,
            Err(_) => return self.recovery(StorageIssue::StorageUnavailable),
        };
        let key = if key_file_exists {
            self.protection = KeyProtection::KeyFile;
            if !database_exists {
                return self.recovery(StorageIssue::MissingDatabase);
            }
            match load_file_key(&self.directory) {
                Ok(Some(key)) => key,
                _ => return self.recovery(StorageIssue::InvalidKey),
            }
        } else {
            self.protection = KeyProtection::OsStore;
            match load_os_key() {
                Ok(Some(key)) if database_exists => key,
                Ok(Some(_)) => return self.recovery(StorageIssue::MissingDatabase),
                Ok(None) if database_exists => return self.recovery(StorageIssue::MissingKey),
                Ok(None) => {
                    return Bootstrap::unavailable(
                        StorageState::SetupRequired,
                        self.protection,
                        None,
                    );
                }
                Err(VaultError::InvalidKey) => return self.recovery(StorageIssue::InvalidKey),
                Err(VaultError::Unavailable) if database_exists => {
                    return Bootstrap::unavailable(
                        StorageState::Locked,
                        self.protection,
                        Some(StorageIssue::KeyStoreUnavailable),
                    );
                }
                // Setup saves the key in a private file instead (SC-032).
                Err(VaultError::Unavailable) => {
                    self.protection = KeyProtection::KeyFile;
                    return Bootstrap::unavailable(
                        StorageState::SetupRequired,
                        self.protection,
                        Some(StorageIssue::KeyStoreUnavailable),
                    );
                }
            }
        };
        match Storage::open(&database, &key) {
            Ok(mut storage) => {
                // OU-LOG-010 (D2): follow the system time zone at each launch unless the user
                // explicitly picked one in Settings. Saved log source zones stay pinned.
                if !self.directory.join(TIME_ZONE_CHOICE_FILE).exists()
                    && let Some(zone) = &self.system_zone
                    && storage.time_zone().ok().as_deref() != Some(zone.as_str())
                {
                    let _ = storage.set_time_zone(zone);
                }
                self.storage = Some(storage);
                self.schedule_saved_adapters();
                self.ready()
            }
            Err(StorageError::UnlockFailed) => self.recovery(StorageIssue::InvalidKey),
            Err(_) => self.recovery(StorageIssue::StorageUnavailable),
        }
    }

    pub fn setup(
        &mut self,
        vault: Result<&impl KeyVault, VaultError>,
    ) -> Result<Bootstrap, CommandError> {
        if self.local_deletion_pending || local_deletion::pending(&self.directory) {
            return Err(CommandError::LocalDeletionFailed);
        }
        if self.storage.is_some()
            || regular_file_exists(&self.directory.join(DATABASE_FILE))?
            || regular_file_exists(&self.directory.join(KEY_FILE))?
        {
            return Err(CommandError::AlreadyInitialized);
        }
        let os_store_unavailable = match vault
            .as_ref()
            .map_err(|error| *error)
            .and_then(|vault| vault.load())
        {
            Ok(Some(_)) | Err(VaultError::InvalidKey) => {
                return Err(CommandError::AlreadyInitialized);
            }
            Err(VaultError::Unavailable) => true,
            Ok(None) => false,
        };
        let key = keywrap::generate_database_key().map_err(|_| CommandError::StorageUnavailable)?;
        let protected = match vault {
            Ok(vault) if !os_store_unavailable && vault.protect(&key).is_ok() => {
                let checked = vault
                    .load()
                    .map_err(|_| CommandError::StorageUnavailable)?
                    .ok_or(CommandError::StorageUnavailable)?;
                if *checked != *key {
                    return Err(CommandError::StorageUnavailable);
                }
                true
            }
            _ => false,
        };
        if protected {
            self.protection = KeyProtection::OsStore;
        } else {
            let mut file = secure_open(&self.directory.join(KEY_FILE), true, true)?;
            file.write_all(&key[..])
                .and_then(|()| file.sync_all())
                .map_err(|_| CommandError::StorageUnavailable)?;
            #[cfg(unix)]
            File::open(&self.directory)
                .and_then(|directory| directory.sync_all())
                .map_err(|_| CommandError::StorageUnavailable)?;
            self.protection = KeyProtection::KeyFile;
        }
        let mut storage = Storage::create(&self.directory.join(DATABASE_FILE), &key)
            .map_err(|_| CommandError::StorageUnavailable)?;
        // The first scan pins day boundaries to this zone (OU-LOG-010), so start where the user is.
        // An unknown system zone keeps the stored UTC default.
        if let Some(zone) = &self.system_zone {
            let _ = storage.set_time_zone(zone);
        }
        self.storage = Some(storage);
        Ok(self.ready())
    }

    pub fn time_zone(&mut self, value: Option<&str>) -> Result<String, CommandError> {
        let storage = self.storage.as_mut().ok_or(CommandError::WorkspaceLocked)?;
        if let Some(value) = value {
            storage
                .set_time_zone(value)
                .map_err(|_| CommandError::StorageUnavailable)?;
            // Record explicit user override so future system zone changes do not overwrite it (OU-LOG-010).
            self.restore_preview.clear();
            let marker = self.directory.join(TIME_ZONE_CHOICE_FILE);
            match fs::symlink_metadata(&marker) {
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                    let mut file = secure_open(&marker, true, true)?;
                    file.write_all(b"fixed\n")
                        .and_then(|()| file.sync_all())
                        .map_err(|_| CommandError::StorageUnavailable)?;
                }
                Err(_) => return Err(CommandError::StorageUnavailable),
                Ok(meta) => {
                    if meta.file_type().is_symlink() || !meta.is_file() {
                        return Err(CommandError::StorageUnavailable);
                    }
                }
            }
        }
        storage
            .time_zone()
            .map_err(|_| CommandError::StorageUnavailable)
    }

    pub fn set_theme(&mut self, theme: Theme) -> Result<Bootstrap, CommandError> {
        self.storage
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .set_theme(theme)
            .map_err(|_| CommandError::StorageUnavailable)?;
        self.restore_preview.clear();
        Ok(self.ready())
    }

    /// Private sync reads and writes only its own rows. Callers never hold this during HTTP.
    pub(crate) fn private_sync_storage(&self) -> Option<&Storage> {
        self.storage.as_ref()
    }

    pub(crate) fn private_sync_storage_mut(&mut self) -> Option<&mut Storage> {
        self.storage.as_mut()
    }

    pub(crate) fn mark_rank_leave_pending(&mut self) -> Result<(), CommandError> {
        self.connections.rank_leave_pending = true;
        crate::private_file::write(&self.directory, RANK_LEAVE_PENDING_FILE, 128, &true)
    }

    pub(crate) fn clear_rank_leave_pending(&mut self) -> Result<(), CommandError> {
        self.connections.rank_leave_pending = false;
        match fs::remove_file(self.directory.join(RANK_LEAVE_PENDING_FILE)) {
            Ok(()) => Ok(()),
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(_) => Err(CommandError::StorageUnavailable),
        }
    }

    pub(crate) fn rank_leave_pending(&self) -> bool {
        self.connections.rank_leave_pending
            || !matches!(
                fs::symlink_metadata(self.directory.join(RANK_LEAVE_PENDING_FILE)),
                Err(err) if err.kind() == std::io::ErrorKind::NotFound
            )
    }

    pub(crate) fn mark_private_sync_stop_pending(&mut self) -> Result<(), CommandError> {
        self.connections.private_sync_stop_pending = true;
        crate::private_file::write(&self.directory, PRIVATE_SYNC_STOP_PENDING_FILE, 128, &true)
    }

    pub(crate) fn clear_private_sync_stop_pending(&mut self) -> Result<(), CommandError> {
        self.connections.private_sync_stop_pending = false;
        match fs::remove_file(self.directory.join(PRIVATE_SYNC_STOP_PENDING_FILE)) {
            Ok(()) => Ok(()),
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(_) => Err(CommandError::StorageUnavailable),
        }
    }

    pub(crate) fn private_sync_stop_pending(&self) -> bool {
        self.connections.private_sync_stop_pending
            || !matches!(
                fs::symlink_metadata(self.directory.join(PRIVATE_SYNC_STOP_PENDING_FILE)),
                Err(err) if err.kind() == std::io::ErrorKind::NotFound
            )
    }

    pub(crate) fn is_open(&self) -> bool {
        self.storage.is_some()
    }

    pub fn leaderboard_ready(&self) -> bool {
        self.storage.is_some()
    }

    pub fn leaderboard_upload(
        &self,
        device_id: &str,
        days: i32,
        now: jiff::Timestamp,
    ) -> Result<String, openusage_storage::BoardUploadError> {
        self.storage
            .as_ref()
            .ok_or(openusage_storage::BoardUploadError::ReadFailed)?
            .leaderboard_upload(device_id, days, now)
    }

    pub fn backup_snapshot(&mut self) -> Result<openusage_storage::BackupSnapshot, CommandError> {
        self.snapshot(false)
    }

    /// The copy also names the projects of the tools whose switch is on.
    pub fn backup_snapshot_with_names(
        &mut self,
    ) -> Result<openusage_storage::BackupSnapshot, CommandError> {
        self.snapshot(true)
    }

    fn snapshot(
        &mut self,
        project_names: bool,
    ) -> Result<openusage_storage::BackupSnapshot, CommandError> {
        self.storage
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .backup_snapshot_for_file(project_names)
            .map_err(|_| CommandError::BackupUnavailable)
    }

    pub fn readings_export(
        &mut self,
        profile_ids: &[String],
        include_identifiers: bool,
    ) -> Result<openusage_storage::ReadingsExport, CommandError> {
        self.storage
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .readings_export(profile_ids, include_identifiers)
            .map_err(export_error)
    }

    pub fn local_usage_export(
        &mut self,
        filter: &openusage_storage::LocalUsageExportFilter,
    ) -> Result<openusage_storage::LocalUsageExport, CommandError> {
        self.storage
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .local_usage_export(filter)
            .map_err(|error| match error {
                openusage_storage::ExportError::InvalidSelection => CommandError::InvalidArguments,
                other => export_error(other),
            })
    }

    pub fn mcp_profile_active(&self, profile_id: &str) -> Result<bool, CommandError> {
        let storage = self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        let profiles = storage
            .list_profiles()
            .map_err(|_| CommandError::StorageUnavailable)?;
        Ok(profiles
            .iter()
            .any(|profile| !profile.archived && profile.id == profile_id))
    }

    pub fn write_application_export(
        &mut self,
        writer: &mut dyn Write,
        exported_at: &str,
        project_names: bool,
    ) -> Result<openusage_storage::ApplicationExportSummary, CommandError> {
        self.storage
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .write_application_export_for_file(writer, exported_at, project_names)
            .map_err(|error| match error {
                openusage_storage::ApplicationExportError::TooLarge => CommandError::ExportTooLarge,
                openusage_storage::ApplicationExportError::WriteFailed(
                    std::io::ErrorKind::StorageFull,
                ) => CommandError::InsufficientSpace,
                _ => CommandError::ExportUnavailable,
            })
    }

    pub(crate) fn directory_path(&self) -> PathBuf {
        self.directory.clone()
    }

    pub fn list_profiles(&self) -> Result<ProfileView, CommandError> {
        let storage = self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        let profiles = storage.list_profiles().map_err(profile_error)?;
        let duplicates = storage
            .duplicate_profile_ids()
            .map_err(|_| CommandError::StorageUnavailable)?;
        let mut emails = storage
            .returned_emails()
            .map_err(|_| CommandError::StorageUnavailable)?;
        let active_profiles = profiles.iter().filter(|profile| !profile.archived).count();
        Ok(ProfileView {
            active_profiles: active_profiles as u32,
            profiles: profiles
                .into_iter()
                .map(|profile| {
                    let possible_duplicate = duplicates.contains(&profile.id);
                    let returned_email = emails.remove(&profile.id);
                    ProfileRecord {
                        id: profile.id,
                        label: profile.label,
                        environment: match profile.environment {
                            ProfileEnvironment::Native => "native",
                            ProfileEnvironment::Wsl => "wsl",
                        },
                        connection_state: connection_state(profile.connection_state),
                        archived: profile.archived,
                        provider: profile.provider.as_str(),
                        auth_mode: profile.auth_mode.as_str(),
                        possible_duplicate,
                        returned_email,
                    }
                })
                .collect(),
        })
    }

    #[cfg(test)]
    pub fn create_profile(&mut self, label: &str) -> Result<ProfileView, CommandError> {
        self.create_profile_for(
            label,
            openusage_storage::ProfileProvider::Codex,
            openusage_storage::ProfileAuthMode::DeviceCode,
        )
    }

    pub fn create_profile_for(
        &mut self,
        label: &str,
        provider: openusage_storage::ProfileProvider,
        auth_mode: openusage_storage::ProfileAuthMode,
    ) -> Result<ProfileView, CommandError> {
        use openusage_storage::{ProfileAuthMode as A, ProfileProvider as P};
        let allowed = matches!(
            (provider, auth_mode),
            (P::Codex, A::DeviceCode | A::Browser)
                | (P::Claude, A::StatusLine)
                | (P::Antigravity, A::Cli)
                | (P::Gemini, A::LocalOnly)
                | (P::GithubCopilot, A::DeviceCode)
                | (P::Kiro, A::Cli)
                | (
                    P::OpenRouter | P::Glm | P::DeepSeek | P::Kimi | P::MiniMax | P::Cline,
                    A::ApiKey
                )
        ) || (self.available_routes()
            && matches!(
                (provider, auth_mode),
                (P::FixtureApi, A::ApiKey) | (P::FixtureDevice, A::DeviceCode)
            ));
        if !allowed {
            return Err(CommandError::InvalidArguments);
        }
        self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        validate_profile_label(label)?;
        let storage = self.storage.as_mut().ok_or(CommandError::WorkspaceLocked)?;
        let mut random = [0u8; 16];
        getrandom::fill(&mut random).map_err(|_| CommandError::ProfileUnavailable)?;
        let id = uuid::Builder::from_random_bytes(random)
            .into_uuid()
            .to_string();
        let parent = self.directory.join("profiles");
        prepare_directory(&parent).map_err(|_| CommandError::ProfileUnavailable)?;
        let home = parent.join(&id);
        let mut builder = fs::DirBuilder::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            builder.mode(0o700);
        }
        builder
            .create(&home)
            .map_err(|_| CommandError::ProfileUnavailable)?;
        let result = (|| {
            prepare_directory(&home).map_err(|_| CommandError::ProfileUnavailable)?;
            #[cfg(unix)]
            for directory in [&home, &parent, &self.directory] {
                File::open(directory)
                    .and_then(|file| file.sync_all())
                    .map_err(|_| CommandError::ProfileUnavailable)?;
            }
            storage
                .create_profile_for(&id, label, &id, provider, auth_mode)
                .map_err(profile_error)?;
            Ok(())
        })();
        if let Err(error) = result {
            // Remove only this newly created empty home. Never remove existing files or homes.
            let _ = fs::remove_dir(&home);
            return Err(error);
        }
        if connections::keeps_own_secret(provider) {
            connections::note_no_saved_key(&home);
        }
        self.restore_preview.clear();
        if matches!(provider, P::Antigravity | P::Kiro | P::GithubCopilot) {
            // Copilot has no permission until its device flow ends.
            self.register_adapter_entry(&id, provider, provider != P::GithubCopilot);
        }
        self.list_profiles()
    }

    pub fn rename_profile(&mut self, id: &str, label: &str) -> Result<ProfileView, CommandError> {
        validate_profile_id(id)?;
        validate_profile_label(label)?;
        self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        self.storage
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .rename_profile(id, label)
            .map_err(profile_error)?;
        self.restore_preview.clear();
        self.list_profiles()
    }

    pub fn set_profile_archived(
        &mut self,
        id: &str,
        archived: bool,
    ) -> Result<ProfileView, CommandError> {
        validate_profile_id(id)?;
        self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        self.storage
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .set_profile_archived(id, archived)
            .map_err(profile_error)?;
        if archived {
            self.revoke_monitoring_profile(id, MonitoringIssue::ProfileUnavailable);
            self.activity_reviews.remove(id);
            self.quota_requests.remove(id);
            self.activity_requests.remove(id);
            // Keep archive and ticket invalidation serialized. These bounded joins wait only
            // for core provider workers, which never acquire the Workspace lock.
            self.provider.cancel_profile_operations(id)?;
            self.monitoring_profile_cancelled(id);
        } else {
            self.resume_archived(id);
        }
        self.restore_preview.clear();
        self.list_profiles()
    }

    pub fn backup_inspection_directory(&self) -> Result<PathBuf, CommandError> {
        self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        Ok(self.directory.join("backup-inspection"))
    }

    pub fn prepare_restore_preview(
        &mut self,
        source_directory: &Path,
        file_name: &str,
        password: Zeroizing<String>,
    ) -> Result<RestorePreview, CommandError> {
        self.restore_preview.require_open()?;
        self.restore_preview.clear();
        let storage = self.storage.as_mut().ok_or(CommandError::WorkspaceLocked)?;
        let prepared = restore::prepare(
            storage,
            &self.directory,
            source_directory,
            file_name,
            password,
        )?;
        self.restore_preview.install(prepared)
    }

    pub fn list_restore_checkpoints(&self) -> Result<restore::CheckpointList, CommandError> {
        self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        restore::list_checkpoints(&self.directory)
    }

    pub fn prepare_checkpoint_restore_preview(
        &mut self,
        id: &str,
    ) -> Result<restore::CheckpointRestorePreview, CommandError> {
        restore::validate_preview_id(id)?;
        self.restore_preview.require_open()?;
        self.restore_preview.clear();
        let storage = self.storage.as_mut().ok_or(CommandError::WorkspaceLocked)?;
        let prepared = restore::prepare_checkpoint(storage, &self.directory, id)?;
        let preview = self.restore_preview.install(prepared)?;
        Ok(restore::CheckpointRestorePreview::from_preview(
            id.into(),
            preview,
        ))
    }

    pub fn apply_restore(
        &mut self,
        id: &str,
        confirmed: bool,
    ) -> Result<restore::Applied, CommandError> {
        restore::validate_preview_id(id)?;
        if !confirmed {
            return Err(CommandError::InvalidArguments);
        }
        self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        let prepared = self.restore_preview.take(id)?;
        self.profile_removal = None;
        // Owned children must finish cleanup before records can point at different managed homes.
        self.revoke_all_monitoring(MonitoringIssue::SourceChanged);
        self.provider.quiesce()?;
        self.activity_reviews.clear();
        // Clear MCP grants before swapping databases so a running MCP client cannot read restored
        // accounts under stale grants and a failed restore leaves MCP disabled (OU-DATA-027, OU-PORT-002).
        crate::mcp_settings::clear_grants(&self.directory)?;
        let storage = self.storage.as_mut().ok_or(CommandError::WorkspaceLocked)?;
        // Invalidate before either database swap, including a crash before apply returns.
        self.scan_generation = Default::default();
        for name in crate::local_logs::SCANNER_FILES {
            match std::fs::remove_file(self.directory.join(name)) {
                Ok(()) => {}
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
                Err(_) => return Err(CommandError::StorageUnavailable),
            }
        }
        let applied = restore::apply(storage, &self.directory, prepared)?;
        // Restored descriptive connection states never restore runtime monitoring permission.
        self.monitoring.reset_after_restore();
        self.activity_sessions.clear();
        self.quota_sessions.clear();
        self.past_warnings.get_mut().clear();
        self.quota_requests.clear();
        self.activity_requests.clear();
        self.activity_reviews.clear();
        Ok(applied)
    }

    pub fn cancel_restore_preview(&mut self, id: &str) -> Result<Cancelled, CommandError> {
        restore::validate_preview_id(id)?;
        self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        self.restore_preview.cancel(id)
    }

    pub fn inspect_provider_executable(
        &self,
        path: &str,
    ) -> Result<provider::ExecutableCandidate, CommandError> {
        self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        self.provider.inspect(path)
    }

    pub fn provider_discovery_profiles(&self) -> Result<PathBuf, CommandError> {
        self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        Ok(self.directory.join("profiles"))
    }

    pub fn approve_provider_executable(
        &self,
        id: &str,
        confirmed: bool,
    ) -> Result<provider::ExecutableApproval, CommandError> {
        self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        self.provider.approve(id, confirmed)
    }

    pub fn start_profile_check(
        &mut self,
        id: &str,
    ) -> Result<provider::PendingCheck, CommandError> {
        let (home, revision, path) = self.selected_provider_home(id)?;
        self.provider.start(id, &home, revision, &path)
    }

    fn selected_provider_home(
        &mut self,
        id: &str,
    ) -> Result<(String, openusage_storage::StorageRevision, PathBuf), CommandError> {
        self.selected_provider_home_for(id, false)
    }

    fn selected_provider_home_for(
        &mut self,
        id: &str,
        allow_archived: bool,
    ) -> Result<(String, openusage_storage::StorageRevision, PathBuf), CommandError> {
        validate_profile_id(id)?;
        let storage = self.storage.as_mut().ok_or(CommandError::WorkspaceLocked)?;
        let state = storage
            .restore_state()
            .map_err(|_| CommandError::StorageUnavailable)?;
        let profile = storage
            .list_profiles()
            .map_err(profile_error)?
            .into_iter()
            .find(|profile| profile.id == id)
            .ok_or(CommandError::ProfileNotFound)?;
        if profile.archived && !allow_archived {
            return Err(CommandError::ProviderProfileArchived);
        }
        if profile.environment != ProfileEnvironment::Native {
            return Err(CommandError::ProviderUnsupported);
        }
        let mappings = storage
            .restore_home_mappings(&state.revision)
            .map_err(|_| CommandError::ProviderHomeUnavailable)?;
        let home = mappings
            .into_iter()
            .find(|home| home.profile_id == id)
            .ok_or(CommandError::ProviderHomeUnavailable)?;
        let parent = self.directory.join("profiles");
        let path = parent.join(&home.managed_home_reference);
        for directory in [&parent, &path] {
            if !existing_private_directory(directory)
                .map_err(|_| CommandError::ProviderHomeUnavailable)?
            {
                return Err(CommandError::ProviderHomeUnavailable);
            }
        }
        Ok((home.managed_home_reference, state.revision, path))
    }

    pub fn begin_profile_login(
        &mut self,
        id: &str,
        approval_id: &str,
        confirmed: bool,
    ) -> Result<provider::LoginReceipt, CommandError> {
        self.begin_profile_login_flow(id, approval_id, confirmed, false)
    }

    pub fn begin_profile_browser_login(
        &mut self,
        id: &str,
        approval_id: &str,
        confirmed: bool,
    ) -> Result<provider::LoginReceipt, CommandError> {
        self.begin_profile_login_flow(id, approval_id, confirmed, true)
    }

    fn begin_profile_login_flow(
        &mut self,
        id: &str,
        approval_id: &str,
        confirmed: bool,
        browser: bool,
    ) -> Result<provider::LoginReceipt, CommandError> {
        if !confirmed {
            return Err(CommandError::InvalidArguments);
        }
        restore::validate_preview_id(approval_id)?;
        validate_profile_id(id)?;
        let provider = self
            .storage
            .as_ref()
            .ok_or(CommandError::WorkspaceLocked)?
            .list_profiles()
            .map_err(profile_error)?
            .into_iter()
            .find(|profile| profile.id == id)
            .ok_or(CommandError::ProfileNotFound)?
            .provider;
        if provider != openusage_storage::ProfileProvider::Codex {
            return Err(CommandError::ProviderUnsupported);
        }
        self.revoke_monitoring_profile(id, MonitoringIssue::SignInRequired);
        let (home, revision, path) = self.selected_provider_home(id)?;
        let mut receipt = if browser {
            self.provider
                .begin_browser_login(id, approval_id, &home, revision, &path)?
        } else {
            self.provider
                .begin_login(id, approval_id, &home, revision, &path)?
        };
        // A newly accepted sign-in supersedes replies waiting for the Workspace lock.
        self.quota_requests.remove(id);
        self.activity_requests.remove(id);
        receipt.monitoring = self.monitoring_state().as_str();
        Ok(receipt)
    }

    pub fn await_profile_login_prompt(
        &self,
        id: &str,
        attempt: &str,
    ) -> Result<provider::AwaitingLoginPrompt, CommandError> {
        self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        self.provider.await_login_prompt(id, attempt)
    }

    pub fn open_profile_login_page(
        &mut self,
        id: &str,
        attempt: &str,
        dispatch: impl FnOnce(&str) -> Result<(), CommandError>,
    ) -> Result<(), CommandError> {
        self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        let binding = self.provider.login_browser_binding(id, attempt)?;
        self.require_login_binding(&binding)?;
        self.provider.open_login_browser(id, attempt, dispatch)
    }

    pub fn complete_profile_login(
        &self,
        id: &str,
        attempt: &str,
    ) -> Result<provider::CompletingLogin, CommandError> {
        self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        self.provider.complete_login(id, attempt)
    }

    pub fn finish_profile_login_prompt(
        &mut self,
        ready: provider::ReadyLoginPrompt,
    ) -> Result<provider::LoginPromptReceipt, CommandError> {
        if let Err(error) = self.require_login_binding(&ready.binding) {
            ready.abort();
            return Err(error);
        }
        ready.publish()
    }

    pub fn finish_profile_login(
        &mut self,
        completed: provider::CompletedLogin,
    ) -> Result<provider::LoginOutcome, CommandError> {
        if let Err(error) = self.require_login_binding(&completed.binding) {
            completed.abort();
            return Err(error);
        }
        let eligibility = completed.binding.clone();
        let storage = self.storage.as_mut().ok_or(CommandError::WorkspaceLocked)?;
        let mut changed = false;
        let mut outcome = completed.publish(|binding, diagnostic| {
            let previous = storage
                .list_profiles()
                .map_err(profile_error)?
                .into_iter()
                .find(|profile| profile.id == binding.profile_id)
                .ok_or(CommandError::ProviderLoginCancelled)?;
            let connection = match diagnostic.identity_confidence {
                provider::DiagnosticIdentity::Provisional => ProfileConnectionState::Connected,
                provider::DiagnosticIdentity::Unknown => ProfileConnectionState::Error,
            };
            let committed = storage
                .record_profile_connection(&binding.profile_id, &binding.home_reference, connection)
                .map_err(|error| match error {
                    ProfileError::NotFound | ProfileError::StaleConnectionTarget => {
                        CommandError::ProviderLoginCancelled
                    }
                    other => profile_error(other),
                })?;
            changed = committed.connection_state != previous.connection_state;
            Ok(())
        })?;
        if changed {
            self.restore_preview.clear();
        }
        // Email and plan cannot prove that this is the account of the earlier reading (OU-ID-008).
        // That reading stays in the history, and only a new one is live.
        for sessions in [&mut self.quota_sessions, &mut self.activity_sessions] {
            if let Some((_, observed)) = sessions.get_mut(&eligibility.profile_id) {
                *observed = None;
            }
        }
        if outcome.diagnostic.identity_confidence == provider::DiagnosticIdentity::Provisional {
            self.monitoring_login_committed(eligibility, outcome.attempt_id.clone());
        } else {
            self.revoke_monitoring_profile(
                &eligibility.profile_id,
                MonitoringIssue::SignInRequired,
            );
        }
        outcome.diagnostic.monitoring = self.monitoring_state().as_str();
        Ok(outcome)
    }

    fn require_login_binding(
        &mut self,
        binding: &provider::LoginBinding,
    ) -> Result<(), CommandError> {
        self.require_provider_binding(
            &binding.profile_id,
            &binding.home_reference,
            &binding.revision,
            CommandError::ProviderLoginCancelled,
        )
    }

    /// Revalidate a selected native profile if application records changed during an owned wait.
    fn require_provider_binding(
        &mut self,
        profile_id: &str,
        home_reference: &str,
        revision: &openusage_storage::StorageRevision,
        cancelled: CommandError,
    ) -> Result<(), CommandError> {
        self.require_provider_binding_for(profile_id, home_reference, revision, cancelled, false)
    }

    fn require_provider_binding_for(
        &mut self,
        profile_id: &str,
        home_reference: &str,
        revision: &openusage_storage::StorageRevision,
        cancelled: CommandError,
        allow_archived: bool,
    ) -> Result<(), CommandError> {
        let storage = self.storage.as_mut().ok_or(CommandError::WorkspaceLocked)?;
        let state = storage
            .restore_state()
            .map_err(|_| CommandError::StorageUnavailable)?;
        if &state.revision != revision {
            let profile = storage
                .list_profiles()
                .map_err(profile_error)?
                .into_iter()
                .find(|profile| profile.id == profile_id)
                .ok_or(cancelled)?;
            if (profile.archived && !allow_archived)
                || profile.environment != ProfileEnvironment::Native
            {
                return Err(cancelled);
            }
            let homes = storage
                .restore_home_mappings(&state.revision)
                .map_err(|_| CommandError::ProviderHomeUnavailable)?;
            if !homes.iter().any(|home| {
                home.profile_id == profile_id && home.managed_home_reference == home_reference
            }) {
                return Err(cancelled);
            }
        }
        Ok(())
    }

    /// This method runs only after the owned provider worker has joined.
    pub fn finish_profile_check(
        &mut self,
        check: provider::JoinedCheck,
    ) -> Result<provider::ConnectionDiagnostic, CommandError> {
        if let Err(error) = self.require_provider_binding(
            &check.profile_id,
            &check.home_reference,
            &check.revision,
            CommandError::ProviderCheckCancelled,
        ) {
            check.abort();
            return Err(error);
        }
        let mut diagnostic = check.finish()?;
        if diagnostic.authentication != provider::DiagnosticAuthentication::Chatgpt
            || diagnostic.identity_confidence != provider::DiagnosticIdentity::Provisional
        {
            self.revoke_monitoring_profile(&diagnostic.profile_id, MonitoringIssue::SignInRequired);
        }
        diagnostic.monitoring = self.monitoring_state().as_str();
        Ok(diagnostic)
    }

    pub fn load_profile_refresh_status(
        &self,
        id: &str,
    ) -> Result<provider::ProfileRefreshStatus, CommandError> {
        validate_profile_id(id)?;
        let storage = self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        if !storage
            .list_profiles()
            .map_err(profile_error)?
            .iter()
            .any(|profile| profile.id == id)
        {
            return Err(CommandError::ProfileNotFound);
        }
        self.provider.refresh_status(id)
    }

    pub fn begin_profile_collection_read(
        &mut self,
        id: &str,
        approval_id: &str,
    ) -> Result<provider::CollectionReceipt, CommandError> {
        let receipt = self.begin_profile_collection(id, approval_id, None)?;
        self.activity_reviews.remove(id);
        Ok(receipt)
    }

    pub fn review_profile_collection_association(
        &mut self,
        id: &str,
        approval_id: &str,
    ) -> Result<ReadAssociationReview, CommandError> {
        self.review_profile_association(id, approval_id, activity_storage::ReadKind::Collection)
    }

    pub fn begin_profile_collection_reassociation(
        &mut self,
        id: &str,
        approval_id: &str,
        review_id: &str,
        confirmed: bool,
    ) -> Result<provider::CollectionReceipt, CommandError> {
        if !confirmed {
            return Err(CommandError::InvalidArguments);
        }
        restore::validate_preview_id(review_id)?;
        let review =
            self.valid_profile_review(id, approval_id, activity_storage::ReadKind::Collection)?;
        if review.review_id != review_id {
            return Err(CommandError::ProviderCollectionReviewUnavailable);
        }
        let receipt = self.begin_profile_collection(id, approval_id, Some(review))?;
        self.activity_reviews.remove(id);
        Ok(receipt)
    }

    fn begin_profile_collection(
        &mut self,
        id: &str,
        approval_id: &str,
        review: Option<activity_storage::CachedAssociationReview>,
    ) -> Result<provider::CollectionReceipt, CommandError> {
        restore::validate_preview_id(approval_id)?;
        self.require_codex_enabled()?;
        let (home, revision, path) = self.selected_provider_home(id)?;
        let expected_binding = self
            .storage
            .as_ref()
            .ok_or(CommandError::WorkspaceLocked)?
            .profile_binding(id)
            .map_err(|_| CommandError::ProviderCollectionSaveFailed)?
            .map(|b| b.binding_id);
        if review
            .as_ref()
            .is_some_and(|r| Some(&r.previous_binding.binding_id) != expected_binding.as_ref())
        {
            return Err(CommandError::ProviderCollectionReviewUnavailable);
        }
        let mut receipt = self.provider.begin_collection(
            id,
            approval_id,
            &home,
            revision,
            &path,
            provider::ReadAssociation {
                expected_binding,
                review: review.map(|r| r.fence),
            },
        )?;
        self.quota_requests
            .insert(id.into(), receipt.request_id.clone());
        self.activity_requests
            .insert(id.into(), receipt.request_id.clone());
        self.record_manual_read(id, &receipt.request_id);
        receipt.monitoring = self.monitoring_state().as_str();
        Ok(receipt)
    }

    pub fn complete_profile_collection_read(
        &self,
        id: &str,
        request_id: &str,
    ) -> Result<provider::CompletingCollection, CommandError> {
        self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        self.provider.complete_collection(id, request_id)
    }

    pub fn begin_profile_quota_read(
        &mut self,
        id: &str,
        approval_id: &str,
    ) -> Result<provider::QuotaReceipt, CommandError> {
        let receipt = self.begin_profile_quota(id, approval_id, None)?;
        self.activity_reviews.remove(id);
        Ok(receipt)
    }

    pub fn review_profile_quota_association(
        &mut self,
        id: &str,
        approval_id: &str,
    ) -> Result<ReadAssociationReview, CommandError> {
        self.review_profile_association(id, approval_id, activity_storage::ReadKind::Quota)
    }

    pub fn begin_profile_quota_reassociation(
        &mut self,
        id: &str,
        approval_id: &str,
        review_id: &str,
        confirmed: bool,
    ) -> Result<provider::QuotaReceipt, CommandError> {
        if !confirmed {
            return Err(CommandError::InvalidArguments);
        }
        restore::validate_preview_id(review_id)?;
        let review =
            self.valid_profile_review(id, approval_id, activity_storage::ReadKind::Quota)?;
        if review.review_id != review_id {
            return Err(CommandError::ProviderQuotaReviewUnavailable);
        }
        let receipt = self.begin_profile_quota(id, approval_id, Some(review))?;
        self.activity_reviews.remove(id);
        Ok(receipt)
    }

    fn begin_profile_quota(
        &mut self,
        id: &str,
        approval_id: &str,
        review: Option<activity_storage::CachedAssociationReview>,
    ) -> Result<provider::QuotaReceipt, CommandError> {
        restore::validate_preview_id(approval_id)?;
        self.require_codex_enabled()?;
        let (home, revision, path) = self.selected_provider_home(id)?;
        let expected_binding = self
            .storage
            .as_ref()
            .ok_or(CommandError::WorkspaceLocked)?
            .profile_binding(id)
            .map_err(|_| CommandError::ProviderQuotaLoadFailed)?
            .map(|b| b.binding_id);
        if review
            .as_ref()
            .is_some_and(|r| Some(&r.previous_binding.binding_id) != expected_binding.as_ref())
        {
            return Err(CommandError::ProviderQuotaReviewUnavailable);
        }
        let mut receipt = self.provider.begin_quota(
            id,
            approval_id,
            &home,
            revision,
            &path,
            provider::ReadAssociation {
                expected_binding,
                review: review.map(|r| r.fence),
            },
        )?;
        self.quota_requests
            .insert(id.into(), receipt.request_id.clone());
        self.record_manual_read(id, &receipt.request_id);
        receipt.monitoring = self.monitoring_state().as_str();
        Ok(receipt)
    }

    pub fn complete_profile_quota_read(
        &self,
        id: &str,
        request_id: &str,
    ) -> Result<provider::CompletingQuota, CommandError> {
        self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        self.provider.complete_quota(id, request_id)
    }

    pub fn begin_profile_activity_read(
        &mut self,
        id: &str,
        approval_id: &str,
    ) -> Result<provider::ActivityReceipt, CommandError> {
        let receipt = self.begin_profile_activity(id, approval_id, None)?;
        self.activity_reviews.remove(id);
        Ok(receipt)
    }

    pub fn begin_profile_activity_reassociation(
        &mut self,
        id: &str,
        approval_id: &str,
        review_id: &str,
        confirmed: bool,
    ) -> Result<provider::ActivityReceipt, CommandError> {
        if !confirmed {
            return Err(CommandError::InvalidArguments);
        }
        restore::validate_preview_id(review_id)?;
        let review = self.valid_activity_review(id, approval_id)?;
        if review.review_id != review_id {
            return Err(CommandError::ProviderActivityReviewUnavailable);
        }
        let receipt = self.begin_profile_activity(id, approval_id, Some(review))?;
        // Only a successful start consumes the one-use approval.
        self.activity_reviews.remove(id);
        Ok(receipt)
    }

    fn begin_profile_activity(
        &mut self,
        id: &str,
        approval_id: &str,
        review: Option<activity_storage::CachedAssociationReview>,
    ) -> Result<provider::ActivityReceipt, CommandError> {
        restore::validate_preview_id(approval_id)?;
        self.require_codex_enabled()?;
        let (home, revision, path) = self.selected_provider_home(id)?;
        let expected_binding = self
            .storage
            .as_ref()
            .ok_or(CommandError::WorkspaceLocked)?
            .profile_binding(id)
            .map_err(|_| CommandError::ProviderActivityLoadFailed)?
            .map(|binding| binding.binding_id);
        if review.as_ref().is_some_and(|review| {
            Some(&review.previous_binding.binding_id) != expected_binding.as_ref()
        }) {
            return Err(CommandError::ProviderActivityReviewUnavailable);
        }
        let mut receipt = self.provider.begin_activity(
            id,
            approval_id,
            &home,
            revision,
            &path,
            provider::ReadAssociation {
                expected_binding,
                review: review.map(|review| review.fence),
            },
        )?;
        self.activity_requests
            .insert(id.into(), receipt.request_id.clone());
        self.record_manual_read(id, &receipt.request_id);
        receipt.monitoring = self.monitoring_state().as_str();
        Ok(receipt)
    }

    pub fn complete_profile_activity_read(
        &self,
        id: &str,
        request_id: &str,
    ) -> Result<provider::CompletingActivity, CommandError> {
        self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        self.provider.complete_activity(id, request_id)
    }

    fn ready(&self) -> Bootstrap {
        match self
            .storage
            .as_ref()
            .and_then(|storage| storage.metadata().ok())
        {
            Some(metadata) if metadata.schema_version > 0 => Bootstrap {
                storage: StorageState::Ready,
                theme: metadata.theme.as_str(),
                schema_version: Some(metadata.schema_version),
                active_profiles: Some(metadata.profile_count),
                monitoring: self.monitoring_state().as_str(),
                provider: "not_configured",
                key_protection: self.protection,
                storage_issue: None,
            },
            _ => self.recovery(StorageIssue::StorageUnavailable),
        }
    }

    fn recovery(&self, issue: StorageIssue) -> Bootstrap {
        Bootstrap::unavailable(StorageState::RecoveryRequired, self.protection, Some(issue))
    }
}

impl Drop for Workspace {
    fn drop(&mut self) {
        // Stop owned processes before field cleanup releases the workspace lease or database.
        self.restore_preview.close();
        let _ = self.provider.close();
    }
}

pub fn validate_profile_id(id: &str) -> Result<(), CommandError> {
    let parsed = uuid::Uuid::parse_str(id).map_err(|_| CommandError::InvalidProfileId)?;
    if parsed.hyphenated().to_string() != id {
        return Err(CommandError::InvalidProfileId);
    }
    Ok(())
}

pub fn validate_profile_label(label: &str) -> Result<(), CommandError> {
    if label.len() > 1024
        || label.chars().any(char::is_control)
        || !(1..=100).contains(&label.trim().chars().count())
    {
        return Err(CommandError::InvalidProfileLabel);
    }
    Ok(())
}

fn profile_error(error: ProfileError) -> CommandError {
    match error {
        ProfileError::InvalidId => CommandError::InvalidProfileId,
        ProfileError::InvalidLabel => CommandError::InvalidProfileLabel,
        ProfileError::CapacityReached => CommandError::ProfileCapacityReached,
        ProfileError::NotFound => CommandError::ProfileNotFound,
        _ => CommandError::ProfileUnavailable,
    }
}

pub fn validate_passphrase(passphrase: &str) -> Result<(), CommandError> {
    if passphrase.len() > 1024 {
        return Err(CommandError::PassphraseTooLong);
    }
    if passphrase.chars().count() < 12 {
        return Err(CommandError::PassphraseTooShort);
    }
    Ok(())
}

pub fn validate_unlock_passphrase(passphrase: &str) -> Result<(), CommandError> {
    if passphrase.is_empty() {
        return Err(CommandError::InvalidPassphrase);
    }
    if passphrase.len() > 1024 {
        return Err(CommandError::PassphraseTooLong);
    }
    Ok(())
}

fn regular_file_exists(path: &Path) -> Result<bool, CommandError> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.is_file() && !metadata.file_type().is_symlink() => {
            #[cfg(unix)]
            {
                use std::os::unix::fs::MetadataExt;
                if metadata.nlink() != 1 {
                    return Err(CommandError::StorageUnavailable);
                }
            }
            Ok(true)
        }
        Ok(_) => Err(CommandError::StorageUnavailable),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(_) => Err(CommandError::StorageUnavailable),
    }
}

fn secure_open(path: &Path, create: bool, exclusive: bool) -> Result<File, CommandError> {
    if !exclusive {
        regular_file_exists(path)?;
    }
    let mut options = OpenOptions::new();
    options
        .read(true)
        .write(true)
        .create(create)
        .create_new(exclusive)
        .truncate(false);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600).custom_flags(libc::O_NOFOLLOW);
    }
    options
        .open(path)
        .map_err(|_| CommandError::StorageUnavailable)
}

pub fn prepare_directory(path: &Path) -> Result<(), CommandError> {
    check_directory(path, true)
        .map(|_| ())
        .map_err(|error| match error {
            CommandError::InsufficientSpace => CommandError::StorageUnavailable,
            _ => error,
        })
}

pub(crate) fn prepare_export_directory(path: &Path) -> Result<(), CommandError> {
    check_directory(path, true)
        .map(|_| ())
        .map_err(|error| match error {
            CommandError::InsufficientSpace => error,
            _ => CommandError::ExportUnavailable,
        })
}

pub(crate) fn existing_private_directory(path: &Path) -> Result<bool, CommandError> {
    check_directory(path, false)
}

fn check_directory(path: &Path, create: bool) -> Result<bool, CommandError> {
    if !path.is_absolute()
        || path
            .components()
            .any(|part| matches!(part, std::path::Component::ParentDir))
    {
        return Err(CommandError::StorageUnavailable);
    }
    for ancestor in path.ancestors().collect::<Vec<_>>().into_iter().rev() {
        let metadata = match fs::symlink_metadata(ancestor) {
            Ok(metadata) => metadata,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound && !create => {
                return Ok(false);
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                let mut builder = fs::DirBuilder::new();
                #[cfg(unix)]
                {
                    use std::os::unix::fs::DirBuilderExt;
                    builder.mode(0o700);
                }
                builder
                    .create(ancestor)
                    .map_err(|error| match error.kind() {
                        std::io::ErrorKind::StorageFull => CommandError::InsufficientSpace,
                        _ => CommandError::StorageUnavailable,
                    })?;
                fs::symlink_metadata(ancestor).map_err(|_| CommandError::StorageUnavailable)?
            }
            Err(_) => return Err(CommandError::StorageUnavailable),
        };
        if !metadata.is_dir() || metadata.file_type().is_symlink() {
            return Err(CommandError::StorageUnavailable);
        }
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::{MetadataExt, PermissionsExt};
        let metadata = fs::metadata(path).map_err(|_| CommandError::StorageUnavailable)?;
        // geteuid reads the process identity and has no pointer arguments.
        if metadata.permissions().mode() & 0o077 != 0
            || metadata.uid() != unsafe { libc::geteuid() }
        {
            return Err(CommandError::StorageUnavailable);
        }
    }
    require_local_filesystem(path)?;
    Ok(true)
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
pub(crate) fn require_local_filesystem(path: &Path) -> Result<(), CommandError> {
    use std::os::unix::ffi::OsStrExt;
    let path = std::ffi::CString::new(path.as_os_str().as_bytes())
        .map_err(|_| CommandError::StorageUnavailable)?;
    let mut result = std::mem::MaybeUninit::<libc::statfs>::uninit();
    // statfs initializes the supplied structure on success. The C path stays alive during the call.
    if unsafe { libc::statfs(path.as_ptr(), result.as_mut_ptr()) } != 0 {
        return Err(CommandError::StorageUnavailable);
    }
    // A successful statfs call initializes every structure field.
    let result = unsafe { result.assume_init() };
    #[cfg(target_os = "linux")]
    let local = matches!(
        result.f_type as u64,
        0xef53
            | 0x0102_1994
            | 0x9123_683e
            | 0x5846_5342
            | 0x2fc1_2fc1
            | 0x794c_7630
            | 0x8584_58f6
            | 0xf2f5_2010
    );
    #[cfg(target_os = "macos")]
    let local = result.f_flags & libc::MNT_LOCAL as u32 != 0;
    if !local {
        return Err(CommandError::StorageUnavailable);
    }
    Ok(())
}

#[cfg(target_os = "windows")]
pub(crate) fn require_local_filesystem(path: &Path) -> Result<(), CommandError> {
    use std::path::{Component, Prefix};
    use windows_sys::Win32::Storage::FileSystem::GetDriveTypeW;
    use windows_sys::Win32::System::WindowsProgramming::DRIVE_FIXED;
    let drive = match path.components().next() {
        Some(Component::Prefix(prefix)) => match prefix.kind() {
            Prefix::Disk(drive) | Prefix::VerbatimDisk(drive) => drive,
            _ => return Err(CommandError::StorageUnavailable),
        },
        _ => return Err(CommandError::StorageUnavailable),
    };
    let root = [u16::from(drive), u16::from(b':'), u16::from(b'\\'), 0];
    // The root is a live, null-terminated Windows drive path.
    if unsafe { GetDriveTypeW(root.as_ptr()) } != DRIVE_FIXED {
        return Err(CommandError::StorageUnavailable);
    }
    Ok(())
}

#[cfg(all(test, unix))]
mod login_tests;

#[cfg(all(test, unix))]
mod quota_tests;

#[cfg(test)]
mod tests;

#[cfg(all(test, unix))]
mod activity_tests;

#[cfg(all(test, unix))]
mod collection_tests;

#[cfg(all(test, unix))]
mod monitoring_tests;
