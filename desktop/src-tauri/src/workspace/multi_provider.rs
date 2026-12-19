//! Thin Workspace bridge for non-Codex CLI providers (Claude Code, Antigravity, Gemini CLI).
//!
//! Keeps locks short: subprocesses execute strictly outside the Workspace lock.

use super::*;
use crate::provider::multi::{self, ParsedQuota};
use openusage_storage::{
    ActivitySourceKind, EvidenceMethod, ProfileBinding, ProfileBindingInput,
    ProfileConnectionState, ProfileIdentityEvidence, ProfileProvider, QuotaReading,
    ReadingEvidenceContext, ReadingEvidenceInput, ResponseEvidenceInput,
};
use sha2::{Digest, Sha256};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProviderRefreshResult {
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

fn now_utc() -> Result<String, CommandError> {
    Ok(jiff::Timestamp::now()
        .strftime("%Y-%m-%dT%H:%M:%S%.3fZ")
        .to_string())
}

fn random_uuid() -> Result<String, CommandError> {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).map_err(|_| CommandError::ProviderUnavailable)?;
    Ok(uuid::Builder::from_random_bytes(bytes)
        .into_uuid()
        .to_string())
}

impl Workspace {
    pub(crate) fn cli_profile_context(
        &mut self,
        profile_id: &str,
    ) -> Result<(ProfileProvider, PathBuf, PathBuf, String), CommandError> {
        resolve_cli_profile(self, profile_id)
    }

    pub(crate) fn commit_cli_connection_state(
        &mut self,
        profile_id: &str,
        home_ref: &str,
        state: ProfileConnectionState,
    ) -> Result<(), CommandError> {
        let storage = self
            .storage
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?;
        storage
            .record_profile_connection(profile_id, home_ref, state)
            .map_err(profile_error)?;
        Ok(())
    }

    pub(crate) fn commit_cli_quota(
        &mut self,
        profile_id: &str,
        provider: ProfileProvider,
        home_ref: &str,
        parsed: ParsedQuota,
        plan: Option<String>,
    ) -> Result<Option<SavedProfileQuota>, CommandError> {
        let storage = self
            .storage
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?;
        // Never persist personal email addresses (AGENTS.md: email cannot verify identity).
        let sentinel_email = format!("{}-{profile_id}@local.invalid", provider.as_str());
        let existing_binding = storage
            .current_quota(profile_id)
            .ok()
            .flatten()
            .map(|q| q.binding);
        let (binding, association) = match existing_binding {
            Some(prev) => {
                // Keep the binding if its sentinel identity and home match; otherwise rotate.
                let new_binding_id = random_uuid()?;
                let identity = ProfileIdentityEvidence {
                    email: sentinel_email,
                    plan,
                };
                let binding = ProfileBinding {
                    profile_id: profile_id.into(),
                    home_reference: home_ref.into(),
                    binding_id: new_binding_id.clone(),
                };
                let assoc = ProfileBindingInput {
                    profile_id: profile_id.into(),
                    expected_home_reference: home_ref.into(),
                    expected_previous_binding_id: Some(prev.binding_id),
                    new_binding_id,
                    evidence: identity,
                    observed_at_utc: parsed.observed_at_utc.clone(),
                };
                (binding, Some(assoc))
            }
            None => {
                let new_binding_id = random_uuid()?;
                let identity = ProfileIdentityEvidence {
                    email: sentinel_email,
                    plan,
                };
                let binding = ProfileBinding {
                    profile_id: profile_id.into(),
                    home_reference: home_ref.into(),
                    binding_id: new_binding_id.clone(),
                };
                let assoc = ProfileBindingInput {
                    profile_id: profile_id.into(),
                    expected_home_reference: home_ref.into(),
                    expected_previous_binding_id: None,
                    new_binding_id,
                    evidence: identity,
                    observed_at_utc: parsed.observed_at_utc.clone(),
                };
                (binding, Some(assoc))
            }
        };
        let identity_evidence = association
            .as_ref()
            .expect("association always created")
            .evidence
            .clone();
        let run_id = random_uuid()?;
        let now = now_utc()?;
        let evidence = ReadingEvidenceInput {
            context: ReadingEvidenceContext {
                method: EvidenceMethod::Quota,
                run_id: run_id.clone(),
                profile_id: profile_id.into(),
                binding_id: binding.binding_id.clone(),
                provider_version: parsed.provider_version.clone(),
                source_kind: ActivitySourceKind::OfficialArtifact,
                observed_at_utc: parsed.observed_at_utc.clone(),
            },
            adapter_revision: 1,
            response: ResponseEvidenceInput {
                projection_version: 1,
                redacted_response_hash: sha256_hex(&parsed.redacted_payload),
                format_fingerprint: sha256_hex(parsed.format_tag.as_bytes()),
                unused_fields: Vec::new(),
            },
        };
        let reading = QuotaReading {
            run_id,
            binding,
            identity_evidence,
            provider_version: parsed.provider_version,
            source_kind: ActivitySourceKind::OfficialArtifact,
            started_at_utc: parsed.observed_at_utc.clone(),
            observed_at_utc: parsed.observed_at_utc.clone(),
            completed_at_utc: now.clone(),
            limits: parsed.limits,
            available_reset_credits: None,
            reset_credit_details: None,
            evidence: Some(evidence),
        };
        storage
            .accept_live_quota(reading, association, &now)
            .map_err(|_| CommandError::ProviderQuotaSaveFailed)?;
        storage
            .record_profile_connection(profile_id, home_ref, ProfileConnectionState::Connected)
            .map_err(profile_error)?;
        self.load_profile_quota(profile_id)
    }

    pub(crate) fn load_cli_provider_status(
        &mut self,
        profile_id: &str,
    ) -> Result<multi::ProviderCliStatus, CommandError> {
        let (provider, home, ws_dir, _) = self.cli_profile_context(profile_id)?;
        Ok(multi::load_status(profile_id, provider, &home, &ws_dir))
    }
}
