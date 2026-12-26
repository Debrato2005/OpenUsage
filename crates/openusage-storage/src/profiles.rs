use crate::Storage;
use rusqlite::{Connection, OptionalExtension, Row, TransactionBehavior, params};
use std::fmt;
use uuid::Uuid;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum ProfileEnvironment {
    Native,
    Wsl,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum ProfileConnectionState {
    Connected,
    AuthenticationRequired,
    Unauthorized,
    Offline,
    Unsupported,
    Error,
}
impl ProfileConnectionState {
    /// Offline keeps the sign-in and the saved readings. Only the provider was out of reach.
    pub fn is_signed_in(self) -> bool {
        matches!(self, Self::Connected | Self::Offline)
    }
}

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub enum ProfileProvider {
    #[default]
    Codex,
    Claude,
    Gemini,
    Antigravity,
    FixtureApi,
    FixtureDevice,
    GithubCopilot,
    Kiro,
    OpenRouter,
    Glm,
    DeepSeek,
    Kimi,
    MiniMax,
    Cline,
}
impl ProfileProvider {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Codex => "codex",
            Self::Claude => "claude",
            Self::Gemini => "gemini",
            Self::Antigravity => "antigravity",
            Self::FixtureApi => "fixture_api",
            Self::FixtureDevice => "fixture_device",
            Self::GithubCopilot => "github-copilot",
            Self::Kiro => "kiro",
            Self::OpenRouter => "openrouter",
            Self::Glm => "glm",
            Self::DeepSeek => "deepseek",
            Self::Kimi => "kimi",
            Self::MiniMax => "minimax",
            Self::Cline => "cline",
        }
    }
    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "codex" => Some(Self::Codex),
            "claude" => Some(Self::Claude),
            "gemini" => Some(Self::Gemini),
            "antigravity" => Some(Self::Antigravity),
            "fixture_api" => Some(Self::FixtureApi),
            "fixture_device" => Some(Self::FixtureDevice),
            "github-copilot" => Some(Self::GithubCopilot),
            "kiro" => Some(Self::Kiro),
            "openrouter" => Some(Self::OpenRouter),
            "glm" => Some(Self::Glm),
            "deepseek" => Some(Self::DeepSeek),
            "kimi" => Some(Self::Kimi),
            "minimax" => Some(Self::MiniMax),
            "cline" => Some(Self::Cline),
            _ => None,
        }
    }
}

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub enum ProfileAuthMode {
    #[default]
    DeviceCode,
    Browser,
    StatusLine,
    Cli,
    LocalOnly,
    ApiKey,
}
impl ProfileAuthMode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::DeviceCode => "device_code",
            Self::Browser => "browser",
            Self::StatusLine => "status_line",
            Self::Cli => "cli",
            Self::LocalOnly => "local_only",
            Self::ApiKey => "api_key",
        }
    }
    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "device_code" => Some(Self::DeviceCode),
            "browser" => Some(Self::Browser),
            "status_line" => Some(Self::StatusLine),
            "cli" => Some(Self::Cli),
            "local_only" => Some(Self::LocalOnly),
            "api_key" => Some(Self::ApiKey),
            _ => None,
        }
    }
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ProfileSummary {
    pub id: String,
    pub label: String,
    pub environment: ProfileEnvironment,
    pub connection_state: ProfileConnectionState,
    pub archived: bool,
    pub provider: ProfileProvider,
    pub auth_mode: ProfileAuthMode,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum ProfileError {
    InvalidId,
    InvalidLabel,
    InvalidHomeReference,
    DuplicateId,
    HomeInUse,
    CapacityReached,
    NotFound,
    StaleConnectionTarget,
    ReadFailed,
    WriteFailed,
}

impl fmt::Display for ProfileError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::InvalidId => "Use a canonical lowercase profile UUID.",
            Self::InvalidLabel => {
                "Use 1 to 100 characters without control characters for the profile label."
            }
            Self::InvalidHomeReference => {
                "Use a canonical lowercase UUID for the managed home reference."
            }
            Self::DuplicateId => "This profile UUID already exists.",
            Self::HomeInUse => "Another profile already uses this managed home reference.",
            Self::CapacityReached => {
                "The profile could not be saved. Check available storage and try again."
            }
            Self::NotFound => "The profile does not exist.",
            Self::StaleConnectionTarget => {
                "The profile or its managed home changed. Check the profile again."
            }
            Self::ReadFailed => "The profile records could not be read.",
            Self::WriteFailed => "The profile change could not be saved.",
        })
    }
}

impl std::error::Error for ProfileError {}

impl Storage {
    /// Return a single profile by canonical UUID without scanning other profiles.
    pub fn profile(&self, id: &str) -> Result<ProfileSummary, ProfileError> {
        validate_uuid(id).map_err(|()| ProfileError::InvalidId)?;
        profile_by_id(&self.connection, id)
    }

    /// Return active and archived profiles without managed home references or credentials.
    pub fn list_profiles(&self) -> Result<Vec<ProfileSummary>, ProfileError> {
        let mut statement = self
            .connection
            .prepare(
                "SELECT id, name, environment, connection_state, archived, provider, auth_mode FROM profiles \
             ORDER BY archived, created_at, id",
            )
            .map_err(|_| ProfileError::ReadFailed)?;
        statement
            .query_map([], read_profile)
            .map_err(|_| ProfileError::ReadFailed)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|_| ProfileError::ReadFailed)
    }

    /// The native caller supplies UUIDs and owns all managed directory creation and approval.
    /// This operation creates only a native Codex device-code profile that requires authentication.
    pub fn create_profile(
        &mut self,
        id: &str,
        label: &str,
        managed_home_reference: &str,
    ) -> Result<ProfileSummary, ProfileError> {
        self.create_profile_for(
            id,
            label,
            managed_home_reference,
            ProfileProvider::Codex,
            ProfileAuthMode::DeviceCode,
        )
    }

    /// Creates a native profile for an explicit provider and auth mode (SC-042).
    pub fn create_profile_for(
        &mut self,
        id: &str,
        label: &str,
        managed_home_reference: &str,
        provider: ProfileProvider,
        auth_mode: ProfileAuthMode,
    ) -> Result<ProfileSummary, ProfileError> {
        validate_uuid(id).map_err(|()| ProfileError::InvalidId)?;
        validate_uuid(managed_home_reference).map_err(|()| ProfileError::InvalidHomeReference)?;
        let label = validate_label(label)?;
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|_| ProfileError::WriteFailed)?;
        let duplicate: bool = transaction
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM profiles WHERE id = ?1)",
                [id],
                |row| row.get(0),
            )
            .map_err(|_| ProfileError::ReadFailed)?;
        if duplicate {
            return Err(ProfileError::DuplicateId);
        }
        let home_in_use: bool = transaction
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM profiles WHERE approved_home_reference = ?1)",
                [managed_home_reference],
                |row| row.get(0),
            )
            .map_err(|_| ProfileError::ReadFailed)?;
        if home_in_use {
            return Err(ProfileError::HomeInUse);
        }
        transaction.execute(
            "INSERT INTO profiles \
             (id, name, environment, approved_home_reference, connection_state, archived, provider, auth_mode, created_at, updated_at) \
             VALUES (?1, ?2, 'native', ?3, 'authentication_required', 0, ?4, ?5, \
                     strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now'))",
            params![id, label, managed_home_reference, provider.as_str(), auth_mode.as_str()],
        ).map_err(|_| ProfileError::WriteFailed)?;
        let profile = profile_by_id(&transaction, id)?;
        transaction
            .commit()
            .map_err(|_| ProfileError::WriteFailed)?;
        Ok(profile)
    }

    pub fn rename_profile(
        &mut self,
        id: &str,
        label: &str,
    ) -> Result<ProfileSummary, ProfileError> {
        validate_uuid(id).map_err(|()| ProfileError::InvalidId)?;
        let label = validate_label(label)?;
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|_| ProfileError::WriteFailed)?;
        let changed = transaction.execute(
            "UPDATE profiles SET name = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?2",
            params![label, id],
        ).map_err(|_| ProfileError::WriteFailed)?;
        if changed == 0 {
            return Err(ProfileError::NotFound);
        }
        let profile = profile_by_id(&transaction, id)?;
        transaction
            .commit()
            .map_err(|_| ProfileError::WriteFailed)?;
        Ok(profile)
    }

    /// Record validated native connection evidence without changing account attribution or readings.
    pub fn record_profile_connection(
        &mut self,
        id: &str,
        expected_home_reference: &str,
        state: ProfileConnectionState,
    ) -> Result<ProfileSummary, ProfileError> {
        self.with_reading_transaction(ProfileError::WriteFailed, |tx| {
            tx.record_profile_connection(id, expected_home_reference, state)
        })
    }
}

impl crate::ReadingTransaction<'_> {
    pub fn record_profile_connection(
        &self,
        id: &str,
        expected_home_reference: &str,
        state: ProfileConnectionState,
    ) -> Result<ProfileSummary, ProfileError> {
        validate_uuid(id).map_err(|()| ProfileError::InvalidId)?;
        validate_uuid(expected_home_reference).map_err(|()| ProfileError::InvalidHomeReference)?;
        let transaction = self.connection;
        let mut profile = profile_by_id(transaction, id)?;
        let home: String = transaction
            .query_row(
                "SELECT approved_home_reference FROM profiles WHERE id = ?1",
                [id],
                |row| row.get(0),
            )
            .map_err(|_| ProfileError::ReadFailed)?;
        if home != expected_home_reference
            || profile.archived
            || profile.environment != ProfileEnvironment::Native
        {
            return Err(ProfileError::StaleConnectionTarget);
        }
        if profile.connection_state != state {
            let state_name = match state {
                ProfileConnectionState::Connected => "connected",
                ProfileConnectionState::AuthenticationRequired => "authentication_required",
                ProfileConnectionState::Unauthorized => "unauthorized",
                ProfileConnectionState::Offline => "offline",
                ProfileConnectionState::Unsupported => "unsupported",
                ProfileConnectionState::Error => "error",
            };
            transaction.execute(
                "UPDATE profiles SET connection_state = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?2",
                params![state_name, id],
            ).map_err(|_| ProfileError::WriteFailed)?;
            profile.connection_state = state;
        }

        Ok(profile)
    }
}

impl Storage {
    /// The caller must confirm provider logout for the held selected home first.
    pub fn record_profile_sign_out(&mut self, id: &str) -> Result<ProfileSummary, ProfileError> {
        validate_uuid(id).map_err(|()| ProfileError::InvalidId)?;
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|_| ProfileError::WriteFailed)?;
        let mut profile = profile_by_id(&tx, id)?;
        if profile.environment != ProfileEnvironment::Native {
            return Err(ProfileError::StaleConnectionTarget);
        }
        if profile.connection_state != ProfileConnectionState::AuthenticationRequired {
            tx.execute("UPDATE profiles SET connection_state='authentication_required', updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?1", [id]).map_err(|_| ProfileError::WriteFailed)?;
            profile.connection_state = ProfileConnectionState::AuthenticationRequired;
        }
        tx.commit().map_err(|_| ProfileError::WriteFailed)?;
        Ok(profile)
    }

    /// Archiving preserves the UUID, account association, and stored records.
    pub fn set_profile_archived(
        &mut self,
        id: &str,
        archived: bool,
    ) -> Result<ProfileSummary, ProfileError> {
        validate_uuid(id).map_err(|()| ProfileError::InvalidId)?;
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|_| ProfileError::WriteFailed)?;
        let mut profile = profile_by_id(&transaction, id)?;
        if profile.archived != archived {
            transaction.execute(
                "UPDATE profiles SET archived = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?2",
                params![archived, id],
            ).map_err(|_| ProfileError::WriteFailed)?;
            profile.archived = archived;
        }
        transaction
            .commit()
            .map_err(|_| ProfileError::WriteFailed)?;
        Ok(profile)
    }
}

pub(crate) fn validate_uuid(value: &str) -> Result<(), ()> {
    let id = Uuid::parse_str(value).map_err(|_| ())?;
    if id.hyphenated().to_string() != value {
        return Err(());
    }
    Ok(())
}

fn validate_label(value: &str) -> Result<&str, ProfileError> {
    if value.len() > 1024 || value.chars().any(char::is_control) {
        return Err(ProfileError::InvalidLabel);
    }
    let label = value.trim();
    if !(1..=100).contains(&label.chars().count()) {
        return Err(ProfileError::InvalidLabel);
    }
    Ok(label)
}

pub(crate) fn profile_by_id(
    connection: &Connection,
    id: &str,
) -> Result<ProfileSummary, ProfileError> {
    connection
        .query_row(
            "SELECT id, name, environment, connection_state, archived, provider, auth_mode FROM profiles WHERE id = ?1",
            [id],
            read_profile,
        )
        .optional()
        .map_err(|_| ProfileError::ReadFailed)?
        .ok_or(ProfileError::NotFound)
}

fn read_profile(row: &Row<'_>) -> rusqlite::Result<ProfileSummary> {
    let environment = match row.get::<_, String>(2)?.as_str() {
        "native" => ProfileEnvironment::Native,
        "wsl" => ProfileEnvironment::Wsl,
        _ => return Err(rusqlite::Error::InvalidQuery),
    };
    let connection_state = match row.get::<_, String>(3)?.as_str() {
        "connected" => ProfileConnectionState::Connected,
        "authentication_required" => ProfileConnectionState::AuthenticationRequired,
        "unauthorized" => ProfileConnectionState::Unauthorized,
        "offline" => ProfileConnectionState::Offline,
        "unsupported" => ProfileConnectionState::Unsupported,
        "error" => ProfileConnectionState::Error,
        _ => return Err(rusqlite::Error::InvalidQuery),
    };
    let provider = ProfileProvider::parse(row.get::<_, String>(5)?.as_str())
        .ok_or(rusqlite::Error::InvalidQuery)?;
    let auth_mode = ProfileAuthMode::parse(row.get::<_, String>(6)?.as_str())
        .ok_or(rusqlite::Error::InvalidQuery)?;
    Ok(ProfileSummary {
        id: row.get(0)?,
        label: row.get(1)?,
        environment,
        connection_state,
        archived: row.get(4)?,
        provider,
        auth_mode,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Barrier};

    const KEY: [u8; 32] = [0x71; 32];

    fn id(number: u32) -> String {
        format!("{number:08x}-0000-4000-8000-000000000000")
    }

    fn records(
        storage: &Storage,
    ) -> std::collections::BTreeMap<String, Vec<Vec<rusqlite::types::Value>>> {
        let names = storage.connection.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").unwrap()
            .query_map([], |row| row.get::<_, String>(0)).unwrap().collect::<Result<Vec<_>, _>>().unwrap();
        names
            .into_iter()
            .map(|name| {
                let mut statement = storage
                    .connection
                    .prepare(&format!(
                        "SELECT * FROM \"{}\" ORDER BY rowid",
                        name.replace('"', "\"\"")
                    ))
                    .unwrap();
                let columns = statement.column_count();
                let rows = statement
                    .query_map([], |row| {
                        (0..columns)
                            .map(|index| row.get(index))
                            .collect::<rusqlite::Result<Vec<_>>>()
                    })
                    .unwrap()
                    .collect::<Result<Vec<_>, _>>()
                    .unwrap();
                (name, rows)
            })
            .collect()
    }

    #[test]
    fn confirmed_sign_out_keeps_archived_history_other_profiles_and_repeated_status_exact() {
        let directory = crate::tests::private_directory();
        let path = directory.path().join("signout.db");
        let mut storage = Storage::create(&path, &KEY).unwrap();
        storage
            .create_profile(&id(1), "First account", &id(10))
            .unwrap();
        storage
            .create_profile(&id(2), "Second account", &id(20))
            .unwrap();
        storage
            .record_profile_connection(&id(1), &id(10), ProfileConnectionState::Connected)
            .unwrap();
        crate::backup_validation::activity_fixture(&mut storage, &id(1), &id(10), 100);
        storage.set_profile_archived(&id(1), true).unwrap();
        let mut expected = records(&storage);
        let signed_out = storage.record_profile_sign_out(&id(1)).unwrap();
        assert!(signed_out.archived);
        assert_eq!(
            signed_out.connection_state,
            ProfileConnectionState::AuthenticationRequired
        );
        let actual = records(&storage);
        let after = actual["profiles"]
            .iter()
            .find(|row| row[0] == rusqlite::types::Value::Text(id(1)))
            .unwrap();
        let row = expected
            .get_mut("profiles")
            .unwrap()
            .iter_mut()
            .find(|row| row[0] == rusqlite::types::Value::Text(id(1)))
            .unwrap();
        row[5] = rusqlite::types::Value::Text("authentication_required".into());
        row[8] = after[8].clone();
        assert_eq!(actual, expected);
        storage.record_profile_sign_out(&id(1)).unwrap();
        assert_eq!(records(&storage), expected);
        drop(storage);
        assert_eq!(records(&Storage::open(&path, &KEY).unwrap()), expected);
    }

    #[test]
    fn failed_sign_out_status_write_rolls_back_without_changing_saved_records() {
        let directory = crate::tests::private_directory();
        let mut storage =
            Storage::create(&directory.path().join("signout-failure.db"), &KEY).unwrap();
        storage
            .create_profile(&id(1), "First account", &id(10))
            .unwrap();
        storage
            .record_profile_connection(&id(1), &id(10), ProfileConnectionState::Connected)
            .unwrap();
        storage.connection.execute_batch("CREATE TRIGGER sign_out_fault BEFORE UPDATE ON profiles BEGIN SELECT RAISE(ABORT,'synthetic write failure'); END;").unwrap();
        let expected = records(&storage);
        assert_eq!(
            storage.record_profile_sign_out(&id(1)),
            Err(ProfileError::WriteFailed)
        );
        assert_eq!(records(&storage), expected);
    }

    #[test]
    fn validated_connection_survives_encrypted_reopen_without_changing_other_records() {
        let directory = crate::tests::private_directory();
        let path = directory.path().join("connection.db");
        let mut storage = Storage::create(&path, &KEY).unwrap();
        storage
            .create_profile(&id(1), "Validated synthetic profile", &id(10))
            .unwrap();
        storage
            .create_profile(&id(2), "Unchanged synthetic profile", &id(20))
            .unwrap();
        storage.connection.execute("INSERT INTO accounts VALUES (?1,NULL,'unknown','synthetic@example.invalid',NULL,'2026-10-18T00:00:00Z','2026-10-18T00:00:00Z')", [&id(30)]).unwrap();
        storage
            .connection
            .execute(
                "UPDATE profiles SET account_id=?1,updated_at='2000-01-01T00:00:00Z' WHERE id=?2",
                params![id(30), id(1)],
            )
            .unwrap();
        let mut expected = records(&storage);
        let updated = storage
            .record_profile_connection(&id(1), &id(10), ProfileConnectionState::Connected)
            .unwrap();
        assert_eq!(updated.connection_state, ProfileConnectionState::Connected);
        let after = records(&storage);
        let actual_row = after["profiles"]
            .iter()
            .find(|row| row[0] == rusqlite::types::Value::Text(id(1)))
            .unwrap();
        let expected_row = expected
            .get_mut("profiles")
            .unwrap()
            .iter_mut()
            .find(|row| row[0] == rusqlite::types::Value::Text(id(1)))
            .unwrap();
        expected_row[5] = rusqlite::types::Value::Text("connected".into());
        assert_ne!(actual_row[8], expected_row[8]);
        expected_row[8] = actual_row[8].clone();
        assert_eq!(
            after, expected,
            "Only the selected profile connection state and update time may change."
        );
        storage
            .record_profile_connection(&id(1), &id(10), ProfileConnectionState::Connected)
            .unwrap();
        assert_eq!(
            records(&storage),
            after,
            "Repeated evidence must not change the update time."
        );
        drop(storage);
        assert_eq!(records(&Storage::open(&path, &KEY).unwrap()), expected);
        assert!(Storage::open(&path, &[0x72; 32]).is_err());
    }

    #[test]
    fn connection_evidence_rejects_changed_homes_archival_and_non_native_targets() {
        let directory = crate::tests::private_directory();
        let path = directory.path().join("connection.db");
        let mut storage = Storage::create(&path, &KEY).unwrap();
        storage
            .create_profile(&id(1), "Synthetic profile", &id(10))
            .unwrap();
        let before = records(&storage);
        assert_eq!(
            storage.record_profile_connection(&id(1), &id(11), ProfileConnectionState::Connected),
            Err(ProfileError::StaleConnectionTarget)
        );
        assert_eq!(
            storage.record_profile_connection(&id(99), &id(10), ProfileConnectionState::Connected),
            Err(ProfileError::NotFound)
        );
        assert_eq!(records(&storage), before);
        storage.set_profile_archived(&id(1), true).unwrap();
        let archived = records(&storage);
        assert_eq!(
            storage.record_profile_connection(&id(1), &id(10), ProfileConnectionState::Connected),
            Err(ProfileError::StaleConnectionTarget)
        );
        assert_eq!(records(&storage), archived);
        storage.set_profile_archived(&id(1), false).unwrap();
        storage
            .connection
            .execute(
                "UPDATE profiles SET environment='wsl' WHERE id=?1",
                [&id(1)],
            )
            .unwrap();
        let wsl = records(&storage);
        assert_eq!(
            storage.record_profile_connection(&id(1), &id(10), ProfileConnectionState::Connected),
            Err(ProfileError::StaleConnectionTarget)
        );
        assert_eq!(records(&storage), wsl);
    }

    #[test]
    fn connection_write_and_commit_failures_preserve_all_saved_records() {
        let directory = crate::tests::private_directory();
        let path = directory.path().join("connection.db");
        let mut storage = Storage::create(&path, &KEY).unwrap();
        storage
            .create_profile(&id(1), "Synthetic profile", &id(10))
            .unwrap();
        let before = records(&storage);
        storage.connection.execute_batch("CREATE TRIGGER connection_fault BEFORE UPDATE OF connection_state ON profiles BEGIN SELECT RAISE(ABORT,'synthetic connection write failure'); END;").unwrap();
        assert_eq!(
            storage.record_profile_connection(&id(1), &id(10), ProfileConnectionState::Connected),
            Err(ProfileError::WriteFailed)
        );
        assert_eq!(records(&storage), before);
        storage
            .connection
            .execute_batch("DROP TRIGGER connection_fault")
            .unwrap();
        storage.connection.commit_hook(Some(|| true)).unwrap();
        assert_eq!(
            storage.record_profile_connection(&id(1), &id(10), ProfileConnectionState::Connected),
            Err(ProfileError::WriteFailed)
        );
        storage
            .connection
            .commit_hook(None::<fn() -> bool>)
            .unwrap();
        assert_eq!(records(&storage), before);
        drop(storage);
        let mut reopened = Storage::open(&path, &KEY).unwrap();
        assert_eq!(records(&reopened), before);
        assert_eq!(
            reopened
                .record_profile_connection(&id(1), &id(10), ProfileConnectionState::Connected)
                .unwrap()
                .connection_state,
            ProfileConnectionState::Connected
        );
    }

    #[test]
    fn concurrent_capacity_and_archive_preserve_profiles_across_reopen() {
        let directory = crate::tests::private_directory();
        let path = directory.path().join("profiles.db");
        let mut storage = Storage::create(&path, &KEY).unwrap();
        for number in 1..=9 {
            storage
                .create_profile(&id(number), "Synthetic profile", &id(number))
                .unwrap();
        }
        storage.connection.execute(
            "INSERT INTO accounts (id, identity_confidence, first_observed_at, last_observed_at) \
             VALUES (?1, 'unknown', '2026-10-18T00:00:00Z', '2026-10-18T00:00:00Z')", [&id(1)],
        ).unwrap();
        storage
            .connection
            .execute(
                "UPDATE profiles SET account_id = ?1, connection_state = 'offline' WHERE id = ?1",
                [&id(1)],
            )
            .unwrap();
        let original_created: String = storage
            .connection
            .query_row(
                "SELECT created_at FROM profiles WHERE id = ?1",
                [&id(1)],
                |row| row.get(0),
            )
            .unwrap();
        let barrier = Arc::new(Barrier::new(2));
        let handles: Vec<_> = (10..=11)
            .map(|number| {
                let mut connection = Storage::open(&path, &KEY).unwrap();
                let barrier = Arc::clone(&barrier);
                std::thread::spawn(move || {
                    barrier.wait();
                    connection.create_profile(&id(number), "Concurrent profile", &id(number))
                })
            })
            .collect();
        let results: Vec<_> = handles
            .into_iter()
            .map(|handle| handle.join().unwrap())
            .collect();
        assert_eq!(results.iter().filter(|result| result.is_ok()).count(), 2);
        assert_eq!(storage.metadata().unwrap().profile_count, 11);
        storage
            .create_profile(&id(12), "Twelfth profile", &id(12))
            .unwrap();
        assert!(storage.set_profile_archived(&id(1), true).unwrap().archived);
        assert_eq!(storage.metadata().unwrap().profile_count, 11);
        assert!(
            !storage
                .set_profile_archived(&id(1), false)
                .unwrap()
                .archived
        );
        assert!(
            !storage
                .set_profile_archived(&id(2), false)
                .unwrap()
                .archived
        );
        storage.set_profile_archived(&id(2), true).unwrap();
        assert!(
            !storage
                .set_profile_archived(&id(1), false)
                .unwrap()
                .archived
        );
        drop(storage);

        let reopened = Storage::open(&path, &KEY).unwrap();
        assert_eq!(reopened.metadata().unwrap().profile_count, 11);
        let profiles = reopened.list_profiles().unwrap();
        assert_eq!(profiles.len(), 12);
        let first = profiles.iter().find(|profile| profile.id == id(1)).unwrap();
        assert_eq!(first.connection_state, ProfileConnectionState::Offline);
        assert!(!first.archived);
        assert!(
            profiles
                .iter()
                .find(|profile| profile.id == id(2))
                .unwrap()
                .archived
        );
        let (account, home, created): (String, String, String) = reopened.connection.query_row(
            "SELECT account_id, approved_home_reference, created_at FROM profiles WHERE id = ?1", [&id(1)],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        ).unwrap();
        assert_eq!(account, id(1));
        assert_eq!(home, id(1));
        assert_eq!(created, original_created);
    }

    #[test]
    fn labels_ids_and_duplicate_homes_are_checked_without_losing_records() {
        let directory = crate::tests::private_directory();
        let path = directory.path().join("profiles.db");
        let mut storage = Storage::create(&path, &KEY).unwrap();
        let too_long = "é".repeat(101);
        for label in [
            "",
            " \u{2003} ",
            "line\nbreak",
            "tab\tlabel",
            "nul\0label",
            "\u{7f}",
            &too_long,
        ] {
            assert_eq!(
                storage.create_profile(&id(1), label, &id(1)),
                Err(ProfileError::InvalidLabel)
            );
        }
        for invalid in [
            "../external",
            "ABCDEF01-0000-4000-8000-000000000000",
            "00000001000040008000000000000000",
        ] {
            assert_eq!(
                storage.create_profile(invalid, "Label", &id(1)),
                Err(ProfileError::InvalidId)
            );
            assert_eq!(
                storage.create_profile(&id(1), "Label", invalid),
                Err(ProfileError::InvalidHomeReference)
            );
        }
        let created = storage
            .create_profile(&id(1), " \u{2003} Trimmed label\u{a0} ", &id(1))
            .unwrap();
        assert_eq!(created.label, "Trimmed label");
        assert_eq!(created.environment, ProfileEnvironment::Native);
        assert_eq!(
            created.connection_state,
            ProfileConnectionState::AuthenticationRequired
        );
        let padded_boundary = format!("{}A", " ".repeat(1023));
        assert_eq!(
            storage
                .rename_profile(&id(1), &padded_boundary)
                .unwrap()
                .label,
            "A"
        );
        let oversized = format!("{}A", " ".repeat(1024));
        assert_eq!(
            storage.create_profile(&id(2), &oversized, &id(2)),
            Err(ProfileError::InvalidLabel)
        );
        assert_eq!(
            storage.rename_profile(&id(1), &oversized),
            Err(ProfileError::InvalidLabel)
        );
        let boundary = "é".repeat(100);
        assert_eq!(
            storage.rename_profile(&id(1), &boundary).unwrap().label,
            boundary
        );
        assert_eq!(
            storage.rename_profile(&id(1), &too_long),
            Err(ProfileError::InvalidLabel)
        );
        assert_eq!(
            storage.rename_profile(&id(1), "bad\nlabel"),
            Err(ProfileError::InvalidLabel)
        );
        let label = "Profile '; DELETE FROM profiles; --";
        let renamed = storage.rename_profile(&id(1), label).unwrap();
        assert_eq!(renamed.id, id(1));
        assert_eq!(renamed.label, label);
        storage.create_profile(&id(2), label, &id(2)).unwrap();
        assert_eq!(
            storage.create_profile(&id(1), "Duplicate ID", &id(3)),
            Err(ProfileError::DuplicateId)
        );
        assert_eq!(
            storage.create_profile(&id(3), "Duplicate home", &id(1)),
            Err(ProfileError::HomeInUse)
        );
        assert_eq!(
            storage.rename_profile(&id(99), "Missing"),
            Err(ProfileError::NotFound)
        );
        assert_eq!(
            storage.set_profile_archived(&id(99), true),
            Err(ProfileError::NotFound)
        );
        drop(storage);

        let reopened = Storage::open(&path, &KEY).unwrap();
        let profiles = reopened.list_profiles().unwrap();
        assert_eq!(profiles.len(), 2);
        assert!(profiles.iter().all(|profile| profile.label == label));
        assert!(profiles.iter().any(|profile| profile.id == renamed.id));
    }
}
