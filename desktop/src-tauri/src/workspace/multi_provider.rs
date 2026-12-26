//! Thin Workspace bridge for non-Codex CLI providers (Claude Code, Antigravity, Gemini CLI).
//!
//! Keeps locks short: subprocesses execute strictly outside the Workspace lock.

use super::*;
use crate::provider::multi::{self, ParsedQuota};
use openusage_storage::{
    ActivitySourceKind, EvidenceMethod, ProfileBinding, ProfileBindingInput,
    ProfileConnectionState, ProfileIdentityEvidence, ProfileProvider, QuotaLimit, QuotaReading,
    ReadingEvidenceAvailability, ReadingEvidenceContext, ReadingEvidenceInput,
    ReadingEvidenceTarget, ResponseEvidenceInput,
};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderRefreshResult {
    pub profile_id: String,
    pub provider: &'static str,
    pub status: &'static str,
    pub message: String,
    pub quota: Option<SavedProfileQuota>,
}

pub(super) fn resolve_cli_profile(
    workspace: &mut Workspace,
    profile_id: &str,
) -> Result<(ProfileProvider, PathBuf, PathBuf, String), CommandError> {
    validate_profile_id(profile_id)?;
    let storage = workspace
        .storage
        .as_mut()
        .ok_or(CommandError::WorkspaceLocked)?;
    let profile = storage
        .list_profiles()
        .map_err(profile_error)?
        .into_iter()
        .find(|p| p.id == profile_id)
        .ok_or(CommandError::ProfileNotFound)?;
    if profile.archived {
        return Err(CommandError::ProviderProfileArchived);
    }
    let revision = storage
        .restore_state()
        .map_err(|_| CommandError::ProfileUnavailable)?
        .revision;
    let mapping = storage
        .restore_home_mappings(&revision)
        .map_err(|_| CommandError::ProfileUnavailable)?
        .into_iter()
        .find(|m| m.profile_id == profile_id)
        .ok_or(CommandError::ProfileUnavailable)?;
    validate_profile_id(&mapping.managed_home_reference)?;
    let home = workspace
        .directory
        .join("profiles")
        .join(&mapping.managed_home_reference);
    prepare_directory(&home).map_err(|_| CommandError::ProviderHomeUnavailable)?;
    Ok((
        profile.provider,
        home,
        workspace.directory.clone(),
        mapping.managed_home_reference,
    ))
}

fn sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    let mut out = String::with_capacity(64);
    for byte in digest {
        out.push_str(&format!("{byte:02x}"));
    }
    out
}

fn random_uuid() -> Result<String, CommandError> {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).map_err(|_| CommandError::ProviderUnavailable)?;
    Ok(uuid::Builder::from_random_bytes(bytes)
        .into_uuid()
        .to_string())
}

fn same_limits(stored: &[QuotaLimit], incoming: &[QuotaLimit]) -> bool {
    if stored.len() != incoming.len() {
        return false;
    }
    let stored_by_id: BTreeMap<&str, &QuotaLimit> = stored
        .iter()
        .map(|limit| (limit.limit_id.as_str(), limit))
        .collect();
    let incoming_by_id: BTreeMap<&str, &QuotaLimit> = incoming
        .iter()
        .map(|limit| (limit.limit_id.as_str(), limit))
        .collect();
    stored_by_id.len() == stored.len()
        && incoming_by_id.len() == incoming.len()
        && stored_by_id == incoming_by_id
}

fn existing_capture_is_duplicate(
    storage: &Storage,
    profile_id: &str,
    binding: &ProfileBinding,
    parsed: &ParsedQuota,
    redacted_response_hash: &str,
    format_fingerprint: &str,
) -> Result<bool, CommandError> {
    let Some(current) = storage
        .current_quota(profile_id)
        .map_err(|_| CommandError::ProviderQuotaLoadFailed)?
    else {
        return Ok(false);
    };
    if current.binding != *binding {
        return Err(CommandError::ProviderQuotaAssociationChanged);
    }
    let incoming_ts = parsed
        .observed_at_utc
        .parse::<jiff::Timestamp>()
        .map_err(|_| CommandError::ProviderQuotaSaveFailed)?;
    let current_ts = current
        .commit
        .observed_at_utc
        .parse::<jiff::Timestamp>()
        .map_err(|_| CommandError::ProviderQuotaLoadFailed)?;
    if incoming_ts < current_ts {
        return Err(CommandError::ProviderQuotaCancelled);
    }
    if incoming_ts > current_ts
        || current.commit.observed_at_utc != parsed.observed_at_utc
        || current.provider_version != parsed.provider_version
        || current.source_kind != ActivitySourceKind::OfficialArtifact
        || current.available_reset_credits.is_some()
        || current.reset_credit_details.is_some()
        || !same_limits(&current.limits, &parsed.limits)
    {
        return Ok(false);
    }
    let evidence = storage
        .reading_evidence(ReadingEvidenceTarget {
            profile_id,
            method: EvidenceMethod::Quota,
            run_id: &current.commit.collection_run_id,
        })
        .map_err(|_| CommandError::ProviderQuotaLoadFailed)?;
    Ok(matches!(
        evidence,
        Some(ReadingEvidenceAvailability::Complete(record))
            if record.adapter_revision == 1
                && record.projection_version == 1
                && record.observed_at_utc == parsed.observed_at_utc
                && record.provider_version == parsed.provider_version
                && record.source_kind == ActivitySourceKind::OfficialArtifact
                && record.redacted_response_hash == redacted_response_hash
                && record.format_fingerprint == format_fingerprint
                && record.unused_fields.is_empty()
    ))
}

impl Workspace {
    /// Consume only the hook's sanitized, per-profile file. No provider process
    /// runs on this path and a duplicate capture cannot refresh its timestamp.
    pub(crate) fn consume_captures(&mut self) {
        self.ingest_agent_activity();
        if !self.directory.join("captured").is_dir() {
            return;
        }
        let Ok(view) = self.list_profiles() else {
            return;
        };
        for p in view
            .profiles
            .into_iter()
            .filter(|p| !p.archived && p.provider == "claude" && p.connection_state == "connected")
        {
            let Ok(Some(parsed)) = multi::read_claude_capture(&self.directory, &p.id) else {
                continue;
            };
            if self
                .storage
                .as_ref()
                .and_then(|s| s.current_quota(&p.id).ok().flatten())
                .is_some_and(|q| q.commit.observed_at_utc >= parsed.observed_at_utc)
            {
                continue;
            }
            let Ok((provider, _, _, home)) = self.cli_profile_context(&p.id) else {
                continue;
            };
            if self
                .commit_cli_quota(&p.id, provider, &home, parsed, None)
                .is_ok()
            {
                self.monitoring.readings_changed();
            }
        }
    }

    pub fn cli_profile_context(
        &mut self,
        profile_id: &str,
    ) -> Result<(ProfileProvider, PathBuf, PathBuf, String), CommandError> {
        resolve_cli_profile(self, profile_id)
    }

    pub fn commit_cli_connection_state(
        &mut self,
        profile_id: &str,
        home_ref: &str,
        state: ProfileConnectionState,
    ) -> Result<(), CommandError> {
        let storage = self.storage.as_mut().ok_or(CommandError::WorkspaceLocked)?;
        storage
            .record_profile_connection(profile_id, home_ref, state)
            .map_err(profile_error)?;
        Ok(())
    }

    pub fn commit_cli_quota(
        &mut self,
        profile_id: &str,
        provider: ProfileProvider,
        home_ref: &str,
        parsed: ParsedQuota,
        plan: Option<String>,
    ) -> Result<Option<SavedProfileQuota>, CommandError> {
        if let Some(prepared) =
            self.prepare_cli_quota(profile_id, provider, home_ref, parsed, plan)?
        {
            let storage = self.storage.as_mut().ok_or(CommandError::WorkspaceLocked)?;
            let run_id =
                storage.with_reading_transaction(CommandError::StorageUnavailable, |tx| {
                    let run_id = prepared.accept(tx)?;
                    tx.record_profile_connection(
                        profile_id,
                        home_ref,
                        ProfileConnectionState::Connected,
                    )
                    .map_err(profile_error)?;
                    Ok(run_id)
                })?;
            self.note_cli_quota(profile_id, run_id);
        }
        self.load_profile_quota(profile_id)
    }

    pub(super) fn prepare_cli_quota(
        &self,
        profile_id: &str,
        provider: ProfileProvider,
        home_ref: &str,
        parsed: ParsedQuota,
        plan: Option<String>,
    ) -> Result<Option<PreparedCliQuota>, CommandError> {
        let now =
            restore::timestamp(self.wall_time()).ok_or(CommandError::ProviderQuotaSaveFailed)?;
        let source = if self.driven_by_clock()
            && !matches!(provider, ProfileProvider::Claude | ProfileProvider::Gemini)
        {
            ActivitySourceKind::TestFixture
        } else {
            ActivitySourceKind::OfficialArtifact
        };
        let storage = self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        // Storage requires a non-empty descriptive field, so retain the existing sentinel
        // format for provisional CLI bindings without promoting identity.
        let sentinel_email = format!("{}-{profile_id}@local.invalid", provider.as_str());
        let mut identity_evidence = ProfileIdentityEvidence {
            email: sentinel_email,
            plan,
        };
        let existing_binding = storage
            .profile_binding(profile_id)
            .map_err(quota_storage::save_error)?;
        let redacted_response_hash = sha256_hex(&parsed.redacted_payload);
        let format_fingerprint = sha256_hex(parsed.format_tag.as_bytes());
        let mut create_binding = existing_binding.is_none();
        if let Some(existing) = &existing_binding {
            let previous = storage
                .profile_binding_evidence(existing)
                .map_err(quota_storage::save_error)?;
            if existing.home_reference != home_ref || previous.email != identity_evidence.email {
                return Err(CommandError::ProviderQuotaAssociationChanged);
            }
            // Missing plan metadata does not revoke the last reported plan.
            if identity_evidence.plan.is_none() {
                identity_evidence.plan = previous.plan;
            } else {
                create_binding = previous.plan != identity_evidence.plan;
            }
            // Check chronology before replacing the current binding and its quota cache.
            if existing_capture_is_duplicate(
                storage,
                profile_id,
                existing,
                &parsed,
                &redacted_response_hash,
                &format_fingerprint,
            )? && !create_binding
            {
                return Ok(None);
            }
        }
        let (binding, association) = match existing_binding {
            Some(existing) if !create_binding => (existing, None),
            previous => {
                let new_binding_id = random_uuid()?;
                let binding = ProfileBinding {
                    profile_id: profile_id.into(),
                    home_reference: home_ref.into(),
                    binding_id: new_binding_id.clone(),
                };
                let assoc = ProfileBindingInput {
                    profile_id: profile_id.into(),
                    expected_home_reference: home_ref.into(),
                    expected_previous_binding_id: previous.map(|b| b.binding_id),
                    new_binding_id,
                    evidence: identity_evidence.clone(),
                    observed_at_utc: parsed.observed_at_utc.clone(),
                };
                (binding, Some(assoc))
            }
        };
        let run_id = random_uuid()?;
        let evidence = ReadingEvidenceInput {
            context: ReadingEvidenceContext {
                method: EvidenceMethod::Quota,
                run_id: run_id.clone(),
                profile_id: profile_id.into(),
                binding_id: binding.binding_id.clone(),
                provider_version: parsed.provider_version.clone(),
                source_kind: source,
                observed_at_utc: parsed.observed_at_utc.clone(),
            },
            adapter_revision: 1,
            response: ResponseEvidenceInput {
                projection_version: 1,
                redacted_response_hash,
                format_fingerprint,
                unused_fields: Vec::new(),
            },
        };
        let reading = QuotaReading {
            run_id,
            binding,
            identity_evidence,
            provider_version: parsed.provider_version,
            source_kind: source,
            started_at_utc: parsed.observed_at_utc.clone(),
            observed_at_utc: parsed.observed_at_utc.clone(),
            completed_at_utc: now.clone(),
            limits: parsed.limits,
            available_reset_credits: None,
            reset_credit_details: None,
            evidence: Some(evidence),
        };
        Ok(Some(PreparedCliQuota {
            reading,
            association,
            now,
        }))
    }

    pub(super) fn note_cli_quota(&mut self, profile_id: &str, run_id: String) {
        let state = self.profile_monitoring_state(profile_id);
        self.monitoring
            .observations
            .insert(profile_id.into(), (run_id.clone(), state));
        self.quota_sessions
            .insert(profile_id.into(), (run_id, Some(std::time::Instant::now())));
        self.monitoring.note_accepted_quota();
    }

    pub fn load_cli_provider_status(
        &mut self,
        profile_id: &str,
    ) -> Result<multi::ProviderCliStatus, CommandError> {
        let (provider, home, ws_dir, _) = self.cli_profile_context(profile_id)?;
        Ok(multi::load_status(profile_id, provider, &home, &ws_dir))
    }
}

pub(super) struct PreparedCliQuota {
    reading: QuotaReading,
    association: Option<ProfileBindingInput>,
    now: String,
}

impl PreparedCliQuota {
    pub(super) fn accept(
        self,
        tx: &openusage_storage::ReadingTransaction<'_>,
    ) -> Result<String, CommandError> {
        tx.accept_quota_at(self.reading, self.association, Some(&self.now))
            .map(|commit| commit.collection_run_id)
            .map_err(quota_storage::save_error)
    }
}
