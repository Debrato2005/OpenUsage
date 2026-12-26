//! Shared production ingestion and read models for verified account identity
//! grouping, duplicate detection, and local-log attribution (OU-DUP-001, OU-DUP-002,
//! OU-ID-013, AT-07, AT-63, AT-64, OQ-1).
use super::*;
use openusage_storage::{CombinedAccount, LogAllocation, ProfileIdentityInput, ProfileProvider};

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountIdentitiesView {
    pub verified_activity_tokens: Option<String>,
    pub combined_accounts: Vec<CombinedAccount>,
    pub log_allocations: Vec<LogAllocation>,
}

/// Maps each supported provider adapter to its `(provider_group, source_label, source_level)`
/// matching `openusage_locallogs::capabilities`. Unofficial adapters never establish verified
/// identity keys (OU-ID-013).
pub(crate) fn provider_adapter_identity(
    provider: ProfileProvider,
) -> (&'static str, &'static str, &'static str) {
    match provider {
        ProfileProvider::Codex => ("openai", "codex-app-server", "provisional"),
        ProfileProvider::Claude => ("anthropic", "claude-status-line", "provisional"),
        ProfileProvider::Antigravity => ("google", "antigravity-cli", "unofficial"),
        ProfileProvider::Gemini => ("google", "gemini-cli", "unofficial"),
        ProfileProvider::GithubCopilot => ("github-copilot", "github-copilot-device", "unofficial"),
        ProfileProvider::Kiro => ("kiro", "kiro-cli", "unofficial"),
        ProfileProvider::OpenRouter => ("openrouter", "openrouter-credits", "official"),
        ProfileProvider::Glm => ("glm", "glm-quota", "unofficial"),
        ProfileProvider::DeepSeek => ("deepseek", "deepseek-balance", "official"),
        ProfileProvider::Kimi => ("kimi", "kimi-balance", "official"),
        ProfileProvider::MiniMax => ("minimax", "minimax-token-plan", "unofficial"),
        ProfileProvider::Cline => ("cline", "cline-pass", "unofficial"),
        ProfileProvider::FixtureApi => ("fixture_api", "fixture-api", "provisional"),
        ProfileProvider::FixtureDevice => ("fixture_device", "fixture-device", "provisional"),
    }
}

pub(super) fn record_profile_identity(
    storage: &openusage_storage::ReadingTransaction<'_>,
    mut input: ProfileIdentityInput,
    preserve_activity_tokens: bool,
) -> Result<(), CommandError> {
    if preserve_activity_tokens && input.activity_tokens.is_none() {
        input.activity_tokens = storage
            .load_profile_activity_tokens(&input.profile_id)
            .map_err(|_| CommandError::StorageUnavailable)?;
    }
    storage
        .save_profile_identity(&input)
        .map_err(|_| CommandError::StorageUnavailable)
}

impl Workspace {
    /// Persists identity metadata from any official, unofficial, provisional, or
    /// fixture-injected reading through one production path.
    pub(crate) fn record_profile_identity(
        &mut self,
        input: ProfileIdentityInput,
        preserve_activity_tokens: bool,
    ) -> Result<(), CommandError> {
        let storage = self.storage.as_mut().ok_or(CommandError::WorkspaceLocked)?;
        storage.with_reading_transaction(CommandError::StorageUnavailable, |tx| {
            record_profile_identity(tx, input, preserve_activity_tokens)
        })
    }

    pub(crate) fn scoped_log_allocations(
        &self,
        window: (&str, &str),
        sources: &std::collections::BTreeSet<&str>,
    ) -> Result<Vec<LogAllocation>, CommandError> {
        self.storage
            .as_ref()
            .ok_or(CommandError::WorkspaceLocked)?
            .log_allocations_for(Some(window), Some(sources))
            .map_err(|_| CommandError::StorageUnavailable)
    }

    /// Reads combined verified accounts and saved local-log allocations without
    /// exposing emails, prompts, or local paths.
    pub fn load_account_identities(&self) -> Result<AccountIdentitiesView, CommandError> {
        let storage = self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        let combined = storage
            .combined_accounts()
            .map_err(|_| CommandError::StorageUnavailable)?;
        let log_allocations = storage
            .log_allocations()
            .map_err(|_| CommandError::StorageUnavailable)?;
        Ok(AccountIdentitiesView {
            verified_activity_tokens: combined.verified_activity_tokens,
            combined_accounts: combined.combined_accounts,
            log_allocations,
        })
    }
}
