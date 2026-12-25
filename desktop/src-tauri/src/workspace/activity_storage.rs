//! Durable profile activity. Only explicit review exposes non-secret account descriptions.

use super::*;
use openusage_codex::{DecimalCount, session::ActivityProbe};
use openusage_storage::{
    ActivityDailyState, ActivityDayValue, ActivityError, ActivityReading, ActivitySourceKind,
    ActivitySummaryValues, ProfileBindingInput, ProfileIdentityEvidence,
};
use std::time::{Duration, Instant, SystemTime};

mod heatmap;
mod history;
pub use heatmap::{ActivityDashboard, CombinedHeatmapEligibility, ProfileHeatmap};
pub use history::ProfileActivityHistory;

const FRESH_FOR: Duration = Duration::from_secs(30 * 60);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadAssociationReview {
    pub review_id: String,
    profile_id: String,
    approval_id: String,
    observed_at_utc: String,
    previous: ReadAssociationHint,
    current: ReadAssociationHint,
    home_changed: bool,
    identity_confidence: &'static str,
}
#[derive(Serialize)]
struct ReadAssociationHint {
    email: String,
    plan: Option<String>,
}
impl From<&ProfileIdentityEvidence> for ReadAssociationHint {
    fn from(evidence: &ProfileIdentityEvidence) -> Self {
        Self {
            email: evidence.email.clone(),
            plan: evidence.plan.clone(),
        }
    }
}
#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum ReadKind {
    Activity,
    Quota,
    Collection,
}
impl ReadKind {
    pub fn unavailable(self) -> CommandError {
        match self {
            Self::Activity => CommandError::ProviderActivityReviewUnavailable,
            Self::Quota => CommandError::ProviderQuotaReviewUnavailable,
            Self::Collection => CommandError::ProviderCollectionReviewUnavailable,
        }
    }
}
#[derive(Clone)]
pub(super) struct CachedAssociationReview {
    pub review_id: String,
    pub kind: ReadKind,
    pub approval_id: String,
    pub previous_binding: openusage_storage::ProfileBinding,
    pub previous: ProfileIdentityEvidence,
    pub observed_at_utc: String,
    pub fence: provider::ReadReviewFence,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedProfileActivity {
    #[serde(flatten)]
    source: ProfileActivitySource,
    monitoring: &'static str,
    accepted: bool,
    coverage: &'static str,
    audit: openusage_storage::ReadingAudit,
    freshness: ActivityFreshness,
    summary: SavedActivitySummary,
    daily_state: &'static str,
    daily_usage_buckets: Vec<SavedActivityDay>,
    daily_chart: SavedActivityChart,
    daily_truncated: bool,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ProfileActivitySource {
    profile_id: String,
    binding_id: String,
    collection_run_id: String,
    provider_version: String,
    source_kind: &'static str,
    observed_at_utc: String,
    identity_confidence: &'static str,
    verified_identity_key: Option<String>,
    scope: &'static str,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SavedActivitySummary {
    lifetime_tokens: Option<String>,
    peak_daily_tokens: Option<String>,
    longest_running_turn_sec: Option<String>,
    current_streak_days: Option<String>,
    longest_streak_days: Option<String>,
}
impl From<ActivitySummaryValues> for SavedActivitySummary {
    fn from(value: ActivitySummaryValues) -> Self {
        Self {
            lifetime_tokens: value.lifetime_tokens,
            peak_daily_tokens: value.peak_daily_tokens,
            longest_running_turn_sec: value.longest_running_turn_sec,
            current_streak_days: value.current_streak_days,
            longest_streak_days: value.longest_streak_days,
        }
    }
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SavedActivityDay {
    #[serde(flatten)]
    values: ChartDay,
    binding_id: String,
    collection_run_id: String,
    provider_version: String,
    source_kind: &'static str,
    audit: openusage_storage::ReadingAudit,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ChartDay {
    date: String,
    tokens: String,
    observed_at_utc: String,
    freshness: ActivityFreshness,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SavedActivityChart {
    max_tokens: Option<String>,
    bars: Vec<SavedActivityBar>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SavedActivityBar {
    date: String,
    height_basis_points: u16,
}

fn daily_chart<'a>(
    days: impl IntoIterator<Item = &'a ChartDay>,
) -> Result<SavedActivityChart, CommandError> {
    let counts = days
        .into_iter()
        .map(|day| {
            day.tokens
                .parse::<i64>()
                .ok()
                .filter(|value| *value >= 0 && value.to_string() == day.tokens)
                .map(|value| (&day.date, value as u128))
                .ok_or(CommandError::ProviderActivityLoadFailed)
        })
        .collect::<Result<Vec<_>, _>>()?;
    let maximum = counts.iter().map(|(_, value)| *value).max();
    Ok(SavedActivityChart {
        max_tokens: maximum.map(|value| value.to_string()),
        bars: counts
            .into_iter()
            .map(|(date, value)| SavedActivityBar {
                date: date.clone(),
                height_basis_points: match maximum {
                    Some(maximum) if maximum > 0 => (value * 10_000 / maximum) as u16,
                    _ => 0,
                },
            })
            .collect(),
    })
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(super) enum ActivityFreshness {
    Unknown,
    Fresh,
    Stale,
}

impl Workspace {
    /// Return an already observed mismatch; this command never starts a provider.
    pub fn review_profile_activity_association(
        &mut self,
        id: &str,
        approval_id: &str,
    ) -> Result<ReadAssociationReview, CommandError> {
        self.review_profile_association(id, approval_id, ReadKind::Activity)
    }

    pub(super) fn review_profile_association(
        &mut self,
        id: &str,
        approval_id: &str,
        kind: ReadKind,
    ) -> Result<ReadAssociationReview, CommandError> {
        let review = self.valid_profile_review(id, approval_id, kind)?;
        Ok(ReadAssociationReview {
            review_id: review.review_id,
            profile_id: id.into(),
            approval_id: approval_id.into(),
            observed_at_utc: review.observed_at_utc,
            previous: (&review.previous).into(),
            current: (&review.fence.current).into(),
            home_changed: review.previous_binding.home_reference
                != review.fence.binding.home_reference,
            identity_confidence: "provisional",
        })
    }

    pub(super) fn valid_activity_review(
        &mut self,
        id: &str,
        approval_id: &str,
    ) -> Result<CachedAssociationReview, CommandError> {
        self.valid_profile_review(id, approval_id, ReadKind::Activity)
    }

    pub(super) fn valid_profile_review(
        &mut self,
        id: &str,
        approval_id: &str,
        kind: ReadKind,
    ) -> Result<CachedAssociationReview, CommandError> {
        restore::validate_preview_id(id)?;
        restore::validate_preview_id(approval_id)?;
        self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        let review = self
            .activity_reviews
            .get(id)
            .cloned()
            .ok_or(kind.unavailable())?;
        let (home, _, _) = self
            .selected_provider_home(id)
            .map_err(|_| kind.unavailable())?;
        let storage = self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        if review.kind != kind
            || review.approval_id != approval_id
            || review.fence.created.elapsed() >= provider::ACTIVITY_REVIEW_LIFETIME
            || home != review.fence.binding.home_reference
            || storage
                .profile_binding(id)
                .map_err(|_| kind.unavailable())?
                .as_ref()
                != Some(&review.previous_binding)
            || storage
                .profile_binding_evidence(&review.previous_binding)
                .map_err(|_| kind.unavailable())?
                != review.previous
        {
            return Err(kind.unavailable());
        }
        self.provider
            .validate_activity_review(&review.fence)
            .map_err(|_| kind.unavailable())?;
        Ok(review)
    }

    /// Read saved records after unlock, including archived profiles, without executable approval.
    pub fn load_profile_activity(
        &self,
        id: &str,
    ) -> Result<Option<SavedProfileActivity>, CommandError> {
        validate_profile_id(id)?;
        let storage = self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        let profile = storage
            .list_profiles()
            .map_err(profile_error)?
            .into_iter()
            .find(|p| p.id == id)
            .ok_or(CommandError::ProfileNotFound)?;
        let Some(view) = storage.current_activity_view(id).map_err(load_error)? else {
            return Ok(None);
        };
        let current = view.reading;
        let session = self
            .activity_sessions
            .get(id)
            .filter(|(run, _)| run == &current.commit.collection_run_id);
        let now = self.wall_time();
        let offline = profile.connection_state == ProfileConnectionState::Offline;
        let observed_at_utc = current.commit.observed_at_utc;
        let summary_freshness = if offline {
            freshness_offline(&observed_at_utc, now)
        } else {
            freshness(session, &observed_at_utc, now)
        };
        let daily_usage_buckets: Vec<_> = view
            .days
            .into_iter()
            .map(|day| SavedActivityDay {
                values: ChartDay {
                    date: day.day.provider_date,
                    tokens: day.day.tokens,
                    freshness: if offline {
                        freshness_offline(&day.context.observed_at_utc, now)
                    } else {
                        freshness(session, &day.context.observed_at_utc, now)
                    },
                    observed_at_utc: day.context.observed_at_utc,
                },
                binding_id: day.context.binding_id,
                collection_run_id: day.context.run_id,
                provider_version: day.context.provider_version,
                source_kind: day.context.source_kind.as_str(),
                audit: day.audit,
            })
            .collect();
        let daily_chart = daily_chart(daily_usage_buckets.iter().map(|day| &day.values))?;
        Ok(Some(SavedProfileActivity {
            source: ProfileActivitySource {
                profile_id: id.into(),
                binding_id: current.binding.binding_id,
                collection_run_id: current.commit.collection_run_id,
                provider_version: current.provider_version,
                source_kind: current.source_kind.as_str(),
                observed_at_utc,
                identity_confidence: "provisional",
                verified_identity_key: None,
                scope: openusage_storage::ACTIVITY_SOURCE_SCOPE,
            },
            monitoring: self.monitoring_state().as_str(),
            accepted: true,
            coverage: "unknown",
            audit: view.audit,
            freshness: summary_freshness,
            summary: current.summary.into(),
            daily_state: match current.daily_state {
                ActivityDailyState::Unavailable => "unavailable",
                ActivityDailyState::Empty => "empty",
                ActivityDailyState::Returned => "returned",
            },
            daily_usage_buckets,
            daily_chart,
            daily_truncated: view.truncated,
        }))
    }

    pub fn finish_profile_activity_read(
        &mut self,
        completed: provider::CompletedActivity,
    ) -> Result<provider::ActivityOutcome, CommandError> {
        self.monitoring.collect_starts();
        let id = completed.binding.profile_id.clone();
        let request_id = completed.request_id.clone();
        if self.activity_requests.get(&id) != Some(&request_id) {
            completed.abort();
            return Err(CommandError::ProviderActivityCancelled);
        }
        let binding = &completed.binding;
        if let Err(error) = self.require_provider_binding(
            &binding.profile_id,
            &binding.home_reference,
            &binding.revision,
            CommandError::ProviderActivityCancelled,
        ) {
            completed.abort();
            self.note_activity_failure(&id, &request_id);
            return Err(error);
        }
        let observed_monotonic = completed.observed_monotonic();
        let mut outcome = completed.publish(|binding, probe, request, expected| {
            self.persist_activity(binding, probe, request, expected)
        });
        if let Err(error) = &outcome {
            self.note_monitoring_read_error(&id, &request_id, *error);
        }
        if let Ok(value) = &mut outcome {
            value.monitoring = self.monitoring_state().as_str();
        }
        match &outcome {
            Ok(value) => {
                self.activity_reviews.remove(&id);
                self.activity_sessions.insert(
                    id.clone(),
                    (value.collection_run_id.clone(), Some(observed_monotonic)),
                );
                if self
                    .storage
                    .as_ref()
                    .and_then(|s| s.current_quota(&id).ok())
                    .flatten()
                    .is_none()
                {
                    self.quota_sessions.remove(&id);
                }
                // A preview prepared before this durable write must be prepared again.
                self.restore_preview.clear();
            }
            Err(_) => self.note_activity_failure(&id, &request_id),
        }
        outcome
    }

    /// A failed collection changes status only; the last accepted metrics remain intact.
    pub fn note_activity_failure(&mut self, id: &str, request_id: &str) {
        if self.activity_requests.get(id).map(String::as_str) != Some(request_id) {
            return;
        }
        if let Some(current) = self
            .storage
            .as_ref()
            .and_then(|s| s.current_activity(id).ok())
            .flatten()
        {
            self.activity_sessions
                .insert(id.into(), (current.commit.collection_run_id, None));
        }
    }

    fn persist_activity(
        &mut self,
        binding: &provider::ProfileBinding,
        probe: &ActivityProbe,
        request_id: &str,
        association: &provider::ReadAssociation,
    ) -> Result<openusage_storage::ActivityCommit, CommandError> {
        let source_kind = match binding.source_kind {
            provider::ExecutableSourceKind::OfficialArtifact => {
                ActivitySourceKind::OfficialArtifact
            }
            #[cfg(any(test, feature = "native-test"))]
            provider::ExecutableSourceKind::TestFixture => ActivitySourceKind::TestFixture,
            provider::ExecutableSourceKind::Unverified => {
                return Err(CommandError::ProviderSourceUnverified);
            }
        };
        let evidence = ProfileIdentityEvidence {
            email: probe
                .account_evidence
                .email
                .clone()
                .ok_or(CommandError::ProviderAccountIdentityUnavailable)?,
            plan: probe.account_evidence.plan.clone(),
        };
        let observed_at_utc = restore::timestamp(probe.observed_at)
            .ok_or(CommandError::ProviderActivitySaveFailed)?;
        let storage = self.storage.as_mut().ok_or(CommandError::WorkspaceLocked)?;
        let current = storage
            .profile_binding(&binding.profile_id)
            .map_err(save_error)?;
        if current.as_ref().map(|b| b.binding_id.as_str())
            != association.expected_binding.as_deref()
        {
            return Err(CommandError::ProviderActivityCancelled);
        }
        if let Some(review) = &association.review {
            if review.current != evidence {
                return Err(CommandError::ProviderAccountChanged);
            }
        } else if let Some(existing) = &current {
            let previous = storage
                .profile_binding_evidence(existing)
                .map_err(save_error)?;
            if existing.home_reference != binding.home_reference || previous != evidence {
                self.activity_reviews.insert(
                    binding.profile_id.clone(),
                    CachedAssociationReview {
                        review_id: provider::new_id()?,
                        kind: ReadKind::Activity,
                        approval_id: binding.approval_id.clone(),
                        previous_binding: existing.clone(),
                        previous,
                        observed_at_utc: observed_at_utc.clone(),
                        fence: provider::ReadReviewFence {
                            binding: binding.clone(),
                            current: evidence,
                            created: Instant::now(),
                        },
                    },
                );
                return Err(CommandError::ProviderActivityAssociationChanged);
            }
        }
        // Replacing an existing association requires the separate, explicit native consent command.
        let create_binding = current.is_none() || association.review.is_some();
        let next_binding_id = if create_binding {
            provider::new_id()?
        } else {
            let existing = current
                .as_ref()
                .ok_or(CommandError::ProviderActivityCancelled)?;
            if existing.home_reference != binding.home_reference {
                return Err(CommandError::ProviderActivityAssociationChanged);
            }
            existing.binding_id.clone()
        };
        let new_association = create_binding.then(|| ProfileBindingInput {
            profile_id: binding.profile_id.clone(),
            expected_home_reference: binding.home_reference.clone(),
            expected_previous_binding_id: association.expected_binding.clone(),
            new_binding_id: next_binding_id.clone(),
            evidence: evidence.clone(),
            observed_at_utc: observed_at_utc.clone(),
        });
        let local_binding = openusage_storage::ProfileBinding {
            profile_id: binding.profile_id.clone(),
            home_reference: binding.home_reference.clone(),
            binding_id: next_binding_id,
        };
        let summary = &probe.activity.summary;
        let mut reading = ActivityReading {
            run_id: request_id.into(),
            binding: local_binding,
            identity_evidence: evidence,
            provider_version: probe.version.into(),
            source_kind,
            started_at_utc: restore::timestamp(probe.started_at)
                .ok_or(CommandError::ProviderActivitySaveFailed)?,
            observed_at_utc,
            completed_at_utc: restore::timestamp(probe.completed_at)
                .ok_or(CommandError::ProviderActivitySaveFailed)?,
            summary: ActivitySummaryValues {
                lifetime_tokens: exact(&summary.lifetime_tokens),
                peak_daily_tokens: exact(&summary.peak_daily_tokens),
                longest_running_turn_sec: exact(&summary.longest_running_turn_sec),
                current_streak_days: exact(&summary.current_streak_days),
                longest_streak_days: exact(&summary.longest_streak_days),
            },
            daily_usage: probe.activity.daily_usage_buckets.as_ref().map(|rows| {
                rows.iter()
                    .map(|row| ActivityDayValue {
                        provider_date: row.start_date.clone(),
                        tokens: row.tokens.as_str().into(),
                    })
                    .collect()
            }),
            evidence: None,
        };
        let profile_id = binding.profile_id.clone();
        let email = reading.identity_evidence.email.clone();
        let identity_observed = reading.observed_at_utc.clone();
        let activity_tokens = reading
            .summary
            .lifetime_tokens
            .as_deref()
            .and_then(|text| text.parse::<u128>().ok());
        reading.evidence = Some(super::reading_evidence::activity(&reading, &probe.activity));
        let now = restore::timestamp(SystemTime::now())
            .ok_or(CommandError::ProviderActivitySaveFailed)?;
        let saved = if probe.observed_monotonic.elapsed() < Duration::from_secs(600) {
            storage.accept_live_activity_with_binding(reading, new_association, &now)
        } else {
            storage.accept_activity_with_binding(reading, new_association)
        }
        .map_err(save_error)?;
        self.record_profile_identity(
            openusage_storage::ProfileIdentityInput {
                profile_id,
                provider_group: "openai".into(),
                source_label: "codex-app-server".into(),
                source_level: "provisional".into(),
                returned_email: Some(email),
                verified_account_id: None,
                activity_tokens,
                updated_at: identity_observed,
            },
            false,
        )?;
        Ok(saved)
    }
}

fn exact(value: &Option<DecimalCount>) -> Option<String> {
    value.as_ref().map(|count| count.as_str().into())
}
fn load_error(_: ActivityError) -> CommandError {
    CommandError::ProviderActivityLoadFailed
}
fn save_error(error: ActivityError) -> CommandError {
    match error {
        ActivityError::IdentityChanged => CommandError::ProviderActivityAssociationChanged,
        ActivityError::BindingChanged
        | ActivityError::ProfileUnavailable
        | ActivityError::AlreadyAccepted
        | ActivityError::StaleObservation => CommandError::ProviderActivityCancelled,
        _ => CommandError::ProviderActivitySaveFailed,
    }
}
fn freshness(
    session: Option<&(String, Option<Instant>)>,
    observed: &str,
    now: SystemTime,
) -> ActivityFreshness {
    freshness_for(session, observed, now, FRESH_FOR)
}

fn freshness_offline(observed: &str, now: SystemTime) -> ActivityFreshness {
    let (Ok(obs_ts), Ok(now_ts)) = (
        observed.parse::<jiff::Timestamp>(),
        jiff::Timestamp::try_from(now),
    ) else {
        return ActivityFreshness::Unknown;
    };
    if obs_ts > now_ts {
        ActivityFreshness::Unknown
    } else {
        ActivityFreshness::Stale
    }
}

pub(super) fn freshness_for_connection(
    session: Option<&(String, Option<Instant>)>,
    observed: &str,
    now: SystemTime,
    fresh_for: Duration,
    offline: bool,
) -> ActivityFreshness {
    if offline {
        return freshness_offline(observed, now);
    }
    freshness_for(session, observed, now, fresh_for)
}

pub(super) fn freshness_for(
    session: Option<&(String, Option<Instant>)>,
    observed: &str,
    now: SystemTime,
    fresh_for: Duration,
) -> ActivityFreshness {
    let Some((_, observed_in_session)) = session else {
        return ActivityFreshness::Unknown;
    };
    let Some(observed_in_session) = observed_in_session else {
        return ActivityFreshness::Stale;
    };
    let Some(now_utc) = restore::timestamp(now) else {
        return ActivityFreshness::Unknown;
    };
    if observed > now_utc.as_str() {
        return ActivityFreshness::Unknown;
    }
    let Some(threshold) = now.checked_sub(fresh_for).and_then(restore::timestamp) else {
        return ActivityFreshness::Unknown;
    };
    if observed_in_session.elapsed() >= fresh_for || observed <= threshold.as_str() {
        ActivityFreshness::Stale
    } else {
        ActivityFreshness::Fresh
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn saved_freshness_requires_session_evidence_and_independent_row_time() {
        let now = SystemTime::now();
        let recent = restore::timestamp(now.checked_sub(Duration::from_secs(60)).unwrap()).unwrap();
        let old = restore::timestamp(now.checked_sub(FRESH_FOR + Duration::from_secs(1)).unwrap())
            .unwrap();
        let future = restore::timestamp(now.checked_add(Duration::from_secs(1)).unwrap()).unwrap();
        let session = ("run".into(), Some(Instant::now()));
        assert_eq!(freshness(None, &recent, now), ActivityFreshness::Unknown);
        assert_eq!(
            freshness(Some(&("run".into(), None)), &recent, now),
            ActivityFreshness::Stale
        );
        assert_eq!(
            freshness(Some(&session), &recent, now),
            ActivityFreshness::Fresh
        );
        assert_eq!(
            freshness(Some(&session), &old, now),
            ActivityFreshness::Stale
        );
        assert_eq!(
            freshness(Some(&session), &future, now),
            ActivityFreshness::Unknown
        );
        let expired = (
            "run".into(),
            Some(Instant::now().checked_sub(FRESH_FOR).unwrap()),
        );
        assert_eq!(
            freshness(Some(&expired), &recent, now),
            ActivityFreshness::Stale
        );
        let observed_now = restore::timestamp(now).unwrap();
        for fresh_for in [Duration::from_secs(600), FRESH_FOR] {
            let expired = (
                "run".into(),
                Some(Instant::now().checked_sub(fresh_for).unwrap()),
            );
            assert_eq!(
                freshness_for(Some(&expired), &observed_now, now, fresh_for),
                ActivityFreshness::Stale
            );
        }
    }
}
