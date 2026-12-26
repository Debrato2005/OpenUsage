//! Persistent adapter choices, exact decimal balance snapshots, field-only change logs, and
//! non-email provider account IDs (OU-FLEET-006, OU-SRC-004, AT-13, AT-46, AT-57–59, AT-141).

use crate::{Storage, StorageError};
use rusqlite::{OptionalExtension, params};
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BalanceEntryInput {
    pub entry_key: String,
    pub kind: String,
    pub unit: String,
    pub amount: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BalanceEntryRecord {
    pub kind: String,
    pub unit: String,
    pub amount: String,
    pub observed_at_utc: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileBalanceRecord {
    pub profile_id: String,
    pub observed_at_utc: String,
    pub entries: Vec<BalanceEntryRecord>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdapterChangeRecord {
    pub observed_at_utc: String,
    pub kind: String,
    pub fields: Vec<String>,
}

pub(crate) const PAUSED_PROFILE_PREFIX: &str = "paused:";

pub(crate) const TABLES: &[(&str, &str)] = &[
    ("adapter_settings", "adapter_id,enabled,updated_at"),
    ("profile_balances", "profile_id,observed_at_utc"),
    (
        "profile_balance_entries",
        "profile_id,entry_key,kind,unit,amount,observed_at_utc",
    ),
    (
        "adapter_changes",
        "id,profile_id,observed_at_utc,kind,fields_json",
    ),
    ("provider_account_ids", "profile_id,account_id"),
];

pub fn valid_decimal_string(value: &str) -> bool {
    let trimmed = value.trim();
    if trimmed.is_empty() || trimmed.len() > 64 {
        return false;
    }
    let body = trimmed.strip_prefix('-').unwrap_or(trimmed);
    let mut parts = body.split('.');
    let Some(whole) = parts.next() else {
        return false;
    };
    if whole.is_empty() || !whole.bytes().all(|b| b.is_ascii_digit()) {
        return false;
    }
    match parts.next() {
        None => true,
        Some(frac) => {
            parts.next().is_none() && !frac.is_empty() && frac.bytes().all(|b| b.is_ascii_digit())
        }
    }
}

impl Storage {
    pub fn adapter_settings(&self) -> Result<BTreeMap<String, bool>, StorageError> {
        let mut stmt = self
            .connection
            .prepare("SELECT adapter_id, enabled FROM adapter_settings")
            .map_err(|_| StorageError::ReadFailed)?;
        let rows = stmt
            .query_map([], |row| {
                let id: String = row.get(0)?;
                let enabled: i64 = row.get(1)?;
                Ok((id, enabled != 0))
            })
            .map_err(|_| StorageError::ReadFailed)?;
        let mut out = BTreeMap::new();
        for row in rows {
            let (id, enabled) = row.map_err(|_| StorageError::ReadFailed)?;
            if !id.starts_with(PAUSED_PROFILE_PREFIX) {
                out.insert(id, enabled);
            }
        }
        Ok(out)
    }

    pub fn paused_profiles(&self) -> Result<BTreeSet<String>, StorageError> {
        let mut stmt = self
            .connection
            .prepare("SELECT adapter_id FROM adapter_settings WHERE adapter_id LIKE ?1")
            .map_err(|_| StorageError::ReadFailed)?;
        let rows = stmt
            .query_map([format!("{PAUSED_PROFILE_PREFIX}%")], |row| {
                row.get::<_, String>(0)
            })
            .map_err(|_| StorageError::ReadFailed)?;
        let mut out = BTreeSet::new();
        for row in rows {
            let id = row.map_err(|_| StorageError::ReadFailed)?;
            if let Some(profile_id) = id.strip_prefix(PAUSED_PROFILE_PREFIX) {
                out.insert(profile_id.to_owned());
            }
        }
        Ok(out)
    }

    pub fn set_profile_paused(
        &mut self,
        profile_id: &str,
        paused: bool,
        updated_at: &str,
    ) -> Result<(), StorageError> {
        if !crate::backup_validation::canonical_uuid(profile_id) {
            return Err(StorageError::WriteFailed);
        }
        let key = format!("{PAUSED_PROFILE_PREFIX}{profile_id}");
        if paused {
            self.connection
                .execute(
                    "INSERT INTO adapter_settings(adapter_id, enabled, updated_at) VALUES(?1, 0, ?2) \
                     ON CONFLICT(adapter_id) DO UPDATE SET enabled=0, updated_at=excluded.updated_at",
                    params![key, updated_at],
                )
                .map_err(|_| StorageError::WriteFailed)?;
        } else {
            self.connection
                .execute("DELETE FROM adapter_settings WHERE adapter_id=?1", [key])
                .map_err(|_| StorageError::WriteFailed)?;
        }
        Ok(())
    }

    pub fn set_adapter_enabled(
        &mut self,
        adapter_id: &str,
        enabled: bool,
        updated_at: &str,
    ) -> Result<(), StorageError> {
        if adapter_id.is_empty() || adapter_id.len() > 64 {
            return Err(StorageError::WriteFailed);
        }
        self.connection
            .execute(
                "INSERT INTO adapter_settings(adapter_id, enabled, updated_at) VALUES(?1, ?2, ?3) \
                 ON CONFLICT(adapter_id) DO UPDATE SET enabled=excluded.enabled, updated_at=excluded.updated_at",
                params![adapter_id, i64::from(enabled), updated_at],
            )
            .map_err(|_| StorageError::WriteFailed)?;
        Ok(())
    }

    /// Saves a profile's exact decimal balance snapshot. On a sparse read (`replace == false`),
    /// leaves prior entries and timestamps untouched (AT-13).
    pub fn save_profile_balance(
        &mut self,
        profile_id: &str,
        observed_at_utc: &str,
        entries: &[BalanceEntryInput],
        replace: bool,
    ) -> Result<(), StorageError> {
        self.with_reading_transaction(StorageError::WriteFailed, |tx| {
            tx.save_profile_balance(profile_id, observed_at_utc, entries, replace)
        })
    }
}

impl crate::ReadingTransaction<'_> {
    pub fn save_profile_balance(
        &self,
        profile_id: &str,
        observed_at_utc: &str,
        entries: &[BalanceEntryInput],
        replace: bool,
    ) -> Result<(), StorageError> {
        if !replace {
            return Ok(());
        }
        for entry in entries {
            if entry.entry_key.is_empty()
                || entry.entry_key.len() > 64
                || entry.kind.is_empty()
                || entry.kind.len() > 64
                || entry.unit.is_empty()
                || entry.unit.len() > 16
                || !valid_decimal_string(&entry.amount)
            {
                return Err(StorageError::WriteFailed);
            }
        }
        let tx = self.connection;
        tx.execute(
            "INSERT INTO profile_balances(profile_id, observed_at_utc) VALUES(?1, ?2) \
             ON CONFLICT(profile_id) DO UPDATE SET observed_at_utc=excluded.observed_at_utc",
            params![profile_id, observed_at_utc],
        )
        .map_err(|_| StorageError::WriteFailed)?;
        tx.execute(
            "DELETE FROM profile_balance_entries WHERE profile_id=?1",
            [profile_id],
        )
        .map_err(|_| StorageError::WriteFailed)?;
        for entry in entries {
            tx.execute(
                "INSERT INTO profile_balance_entries(profile_id, entry_key, kind, unit, amount, observed_at_utc) \
                 VALUES(?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    profile_id,
                    entry.entry_key,
                    entry.kind,
                    entry.unit,
                    entry.amount.trim(),
                    observed_at_utc
                ],
            )
            .map_err(|_| StorageError::WriteFailed)?;
        }

        Ok(())
    }
}

impl Storage {
    pub fn load_profile_balance(
        &self,
        profile_id: &str,
    ) -> Result<Option<ProfileBalanceRecord>, StorageError> {
        let observed: Option<String> = self
            .connection
            .query_row(
                "SELECT observed_at_utc FROM profile_balances WHERE profile_id=?1",
                [profile_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|_| StorageError::ReadFailed)?;
        let Some(observed_at_utc) = observed else {
            return Ok(None);
        };
        let mut stmt = self
            .connection
            .prepare(
                "SELECT kind, unit, amount, observed_at_utc FROM profile_balance_entries \
                 WHERE profile_id=?1 ORDER BY entry_key",
            )
            .map_err(|_| StorageError::ReadFailed)?;
        let entries = stmt
            .query_map([profile_id], |row| {
                Ok(BalanceEntryRecord {
                    kind: row.get(0)?,
                    unit: row.get(1)?,
                    amount: row.get(2)?,
                    observed_at_utc: row.get(3)?,
                })
            })
            .map_err(|_| StorageError::ReadFailed)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|_| StorageError::ReadFailed)?;
        Ok(Some(ProfileBalanceRecord {
            profile_id: profile_id.to_owned(),
            observed_at_utc,
            entries,
        }))
    }

    /// Records field names/paths only (never values) for adapter changes.
    pub fn record_adapter_change(
        &mut self,
        profile_id: &str,
        observed_at_utc: &str,
        kind: &str,
        fields: &[String],
    ) -> Result<(), StorageError> {
        crate::ReadingTransaction {
            connection: &self.connection,
        }
        .record_adapter_change(profile_id, observed_at_utc, kind, fields)
    }
}

impl crate::ReadingTransaction<'_> {
    pub fn record_adapter_change(
        &self,
        profile_id: &str,
        observed_at_utc: &str,
        kind: &str,
        fields: &[String],
    ) -> Result<(), StorageError> {
        if !matches!(kind, "added_field" | "changed_field" | "missing_method") {
            return Err(StorageError::WriteFailed);
        }
        let fields_json = serde_json::to_string(fields).map_err(|_| StorageError::WriteFailed)?;
        if fields_json.len() > 4096 {
            return Err(StorageError::WriteFailed);
        }
        self.connection
            .execute(
                "INSERT INTO adapter_changes(profile_id, observed_at_utc, kind, fields_json) \
                 VALUES(?1, ?2, ?3, ?4)",
                params![profile_id, observed_at_utc, kind, fields_json],
            )
            .map_err(|_| StorageError::WriteFailed)?;
        Ok(())
    }
}

impl Storage {
    pub fn load_adapter_changes(
        &self,
        profile_id: &str,
    ) -> Result<Vec<AdapterChangeRecord>, StorageError> {
        let mut stmt = self
            .connection
            .prepare(
                "SELECT observed_at_utc, kind, fields_json FROM adapter_changes \
                 WHERE profile_id=?1 ORDER BY id",
            )
            .map_err(|_| StorageError::ReadFailed)?;
        let rows = stmt
            .query_map([profile_id], |row| {
                let observed_at_utc: String = row.get(0)?;
                let kind: String = row.get(1)?;
                let fields_json: String = row.get(2)?;
                Ok((observed_at_utc, kind, fields_json))
            })
            .map_err(|_| StorageError::ReadFailed)?;
        let mut out = Vec::new();
        for row in rows {
            let (observed_at_utc, kind, fields_json) = row.map_err(|_| StorageError::ReadFailed)?;
            let fields: Vec<String> =
                serde_json::from_str(&fields_json).map_err(|_| StorageError::ReadFailed)?;
            out.push(AdapterChangeRecord {
                observed_at_utc,
                kind,
                fields,
            });
        }
        Ok(out)
    }

    pub fn provider_account_id(&self, profile_id: &str) -> Result<Option<String>, StorageError> {
        self.connection
            .query_row(
                "SELECT account_id FROM provider_account_ids WHERE profile_id=?1",
                [profile_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|_| StorageError::ReadFailed)
    }

    pub fn set_provider_account_id(
        &mut self,
        profile_id: &str,
        account_id: &str,
    ) -> Result<(), StorageError> {
        crate::ReadingTransaction {
            connection: &self.connection,
        }
        .set_provider_account_id(profile_id, account_id)
    }
}

impl crate::ReadingTransaction<'_> {
    pub fn set_provider_account_id(
        &self,
        profile_id: &str,
        account_id: &str,
    ) -> Result<(), StorageError> {
        if account_id.is_empty() || account_id.len() > 128 {
            return Err(StorageError::WriteFailed);
        }
        self.connection
            .execute(
                "INSERT INTO provider_account_ids(profile_id, account_id) VALUES(?1, ?2) \
                 ON CONFLICT(profile_id) DO UPDATE SET account_id=excluded.account_id",
                params![profile_id, account_id],
            )
            .map_err(|_| StorageError::WriteFailed)?;
        Ok(())
    }
}
