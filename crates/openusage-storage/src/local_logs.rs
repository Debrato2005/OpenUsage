//! Saved local log totals (SRS Section 5C). A scan can raise a day total but never lower it.
//! A lower result is saved as a difference beside the kept total (OU-LOG-011).
//! The first saved scan of a source pins its zone for day boundaries (OU-LOG-010).

use crate::backup_validation::canonical_uuid;
use crate::{Storage, activity, valid_time_zone};
use rusqlite::{Connection, OptionalExtension, Row, TransactionBehavior, params};
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Component, Path};

/// A bound well above any real day, so that later sums cannot overflow.
const MAX_COUNT: u64 = 1_000_000_000_000_000;
const MAX_ROWS: usize = 200_000;
const MAX_SOURCES: usize = 64;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LogConsent {
    Granted,
    Withdrawn,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LogSource {
    pub id: String,
    pub tool: String,
    pub folder: String,
    pub consent: LogConsent,
    /// None until the first saved scan pins it.
    pub time_zone: Option<String>,
    pub last_scan_at_utc: Option<String>,
}

/// One day of one tool and one model, as one scan read it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LocalUsageRow {
    pub local_date: String,
    pub tool: String,
    pub model: String,
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub cache_write_tokens: u64,
    pub cache_read_tokens: u64,
    pub total_tokens: u64,
    /// None when ccusage has no price for the model (OU-LOG-013).
    pub estimated_value_usd_micros: Option<u64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LocalUsageCoverage {
    Complete,
    /// A later scan read less, so the saved counts stay and the difference is saved.
    LogsGone,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LocalUsageDay {
    pub log_source_id: String,
    pub counts: LocalUsageRow,
    pub scanner_version: String,
    pub coverage: LocalUsageCoverage,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LocalUsageDifference {
    pub log_source_id: String,
    pub local_date: String,
    pub model: String,
    pub saved_total_tokens: u64,
    pub new_total_tokens: u64,
    pub scan_at_utc: String,
}

/// One session of one tool, as one scan read it (SC-021).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LocalUsageSession {
    pub tool: String,
    pub session_key: String,
    /// Only Claude Code reports a project.
    pub project_name: Option<String>,
    /// Codex reports no start.
    pub start_utc: Option<String>,
    pub end_utc: String,
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub cache_write_tokens: u64,
    pub cache_read_tokens: u64,
    /// A part of the output count. None when the tool reports none.
    pub reasoning_tokens: Option<u64>,
    pub total_tokens: u64,
    pub estimated_value_usd_micros: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SavedLocalSession {
    pub log_source_id: String,
    pub session: LocalUsageSession,
    pub scanner_version: String,
}

/// One whole UTC hour of one tool, as one scan read it (SC-021).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LocalUsageHour {
    pub tool: String,
    pub hour_start_utc: String,
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub cache_write_tokens: u64,
    pub cache_read_tokens: u64,
    pub total_tokens: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SavedLocalHour {
    pub log_source_id: String,
    pub hour: LocalUsageHour,
    pub scanner_version: String,
}

/// The hours that one run read from one granted source.
pub struct LocalHourScan<'a> {
    pub log_source_id: &'a str,
    pub scanner_version: &'a str,
    pub scanned_at_utc: &'a str,
    pub hours: &'a [LocalUsageHour],
}

/// The sessions that one run read from one granted source.
pub struct LocalSessionScan<'a> {
    pub log_source_id: &'a str,
    pub scanner_version: &'a str,
    pub scanned_at_utc: &'a str,
    pub sessions: &'a [LocalUsageSession],
}

pub struct LocalUsageScan<'a> {
    /// The granted sources that this run read, at most one for each tool.
    pub log_source_ids: &'a [String],
    pub scanner_version: &'a str,
    pub time_zone: &'a str,
    /// The first day that the scan read. None means every day, so a saved day that the scan lacks lost its logs.
    pub since: Option<&'a str>,
    pub scanned_at_utc: &'a str,
    pub rows: &'a [LocalUsageRow],
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct LocalUsageScanSummary {
    pub inserted: usize,
    pub raised: usize,
    pub unchanged: usize,
    /// Days whose saved total stays because this scan read less (OU-LOG-011).
    pub kept_higher: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LocalLogError {
    InvalidInput,
    /// A source in the scan is unknown or its consent is withdrawn, so nothing is stored.
    NotConsented,
    /// The scan used another zone than the one that its source pinned.
    TimeZoneMismatch,
    ReadFailed,
    WriteFailed,
}

type Result<T> = std::result::Result<T, LocalLogError>;

fn valid_tool(tool: &str) -> bool {
    (1..=32).contains(&tool.len())
        && tool
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

pub(crate) fn valid_model(model: &str) -> bool {
    (1..=128).contains(&model.len())
        && model
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._:/@+-".contains(&b))
}

/// Folder text from storage. A backup from another platform keeps a path that this platform cannot parse.
fn valid_folder_text(folder: &str) -> bool {
    (1..=4096).contains(&folder.len()) && !folder.chars().any(char::is_control)
}

/// An absolute path in normal form. The caller resolves links before it saves the folder (OU-DUP-008).
fn valid_folder(folder: &str) -> bool {
    let path = Path::new(folder);
    valid_folder_text(folder)
        && path.is_absolute()
        && path
            .components()
            .all(|c| !matches!(c, Component::CurDir | Component::ParentDir))
        && path
            .components()
            .collect::<std::path::PathBuf>()
            .as_os_str()
            == path.as_os_str()
}

pub(crate) fn valid_version(version: &str) -> bool {
    (1..=32).contains(&version.len()) && version.bytes().all(|b| b.is_ascii_digit() || b == b'.')
}

fn valid_row(row: &LocalUsageRow) -> bool {
    let sum = [
        row.output_tokens,
        row.cache_write_tokens,
        row.cache_read_tokens,
    ]
    .into_iter()
    .try_fold(row.input_tokens, u64::checked_add);
    activity::activity_date(&row.local_date)
        && valid_tool(&row.tool)
        && valid_model(&row.model)
        && sum == Some(row.total_tokens)
        && row.total_tokens <= MAX_COUNT
        && row
            .estimated_value_usd_micros
            .is_none_or(|v| v <= MAX_COUNT)
}

fn valid_session(session: &LocalUsageSession) -> bool {
    let sum = [
        session.output_tokens,
        session.cache_write_tokens,
        session.cache_read_tokens,
    ]
    .into_iter()
    .try_fold(session.input_tokens, u64::checked_add);
    valid_tool(&session.tool)
        && (1..=256).contains(&session.session_key.len())
        && session
            .session_key
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_./:".contains(&b))
        && session
            .project_name
            .as_deref()
            .is_none_or(|p| (1..=512).contains(&p.len()) && !p.chars().any(char::is_control))
        && optional_utc(session.start_utc.as_deref())
        && activity::activity_utc_timestamp(&session.end_utc)
        && session
            .start_utc
            .as_deref()
            .is_none_or(|start| start <= session.end_utc.as_str())
        && sum == Some(session.total_tokens)
        && session.total_tokens <= MAX_COUNT
        && session
            .reasoning_tokens
            .is_none_or(|r| r <= session.output_tokens)
        && session
            .estimated_value_usd_micros
            .is_none_or(|v| v <= MAX_COUNT)
}

fn valid_hour(hour: &LocalUsageHour) -> bool {
    let sum = [
        hour.output_tokens,
        hour.cache_write_tokens,
        hour.cache_read_tokens,
    ]
    .into_iter()
    .try_fold(hour.input_tokens, u64::checked_add);
    valid_tool(&hour.tool)
        && activity::activity_utc_timestamp(&hour.hour_start_utc)
        && hour.hour_start_utc.ends_with(":00:00.000Z")
        && sum == Some(hour.total_tokens)
        && hour.total_tokens <= MAX_COUNT
}

fn token(text: &str) -> Option<u64> {
    activity::activity_decimal(text)
        .then(|| text.parse::<u64>().ok())
        .flatten()
        .filter(|v| *v <= MAX_COUNT)
}

fn optional_utc(value: Option<&str>) -> bool {
    value.is_none_or(activity::activity_utc_timestamp)
}

fn consent_text(consent: LogConsent) -> &'static str {
    match consent {
        LogConsent::Granted => "granted",
        LogConsent::Withdrawn => "withdrawn",
    }
}

pub(crate) const SOURCE_COLUMNS: &str =
    "id,tool,folder,consent,time_zone,last_scan_at_utc,created_at_utc,updated_at_utc";
pub(crate) const DAY_COLUMNS: &str = "id,log_source_id,tool,model,local_date,input_tokens,output_tokens,cache_write_tokens,cache_read_tokens,total_tokens,estimated_value_usd_micros,scanner_version,coverage,created_at_utc,updated_at_utc";
pub(crate) const DIFFERENCE_COLUMNS: &str =
    "id,log_source_id,local_date,model,saved_total_tokens,new_total_tokens,scan_at_utc";
pub(crate) const HOUR_COLUMNS: &str = "id,log_source_id,tool,hour_start_utc,input_tokens,output_tokens,cache_write_tokens,cache_read_tokens,total_tokens,scanner_version,created_at_utc,updated_at_utc";
pub(crate) const SESSION_COLUMNS: &str = "id,log_source_id,tool,session_key,project_name,log_account_key,start_utc,end_utc,input_tokens,output_tokens,cache_write_tokens,cache_read_tokens,reasoning_tokens,total_tokens,estimated_value_usd_micros,scanner_version,created_at_utc,updated_at_utc";

/// Reads one source row in `SOURCE_COLUMNS` order. None means the row breaks a write rule.
fn read_source(row: &Row<'_>) -> rusqlite::Result<Option<LogSource>> {
    let (id, tool, folder, consent): (String, String, String, String) =
        (row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?);
    let (time_zone, last_scan_at_utc): (Option<String>, Option<String>) =
        (row.get(4)?, row.get(5)?);
    let (created, updated): (String, String) = (row.get(6)?, row.get(7)?);
    let consent = match consent.as_str() {
        "granted" => LogConsent::Granted,
        "withdrawn" => LogConsent::Withdrawn,
        _ => return Ok(None),
    };
    let valid = canonical_uuid(&id)
        && valid_tool(&tool)
        && valid_folder_text(&folder)
        && time_zone.as_deref().is_none_or(valid_time_zone)
        && optional_utc(last_scan_at_utc.as_deref())
        && activity::activity_utc_timestamp(&created)
        && activity::activity_utc_timestamp(&updated);
    Ok(valid.then_some(LogSource {
        id,
        tool,
        folder,
        consent,
        time_zone,
        last_scan_at_utc,
    }))
}

/// Reads one day row in `DAY_COLUMNS` order. None means the row breaks a write rule.
fn read_day(row: &Row<'_>) -> rusqlite::Result<Option<LocalUsageDay>> {
    let text = |index: usize| row.get::<_, String>(index);
    let count = |index: usize| text(index).map(|v| token(&v));
    let (
        Some(input_tokens),
        Some(output_tokens),
        Some(cache_write_tokens),
        Some(cache_read_tokens),
        Some(total_tokens),
    ) = (count(5)?, count(6)?, count(7)?, count(8)?, count(9)?)
    else {
        return Ok(None);
    };
    let estimated_value_usd_micros = match row.get::<_, Option<String>>(10)? {
        None => None,
        Some(text) => match token(&text) {
            None => return Ok(None),
            value => value,
        },
    };
    let coverage = match text(12)?.as_str() {
        "complete" => LocalUsageCoverage::Complete,
        "logs_gone" => LocalUsageCoverage::LogsGone,
        _ => return Ok(None),
    };
    let (id, log_source_id, scanner_version) = (text(0)?, text(1)?, text(11)?);
    let counts = LocalUsageRow {
        local_date: text(4)?,
        tool: text(2)?,
        model: text(3)?,
        input_tokens,
        output_tokens,
        cache_write_tokens,
        cache_read_tokens,
        total_tokens,
        estimated_value_usd_micros,
    };
    let valid = canonical_uuid(&id)
        && canonical_uuid(&log_source_id)
        && valid_row(&counts)
        && valid_version(&scanner_version)
        && activity::activity_utc_timestamp(&text(13)?)
        && activity::activity_utc_timestamp(&text(14)?);
    Ok(valid.then_some(LocalUsageDay {
        log_source_id,
        counts,
        scanner_version,
        coverage,
    }))
}

/// Reads one difference row in `DIFFERENCE_COLUMNS` order. None means the row breaks a write rule.
fn read_difference(row: &Row<'_>) -> rusqlite::Result<Option<LocalUsageDifference>> {
    let text = |index: usize| row.get::<_, String>(index);
    let (id, log_source_id, local_date, model) = (text(0)?, text(1)?, text(2)?, text(3)?);
    let (saved, new, scan_at_utc) = (token(&text(4)?), token(&text(5)?), text(6)?);
    let (Some(saved_total_tokens), Some(new_total_tokens)) = (saved, new) else {
        return Ok(None);
    };
    let valid = canonical_uuid(&id)
        && canonical_uuid(&log_source_id)
        && activity::activity_date(&local_date)
        && valid_model(&model)
        && new_total_tokens < saved_total_tokens
        && activity::activity_utc_timestamp(&scan_at_utc);
    Ok(valid.then_some(LocalUsageDifference {
        log_source_id,
        local_date,
        model,
        saved_total_tokens,
        new_total_tokens,
        scan_at_utc,
    }))
}

/// Reads one optional count. The outer None means the text breaks a write rule.
fn optional_token(value: Option<String>) -> Option<Option<u64>> {
    match value {
        None => Some(None),
        Some(text) => token(&text).map(Some),
    }
}

/// Reads one session row in `SESSION_COLUMNS` order. None means the row breaks a write rule.
fn read_session(row: &Row<'_>) -> rusqlite::Result<Option<SavedLocalSession>> {
    let text = |index: usize| row.get::<_, String>(index);
    let optional = |index: usize| row.get::<_, Option<String>>(index);
    let count = |index: usize| text(index).map(|v| token(&v));
    let (
        Some(input_tokens),
        Some(output_tokens),
        Some(cache_write_tokens),
        Some(cache_read_tokens),
        Some(total_tokens),
    ) = (count(8)?, count(9)?, count(10)?, count(11)?, count(13)?)
    else {
        return Ok(None);
    };
    let (Some(reasoning_tokens), Some(estimated_value_usd_micros)) =
        (optional_token(optional(12)?), optional_token(optional(14)?))
    else {
        return Ok(None);
    };
    let (id, log_source_id, account, scanner_version) =
        (text(0)?, text(1)?, optional(5)?, text(15)?);
    let session = LocalUsageSession {
        tool: text(2)?,
        session_key: text(3)?,
        project_name: optional(4)?,
        start_utc: optional(6)?,
        end_utc: text(7)?,
        input_tokens,
        output_tokens,
        cache_write_tokens,
        cache_read_tokens,
        reasoning_tokens,
        total_tokens,
        estimated_value_usd_micros,
    };
    let valid = canonical_uuid(&id)
        && canonical_uuid(&log_source_id)
        && account.is_none()
        && valid_session(&session)
        && valid_version(&scanner_version)
        && activity::activity_utc_timestamp(&text(16)?)
        && activity::activity_utc_timestamp(&text(17)?);
    Ok(valid.then_some(SavedLocalSession {
        log_source_id,
        session,
        scanner_version,
    }))
}

/// Reads one hour row in `HOUR_COLUMNS` order. None means the row breaks a write rule.
fn read_hour(row: &Row<'_>) -> rusqlite::Result<Option<SavedLocalHour>> {
    let text = |index: usize| row.get::<_, String>(index);
    let count = |index: usize| text(index).map(|v| token(&v));
    let (
        Some(input_tokens),
        Some(output_tokens),
        Some(cache_write_tokens),
        Some(cache_read_tokens),
        Some(total_tokens),
    ) = (count(4)?, count(5)?, count(6)?, count(7)?, count(8)?)
    else {
        return Ok(None);
    };
    let (id, log_source_id, scanner_version) = (text(0)?, text(1)?, text(9)?);
    let hour = LocalUsageHour {
        tool: text(2)?,
        hour_start_utc: text(3)?,
        input_tokens,
        output_tokens,
        cache_write_tokens,
        cache_read_tokens,
        total_tokens,
    };
    let valid = canonical_uuid(&id)
        && canonical_uuid(&log_source_id)
        && valid_hour(&hour)
        && valid_version(&scanner_version)
        && activity::activity_utc_timestamp(&text(10)?)
        && activity::activity_utc_timestamp(&text(11)?);
    Ok(valid.then_some(SavedLocalHour {
        log_source_id,
        hour,
        scanner_version,
    }))
}

/// Checks backup and checkpoint contents with the same rules as a write.
/// The caller checks foreign keys for the whole database.
pub(crate) fn validate(
    connection: &rusqlite::Connection,
    schema: &str,
    version: u32,
) -> std::result::Result<(), crate::BackupValidationError> {
    if !matches!(schema, "main" | "openusage_checkpoint")
        || !all_valid(
            connection,
            schema,
            "log_sources",
            SOURCE_COLUMNS,
            read_source,
        )
        || !all_valid(
            connection,
            schema,
            "local_usage_days",
            DAY_COLUMNS,
            read_day,
        )
        || !all_valid(
            connection,
            schema,
            "local_usage_differences",
            DIFFERENCE_COLUMNS,
            read_difference,
        )
        || (version >= 11
            && !all_valid(
                connection,
                schema,
                "local_usage_sessions",
                SESSION_COLUMNS,
                read_session,
            ))
        || (version >= 12
            && !all_valid(
                connection,
                schema,
                "local_usage_hours",
                HOUR_COLUMNS,
                read_hour,
            ))
    {
        return Err(crate::BackupValidationError::InvalidDatabase);
    }
    // Since v28 the parent may be a raw observation instead of a complete day.
    if version >= 28 {
        // Keep this flat for the restricted backup connection's expression depth limit.
        let orphan = connection
            .query_row(
                &format!(
                    "SELECT 1 FROM {schema}.local_usage_differences d
                     JOIN {schema}.log_sources s ON s.id=d.log_source_id
                     LEFT JOIN {schema}.local_usage_days u ON u.log_source_id=d.log_source_id
                       AND u.local_date=d.local_date AND u.model=d.model
                     LEFT JOIN {schema}.usage_observations o ON o.source_kind='scan'
                       AND o.tool=s.tool AND o.local_date=d.local_date AND o.model=d.model
                       AND instr(o.id,'scan:' || s.id || ':')=1
                     WHERE u.id IS NULL AND o.id IS NULL LIMIT 1"
                ),
                [],
                |_| Ok(()),
            )
            .optional()
            .map_err(|_| crate::BackupValidationError::InvalidDatabase)?;
        if orphan.is_some() {
            return Err(crate::BackupValidationError::InvalidDatabase);
        }
    }
    Ok(())
}

fn all_valid<T>(
    connection: &rusqlite::Connection,
    schema: &str,
    table: &str,
    columns: &str,
    read: fn(&Row<'_>) -> rusqlite::Result<Option<T>>,
) -> bool {
    let Ok(mut statement) = connection.prepare(&format!("SELECT {columns} FROM {schema}.{table}"))
    else {
        return false;
    };
    let Ok(mut rows) = statement.query([]) else {
        return false;
    };
    loop {
        match rows.next() {
            Ok(None) => return true,
            Ok(Some(row)) if matches!(read(row), Ok(Some(_))) => {}
            _ => return false,
        }
    }
}

impl Storage {
    /// Commit all required reports of one legacy source together (OU-LOG-007, SC-021).
    pub fn save_complete_local_scan(
        &mut self,
        days: &LocalUsageScan<'_>,
        sessions: &LocalSessionScan<'_>,
        hours: Option<&LocalHourScan<'_>>,
    ) -> Result<()> {
        self.save_complete_local_scan_with_accounts(days, sessions, hours, &BTreeMap::new())
    }

    pub fn save_complete_local_scan_with_accounts(
        &mut self,
        days: &LocalUsageScan<'_>,
        sessions: &LocalSessionScan<'_>,
        hours: Option<&LocalHourScan<'_>>,
        session_accounts: &BTreeMap<String, String>,
    ) -> Result<()> {
        self.save_complete_local_scan_with_evidence(days, sessions, hours, session_accounts, &[])
    }

    pub fn save_complete_local_scan_with_evidence(
        &mut self,
        days: &LocalUsageScan<'_>,
        sessions: &LocalSessionScan<'_>,
        hours: Option<&LocalHourScan<'_>>,
        session_accounts: &BTreeMap<String, String>,
        observations: &[crate::RawUsageObservation],
    ) -> Result<()> {
        self.save_complete_local_scan_with_projects(
            days,
            sessions,
            hours,
            session_accounts,
            observations,
            None,
        )
    }

    /// Totals and project fields commit together. A changed choice drops only the project fields.
    pub fn save_complete_local_scan_with_projects(
        &mut self,
        days: &LocalUsageScan<'_>,
        sessions: &LocalSessionScan<'_>,
        hours: Option<&LocalHourScan<'_>>,
        session_accounts: &BTreeMap<String, String>,
        observations: &[crate::RawUsageObservation],
        projects: Option<(&str, &crate::ProjectScan)>,
    ) -> Result<()> {
        if days.log_source_ids != [sessions.log_source_id]
            || days.scanner_version != sessions.scanner_version
            || days.scanned_at_utc != sessions.scanned_at_utc
            || days.since.is_some()
            || hours.is_some_and(|h| {
                h.log_source_id != sessions.log_source_id
                    || h.scanner_version != sessions.scanner_version
                    || h.scanned_at_utc != sessions.scanned_at_utc
            })
        {
            return Err(LocalLogError::InvalidInput);
        }
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|_| LocalLogError::WriteFailed)?;
        save_days(&tx, days, &[])?;
        if let Some(first) = observations.first() {
            if observations.len() != days.rows.len()
                || observations.iter().zip(days.rows).any(|(o, r)| {
                    o.model != r.model
                        || o.local_date != r.local_date
                        || o.tool != r.tool
                        || o.total_tokens != u128::from(r.total_tokens)
                })
            {
                return Err(LocalLogError::InvalidInput);
            }
            crate::usage_evidence::save_scan_evidence(
                &tx,
                sessions.log_source_id,
                &first.tool,
                observations,
                days.scanned_at_utc,
            )
            .map_err(|_| LocalLogError::WriteFailed)?;
        }
        save_sessions(&tx, sessions, session_accounts)?;
        if let Some(hours) = hours {
            save_hours(&tx, hours)?;
        }
        if let Some((tool, projects)) = projects {
            let totals = days
                .rows
                .iter()
                .map(|r| ((r.local_date.as_str(), r.model.as_str()), r.total_tokens))
                .collect();
            crate::projects::save_scan(&tx, tool, Some(sessions.log_source_id), &totals, projects)?;
        }
        tx.commit().map_err(|_| LocalLogError::WriteFailed)
    }

    /// Grants or withdraws consent for one tool folder (OU-LOG-001, OU-LOG-002).
    /// A withdrawn source keeps its saved totals.
    pub fn set_log_source(
        &mut self,
        tool: &str,
        folder: &str,
        consent: LogConsent,
        now_utc: &str,
    ) -> Result<LogSource> {
        self.save_log_choices(&[(tool, folder, Some(consent))], now_utc)?;
        self.log_sources()?
            .into_iter()
            .find(|source| source.tool == tool && source.folder == folder)
            .ok_or(LocalLogError::ReadFailed)
    }

    /// Commit one Settings save or discovery pass together. None means discovery,
    /// which may insert a new source but must never overwrite a saved choice.
    pub fn save_log_choices(
        &mut self,
        changes: &[(&str, &str, Option<LogConsent>)],
        now_utc: &str,
    ) -> Result<()> {
        if changes.is_empty() {
            return Ok(());
        }
        if !activity::activity_utc_timestamp(now_utc)
            || changes
                .iter()
                .any(|(tool, folder, _)| !valid_tool(tool) || !valid_folder(folder))
        {
            return Err(LocalLogError::InvalidInput);
        }
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|_| LocalLogError::WriteFailed)?;
        for &(tool, folder, choice) in changes {
            let id = activity::new_uuid().map_err(|_| LocalLogError::WriteFailed)?;
            let consent = consent_text(choice.unwrap_or(LogConsent::Granted));
            tx.execute(
                "INSERT INTO log_sources(id,tool,folder,consent,created_at_utc,updated_at_utc)
                 VALUES(?1,?2,?3,?4,?5,?5)
                 ON CONFLICT(tool,folder) DO UPDATE SET rowid=excluded.rowid, consent=excluded.consent,
                    updated_at_utc=excluded.updated_at_utc
                 WHERE ?6 AND log_sources.consent <> excluded.consent",
                params![id, tool, folder, consent, now_utc, choice.is_some()],
            )
            .map_err(|_| LocalLogError::WriteFailed)?;
        }
        tx.commit().map_err(|_| LocalLogError::WriteFailed)
    }

    /// The zone of the saved days: the first pinned source zone, else the display zone (OU-LOG-010).
    pub fn local_usage_zone(&self) -> Result<String> {
        let pinned = self
            .log_sources()?
            .into_iter()
            .find_map(|source| source.time_zone);
        match pinned {
            Some(zone) => Ok(zone),
            None => self.time_zone().map_err(|_| LocalLogError::ReadFailed),
        }
    }

    /// Each consent transition takes the fresh insert rowid, leaving the public UUID and
    /// observation intact. Scans never change that rowid, even when the clock repeats.
    /// A restore can renumber rows, so the desktop discards its cache before a restore.
    pub fn granted_log_revisions(&self) -> Result<BTreeMap<String, (i64, Option<String>)>> {
        let mut statement = self
            .connection
            .prepare("SELECT id,rowid,last_scan_at_utc FROM log_sources WHERE consent='granted'")
            .map_err(|_| LocalLogError::ReadFailed)?;
        statement
            .query_map([], |row| Ok((row.get(0)?, (row.get(1)?, row.get(2)?))))
            .and_then(|rows| rows.collect())
            .map_err(|_| LocalLogError::ReadFailed)
    }

    /// All sources, ordered by tool and folder.
    pub fn log_sources(&self) -> Result<Vec<LogSource>> {
        let mut statement = self
            .connection
            .prepare(&format!(
                "SELECT {SOURCE_COLUMNS} FROM log_sources ORDER BY tool,folder"
            ))
            .map_err(|_| LocalLogError::ReadFailed)?;
        let rows = statement
            .query_map([], read_source)
            .map_err(|_| LocalLogError::ReadFailed)?;
        rows.map(|row| row.ok().flatten().ok_or(LocalLogError::ReadFailed))
            .collect()
    }

    /// Saves one scan in one transaction (SRS Section 18.3). Each day is new, rises, stays,
    /// or keeps its higher saved total and saves the difference (OU-LOG-011).
    pub fn save_local_usage_scan(
        &mut self,
        scan: &LocalUsageScan<'_>,
    ) -> Result<LocalUsageScanSummary> {
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|_| LocalLogError::WriteFailed)?;
        let summary = save_days(&tx, scan, &[])?;
        tx.commit().map_err(|_| LocalLogError::WriteFailed)?;
        Ok(summary)
    }

    /// Saves the sessions of one run in one transaction. A session is new, rises or stays, or keeps
    /// its higher saved counts when this run read less (OU-LOG-011, SC-021).
    pub fn save_local_sessions(
        &mut self,
        scan: &LocalSessionScan<'_>,
    ) -> Result<LocalUsageScanSummary> {
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|_| LocalLogError::WriteFailed)?;
        let summary = save_sessions(&tx, scan, &BTreeMap::new())?;
        tx.commit().map_err(|_| LocalLogError::WriteFailed)?;
        Ok(summary)
    }

    /// Saves the hours of one run in one transaction. An hour is new, rises or stays, or keeps its
    /// higher saved counts when this run read less (OU-LOG-011, SC-021).
    pub fn save_local_hours(&mut self, scan: &LocalHourScan<'_>) -> Result<LocalUsageScanSummary> {
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|_| LocalLogError::WriteFailed)?;
        let summary = save_hours(&tx, scan)?;
        tx.commit().map_err(|_| LocalLogError::WriteFailed)?;
        Ok(summary)
    }

    /// Saved hours that start at or after `since_utc` and before `until_utc`, in time order.
    pub fn local_usage_hours(
        &self,
        since_utc: &str,
        until_utc: &str,
    ) -> Result<Vec<SavedLocalHour>> {
        if !activity::activity_utc_timestamp(since_utc)
            || !activity::activity_utc_timestamp(until_utc)
            || since_utc > until_utc
        {
            return Err(LocalLogError::InvalidInput);
        }
        let mut statement = self
            .connection
            .prepare(&format!(
                "SELECT {HOUR_COLUMNS} FROM local_usage_hours WHERE hour_start_utc>=?1 AND hour_start_utc<?2
                 ORDER BY hour_start_utc,tool,log_source_id"
            ))
            .map_err(|_| LocalLogError::ReadFailed)?;
        let rows = statement
            .query_map(params![since_utc, until_utc], read_hour)
            .map_err(|_| LocalLogError::ReadFailed)?;
        rows.map(|row| row.ok().flatten().ok_or(LocalLogError::ReadFailed))
            .collect()
    }

    /// Saved sessions that ended at or after `since_utc` and before `until_utc`, newest first.
    pub fn local_usage_sessions(
        &self,
        since_utc: &str,
        until_utc: &str,
    ) -> Result<Vec<SavedLocalSession>> {
        if !activity::activity_utc_timestamp(since_utc)
            || !activity::activity_utc_timestamp(until_utc)
            || since_utc > until_utc
        {
            return Err(LocalLogError::InvalidInput);
        }
        let mut statement = self
            .connection
            .prepare(&format!(
                "SELECT {SESSION_COLUMNS} FROM local_usage_sessions WHERE end_utc>=?1 AND end_utc<?2
                 ORDER BY end_utc DESC,tool,session_key,log_source_id"
            ))
            .map_err(|_| LocalLogError::ReadFailed)?;
        let rows = statement
            .query_map(params![since_utc, until_utc], read_session)
            .map_err(|_| LocalLogError::ReadFailed)?;
        rows.map(|row| row.ok().flatten().ok_or(LocalLogError::ReadFailed))
            .collect()
    }

    /// Saved days from `since` to `until`, inclusive, ordered by date, tool, model and source.
    pub fn local_usage_days(&self, since: &str, until: &str) -> Result<Vec<LocalUsageDay>> {
        self.read_range(
            &format!(
                "SELECT {DAY_COLUMNS} FROM local_usage_days WHERE local_date BETWEEN ?1 AND ?2
                 ORDER BY local_date,tool,model,log_source_id"
            ),
            since,
            until,
            read_day,
        )
    }

    /// Saved differences from `since` to `until`, inclusive, ordered by date, model, source and scan time.
    pub fn local_usage_differences(
        &self,
        since: &str,
        until: &str,
    ) -> Result<Vec<LocalUsageDifference>> {
        self.read_range(
            &format!(
                "SELECT {DIFFERENCE_COLUMNS} FROM local_usage_differences WHERE local_date BETWEEN ?1 AND ?2
                 ORDER BY local_date,model,log_source_id,scan_at_utc,id"
            ),
            since,
            until,
            read_difference,
        )
    }

    fn read_range<T>(
        &self,
        sql: &str,
        since: &str,
        until: &str,
        read: fn(&Row<'_>) -> rusqlite::Result<Option<T>>,
    ) -> Result<Vec<T>> {
        if !activity::activity_date(since) || !activity::activity_date(until) || since > until {
            return Err(LocalLogError::InvalidInput);
        }
        let mut statement = self
            .connection
            .prepare(sql)
            .map_err(|_| LocalLogError::ReadFailed)?;
        let rows = statement
            .query_map(params![since, until], read)
            .map_err(|_| LocalLogError::ReadFailed)?;
        rows.map(|row| row.ok().flatten().ok_or(LocalLogError::ReadFailed))
            .collect()
    }
}

pub(crate) fn save_days(
    tx: &Connection,
    scan: &LocalUsageScan<'_>,
    partial: &[crate::RawUsageObservation],
) -> Result<LocalUsageScanSummary> {
    let unique_sources: BTreeSet<&String> = scan.log_source_ids.iter().collect();
    if !valid_version(scan.scanner_version)
        || !valid_time_zone(scan.time_zone)
        || scan
            .since
            .is_some_and(|since| !activity::activity_date(since))
        || !activity::activity_utc_timestamp(scan.scanned_at_utc)
        || scan.rows.len() + partial.len() > MAX_ROWS
        || scan.log_source_ids.is_empty()
        || scan.log_source_ids.len() > MAX_SOURCES
        || unique_sources.len() != scan.log_source_ids.len()
        || scan.log_source_ids.iter().any(|id| !canonical_uuid(id))
    {
        return Err(LocalLogError::InvalidInput);
    }
    for row in scan.rows {
        if !valid_row(row) {
            return Err(LocalLogError::InvalidInput);
        }
    }
    let write = |_| LocalLogError::WriteFailed;
    // Tool name to source ID, for the sources that this run read.
    let mut sources = BTreeMap::new();
    for id in scan.log_source_ids {
        let source: Option<(String, String, Option<String>)> = tx
            .query_row(
                "SELECT tool,consent,time_zone FROM log_sources WHERE id=?1",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()
            .map_err(|_| LocalLogError::ReadFailed)?;
        let Some((tool, consent, zone)) = source else {
            return Err(LocalLogError::NotConsented);
        };
        if consent != "granted" {
            return Err(LocalLogError::NotConsented);
        }
        if zone.is_some_and(|zone| zone != scan.time_zone) {
            return Err(LocalLogError::TimeZoneMismatch);
        }
        if sources.insert(tool, id.as_str()).is_some() {
            return Err(LocalLogError::InvalidInput);
        }
    }
    let mut summary = LocalUsageScanSummary::default();
    let save_difference = |source: &str,
                           date: &str,
                           model: &str,
                           saved: u64,
                           new: u64|
     -> Result<()> {
        let id = activity::new_uuid().map_err(|_| LocalLogError::WriteFailed)?;
        tx.execute(
                    "INSERT INTO local_usage_differences(id,log_source_id,local_date,model,saved_total_tokens,new_total_tokens,scan_at_utc)
                     VALUES(?1,?2,?3,?4,?5,?6,?7)
                     ON CONFLICT(log_source_id,local_date,model,saved_total_tokens,new_total_tokens) DO NOTHING",
                    params![id, source, date, model, saved.to_string(), new.to_string(), scan.scanned_at_utc],
                )
                .map_err(write)?;
        tx.execute(
            "UPDATE local_usage_days SET coverage='logs_gone',updated_at_utc=?4
                     WHERE log_source_id=?1 AND local_date=?2 AND model=?3",
            params![source, date, model, scan.scanned_at_utc],
        )
        .map_err(write)?;
        Ok(())
    };
    // Compare each key once against the higher of its evidence and complete day.
    // A missing key in a full scan is a zero result, not a deletion.
    let mut incoming = BTreeMap::new();
    for obs in partial {
        let total = u64::try_from(obs.total_tokens).map_err(|_| LocalLogError::InvalidInput)?;
        if !sources.contains_key(&obs.tool)
            || !valid_model(&obs.model)
            || total > MAX_COUNT
            || incoming
                .insert((&obs.tool, &obs.local_date, &obs.model), total)
                .is_some()
        {
            return Err(LocalLogError::InvalidInput);
        }
    }
    for row in scan.rows {
        if incoming
            .insert((&row.tool, &row.local_date, &row.model), row.total_tokens)
            .is_some()
        {
            return Err(LocalLogError::InvalidInput);
        }
    }
    let mut lower = BTreeSet::new();
    for (tool, source) in &sources {
        let mut saved = BTreeMap::new();
        let mut stmt = tx
            .prepare(
                "SELECT local_date,model,total_tokens FROM usage_observations
             WHERE source_kind='scan' AND instr(id,?1)=1 AND tool=?2 AND local_date>=?3
             UNION ALL SELECT local_date,model,total_tokens FROM local_usage_days
             WHERE log_source_id=?4 AND local_date>=?3",
            )
            .map_err(|_| LocalLogError::ReadFailed)?;
        let rows = stmt
            .query_map(
                params![
                    format!("scan:{source}:"),
                    tool,
                    scan.since.unwrap_or(""),
                    source
                ],
                |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                    ))
                },
            )
            .map_err(|_| LocalLogError::ReadFailed)?;
        for row in rows {
            let (date, model, text) = row.map_err(|_| LocalLogError::ReadFailed)?;
            let total = token(&text).ok_or(LocalLogError::ReadFailed)?;
            let entry = saved.entry((date, model)).or_insert(0);
            *entry = total.max(*entry);
        }
        for ((date, model), total) in saved {
            let new = incoming.get(&(tool, &date, &model)).copied().unwrap_or(0);
            if new < total {
                save_difference(source, &date, &model, total, new)?;
                lower.insert((tool, date, model));
                summary.kept_higher += 1;
            }
        }
    }
    for row in scan.rows {
        let source = *sources.get(&row.tool).ok_or(LocalLogError::InvalidInput)?;
        if lower.contains(&(&row.tool, row.local_date.clone(), row.model.clone())) {
            continue;
        }
        let saved: Option<String> = tx
                .query_row(
                    "SELECT total_tokens FROM local_usage_days WHERE log_source_id=?1 AND local_date=?2 AND model=?3",
                    params![source, row.local_date, row.model],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|_| LocalLogError::ReadFailed)?;
        let saved = saved
            .map(|text| token(&text).ok_or(LocalLogError::ReadFailed))
            .transpose()?;
        let (input, output, cache_write, cache_read, total) = (
            row.input_tokens.to_string(),
            row.output_tokens.to_string(),
            row.cache_write_tokens.to_string(),
            row.cache_read_tokens.to_string(),
            row.total_tokens.to_string(),
        );
        let estimate = row.estimated_value_usd_micros.map(|v| v.to_string());
        match saved {
            None => {
                let id = activity::new_uuid().map_err(|_| LocalLogError::WriteFailed)?;
                tx.execute(
                        "INSERT INTO local_usage_days(id,log_source_id,tool,model,local_date,input_tokens,output_tokens,cache_write_tokens,cache_read_tokens,total_tokens,estimated_value_usd_micros,scanner_version,coverage,created_at_utc,updated_at_utc)
                         VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,'complete',?13,?13)",
                        params![id, source, row.tool, row.model, row.local_date, input, output, cache_write, cache_read, total, estimate, scan.scanner_version, scan.scanned_at_utc],
                    )
                    .map_err(write)?;
                summary.inserted += 1;
            }
            Some(saved) if row.total_tokens >= saved => {
                tx.execute(
                        "UPDATE local_usage_days SET input_tokens=?4,output_tokens=?5,cache_write_tokens=?6,cache_read_tokens=?7,total_tokens=?8,
                         estimated_value_usd_micros=?9,scanner_version=?10,coverage='complete',updated_at_utc=?11
                         WHERE log_source_id=?1 AND local_date=?2 AND model=?3",
                        params![source, row.local_date, row.model, input, output, cache_write, cache_read, total, estimate, scan.scanner_version, scan.scanned_at_utc],
                    )
                    .map_err(write)?;
                if row.total_tokens > saved {
                    summary.raised += 1;
                } else {
                    summary.unchanged += 1;
                }
            }
            Some(saved) => {
                save_difference(source, &row.local_date, &row.model, saved, row.total_tokens)?;
                summary.kept_higher += 1;
            }
        }
    }
    for source in sources.values() {
        tx.execute(
                "UPDATE log_sources SET time_zone=coalesce(time_zone,?2),last_scan_at_utc=?3,updated_at_utc=?3 WHERE id=?1",
                params![source, scan.time_zone, scan.scanned_at_utc],
            )
            .map_err(write)?;
    }
    Ok(summary)
}

fn save_sessions(
    tx: &Connection,
    scan: &LocalSessionScan<'_>,
    accounts: &BTreeMap<String, String>,
) -> Result<LocalUsageScanSummary> {
    let mut keys = BTreeSet::new();
    if !canonical_uuid(scan.log_source_id)
        || !valid_version(scan.scanner_version)
        || !activity::activity_utc_timestamp(scan.scanned_at_utc)
        || scan.sessions.len() > MAX_ROWS
        || scan
            .sessions
            .iter()
            .any(|s| !valid_session(s) || !keys.insert(s.session_key.as_str()))
    {
        return Err(LocalLogError::InvalidInput);
    }
    let write = |_| LocalLogError::WriteFailed;
    let source: Option<(String, String)> = tx
        .query_row(
            "SELECT tool,consent FROM log_sources WHERE id=?1",
            [scan.log_source_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(|_| LocalLogError::ReadFailed)?;
    let Some((tool, "granted")) = source.as_ref().map(|(t, c)| (t, c.as_str())) else {
        return Err(LocalLogError::NotConsented);
    };
    if scan.sessions.iter().any(|s| &s.tool != tool) {
        return Err(LocalLogError::InvalidInput);
    }
    let mut summary = LocalUsageScanSummary::default();
    for session in scan.sessions {
        let saved: Option<String> = tx
                .query_row(
                    "SELECT total_tokens FROM local_usage_sessions WHERE log_source_id=?1 AND session_key=?2",
                    params![scan.log_source_id, session.session_key],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|_| LocalLogError::ReadFailed)?;
        let saved = saved
            .map(|text| token(&text).ok_or(LocalLogError::ReadFailed))
            .transpose()?;
        let values = (
            session.input_tokens.to_string(),
            session.output_tokens.to_string(),
            session.cache_write_tokens.to_string(),
            session.cache_read_tokens.to_string(),
            session.reasoning_tokens.map(|v| v.to_string()),
            session.total_tokens.to_string(),
            session.estimated_value_usd_micros.map(|v| v.to_string()),
        );
        match saved {
            None => {
                let id = activity::new_uuid().map_err(|_| LocalLogError::WriteFailed)?;
                tx.execute(
                        "INSERT INTO local_usage_sessions(id,log_source_id,tool,session_key,project_name,log_account_key,start_utc,end_utc,input_tokens,output_tokens,cache_write_tokens,cache_read_tokens,reasoning_tokens,total_tokens,estimated_value_usd_micros,scanner_version,created_at_utc,updated_at_utc)
                         VALUES(?1,?2,?3,?4,?5,NULL,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?16)",
                        params![id, scan.log_source_id, session.tool, session.session_key, session.project_name, session.start_utc, session.end_utc,
                            values.0, values.1, values.2, values.3, values.4, values.5, values.6, scan.scanner_version, scan.scanned_at_utc],
                    )
                    .map_err(write)?;
                summary.inserted += 1;
            }
            Some(saved) if session.total_tokens >= saved => {
                tx.execute(
                        "UPDATE local_usage_sessions SET project_name=coalesce(?3,project_name),start_utc=?4,end_utc=?5,input_tokens=?6,output_tokens=?7,cache_write_tokens=?8,
                         cache_read_tokens=?9,reasoning_tokens=?10,total_tokens=?11,estimated_value_usd_micros=?12,scanner_version=?13,updated_at_utc=?14
                         WHERE log_source_id=?1 AND session_key=?2",
                        params![scan.log_source_id, session.session_key, session.project_name, session.start_utc, session.end_utc,
                            values.0, values.1, values.2, values.3, values.4, values.5, values.6, scan.scanner_version, scan.scanned_at_utc],
                    )
                    .map_err(write)?;
                if session.total_tokens > saved {
                    summary.raised += 1;
                } else {
                    summary.unchanged += 1;
                }
            }
            Some(_) => {
                // The retained total and its original attribution are one observation.
                summary.kept_higher += 1;
                continue;
            }
        }
        crate::identity::save_session_account(
            tx,
            scan.log_source_id,
            &session.tool,
            &session.session_key,
            accounts.get(&session.session_key).map(String::as_str),
            scan.scanned_at_utc,
        )
        .map_err(|_| LocalLogError::WriteFailed)?;
    }
    Ok(summary)
}

fn save_hours(tx: &Connection, scan: &LocalHourScan<'_>) -> Result<LocalUsageScanSummary> {
    let mut keys = BTreeSet::new();
    if !canonical_uuid(scan.log_source_id)
        || !valid_version(scan.scanner_version)
        || !activity::activity_utc_timestamp(scan.scanned_at_utc)
        || scan.hours.len() > MAX_ROWS
        || scan
            .hours
            .iter()
            .any(|h| !valid_hour(h) || !keys.insert(h.hour_start_utc.as_str()))
    {
        return Err(LocalLogError::InvalidInput);
    }
    let write = |_| LocalLogError::WriteFailed;
    let source: Option<(String, String)> = tx
        .query_row(
            "SELECT tool,consent FROM log_sources WHERE id=?1",
            [scan.log_source_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(|_| LocalLogError::ReadFailed)?;
    let Some((tool, "granted")) = source.as_ref().map(|(t, c)| (t, c.as_str())) else {
        return Err(LocalLogError::NotConsented);
    };
    if scan.hours.iter().any(|h| &h.tool != tool) {
        return Err(LocalLogError::InvalidInput);
    }
    let mut summary = LocalUsageScanSummary::default();
    for hour in scan.hours {
        let saved: Option<String> = tx
                .query_row(
                    "SELECT total_tokens FROM local_usage_hours WHERE log_source_id=?1 AND hour_start_utc=?2",
                    params![scan.log_source_id, hour.hour_start_utc],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|_| LocalLogError::ReadFailed)?;
        let saved = saved
            .map(|text| token(&text).ok_or(LocalLogError::ReadFailed))
            .transpose()?;
        let values = [
            hour.input_tokens.to_string(),
            hour.output_tokens.to_string(),
            hour.cache_write_tokens.to_string(),
            hour.cache_read_tokens.to_string(),
            hour.total_tokens.to_string(),
        ];
        match saved {
            None => {
                let id = activity::new_uuid().map_err(|_| LocalLogError::WriteFailed)?;
                tx.execute(
                        "INSERT INTO local_usage_hours(id,log_source_id,tool,hour_start_utc,input_tokens,output_tokens,cache_write_tokens,cache_read_tokens,total_tokens,scanner_version,created_at_utc,updated_at_utc)
                         VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?11)",
                        params![id, scan.log_source_id, hour.tool, hour.hour_start_utc, values[0], values[1], values[2], values[3], values[4], scan.scanner_version, scan.scanned_at_utc],
                    )
                    .map_err(write)?;
                summary.inserted += 1;
            }
            Some(saved) if hour.total_tokens >= saved => {
                tx.execute(
                        "UPDATE local_usage_hours SET input_tokens=?3,output_tokens=?4,cache_write_tokens=?5,cache_read_tokens=?6,total_tokens=?7,scanner_version=?8,updated_at_utc=?9
                         WHERE log_source_id=?1 AND hour_start_utc=?2",
                        params![scan.log_source_id, hour.hour_start_utc, values[0], values[1], values[2], values[3], values[4], scan.scanner_version, scan.scanned_at_utc],
                    )
                    .map_err(write)?;
                if hour.total_tokens > saved {
                    summary.raised += 1;
                } else {
                    summary.unchanged += 1;
                }
            }
            Some(_) => summary.kept_higher += 1,
        }
    }
    Ok(summary)
}

#[cfg(test)]
mod tests;
