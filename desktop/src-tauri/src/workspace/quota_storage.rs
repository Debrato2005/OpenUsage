//! Saved quota readings and their provisional profile association remain Rust-controlled.
use super::activity_storage::{
    ActivityFreshness, CachedAssociationReview, ReadKind, freshness_for_connection,
};
use super::*;
use openusage_codex::session::QuotaProbe;
use openusage_storage::{
    ActivityError, ActivitySourceKind, ProfileBindingInput, ProfileIdentityEvidence,
    QuotaResetAssessment, QuotaResetState, QuotaWindowRole, ReadingAudit,
};
use std::time::{Duration, Instant, SystemTime};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedProfileQuota {
    profile_id: String,
    binding_id: String,
    collection_run_id: String,
    provider_version: String,
    source_kind: &'static str,
    observed_at_utc: String,
    identity_confidence: &'static str,
    verified_identity_key: Option<String>,
    monitoring: &'static str,
    accepted: bool,
    coverage: &'static str,
    scope: &'static str,
    audit: ReadingAudit,
    freshness: ActivityFreshness,
    limits: Vec<provider::QuotaLimitView>,
    available_reset_credits: Option<String>,
    reset_credit_details: Option<Vec<SavedCreditDetail>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SavedCreditDetail {
    title: Option<String>,
    status: &'static str,
    granted_at_unix: i64,
    expires_at_unix: Option<i64>,
}

/// For each profile, a run and the limits that past windows warn about.
pub(super) type PastWarnings = std::cell::RefCell<
    std::collections::BTreeMap<
        String,
        (
            String,
            std::collections::BTreeSet<openusage_storage::workbench::Window>,
        ),
    >,
>;

impl Workspace {
    /// Compare gives the same warning as Left (SC-058). Every account loads again after each new
    /// reading, so the history is read once for a run.
    fn past_windows_warn(
        &self,
        storage: &openusage_storage::Storage,
        saved: &openusage_storage::StoredQuota,
        window: openusage_storage::workbench::Window,
    ) -> Result<bool, CommandError> {
        let id = &saved.binding.profile_id;
        let run = &saved.commit.collection_run_id;
        if let Some((known, warnings)) = self.past_warnings.borrow().get(id)
            && known == run
        {
            return Ok(warnings.contains(&window));
        }
        let Some(warnings) = storage
            .past_window_warnings(saved)
            .map_err(|_| CommandError::ProviderQuotaLoadFailed)?
        else {
            return Ok(false);
        };
        let warn = warnings.contains(&window);
        self.past_warnings
            .borrow_mut()
            .insert(id.clone(), (run.clone(), warnings));
        Ok(warn)
    }

    pub fn load_profile_quota(&self, id: &str) -> Result<Option<SavedProfileQuota>, CommandError> {
        validate_profile_id(id)?;
        let storage = self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        let profile = storage
            .list_profiles()
            .map_err(profile_error)?
            .into_iter()
            .find(|p| p.id == id)
            .ok_or(CommandError::ProfileNotFound)?;
        let Some(view) = storage
            .current_quota_view(id)
            .map_err(|_| CommandError::ProviderQuotaLoadFailed)?
        else {
            return Ok(None);
        };
        let saved = view.reading;
        // A pause or authentication failure must not rewrite a prior observation. A reading taken
        // during a pause follows the account's current state, so it does not stay paused.
        let monitoring = self
            .monitoring
            .observations
            .get(id)
            .filter(|(run, state)| {
                run == &saved.commit.collection_run_id
                    && *state != monitoring::MonitoringState::Paused
            })
            .map_or_else(|| self.profile_monitoring_state(id), |(_, state)| *state);
        let session = self
            .quota_sessions
            .get(id)
            .filter(|(run, _)| run == &saved.commit.collection_run_id);
        let now = self.wall_time();
        let freshness = freshness_for_connection(
            session,
            &saved.commit.observed_at_utc,
            now,
            Duration::from_secs(600),
            profile.connection_state == ProfileConnectionState::Offline,
        );
        let fresh = freshness == ActivityFreshness::Fresh;
        let complete = view.audit.reading_status().is_some();
        // Left has no prediction for an account that is not live, so Compare adds no warning there.
        let live = self.live_quota_for_profile(&profile);
        let limits = saved
            .limits
            .iter()
            .map(|limit| {
                let window = |value: &Option<openusage_storage::QuotaWindow>, role, fallback| {
                    value
                        .as_ref()
                        .map(|w| {
                            let assessment = saved
                                .reset_assessments
                                .iter()
                                .find(|a| a.limit_id == limit.limit_id && a.window_role == role)
                                .ok_or(CommandError::ProviderQuotaLoadFailed)?;
                            let bounds = match (w.resets_at_unix, w.window_duration_mins) {
                                (Some(reset_sec), Some(mins)) if mins > 0 => {
                                    let end_ms = reset_sec.checked_mul(1_000);
                                    let span_ms = i64::try_from(mins)
                                        .ok()
                                        .and_then(|m| m.checked_mul(60_000));
                                    match (end_ms, span_ms.and_then(|s| end_ms?.checked_sub(s))) {
                                        (Some(end_ms), Some(start_ms)) if end_ms > start_ms => {
                                            openusage_storage::pace::Bounds::Fixed {
                                                start_ms,
                                                end_ms,
                                            }
                                        }
                                        _ => openusage_storage::pace::Bounds::Unknown,
                                    }
                                }
                                _ => openusage_storage::pace::Bounds::Unknown,
                            };
                            let points = storage
                                .window_pace_points(
                                    &saved,
                                    &limit.limit_id,
                                    role,
                                    w.window_duration_mins,
                                    w.resets_at_unix,
                                )
                                .map_err(|_| CommandError::ProviderQuotaLoadFailed)?;
                            let mut pace = openusage_storage::pace::window_pace(
                                &openusage_storage::pace::PaceInput {
                                    bounds,
                                    points,
                                    fresh: fresh && !reset_due(w.resets_at_unix, now),
                                    complete,
                                },
                            );
                            if live
                                && pace.state == openusage_storage::pace::PaceState::OnPace
                                && let Some(minutes) =
                                    w.window_duration_mins.and_then(|m| i64::try_from(m).ok())
                                && self.past_windows_warn(
                                    storage,
                                    &saved,
                                    openusage_storage::workbench::Window {
                                        limit_id: limit.limit_id.clone(),
                                        role: role.as_str().into(),
                                        minutes,
                                    },
                                )?
                            {
                                pace = pace.warned_by_history();
                            }
                            Ok::<_, CommandError>(window_view(
                                w.clone(),
                                fallback,
                                assessment,
                                now,
                                pace,
                            ))
                        })
                        .transpose()
                };
                let fallback = if limit
                    .limit_name
                    .as_deref()
                    .is_some_and(|name| name.to_ascii_lowercase().contains("month"))
                {
                    "Monthly"
                } else {
                    "Primary window"
                };
                Ok(provider::QuotaLimitView {
                    primary: window(&limit.primary, QuotaWindowRole::Primary, fallback)?,
                    secondary: window(
                        &limit.secondary,
                        QuotaWindowRole::Secondary,
                        "Secondary window",
                    )?,
                    limit_id: limit.limit_id.clone(),
                    limit_name: limit.limit_name.clone(),
                    reached_type: limit.reached_type.clone(),
                    monthly_credit_limit: limit.monthly_credit_limit.clone(),
                    spend_control_reached: limit.spend_control_reached,
                })
            })
            .collect::<Result<Vec<_>, CommandError>>()?;
        Ok(Some(SavedProfileQuota {
            profile_id: id.into(),
            binding_id: saved.binding.binding_id,
            collection_run_id: saved.commit.collection_run_id,
            provider_version: saved.provider_version,
            source_kind: saved.source_kind.as_str(),
            observed_at_utc: saved.commit.observed_at_utc,
            identity_confidence: "provisional",
            verified_identity_key: None,
            monitoring: monitoring.as_str(),
            accepted: true,
            coverage: "unknown",
            scope: openusage_storage::QUOTA_SOURCE_SCOPE,
            audit: view.audit,
            freshness,
            limits,
            available_reset_credits: saved.available_reset_credits,
            reset_credit_details: saved.reset_credit_details.map(|rows| {
                rows.into_iter()
                    .map(|d| SavedCreditDetail {
                        title: d.title,
                        status: d.status.as_str(),
                        granted_at_unix: d.granted_at_unix,
                        expires_at_unix: d.expires_at_unix,
                    })
                    .collect()
            }),
        }))
    }

    pub fn finish_profile_quota_read(
        &mut self,
        completed: provider::CompletedQuota,
    ) -> Result<provider::QuotaOutcome, CommandError> {
        self.monitoring.collect_starts();
        let id = completed.binding.profile_id.clone();
        let request = completed.request_id.clone();
        if self.quota_requests.get(&id) != Some(&request) {
            completed.abort();
            return Err(CommandError::ProviderQuotaCancelled);
        }
        let binding = &completed.binding;
        if let Err(error) = self.require_provider_binding(
            &id,
            &binding.home_reference,
            &binding.revision,
            CommandError::ProviderQuotaCancelled,
        ) {
            completed.abort();
            self.note_quota_failure(&id, &request);
            return Err(error);
        }
        let observed_monotonic = completed.observed_monotonic();
        let mut result = completed.publish(|binding, probe, request, association| {
            self.persist_quota(binding, probe, request, association)
        });
        if let Err(error) = &result {
            self.note_monitoring_read_error(&id, &request, *error);
        }
        if let Ok(value) = &mut result {
            value.monitoring = self.monitoring_state().as_str();
        }
        match &result {
            Ok(value) => {
                self.quota_sessions.insert(
                    id.clone(),
                    (value.collection_run_id.clone(), Some(observed_monotonic)),
                );
                if self
                    .storage
                    .as_ref()
                    .and_then(|s| s.current_activity(&id).ok())
                    .flatten()
                    .is_none()
                {
                    self.activity_sessions.remove(&id);
                }
                self.activity_reviews.remove(&id);
                self.restore_preview.clear();
                if value.accepted {
                    self.monitoring.note_accepted_quota();
                }
            }
            Err(_) => self.note_quota_failure(&id, &request),
        }
        result
    }

    pub fn note_quota_failure(&mut self, id: &str, request: &str) {
        if self.quota_requests.get(id).map(String::as_str) != Some(request) {
            return;
        }
        if let Some(saved) = self
            .storage
            .as_ref()
            .and_then(|s| s.current_quota(id).ok())
            .flatten()
        {
            self.quota_sessions
                .insert(id.into(), (saved.commit.collection_run_id, None));
        }
    }

    fn persist_quota(
        &mut self,
        binding: &provider::ProfileBinding,
        probe: &QuotaProbe,
        request: &str,
        association: &provider::ReadAssociation,
    ) -> Result<openusage_storage::QuotaCommit, CommandError> {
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
        let observed =
            restore::timestamp(probe.observed_at).ok_or(CommandError::ProviderQuotaSaveFailed)?;
        let storage = self.storage.as_mut().ok_or(CommandError::WorkspaceLocked)?;
        let provider = storage
            .list_profiles()
            .map_err(profile_error)?
            .into_iter()
            .find(|p| p.id == binding.profile_id)
            .ok_or(CommandError::ProfileNotFound)?
            .provider;
        if provider != openusage_storage::ProfileProvider::Codex {
            return Err(CommandError::ProviderUnsupported);
        }
        let current = storage
            .profile_binding(&binding.profile_id)
            .map_err(save_error)?;
        if current.as_ref().map(|b| b.binding_id.as_str())
            != association.expected_binding.as_deref()
        {
            return Err(CommandError::ProviderQuotaCancelled);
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
                        kind: ReadKind::Quota,
                        review_id: provider::new_id()?,
                        approval_id: binding.approval_id.clone(),
                        previous_binding: existing.clone(),
                        previous,
                        observed_at_utc: observed,
                        fence: provider::ReadReviewFence {
                            binding: binding.clone(),
                            current: evidence,
                            created: Instant::now(),
                        },
                    },
                );
                return Err(CommandError::ProviderQuotaAssociationChanged);
            }
        }
        let create_binding = current.is_none() || association.review.is_some();
        let id = if create_binding {
            provider::new_id()?
        } else {
            current
                .as_ref()
                .ok_or(CommandError::ProviderQuotaCancelled)?
                .binding_id
                .clone()
        };
        let input = create_binding.then(|| ProfileBindingInput {
            profile_id: binding.profile_id.clone(),
            expected_home_reference: binding.home_reference.clone(),
            expected_previous_binding_id: association.expected_binding.clone(),
            new_binding_id: id.clone(),
            evidence: evidence.clone(),
            observed_at_utc: observed.clone(),
        });
        let mut reading = openusage_storage::QuotaReading {
            run_id: request.into(),
            binding: openusage_storage::ProfileBinding {
                profile_id: binding.profile_id.clone(),
                home_reference: binding.home_reference.clone(),
                binding_id: id,
            },
            identity_evidence: evidence,
            provider_version: probe.version.into(),
            source_kind,
            started_at_utc: restore::timestamp(probe.started_at)
                .ok_or(CommandError::ProviderQuotaSaveFailed)?,
            completed_at_utc: restore::timestamp(probe.completed_at)
                .ok_or(CommandError::ProviderQuotaSaveFailed)?,
            observed_at_utc: observed,
            limits: probe
                .quota
                .limits
                .iter()
                .map(|l| openusage_storage::QuotaLimit {
                    limit_id: l.limit_id.clone(),
                    limit_name: l.limit_name.clone(),
                    primary: l.primary.as_ref().map(stored_window),
                    secondary: l.secondary.as_ref().map(stored_window),
                    reached_type: l.reached_type.clone(),
                    monthly_credit_limit: l.monthly_credit_limit.clone(),
                    spend_control_reached: l.spend_control_reached,
                })
                .collect(),
            available_reset_credits: probe
                .quota
                .available_reset_credits
                .as_ref()
                .map(|v| v.as_str().into()),
            reset_credit_details: probe.quota.reset_credit_details.as_ref().map(|rows| {
                rows.iter()
                    .map(|d| openusage_storage::QuotaCreditDetail {
                        title: d.title.clone(),
                        status: match d.status {
                            openusage_codex::ResetCreditStatus::Available => {
                                openusage_storage::QuotaCreditStatus::Available
                            }
                            openusage_codex::ResetCreditStatus::Redeeming => {
                                openusage_storage::QuotaCreditStatus::Redeeming
                            }
                            openusage_codex::ResetCreditStatus::Redeemed => {
                                openusage_storage::QuotaCreditStatus::Redeemed
                            }
                            openusage_codex::ResetCreditStatus::Unknown => {
                                openusage_storage::QuotaCreditStatus::Unknown
                            }
                        },
                        granted_at_unix: d.granted_at_unix,
                        expires_at_unix: d.expires_at_unix,
                    })
                    .collect()
            }),
            evidence: None,
        };
        let profile_id = binding.profile_id.clone();
        let email = reading.identity_evidence.email.clone();
        let identity_observed = reading.observed_at_utc.clone();
        reading.evidence = Some(super::reading_evidence::quota(&reading, &probe.quota));
        let now =
            restore::timestamp(SystemTime::now()).ok_or(CommandError::ProviderQuotaSaveFailed)?;
        let saved = if probe.observed_monotonic.elapsed() < Duration::from_secs(600) {
            storage.accept_live_quota(reading, input, &now)
        } else {
            storage.accept_quota(reading, input)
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
                activity_tokens: None,
                updated_at: identity_observed,
            },
            true,
        )?;
        Ok(saved)
    }
}

pub(super) fn stored_window(w: &openusage_codex::QuotaWindow) -> openusage_storage::QuotaWindow {
    openusage_storage::QuotaWindow {
        used_percent: w.used_percent,
        window_duration_mins: w.window_duration_mins,
        resets_at_unix: w.resets_at_unix,
    }
}
pub(super) fn reset_due(reset: Option<i64>, now: SystemTime) -> bool {
    let Some(reset @ -62_135_596_800..=253_402_300_799) = reset else {
        return false;
    };
    let time = |seconds: i64| {
        let duration = Duration::from_secs(seconds.unsigned_abs());
        if seconds >= 0 {
            std::time::UNIX_EPOCH.checked_add(duration)
        } else {
            std::time::UNIX_EPOCH.checked_sub(duration)
        }
    };
    match (time(-62_135_596_800), time(253_402_300_800), time(reset)) {
        (Some(first), Some(end), Some(deadline)) => now >= first && now < end && now >= deadline,
        _ => false,
    }
}

fn window_view(
    w: openusage_storage::QuotaWindow,
    fallback: &str,
    assessment: &QuotaResetAssessment,
    now: SystemTime,
    pace: openusage_storage::pace::WindowPace,
) -> provider::QuotaWindowView {
    // Keep a prior unresolved deadline visible even if the provider moves or omits it.
    let state = if reset_due(assessment.pending_reset_at_unix, now) {
        "due"
    } else if assessment.state == QuotaResetState::Confirmed {
        "confirmed"
    } else if assessment.pending_reset_at_unix == w.resets_at_unix {
        "expected"
    } else {
        "unconfirmed"
    };
    let mut view = provider::QuotaWindowView::from_window(
        openusage_codex::QuotaWindow {
            used_percent: w.used_percent,
            derived_remaining_percent: 100 - w.used_percent,
            window_duration_mins: w.window_duration_mins,
            resets_at_unix: w.resets_at_unix,
        },
        fallback,
    );
    view.reset_state = Some(state);
    view.pace = jiff::Timestamp::try_from(now)
        .ok()
        .map(|at| provider::QuotaWindowPaceView::new(pace, at.as_millisecond()));
    view
}
pub(super) fn save_error(e: ActivityError) -> CommandError {
    match e {
        ActivityError::IdentityChanged => CommandError::ProviderQuotaAssociationChanged,
        ActivityError::BindingChanged
        | ActivityError::AlreadyAccepted
        | ActivityError::ProfileUnavailable
        | ActivityError::StaleObservation => CommandError::ProviderQuotaCancelled,
        _ => CommandError::ProviderQuotaSaveFailed,
    }
}
