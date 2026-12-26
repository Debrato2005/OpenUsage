//! Production identity grouping, duplicate detection, and local-log attribution
//! (OU-DUP-001, OU-DUP-002, OU-ID-013, AT-07, AT-63, AT-64, OQ-1).
//!
//! Two readings represent one account only when both carry the same official
//! provider-issued account ID from the same provider family. Unofficial adapter
//! IDs, local-log IDs, email, label, folder, and matching numbers never merge
//! accounts or attribute logs as verified identity.

use crate::{BackupValidationError, Storage, StorageError, activity};
use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};

pub(crate) const TABLES: &[(&str, &str)] = &[
    (
        "profile_identities",
        "profile_id,provider_group,source_label,source_level,returned_email,verified_account_id,activity_tokens,updated_at",
    ),
    (
        "local_session_accounts",
        "log_source_id,tool,session_key,provider_account_id,updated_at_utc",
    ),
];

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ProfileIdentityInput {
    pub profile_id: String,
    pub provider_group: String,
    pub source_label: String,
    pub source_level: String,
    pub returned_email: Option<String>,
    pub verified_account_id: Option<String>,
    pub activity_tokens: Option<u128>,
    pub updated_at: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CombinedAccount {
    pub provider: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub verified_account_id: Option<String>,
    pub sources: Vec<String>,
    pub profile_ids: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub activity_tokens: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CombinedAccountsSummary {
    pub combined_accounts: Vec<CombinedAccount>,
    pub verified_activity_tokens: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogAllocation {
    pub tool: String,
    pub profile_id: Option<String>,
    pub total_tokens: String,
}

#[derive(Clone, Debug)]
struct ActiveIdentity {
    profile_id: String,
    provider_group: String,
    source_label: String,
    normalized_email: Option<String>,
    verified_account_id: Option<String>,
    activity_tokens: Option<u128>,
}

pub fn provider_family(provider: &str) -> &str {
    match provider {
        "codex" | "openai" => "openai",
        "claude" | "anthropic" => "anthropic",
        "gemini" | "antigravity" | "google" => "google",
        other => other,
    }
}

pub fn local_log_provider(tool: &str) -> &str {
    match tool {
        "codex" => "openai",
        "claude" => "anthropic",
        "gemini" | "antigravity" => "google",
        other => other,
    }
}

fn valid_text(value: &str, max_bytes: usize) -> bool {
    !value.trim().is_empty() && value.len() <= max_bytes && !value.chars().any(char::is_control)
}

fn valid_source_level(value: &str) -> bool {
    matches!(value, "official" | "unofficial" | "provisional")
}

pub fn valid_account_id(value: &str) -> bool {
    valid_text(value, 128)
}

fn normalize_email(email: &str) -> Option<String> {
    valid_text(email, 254).then(|| email.trim().to_lowercase())
}

fn valid_decimal_u128(text: &str) -> Option<u128> {
    if text.is_empty()
        || text.len() > 39
        || !text.bytes().all(|b| b.is_ascii_digit())
        || (text.len() > 1 && text.starts_with('0'))
    {
        return None;
    }
    text.parse::<u128>().ok()
}

fn canonical_uuid(value: &str) -> bool {
    value.len() == 36
        && value.bytes().enumerate().all(|(i, b)| match i {
            8 | 13 | 18 | 23 => b == b'-',
            _ => b.is_ascii_hexdigit(),
        })
}

fn read_active_identity(row: &Row<'_>) -> rusqlite::Result<Option<ActiveIdentity>> {
    let profile_id: String = row.get(0)?;
    let profile_provider: String = row.get(1)?;
    let identity_provider: Option<String> = row.get(2)?;
    let source_label: Option<String> = row.get(3)?;
    let source_level: Option<String> = row.get(4)?;
    let returned_email: Option<String> = row.get(5)?;
    let verified_id: Option<String> = row.get(6)?;
    let activity_tokens: Option<String> = row.get(7)?;
    let parsed_tokens = match activity_tokens {
        Some(text) => match valid_decimal_u128(&text) {
            Some(value) => Some(value),
            None => return Ok(None),
        },
        None => None,
    };
    let provider_group = identity_provider.unwrap_or(profile_provider);
    let source_label = source_label.unwrap_or_else(|| profile_id.clone());
    // OU-ID-013: only official adapter account IDs qualify as verified identity keys.
    let verified_account_id = if source_level.as_deref() == Some("official") {
        verified_id.filter(|id| valid_account_id(id))
    } else {
        None
    };
    let normalized_email = returned_email.and_then(|email| normalize_email(&email));
    Ok(Some(ActiveIdentity {
        profile_id,
        provider_group,
        source_label,
        normalized_email,
        verified_account_id,
        activity_tokens: parsed_tokens,
    }))
}

fn load_active_identities(connection: &Connection) -> Result<Vec<ActiveIdentity>, StorageError> {
    let mut statement = connection
        .prepare(
            "SELECT p.id, p.provider, i.provider_group, i.source_label, i.source_level, \
             i.returned_email, i.verified_account_id, i.activity_tokens \
             FROM profiles p \
             LEFT JOIN profile_identities i ON i.profile_id = p.id \
             WHERE p.archived = 0 \
             ORDER BY p.created_at, p.id",
        )
        .map_err(|_| StorageError::ReadFailed)?;
    let rows = statement
        .query_map([], read_active_identity)
        .map_err(|_| StorageError::ReadFailed)?;
    rows.map(|row| row.ok().flatten().ok_or(StorageError::ReadFailed))
        .collect()
}

pub(crate) fn save_session_account(
    tx: &Connection,
    log_source_id: &str,
    tool: &str,
    key: &str,
    account: Option<&str>,
    updated_at_utc: &str,
) -> Result<(), StorageError> {
    if !canonical_uuid(log_source_id)
        || !valid_text(tool, 64)
        || !activity::activity_utc_timestamp(updated_at_utc)
    {
        return Err(StorageError::WriteFailed);
    }
    if let Some(account_id) = account {
        if !valid_account_id(account_id) {
            return Err(StorageError::WriteFailed);
        }
        tx.execute(
            "INSERT INTO local_session_accounts(log_source_id, tool, session_key, provider_account_id, updated_at_utc) \
             VALUES(?1, ?2, ?3, ?4, ?5) \
             ON CONFLICT(log_source_id, session_key) DO UPDATE SET \
             tool=excluded.tool, provider_account_id=excluded.provider_account_id, updated_at_utc=excluded.updated_at_utc",
            params![log_source_id, tool, key, account_id, updated_at_utc],
        )
        .map_err(|_| StorageError::WriteFailed)?;
    } else {
        tx.execute(
            "DELETE FROM local_session_accounts WHERE log_source_id=?1 AND session_key=?2",
            params![log_source_id, key],
        )
        .map_err(|_| StorageError::WriteFailed)?;
    }
    Ok(())
}

pub(crate) fn validate(
    connection: &Connection,
    schema: &str,
) -> std::result::Result<(), BackupValidationError> {
    if !matches!(schema, "main" | "openusage_checkpoint") {
        return Err(BackupValidationError::InvalidDatabase);
    }
    let mut statement = connection
        .prepare(&format!(
            "SELECT profile_id, provider_group, source_label, source_level, returned_email, verified_account_id, activity_tokens, updated_at \
             FROM {schema}.profile_identities"
        ))
        .map_err(|_| BackupValidationError::InvalidDatabase)?;
    let mut rows = statement
        .query([])
        .map_err(|_| BackupValidationError::InvalidDatabase)?;
    while let Some(row) = rows
        .next()
        .map_err(|_| BackupValidationError::InvalidDatabase)?
    {
        let profile_id: String = row
            .get(0)
            .map_err(|_| BackupValidationError::InvalidDatabase)?;
        let provider_group: String = row
            .get(1)
            .map_err(|_| BackupValidationError::InvalidDatabase)?;
        let source_label: String = row
            .get(2)
            .map_err(|_| BackupValidationError::InvalidDatabase)?;
        let source_level: String = row
            .get(3)
            .map_err(|_| BackupValidationError::InvalidDatabase)?;
        let email: Option<String> = row
            .get(4)
            .map_err(|_| BackupValidationError::InvalidDatabase)?;
        let verified_id: Option<String> = row
            .get(5)
            .map_err(|_| BackupValidationError::InvalidDatabase)?;
        let tokens: Option<String> = row
            .get(6)
            .map_err(|_| BackupValidationError::InvalidDatabase)?;
        let updated_at: String = row
            .get(7)
            .map_err(|_| BackupValidationError::InvalidDatabase)?;
        if !canonical_uuid(&profile_id)
            || !valid_text(&provider_group, 64)
            || !valid_text(&source_label, 128)
            || !valid_source_level(&source_level)
            || email.as_deref().is_some_and(|e| !valid_text(e, 254))
            || verified_id
                .as_deref()
                .is_some_and(|v| source_level != "official" || !valid_account_id(v))
            || tokens
                .as_deref()
                .is_some_and(|t| valid_decimal_u128(t).is_none())
            || !activity::activity_utc_timestamp(&updated_at)
        {
            return Err(BackupValidationError::InvalidDatabase);
        }
    }
    let mut statement = connection
        .prepare(&format!(
            "SELECT log_source_id, tool, session_key, provider_account_id, updated_at_utc \
             FROM {schema}.local_session_accounts"
        ))
        .map_err(|_| BackupValidationError::InvalidDatabase)?;
    let mut rows = statement
        .query([])
        .map_err(|_| BackupValidationError::InvalidDatabase)?;
    while let Some(row) = rows
        .next()
        .map_err(|_| BackupValidationError::InvalidDatabase)?
    {
        let log_source_id: String = row
            .get(0)
            .map_err(|_| BackupValidationError::InvalidDatabase)?;
        let tool: String = row
            .get(1)
            .map_err(|_| BackupValidationError::InvalidDatabase)?;
        let session_key: String = row
            .get(2)
            .map_err(|_| BackupValidationError::InvalidDatabase)?;
        let account_id: String = row
            .get(3)
            .map_err(|_| BackupValidationError::InvalidDatabase)?;
        let updated_at: String = row
            .get(4)
            .map_err(|_| BackupValidationError::InvalidDatabase)?;
        if !canonical_uuid(&log_source_id)
            || !valid_text(&tool, 64)
            || !valid_text(&session_key, 256)
            || !valid_account_id(&account_id)
            || !activity::activity_utc_timestamp(&updated_at)
        {
            return Err(BackupValidationError::InvalidDatabase);
        }
    }
    Ok(())
}

impl Storage {
    pub fn load_profile_activity_tokens(
        &self,
        profile_id: &str,
    ) -> Result<Option<u128>, StorageError> {
        crate::ReadingTransaction {
            connection: &self.connection,
        }
        .load_profile_activity_tokens(profile_id)
    }
}

impl crate::ReadingTransaction<'_> {
    pub fn load_profile_activity_tokens(
        &self,
        profile_id: &str,
    ) -> Result<Option<u128>, StorageError> {
        let text: Option<String> = self
            .connection
            .query_row(
                "SELECT activity_tokens FROM profile_identities WHERE profile_id=?1",
                [profile_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|_| StorageError::ReadFailed)?
            .flatten();
        match text {
            Some(value) => valid_decimal_u128(&value)
                .map(Some)
                .ok_or(StorageError::ReadFailed),
            None => Ok(None),
        }
    }
}

impl Storage {
    pub fn save_profile_identity(
        &mut self,
        input: &ProfileIdentityInput,
    ) -> Result<(), StorageError> {
        crate::ReadingTransaction {
            connection: &self.connection,
        }
        .save_profile_identity(input)
    }
}

impl crate::ReadingTransaction<'_> {
    pub fn save_profile_identity(&self, input: &ProfileIdentityInput) -> Result<(), StorageError> {
        if !canonical_uuid(&input.profile_id)
            || !valid_text(&input.provider_group, 64)
            || !valid_text(&input.source_label, 128)
            || !valid_source_level(&input.source_level)
            || input
                .returned_email
                .as_deref()
                .is_some_and(|e| !valid_text(e, 254))
            || input
                .verified_account_id
                .as_deref()
                .is_some_and(|v| input.source_level != "official" || !valid_account_id(v))
            || !activity::activity_utc_timestamp(&input.updated_at)
        {
            return Err(StorageError::WriteFailed);
        }
        let tokens = input.activity_tokens.map(|v| v.to_string());
        self.connection
            .execute(
                "INSERT INTO profile_identities(profile_id, provider_group, source_label, source_level, returned_email, verified_account_id, activity_tokens, updated_at) \
                 VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8) \
                 ON CONFLICT(profile_id) DO UPDATE SET \
                 provider_group=excluded.provider_group, source_label=excluded.source_label, \
                 source_level=excluded.source_level, returned_email=excluded.returned_email, \
                 verified_account_id=excluded.verified_account_id, activity_tokens=excluded.activity_tokens, \
                 updated_at=excluded.updated_at",
                params![
                    input.profile_id,
                    input.provider_group,
                    input.source_label,
                    input.source_level,
                    input.returned_email.as_deref().map(str::trim),
                    input.verified_account_id.as_deref().map(str::trim),
                    tokens,
                    input.updated_at
                ],
            )
            .map_err(|_| StorageError::WriteFailed)?;
        Ok(())
    }
}

impl Storage {
    /// The email that the provider returned for each account, archived ones included. It never
    /// proves which account it is (OU-UI-005).
    pub fn returned_emails(&self) -> Result<BTreeMap<String, String>, StorageError> {
        self.connection
            .prepare(
                "SELECT profile_id, returned_email FROM profile_identities \
                 WHERE returned_email IS NOT NULL",
            )
            .and_then(|mut statement| {
                statement
                    .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
                    .collect()
            })
            .map_err(|_| StorageError::ReadFailed)
    }

    /// Profiles that share a normalized email within the same provider family without
    /// sharing an official verified provider account ID (OU-DUP-002, OU-ID-013, AT-64).
    pub fn duplicate_profile_ids(&self) -> Result<BTreeSet<String>, StorageError> {
        let identities = load_active_identities(&self.connection)?;
        let mut by_email: BTreeMap<(&str, &str), Vec<&ActiveIdentity>> = BTreeMap::new();
        for identity in &identities {
            if let Some(email) = identity.normalized_email.as_deref() {
                by_email
                    .entry((provider_family(&identity.provider_group), email))
                    .or_default()
                    .push(identity);
            }
        }
        let mut flagged = BTreeSet::new();
        for members in by_email.values() {
            if members.len() < 2 {
                continue;
            }
            for (i, left) in members.iter().enumerate() {
                for right in &members[i + 1..] {
                    let same_verified = left.verified_account_id.is_some()
                        && left.verified_account_id == right.verified_account_id;
                    if !same_verified {
                        flagged.insert(left.profile_id.clone());
                        flagged.insert(right.profile_id.clone());
                    }
                }
            }
        }
        Ok(flagged)
    }

    /// Groups active profiles only when both carry the same official verified provider
    /// account ID from the same provider family, counting each verified identity's
    /// activity once (OU-DUP-001, OU-ID-013, AT-07, AT-63).
    pub fn combined_accounts(&self) -> Result<CombinedAccountsSummary, StorageError> {
        let identities = load_active_identities(&self.connection)?;
        let mut verified_groups: BTreeMap<(String, String), CombinedAccount> = BTreeMap::new();
        let mut unverified = Vec::new();
        let mut verified_tokens: BTreeMap<(String, String), u128> = BTreeMap::new();

        for identity in identities {
            let family = provider_family(&identity.provider_group).to_owned();
            if let Some(account_id) = identity.verified_account_id {
                let key = (family.clone(), account_id.clone());
                let group = verified_groups
                    .entry(key.clone())
                    .or_insert_with(|| CombinedAccount {
                        provider: family,
                        verified_account_id: Some(account_id),
                        sources: Vec::new(),
                        profile_ids: Vec::new(),
                        activity_tokens: None,
                    });
                if !group.sources.contains(&identity.source_label) {
                    group.sources.push(identity.source_label);
                }
                if !group.profile_ids.contains(&identity.profile_id) {
                    group.profile_ids.push(identity.profile_id);
                }
                if let Some(tokens) = identity.activity_tokens {
                    let entry = verified_tokens.entry(key).or_insert(tokens);
                    if tokens > *entry {
                        *entry = tokens;
                    }
                    group.activity_tokens = Some((*entry).to_string());
                }
            } else {
                unverified.push(CombinedAccount {
                    provider: family,
                    verified_account_id: None,
                    sources: vec![identity.source_label],
                    profile_ids: vec![identity.profile_id],
                    activity_tokens: identity.activity_tokens.map(|v| v.to_string()),
                });
            }
        }

        let mut combined_accounts = Vec::new();
        for mut group in verified_groups.into_values() {
            group.sources.sort();
            group.profile_ids.sort();
            combined_accounts.push(group);
        }
        combined_accounts.extend(unverified);

        let verified_activity_tokens = if verified_tokens.is_empty() {
            None
        } else {
            let mut total = 0u128;
            for value in verified_tokens.into_values() {
                total = total.checked_add(value).ok_or(StorageError::ReadFailed)?;
            }
            Some(total.to_string())
        };

        Ok(CombinedAccountsSummary {
            combined_accounts,
            verified_activity_tokens,
        })
    }

    /// Allocates saved local-session token totals to an active profile only when the
    /// session's provider account ID matches the profile's official verified account ID
    /// in the same provider family. All other sessions stay Unattributed (`profile_id: None`)
    /// (OQ-1, OU-ID-013).
    pub fn log_allocations(&self) -> Result<Vec<LogAllocation>, StorageError> {
        self.log_allocations_for(None, None)
    }

    pub fn log_allocations_for(
        &self,
        window: Option<(&str, &str)>,
        sources: Option<&BTreeSet<&str>>,
    ) -> Result<Vec<LogAllocation>, StorageError> {
        let (since, until) = window.unzip();
        let identities = load_active_identities(&self.connection)?;
        let mut by_verified: BTreeMap<(String, String), String> = BTreeMap::new();
        for identity in identities {
            if let Some(account_id) = identity.verified_account_id {
                let key = (
                    provider_family(&identity.provider_group).to_owned(),
                    account_id,
                );
                by_verified.entry(key).or_insert(identity.profile_id);
            }
        }

        let mut statement = self
            .connection
            .prepare(
                "SELECT s.tool, s.total_tokens, a.provider_account_id, s.log_source_id \
                 FROM local_usage_sessions s \
                 LEFT JOIN local_session_accounts a \
                 ON a.log_source_id = s.log_source_id AND a.session_key = s.session_key \
                 WHERE ?1 IS NULL OR (s.end_utc >= ?1 AND s.end_utc < ?2)",
            )
            .map_err(|_| StorageError::ReadFailed)?;
        let mut rows = statement
            .query(params![since, until])
            .map_err(|_| StorageError::ReadFailed)?;
        let mut totals: BTreeMap<(String, Option<String>), u128> = BTreeMap::new();
        while let Some(row) = rows.next().map_err(|_| StorageError::ReadFailed)? {
            if let Some(ids) = sources {
                let source: String = row.get(3).map_err(|_| StorageError::ReadFailed)?;
                if !ids.contains(source.as_str()) {
                    continue;
                }
            }
            let tool: String = row.get(0).map_err(|_| StorageError::ReadFailed)?;
            let tokens_text: String = row.get(1).map_err(|_| StorageError::ReadFailed)?;
            let account_id: Option<String> = row.get(2).map_err(|_| StorageError::ReadFailed)?;
            let tokens = valid_decimal_u128(&tokens_text).ok_or(StorageError::ReadFailed)?;
            let matched = account_id.and_then(|id| {
                let key = (local_log_provider(&tool).to_owned(), id);
                by_verified.get(&key).cloned()
            });
            let total = totals.entry((tool, matched)).or_insert(0);
            *total = total.checked_add(tokens).ok_or(StorageError::ReadFailed)?;
        }

        Ok(totals
            .into_iter()
            .map(|((tool, profile_id), total)| LogAllocation {
                tool,
                profile_id,
                total_tokens: total.to_string(),
            })
            .collect())
    }
}
