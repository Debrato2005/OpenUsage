//! Exact, provisional profile activity. A local binding is never a verified provider identity.

use crate::Storage;
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use std::{collections::BTreeSet, fmt};

pub const ACTIVITY_SOURCE_METHOD: &str = "account/usage/read";
pub const ACTIVITY_SOURCE_SCOPE: &str = "account_activity_with_unknown_application_scope";
pub const MAX_ACTIVITY_ROWS_PER_READ: usize = 4096;

#[derive(Clone, PartialEq, Eq)]
pub struct ProfileIdentityEvidence {
    pub email: String,
    pub plan: Option<String>,
}
impl fmt::Debug for ProfileIdentityEvidence {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("ProfileIdentityEvidence { .. }")
    }
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ProfileBinding {
    pub profile_id: String,
    pub home_reference: String,
    pub binding_id: String,
}
pub struct ProfileBindingInput {
    pub profile_id: String,
    pub expected_home_reference: String,
    /// None permits only the first association. A new association needs an exact previous binding.
    pub expected_previous_binding_id: Option<String>,
    pub new_binding_id: String,
    pub evidence: ProfileIdentityEvidence,
    pub observed_at_utc: String,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ActivitySourceKind {
    OfficialArtifact,
    TestFixture,
}
impl ActivitySourceKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::OfficialArtifact => "official_artifact",
            Self::TestFixture => "test_fixture",
        }
    }
}
#[derive(Clone, Default, PartialEq, Eq)]
pub struct ActivitySummaryValues {
    pub lifetime_tokens: Option<String>,
    pub peak_daily_tokens: Option<String>,
    pub longest_running_turn_sec: Option<String>,
    pub current_streak_days: Option<String>,
    pub longest_streak_days: Option<String>,
}
impl fmt::Debug for ActivitySummaryValues {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("ActivitySummaryValues { .. }")
    }
}
#[derive(Clone, PartialEq, Eq)]
pub struct ActivityDayValue {
    pub provider_date: String,
    pub tokens: String,
}
impl fmt::Debug for ActivityDayValue {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("ActivityDayValue { .. }")
    }
}
#[derive(Clone)]
pub struct ActivityReading {
    pub run_id: String,
    pub binding: ProfileBinding,
    pub identity_evidence: ProfileIdentityEvidence,
    pub provider_version: String,
    pub source_kind: ActivitySourceKind,
    pub started_at_utc: String,
    pub observed_at_utc: String,
    pub completed_at_utc: String,
    pub summary: ActivitySummaryValues,
    pub daily_usage: Option<Vec<ActivityDayValue>>,
    pub evidence: Option<crate::ReadingEvidenceInput>,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ActivityCommit {
    pub profile_id: String,
    pub binding_id: String,
    pub collection_run_id: String,
    pub snapshot_id: String,
    pub observed_at_utc: String,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ActivityDailyState {
    Unavailable,
    Empty,
    Returned,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct StoredActivity {
    pub binding: ProfileBinding,
    pub commit: ActivityCommit,
    pub source_kind: ActivitySourceKind,
    pub provider_version: String,
    pub summary: ActivitySummaryValues,
    pub daily_state: ActivityDailyState,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct StoredActivityDay {
    pub value: ActivityDayValue,
    pub binding_id: String,
    pub collection_run_id: String,
    pub observed_at_utc: String,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ActivityDayPage {
    pub rows: Vec<StoredActivityDay>,
    pub truncated: bool,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ActivityError {
    InvalidInput,
    ProfileUnavailable,
    BindingChanged,
    IdentityChanged,
    AlreadyAccepted,
    StaleObservation,
    ReadFailed,
    WriteFailed,
}
impl fmt::Display for ActivityError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::InvalidInput => "The activity reading did not pass its checks.",
            Self::ProfileUnavailable => {
                "The selected profile is unavailable for activity collection."
            }
            Self::BindingChanged => "The profile association changed. Collect a new reading.",
            Self::IdentityChanged => "The account description changed. Confirm a new association.",
            Self::AlreadyAccepted => "This activity reading has already been saved.",
            Self::StaleObservation => "A newer activity reading is already saved.",
            Self::ReadFailed => "The saved activity could not be read.",
            Self::WriteFailed => {
                "The activity could not be saved. Previous records were preserved."
            }
        })
    }
}
impl std::error::Error for ActivityError {}
type Result<T> = std::result::Result<T, ActivityError>;

impl Storage {
    /// A local association reference only; it establishes no verified provider identity.
    pub fn profile_binding(&self, profile_id: &str) -> Result<Option<ProfileBinding>> {
        require_uuid(profile_id)?;
        self.connection.query_row("SELECT e.home_reference,c.binding_id FROM profile_bindings c JOIN profile_identity_events e ON e.id=c.binding_id AND e.profile_id=c.profile_id WHERE c.profile_id=?1",[profile_id],|r|Ok(ProfileBinding {profile_id:profile_id.into(),home_reference:r.get(0)?,binding_id:r.get(1)?})).optional().map_err(read_error)
    }

    /// Return descriptive evidence only for the exact local profile, home and association.
    pub fn profile_binding_evidence(
        &self,
        binding: &ProfileBinding,
    ) -> Result<ProfileIdentityEvidence> {
        for id in [
            &binding.profile_id,
            &binding.home_reference,
            &binding.binding_id,
        ] {
            require_uuid(id)?;
        }
        self.connection
            .query_row(
                "SELECT returned_email,returned_plan FROM profile_identity_events WHERE id=?1 AND profile_id=?2 AND home_reference=?3",
                params![binding.binding_id, binding.profile_id, binding.home_reference],
                |row| Ok(ProfileIdentityEvidence { email: row.get(0)?, plan: row.get(1)? }),
            )
            .optional()
            .map_err(read_error)?
            .ok_or(ActivityError::BindingChanged)
    }
    /// Native code must authorize a new association. Old history keeps its original binding.
    pub fn associate_profile_binding(
        &mut self,
        input: ProfileBindingInput,
    ) -> Result<ProfileBinding> {
        validate_association(&input)?;
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(write_error)?;
        associate_in_transaction(&tx, &input)?;
        tx.commit().map_err(write_error)?;
        Ok(ProfileBinding {
            profile_id: input.profile_id,
            home_reference: input.expected_home_reference,
            binding_id: input.new_binding_id,
        })
    }

    /// The native coordinator holds request/source/generation and physical-home fences through COMMIT.
    /// Another profile's commit does not invalidate this selected profile's association.
    pub fn accept_activity(&mut self, reading: ActivityReading) -> Result<ActivityCommit> {
        self.accept_activity_with_binding(reading, None)
    }

    /// Atomically associate an explicitly approved account description and accept its first reading.
    /// No new binding, cleared cache, or partial observation survives a failed acceptance.
    pub fn accept_activity_with_binding(
        &mut self,
        reading: ActivityReading,
        association: Option<ProfileBindingInput>,
    ) -> Result<ActivityCommit> {
        self.accept_activity_at(reading, association, None)
    }
    /// Only a fresh supervised live success closes operational alert incidents.
    pub fn accept_live_activity_with_binding(
        &mut self,
        reading: ActivityReading,
        association: Option<ProfileBindingInput>,
        now_utc: &str,
    ) -> Result<ActivityCommit> {
        self.accept_activity_at(reading, association, Some(now_utc))
    }
    fn accept_activity_at(
        &mut self,
        reading: ActivityReading,
        association: Option<ProfileBindingInput>,
        now_utc: Option<&str>,
    ) -> Result<ActivityCommit> {
        self.with_reading_transaction(ActivityError::WriteFailed, |tx| {
            tx.accept_activity_at(reading, association, now_utc)
        })
    }
}

impl crate::ReadingTransaction<'_> {
    pub fn accept_activity_at(
        &self,
        reading: ActivityReading,
        association: Option<ProfileBindingInput>,
        now_utc: Option<&str>,
    ) -> Result<ActivityCommit> {
        if let Some(now) = now_utc {
            crate::threshold_alerts::validate_now(now)?;
        }
        validate_reading(&reading)?;
        if let Some(input) = &association {
            validate_association(input)?;
            require(
                input.profile_id == reading.binding.profile_id
                    && input.expected_home_reference == reading.binding.home_reference
                    && input.new_binding_id == reading.binding.binding_id
                    && input.evidence == reading.identity_evidence
                    && input.observed_at_utc == reading.observed_at_utc,
            )?;
        }
        let tx = self.connection;
        if let Some(input) = &association {
            require_profile(tx, &input.profile_id, &input.expected_home_reference)?;
            // Check before association clears the current pointer; a new binding cannot bypass freshness.
            require_new_reading(tx, &reading)?;
            associate_in_transaction(tx, input)?;
        }
        let commit = accept_in_transaction(tx, reading)?;
        if let Some(now) = now_utc {
            crate::operational_alerts::accepted_success(tx, &commit.collection_run_id, now)
                .map_err(|_| ActivityError::WriteFailed)?;
        }
        Ok(commit)
    }
}

impl Storage {
    pub fn current_activity(&self, profile_id: &str) -> Result<Option<StoredActivity>> {
        require_uuid(profile_id)?;
        self.connection.query_row("SELECT e.home_reference,c.binding_id,r.id,r.observed_at_utc,r.source_kind,r.provider_version,s.lifetime_tokens,s.peak_daily_tokens,s.longest_running_turn_sec,s.current_streak_days,s.longest_streak_days,s.daily_state FROM current_activity c JOIN profile_identity_events e ON e.id=c.binding_id JOIN collection_runs r ON r.id=c.collection_run_id JOIN activity_summaries s ON s.id=c.summary_id WHERE c.profile_id=?1",[profile_id],|r| {
            let binding = ProfileBinding {
                profile_id: profile_id.into(), home_reference: r.get(0)?, binding_id: r.get(1)?,
            };
            let source_kind = match r.get::<_, String>(4)?.as_str() {
                "official_artifact" => ActivitySourceKind::OfficialArtifact,
                "test_fixture" => ActivitySourceKind::TestFixture,
                _ => return Err(rusqlite::Error::InvalidQuery),
            };
            let daily_state = match r.get::<_, String>(11)?.as_str() {
                "unavailable" => ActivityDailyState::Unavailable,
                "empty" => ActivityDailyState::Empty,
                "returned" => ActivityDailyState::Returned,
                _ => return Err(rusqlite::Error::InvalidQuery),
            };
            Ok(StoredActivity {
                commit: ActivityCommit {
                    profile_id: profile_id.into(), binding_id: binding.binding_id.clone(),
                    collection_run_id: r.get(2)?, snapshot_id: r.get(2)?, observed_at_utc: r.get(3)?,
                }, binding, source_kind, provider_version: r.get(5)?,
                summary: ActivitySummaryValues {
                    lifetime_tokens: r.get(6)?, peak_daily_tokens: r.get(7)?,
                    longest_running_turn_sec: r.get(8)?, current_streak_days: r.get(9)?,
                    longest_streak_days: r.get(10)?,
                }, daily_state,
            })
        }).optional().map_err(read_error)
    }

    /// A date-range page is bounded explicitly. A truncated page never claims complete coverage.
    pub fn activity_days(
        &self,
        profile_id: &str,
        start_date: &str,
        end_date: &str,
        maximum_rows: usize,
    ) -> Result<ActivityDayPage> {
        require_uuid(profile_id)?;
        require(
            activity_date(start_date)
                && activity_date(end_date)
                && start_date <= end_date
                && (1..=MAX_ACTIVITY_ROWS_PER_READ).contains(&maximum_rows),
        )?;
        let mut statement = self.connection.prepare("SELECT provider_date,tokens,binding_id,collection_run_id,observed_at_utc FROM current_activity_days WHERE profile_id=?1 AND source_scope=?2 AND provider_date BETWEEN ?3 AND ?4 ORDER BY provider_date LIMIT ?5").map_err(read_error)?;
        let mut rows = statement
            .query_map(
                params![
                    profile_id,
                    ACTIVITY_SOURCE_SCOPE,
                    start_date,
                    end_date,
                    (maximum_rows + 1) as i64
                ],
                |r| {
                    Ok(StoredActivityDay {
                        value: ActivityDayValue {
                            provider_date: r.get(0)?,
                            tokens: r.get(1)?,
                        },
                        binding_id: r.get(2)?,
                        collection_run_id: r.get(3)?,
                        observed_at_utc: r.get(4)?,
                    })
                },
            )
            .map_err(read_error)?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(read_error)?;
        let truncated = rows.len() > maximum_rows;
        rows.truncate(maximum_rows);
        Ok(ActivityDayPage { rows, truncated })
    }
}

pub(crate) fn validate_association(input: &ProfileBindingInput) -> Result<()> {
    require_uuid(&input.profile_id)?;
    require_uuid(&input.expected_home_reference)?;
    require_uuid(&input.new_binding_id)?;
    if let Some(id) = &input.expected_previous_binding_id {
        require_uuid(id)?;
    }
    validate_evidence(&input.evidence)?;
    require(activity_utc_timestamp(&input.observed_at_utc))?;
    Ok(())
}

pub(crate) fn associate_in_transaction(tx: &Connection, input: &ProfileBindingInput) -> Result<()> {
    require_profile(tx, &input.profile_id, &input.expected_home_reference)?;
    let previous: Option<String> = tx
        .query_row(
            "SELECT binding_id FROM profile_bindings WHERE profile_id=?1",
            [&input.profile_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(read_error)?;
    if previous != input.expected_previous_binding_id {
        return Err(ActivityError::BindingChanged);
    }
    if tx
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM profile_identity_events WHERE id=?1)",
            [&input.new_binding_id],
            |r| r.get::<_, bool>(0),
        )
        .map_err(read_error)?
    {
        return Err(ActivityError::BindingChanged);
    }
    tx.execute("INSERT INTO profile_identity_events(id,profile_id,home_reference,previous_binding_id,returned_email,returned_plan,identity_confidence,verified_identity_key,observed_at_utc) VALUES (?1,?2,?3,?4,?5,?6,'provisional',NULL,?7)", params![input.new_binding_id,input.profile_id,input.expected_home_reference,previous,input.evidence.email,input.evidence.plan,input.observed_at_utc]).map_err(write_error)?;
    // Current rows are a replaceable cache. Their complete accepted observations stay in history.
    tx.execute(
        "DELETE FROM current_activity_days WHERE profile_id=?1",
        [&input.profile_id],
    )
    .map_err(write_error)?;
    tx.execute(
        "DELETE FROM current_activity WHERE profile_id=?1",
        [&input.profile_id],
    )
    .map_err(write_error)?;
    tx.execute(
        "DELETE FROM current_quota WHERE profile_id=?1",
        [&input.profile_id],
    )
    .map_err(write_error)?;
    tx.execute(
        "DELETE FROM current_quota_readings WHERE profile_id=?1",
        [&input.profile_id],
    )
    .map_err(write_error)?;
    tx.execute("INSERT INTO profile_bindings(profile_id,binding_id,created_at_utc,updated_at_utc) VALUES (?1,?2,?3,?3) ON CONFLICT(profile_id) DO UPDATE SET binding_id=excluded.binding_id,updated_at_utc=excluded.updated_at_utc",params![input.profile_id,input.new_binding_id,input.observed_at_utc]).map_err(write_error)?;
    Ok(())
}

pub(crate) fn require_new_reading(tx: &Connection, reading: &ActivityReading) -> Result<()> {
    if tx
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM collection_runs WHERE id=?1)",
            [&reading.run_id],
            |r| r.get::<_, bool>(0),
        )
        .map_err(read_error)?
    {
        return Err(ActivityError::AlreadyAccepted);
    }
    let latest: Option<String> = tx.query_row("SELECT max(r.observed_at_utc) FROM collection_runs r JOIN profile_bindings b ON b.profile_id=r.profile_id AND b.binding_id=r.binding_id WHERE b.profile_id=?1 AND r.source_method='account/usage/read'", [&reading.binding.profile_id], |r| r.get(0)).map_err(read_error)?;
    if latest.is_some_and(|value| value > reading.observed_at_utc) {
        return Err(ActivityError::StaleObservation);
    }
    Ok(())
}

pub(crate) fn accept_in_transaction(
    tx: &Connection,
    reading: ActivityReading,
) -> Result<ActivityCommit> {
    require_profile(
        tx,
        &reading.binding.profile_id,
        &reading.binding.home_reference,
    )?;
    let current: Option<(String,String,Option<String>,String)> = tx.query_row("SELECT c.binding_id,e.returned_email,e.returned_plan,e.home_reference FROM profile_bindings c JOIN profile_identity_events e ON e.id=c.binding_id AND e.profile_id=c.profile_id WHERE c.profile_id=?1", [&reading.binding.profile_id], |r| Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?))).optional().map_err(read_error)?;
    let Some((binding, email, plan, home)) = current else {
        return Err(ActivityError::BindingChanged);
    };
    if binding != reading.binding.binding_id || home != reading.binding.home_reference {
        return Err(ActivityError::BindingChanged);
    }
    if email != reading.identity_evidence.email || plan != reading.identity_evidence.plan {
        return Err(ActivityError::IdentityChanged);
    }
    require_new_reading(tx, &reading)?;
    tx.execute("INSERT INTO collection_runs(id,profile_id,binding_id,started_at_utc,completed_at_utc,observed_at_utc,source_method,provider_version,source_kind,source_scope,raw_scope,normalized_unit,coverage,identity_confidence,verified_identity_key,outcome) VALUES (?1,?2,?3,?4,?5,?6,'account/usage/read',?7,?8,'account_activity_with_unknown_application_scope',NULL,'tokens','unknown','provisional',NULL,'accepted')",params![reading.run_id,reading.binding.profile_id,reading.binding.binding_id,reading.started_at_utc,reading.completed_at_utc,reading.observed_at_utc,reading.provider_version,reading.source_kind.as_str()]).map_err(write_error)?;
    crate::reading_evidence::write(
        tx,
        reading
            .evidence
            .as_ref()
            .ok_or(ActivityError::InvalidInput)?,
    )?;
    let daily_state = match &reading.daily_usage {
        None => "unavailable",
        Some(rows) if rows.is_empty() => "empty",
        Some(_) => "returned",
    };
    let s = &reading.summary;
    tx.execute("INSERT INTO activity_summaries(id,profile_id,binding_id,collection_run_id,lifetime_tokens,peak_daily_tokens,longest_running_turn_sec,current_streak_days,longest_streak_days,daily_state) VALUES (?1,?2,?3,?1,?4,?5,?6,?7,?8,?9)",params![reading.run_id,reading.binding.profile_id,reading.binding.binding_id,s.lifetime_tokens,s.peak_daily_tokens,s.longest_running_turn_sec,s.current_streak_days,s.longest_streak_days,daily_state]).map_err(write_error)?;
    for day in reading.daily_usage.iter().flatten() {
        let previous: Option<String> = tx.query_row("SELECT tokens FROM current_activity_days WHERE profile_id=?1 AND provider_date=?2 AND source_scope=?3",params![reading.binding.profile_id,day.provider_date,ACTIVITY_SOURCE_SCOPE], |r| r.get(0)).optional().map_err(read_error)?;
        tx.execute("INSERT INTO activity_day_history(id,profile_id,provider_date,source_scope,binding_id,collection_run_id,prior_tokens,accepted_tokens,observed_at_utc) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)",params![new_uuid()?,reading.binding.profile_id,day.provider_date,ACTIVITY_SOURCE_SCOPE,reading.binding.binding_id,reading.run_id,previous,day.tokens,reading.observed_at_utc]).map_err(write_error)?;
        tx.execute("INSERT INTO current_activity_days(profile_id,provider_date,source_scope,binding_id,collection_run_id,tokens,observed_at_utc,created_at_utc,updated_at_utc) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?8) ON CONFLICT(profile_id,provider_date,source_scope) DO UPDATE SET binding_id=excluded.binding_id,collection_run_id=excluded.collection_run_id,tokens=excluded.tokens,observed_at_utc=excluded.observed_at_utc,updated_at_utc=excluded.updated_at_utc",params![reading.binding.profile_id,day.provider_date,ACTIVITY_SOURCE_SCOPE,reading.binding.binding_id,reading.run_id,day.tokens,reading.observed_at_utc,reading.completed_at_utc]).map_err(write_error)?;
    }
    tx.execute("INSERT INTO current_activity(profile_id,binding_id,summary_id,collection_run_id,created_at_utc,updated_at_utc) VALUES (?3,?4,?1,?1,?2,?2) ON CONFLICT(profile_id) DO UPDATE SET binding_id=excluded.binding_id,summary_id=excluded.summary_id,collection_run_id=excluded.collection_run_id,updated_at_utc=excluded.updated_at_utc",params![reading.run_id,reading.completed_at_utc,reading.binding.profile_id,reading.binding.binding_id]).map_err(write_error)?;
    Ok(ActivityCommit {
        profile_id: reading.binding.profile_id,
        binding_id: reading.binding.binding_id,
        collection_run_id: reading.run_id.clone(),
        snapshot_id: reading.run_id,
        observed_at_utc: reading.observed_at_utc,
    })
}

pub(crate) fn require_profile(connection: &Connection, id: &str, home: &str) -> Result<()> {
    let eligible: bool = connection.query_row("SELECT EXISTS(SELECT 1 FROM profiles WHERE id=?1 AND approved_home_reference=?2 AND archived=0 AND environment='native')",params![id,home],|r|r.get(0)).map_err(read_error)?;
    if eligible {
        Ok(())
    } else {
        Err(ActivityError::ProfileUnavailable)
    }
}
pub(crate) fn validate_reading(r: &ActivityReading) -> Result<()> {
    crate::reading_evidence::validate(
        r.evidence.as_ref(),
        crate::reading_evidence::EvidenceBinding {
            method: crate::EvidenceMethod::Activity,
            run_id: &r.run_id,
            binding: &r.binding,
            provider_version: &r.provider_version,
            source_kind: r.source_kind,
            observed_at_utc: &r.observed_at_utc,
        },
    )?;
    for id in [
        &r.run_id,
        &r.binding.profile_id,
        &r.binding.home_reference,
        &r.binding.binding_id,
    ] {
        require_uuid(id)?;
    }
    validate_evidence(&r.identity_evidence)?;
    require(safe_text(&r.provider_version, 64))?;
    require(
        activity_utc_timestamp(&r.started_at_utc)
            && activity_utc_timestamp(&r.observed_at_utc)
            && activity_utc_timestamp(&r.completed_at_utc)
            && r.started_at_utc <= r.observed_at_utc
            && r.observed_at_utc <= r.completed_at_utc,
    )?;
    let s = &r.summary;
    for count in [
        &s.lifetime_tokens,
        &s.peak_daily_tokens,
        &s.longest_running_turn_sec,
        &s.current_streak_days,
        &s.longest_streak_days,
    ]
    .into_iter()
    .flatten()
    {
        require(activity_decimal(count))?;
    }
    if let Some(rows) = &r.daily_usage {
        require(rows.len() <= MAX_ACTIVITY_ROWS_PER_READ)?;
        let mut dates = BTreeSet::new();
        for row in rows {
            require(
                activity_date(&row.provider_date)
                    && activity_decimal(&row.tokens)
                    && dates.insert(&row.provider_date),
            )?;
        }
    }
    Ok(())
}
pub(crate) fn validate_evidence(e: &ProfileIdentityEvidence) -> Result<()> {
    require(safe_text(&e.email, 254) && e.plan.as_ref().is_none_or(|v| safe_text(v, 64)))
}
pub(crate) fn safe_text(v: &str, max: usize) -> bool {
    !v.trim().is_empty() && v.len() <= max && !v.chars().any(char::is_control)
}
pub(crate) fn require_uuid(v: &str) -> Result<()> {
    require(crate::backup_validation::canonical_uuid(v))
}
pub(crate) fn require(v: bool) -> Result<()> {
    if v {
        Ok(())
    } else {
        Err(ActivityError::InvalidInput)
    }
}
pub(crate) fn read_error(_: rusqlite::Error) -> ActivityError {
    ActivityError::ReadFailed
}
pub(crate) fn write_error(_: rusqlite::Error) -> ActivityError {
    ActivityError::WriteFailed
}
pub(crate) fn new_uuid() -> Result<String> {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).map_err(|_| ActivityError::WriteFailed)?;
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    Ok(uuid::Uuid::from_bytes(bytes).to_string())
}
pub(crate) fn activity_decimal(v: &str) -> bool {
    !v.is_empty()
        && v.bytes().all(|b| b.is_ascii_digit())
        && v.parse::<i64>().is_ok_and(|n| n >= 0 && n.to_string() == v)
}
pub(crate) fn activity_date(v: &str) -> bool {
    let b = v.as_bytes();
    if b.len() != 10
        || b[4] != b'-'
        || b[7] != b'-'
        || b.iter()
            .enumerate()
            .any(|(i, b)| i != 4 && i != 7 && !b.is_ascii_digit())
    {
        return false;
    }
    let year = v[..4].parse::<u32>().unwrap_or(0);
    let month = v[5..7].parse::<u8>().unwrap_or(0);
    let day = v[8..].parse::<u8>().unwrap_or(0);
    let days = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if year.is_multiple_of(4) && (!year.is_multiple_of(100) || year.is_multiple_of(400)) => {
            29
        }
        2 => 28,
        _ => 0,
    };
    year > 0 && day > 0 && day <= days
}
pub(crate) fn activity_utc_timestamp(v: &str) -> bool {
    let b = v.as_bytes();
    b.len() == 24
        && b[10] == b'T'
        && b[13] == b':'
        && b[16] == b':'
        && b[19] == b'.'
        && b[23] == b'Z'
        && activity_date(&v[..10])
        && [11..13, 14..16, 17..19, 20..23]
            .iter()
            .all(|range| b[range.clone()].iter().all(u8::is_ascii_digit))
        && v[11..13].parse::<u8>().is_ok_and(|n| n < 24)
        && v[14..16].parse::<u8>().is_ok_and(|n| n < 60)
        && v[17..19].parse::<u8>().is_ok_and(|n| n < 60)
}

#[cfg(test)]
mod tests;
