//! Secrets for sign-ins that OpenUsage owns. Provider-managed CLIs never use this vault.
use super::monitoring::{Entry, MonitoringState};
use super::*;
use openusage_keys::{ProfileVault, VaultError};
use openusage_storage::{
    AdapterChangeRecord, ProfileBalanceRecord, ProfileProvider as P, QuotaLimit, QuotaWindow,
};
use std::{
    collections::BTreeMap,
    io::{Read, Write},
    net::{Ipv4Addr, SocketAddrV4, TcpStream},
    time::{Duration, Instant},
};

pub(super) struct AdapterRead {
    pub provider: P,
    pub home_ref: String,
    pub observed: String,
    pub fetch: Box<dyn FnOnce() -> provider::adapters::AdapterOutcome + Send>,
}

pub(super) struct DeviceFlowState {
    pub(super) device_code: Zeroizing<String>,
    pub(super) next_poll: Instant,
    pub(super) interval: Duration,
    pub(super) _lease: provider::multi::CliLoginLease,
}

#[derive(Default)]
pub(super) struct Connections {
    endpoint: Option<SocketAddrV4>,
    pub(super) adapter_origin: Option<SocketAddrV4>,
    memory: BTreeMap<String, Zeroizing<Vec<u8>>>,
    device: Option<(String, provider::multi::CliLoginLease)>,
    pub(super) device_flows: BTreeMap<String, DeviceFlowState>,
    last_start: BTreeMap<String, Instant>,
    pub(super) sent: Vec<String>,
}

pub(crate) fn is_user_key_provider(provider: P) -> bool {
    matches!(
        provider,
        P::OpenRouter | P::Glm | P::DeepSeek | P::Kimi | P::MiniMax | P::Cline
    )
}

pub(crate) fn is_live_adapter_provider(provider: P) -> bool {
    matches!(
        provider,
        P::GithubCopilot
            | P::Kiro
            | P::OpenRouter
            | P::Glm
            | P::DeepSeek
            | P::Kimi
            | P::MiniMax
            | P::Cline
    )
}

// The fixture transport never resolves DNS, uses a proxy, or follows redirects.
fn loopback(url: &str) -> Result<SocketAddrV4, CommandError> {
    let port = url
        .strip_prefix("http://127.0.0.1:")
        .and_then(|s| s.parse::<u16>().ok())
        .filter(|port| *port != 0)
        .ok_or(CommandError::InvalidArguments)?;
    Ok(SocketAddrV4::new(Ipv4Addr::LOCALHOST, port))
}

fn read_percent(endpoint: SocketAddrV4, key: &[u8]) -> Result<u8, CommandError> {
    let failed = |_| CommandError::ProviderUnavailable;
    let timeout = Duration::from_secs(5);
    let mut stream = TcpStream::connect_timeout(&endpoint.into(), timeout).map_err(failed)?;
    stream.set_write_timeout(Some(timeout)).map_err(failed)?;
    stream.set_read_timeout(Some(timeout)).map_err(failed)?;
    write!(
        stream,
        "GET / HTTP/1.1\r\nHost: {endpoint}\r\nConnection: close\r\nAuthorization: Bearer "
    )
    .map_err(failed)?;
    stream.write_all(key).map_err(failed)?;
    stream.write_all(b"\r\n\r\n").map_err(failed)?;
    let mut response = String::new();
    stream
        .take(32769)
        .read_to_string(&mut response)
        .map_err(failed)?;
    let (head, body) = response
        .split_once("\r\n\r\n")
        .ok_or(CommandError::ProviderProtocolFailed)?;
    if response.len() > 32768 || !head.starts_with("HTTP/1.1 200 ") {
        return Err(CommandError::ProviderQuotaFailed);
    }
    let body = if head
        .lines()
        .any(|line| line.eq_ignore_ascii_case("transfer-encoding: chunked"))
    {
        let (len, bytes) = body
            .split_once("\r\n")
            .ok_or(CommandError::ProviderProtocolFailed)?;
        let size =
            usize::from_str_radix(len, 16).map_err(|_| CommandError::ProviderProtocolFailed)?;
        bytes
            .get(..size)
            .ok_or(CommandError::ProviderProtocolFailed)?
    } else {
        body
    };
    let json: serde_json::Value =
        serde_json::from_str(body).map_err(|_| CommandError::ProviderProtocolFailed)?;
    json["usedPercent"]
        .as_u64()
        .filter(|v| *v <= 100)
        .map(|v| v as u8)
        .ok_or(CommandError::ProviderProtocolFailed)
}

impl Workspace {
    pub(crate) fn reserve_adapter(&self, id: &str) -> Result<provider::AdapterSlot, CommandError> {
        self.provider.reserve_adapter(id)
    }

    pub(crate) fn available_routes(&self) -> bool {
        self.driven_by_clock() && self.connections.endpoint.is_some()
    }

    pub(super) fn configure_adapter_origin(&mut self, origin: &str) -> Result<(), CommandError> {
        let endpoint = loopback(origin)?;
        if !self.driven_by_clock() {
            return Err(CommandError::InvalidArguments);
        }
        self.connections.adapter_origin = Some(endpoint);
        Ok(())
    }

    pub(crate) fn adapter_enabled(&self, adapter_id: &str) -> bool {
        let saved = self
            .storage
            .as_ref()
            .and_then(|s| s.adapter_settings().ok())
            .and_then(|map| map.get(adapter_id).copied());
        if let Some(enabled) = saved {
            return enabled;
        }
        openusage_locallogs::capabilities::adapter_defaults()
            .get(adapter_id)
            .copied()
            .unwrap_or(true)
    }

    pub(crate) fn load_capabilities_state(&self) -> Result<serde_json::Value, CommandError> {
        let record = openusage_locallogs::capabilities::capability_record();
        let saved = self
            .storage
            .as_ref()
            .ok_or(CommandError::WorkspaceLocked)?
            .adapter_settings()
            .map_err(|_| CommandError::StorageUnavailable)?;
        let mut enabled = openusage_locallogs::capabilities::adapter_defaults();
        for (id, value) in saved {
            if enabled.contains_key(&id) {
                enabled.insert(id, value);
            }
        }
        Ok(serde_json::json!({
            "record": record,
            "enabled": enabled,
        }))
    }

    pub(crate) fn set_adapter_enabled(
        &mut self,
        adapter_id: &str,
        enabled: bool,
    ) -> Result<serde_json::Value, CommandError> {
        let Some(manifest) = openusage_locallogs::capabilities::adapter_by_id(adapter_id) else {
            return Err(CommandError::InvalidArguments);
        };
        let now_utc =
            restore::timestamp(self.wall_time()).ok_or(CommandError::StorageUnavailable)?;
        self.storage
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .set_adapter_enabled(adapter_id, enabled, &now_utc)
            .map_err(|_| CommandError::StorageUnavailable)?;
        let target_provider = match manifest.provider.as_str() {
            "claude-code" => "claude",
            "gemini-cli" => "gemini",
            other => other,
        };
        let profiles = self.list_profiles()?.profiles;
        let now = self.monitoring.now();
        for profile in profiles
            .into_iter()
            .filter(|p| !p.archived && p.provider == target_provider)
        {
            if let Some(entry) = self.monitoring.entries.get_mut(&profile.id) {
                if !enabled {
                    entry.state = MonitoringState::Paused;
                    entry.due = None;
                } else if manifest.schedule != "manual"
                    && manifest.schedule != "passive"
                    && entry.state == MonitoringState::Paused
                    && entry.issue.is_none()
                    && profile.connection_state == "connected"
                {
                    entry.state = MonitoringState::Running;
                    entry.due = Some(now);
                }
            }
        }
        self.load_capabilities_state()
    }

    pub(crate) fn load_profile_balance(
        &self,
        profile_id: &str,
    ) -> Result<Option<ProfileBalanceRecord>, CommandError> {
        validate_profile_id(profile_id)?;
        let storage = self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        if !storage
            .list_profiles()
            .map_err(profile_error)?
            .iter()
            .any(|p| p.id == profile_id)
        {
            return Err(CommandError::ProfileNotFound);
        }
        storage
            .load_profile_balance(profile_id)
            .map_err(|_| CommandError::StorageUnavailable)
    }

    pub(crate) fn load_adapter_changes(
        &self,
        profile_id: &str,
    ) -> Result<serde_json::Value, CommandError> {
        validate_profile_id(profile_id)?;
        let storage = self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        if !storage
            .list_profiles()
            .map_err(profile_error)?
            .iter()
            .any(|p| p.id == profile_id)
        {
            return Err(CommandError::ProfileNotFound);
        }
        let changes: Vec<AdapterChangeRecord> = storage
            .load_adapter_changes(profile_id)
            .map_err(|_| CommandError::StorageUnavailable)?;
        Ok(serde_json::json!({ "changes": changes }))
    }

    pub(crate) fn register_adapter_entry(&mut self, id: &str, provider: P) {
        let Some(manifest) = openusage_locallogs::capabilities::provider_adapter(provider.as_str())
        else {
            return;
        };
        let floor =
            Duration::from_secs(u64::from(manifest.interval_floor_minutes.unwrap_or(5)) * 60);
        let enabled = self.adapter_enabled(&manifest.id);
        let now = self.monitoring.now();
        let entry = if manifest.schedule == "manual" {
            // SC-049: manual adapters are never scheduled.
            Entry::adapter(
                provider.as_str().into(),
                floor,
                MonitoringState::Paused,
                None,
                None,
            )
        } else if provider == P::GithubCopilot {
            // Wait until device flow authorizes before scheduling reads.
            Entry::adapter(
                provider.as_str().into(),
                floor,
                MonitoringState::Paused,
                Some(MonitoringIssue::SignInRequired),
                None,
            )
        } else {
            Entry::adapter(
                provider.as_str().into(),
                floor,
                if enabled {
                    MonitoringState::Running
                } else {
                    MonitoringState::Paused
                },
                None,
                enabled.then_some(now),
            )
        };
        self.monitoring.entries.insert(id.into(), entry);
    }

    pub(crate) fn live_adapter_provider(&self, id: &str) -> Option<P> {
        let storage = self.storage.as_ref()?;
        let profile = storage
            .list_profiles()
            .ok()?
            .into_iter()
            .find(|p| p.id == id)?;
        (!profile.archived && is_live_adapter_provider(profile.provider))
            .then_some(profile.provider)
    }

    pub(crate) fn add_adapter_key_profile(
        &mut self,
        provider: P,
        label: &str,
        key: Zeroizing<Vec<u8>>,
    ) -> Result<ProfileView, CommandError> {
        if !is_user_key_provider(provider) {
            return Err(CommandError::InvalidArguments);
        }
        let before = self.list_profiles()?;
        let after =
            self.create_profile_for(label, provider, openusage_storage::ProfileAuthMode::ApiKey)?;
        let id = after
            .profiles
            .into_iter()
            .find(|p| !before.profiles.iter().any(|old| old.id == p.id))
            .ok_or(CommandError::ProfileUnavailable)?
            .id;
        self.protect_credential(&id, key)?;
        let (_, _, _, home_ref) = self.cli_profile_context(&id)?;
        self.commit_cli_connection_state(&id, &home_ref, ProfileConnectionState::Connected)?;
        self.register_adapter_entry(&id, provider);
        self.list_profiles()
    }

    pub(crate) fn start_adapter_device_flow(
        &mut self,
        id: &str,
    ) -> Result<provider::multi::ProviderCliLoginResult, CommandError> {
        let (provider, _, _, _) = self.cli_profile_context(id)?;
        if provider != P::GithubCopilot {
            return Err(CommandError::InvalidArguments);
        }
        let start = provider::adapters::start_copilot_device(self.connections.adapter_origin)?;
        let lease = self.provider.reserve_cli_login(id)?;
        let interval = Duration::from_secs(start.interval_seconds);
        let next_poll = self.monitoring.now() + interval;
        self.connections.device_flows.insert(
            id.into(),
            DeviceFlowState {
                device_code: start.device_code,
                next_poll,
                interval,
                _lease: lease,
            },
        );
        Ok(provider::multi::ProviderCliLoginResult {
            profile_id: id.into(),
            provider: provider.as_str(),
            started: true,
            launched_in_terminal: false,
            auth_url: Some(start.verification_uri),
            message: format!("Enter code {} to complete GitHub sign-in.", start.user_code),
        })
    }

    pub(super) fn poll_due_device_flows(&mut self, now: Instant) -> Result<(), CommandError> {
        let due: Vec<String> = self
            .connections
            .device_flows
            .iter()
            .filter(|(_, state)| state.next_poll <= now)
            .map(|(id, _)| id.clone())
            .collect();
        for id in due {
            let (code, interval) = match self.connections.device_flows.get(&id) {
                Some(state) => (state.device_code.clone(), state.interval),
                None => continue,
            };
            match provider::adapters::poll_copilot_device(self.connections.adapter_origin, &code) {
                Ok(provider::adapters::DevicePoll::Pending) => {
                    if let Some(state) = self.connections.device_flows.get_mut(&id) {
                        state.next_poll = now + interval;
                    }
                }
                Ok(provider::adapters::DevicePoll::SlowDown) => {
                    if let Some(state) = self.connections.device_flows.get_mut(&id) {
                        state.interval += Duration::from_secs(5);
                        state.next_poll = now + state.interval;
                    }
                }
                Ok(provider::adapters::DevicePoll::Token(token)) => {
                    self.connections.device_flows.remove(&id);
                    self.protect_credential(&id, token)?;
                    let (provider, _, _, home_ref) = self.cli_profile_context(&id)?;
                    self.commit_cli_connection_state(
                        &id,
                        &home_ref,
                        ProfileConnectionState::Connected,
                    )?;
                    let enabled =
                        openusage_locallogs::capabilities::provider_adapter(provider.as_str())
                            .is_none_or(|m| self.adapter_enabled(&m.id));
                    let entry = self.monitoring.entries.entry(id.clone()).or_default();
                    entry.group = provider.as_str().into();
                    entry.issue = None;
                    if enabled {
                        entry.state = MonitoringState::Running;
                        entry.due = Some(now);
                    } else {
                        entry.state = MonitoringState::Paused;
                        entry.due = None;
                    }
                }
                Ok(provider::adapters::DevicePoll::Failed) | Err(_) => {
                    self.connections.device_flows.remove(&id);
                    self.revoke_monitoring_profile(&id, MonitoringIssue::SignInRequired);
                }
            }
        }
        Ok(())
    }

    pub(crate) fn execute_adapter_read(
        &mut self,
        id: &str,
        provider: P,
        manual_refresh: bool,
    ) -> Result<multi_provider::ProviderRefreshResult, CommandError> {
        let manifest = openusage_locallogs::capabilities::provider_adapter(provider.as_str());
        if manifest
            .as_ref()
            .is_some_and(|m| !self.adapter_enabled(&m.id))
        {
            return Ok(multi_provider::ProviderRefreshResult {
                profile_id: id.into(),
                provider: provider.as_str(),
                status: "disabled",
                message: "Adapter is disabled in Settings.".into(),
                quota: None,
            });
        }
        let Some(read) = self.prepare_adapter_read(id, provider)? else {
            return Ok(multi_provider::ProviderRefreshResult {
                profile_id: id.into(),
                provider: provider.as_str(),
                status: "auth_required",
                message: "Sign in required.".into(),
                quota: None,
            });
        };
        self.apply_adapter_outcome(
            id,
            provider,
            &read.home_ref,
            &read.observed,
            (read.fetch)(),
            manual_refresh,
        )
    }

    pub(super) fn prepare_adapter_read(
        &mut self,
        id: &str,
        provider: P,
    ) -> Result<Option<AdapterRead>, CommandError> {
        let (_, home, _, home_ref) = self.cli_profile_context(id)?;
        let observed_at_utc =
            restore::timestamp(self.wall_time()).ok_or(CommandError::ProviderQuotaSaveFailed)?;
        let observed = observed_at_utc.clone();
        let origin = self.connections.adapter_origin;
        let fetch: Box<dyn FnOnce() -> provider::adapters::AdapterOutcome + Send> = match provider {
            P::Antigravity => Box::new(move || {
                provider::adapters::fetch_antigravity_outcome(&home, observed_at_utc)
            }),
            P::Kiro => {
                Box::new(move || provider::adapters::fetch_kiro_outcome(&home, observed_at_utc))
            }
            P::GithubCopilot
            | P::OpenRouter
            | P::Glm
            | P::DeepSeek
            | P::Kimi
            | P::MiniMax
            | P::Cline => {
                let cred = match self.credential(id) {
                    Ok(value) => value,
                    Err(_) => {
                        self.commit_cli_connection_state(
                            id,
                            &home_ref,
                            ProfileConnectionState::AuthenticationRequired,
                        )?;
                        let entry = self.monitoring.entries.entry(id.into()).or_default();
                        entry.state = MonitoringState::Paused;
                        entry.due = None;
                        entry.issue = Some(MonitoringIssue::SignInRequired);
                        return Ok(None);
                    }
                };
                let expected = if provider == P::GithubCopilot {
                    self.storage
                        .as_ref()
                        .and_then(|s| s.provider_account_id(id).ok())
                        .flatten()
                } else {
                    None
                };
                Box::new(move || {
                    provider::adapters::fetch_http_provider(
                        provider,
                        origin,
                        &cred,
                        expected.as_deref(),
                        observed_at_utc,
                    )
                })
            }
            _ => return Err(CommandError::InvalidArguments),
        };
        Ok(Some(AdapterRead {
            provider,
            home_ref,
            observed,
            fetch,
        }))
    }

    pub(super) fn apply_adapter_outcome(
        &mut self,
        id: &str,
        provider: P,
        home_ref: &str,
        observed_at_utc: &str,
        outcome: provider::adapters::AdapterOutcome,
        manual_refresh: bool,
    ) -> Result<multi_provider::ProviderRefreshResult, CommandError> {
        use provider::adapters::AdapterOutcome as O;
        let record_changes =
            |storage: &mut Storage, changes: &[provider::adapters::ChangeRecord]| {
                for change in changes {
                    let _ = storage.record_adapter_change(
                        id,
                        observed_at_utc,
                        change.kind,
                        &change.fields,
                    );
                }
            };
        let is_manual_provider = provider == P::Antigravity;
        match outcome {
            O::Reading {
                quota,
                balance,
                changes,
                account_id,
            } => {
                if let Some(storage) = self.storage.as_mut() {
                    record_changes(storage, &changes);
                    if let Some(acct) = account_id {
                        let _ = storage.set_provider_account_id(id, &acct);
                    }
                }
                let saved_quota = if let Some(parsed) = quota {
                    self.commit_cli_quota(id, provider, home_ref, parsed, None)?
                } else {
                    None
                };
                let balance_saved = balance.is_some();
                if let Some(bal) = balance {
                    self.storage
                        .as_mut()
                        .ok_or(CommandError::WorkspaceLocked)?
                        .save_profile_balance(id, observed_at_utc, &bal.entries, bal.replace)
                        .map_err(|_| CommandError::StorageUnavailable)?;
                    self.commit_cli_connection_state(
                        id,
                        home_ref,
                        ProfileConnectionState::Connected,
                    )?;
                }
                if saved_quota.is_some() || balance_saved {
                    // OU-ID-013: unofficial adapter account IDs never become verified identity keys.
                    let (provider_group, source_label, source_level) =
                        super::identity::provider_adapter_identity(provider);
                    self.record_profile_identity(
                        openusage_storage::ProfileIdentityInput {
                            profile_id: id.into(),
                            provider_group: provider_group.into(),
                            source_label: source_label.into(),
                            source_level: source_level.into(),
                            returned_email: None,
                            verified_account_id: None,
                            activity_tokens: None,
                            updated_at: observed_at_utc.into(),
                        },
                        true,
                    )?;
                }
                let entry = self.monitoring.entries.entry(id.into()).or_default();
                entry.group = provider.as_str().into();
                entry.issue = None;
                if is_manual_provider && manual_refresh {
                    entry.state = MonitoringState::Paused;
                    entry.due = None;
                }
                self.monitoring.readings_changed();
                Ok(multi_provider::ProviderRefreshResult {
                    profile_id: id.into(),
                    provider: provider.as_str(),
                    status: "saved",
                    message: "Usage updated.".into(),
                    quota: saved_quota,
                })
            }
            O::AuthRequired { changes } => {
                if let Some(storage) = self.storage.as_mut() {
                    record_changes(storage, &changes);
                }
                let _ = self.commit_cli_connection_state(
                    id,
                    home_ref,
                    ProfileConnectionState::AuthenticationRequired,
                );
                let entry = self.monitoring.entries.entry(id.into()).or_default();
                entry.group = provider.as_str().into();
                entry.state = MonitoringState::Paused;
                entry.due = None;
                entry.retry = None;
                entry.issue = Some(MonitoringIssue::SignInRequired);
                Ok(multi_provider::ProviderRefreshResult {
                    profile_id: id.into(),
                    provider: provider.as_str(),
                    status: "auth_required",
                    message: "Sign in required.".into(),
                    quota: None,
                })
            }
            O::RateLimited {
                retry_after_seconds,
            } => {
                let retry_at = self.monitoring.now() + Duration::from_secs(retry_after_seconds);
                let entry = self.monitoring.entries.entry(id.into()).or_default();
                entry.group = provider.as_str().into();
                entry.retry = Some(retry_at);
                Ok(multi_provider::ProviderRefreshResult {
                    profile_id: id.into(),
                    provider: provider.as_str(),
                    status: "rate_limited",
                    message: format!("Rate limited. Retry in {retry_after_seconds} seconds."),
                    quota: None,
                })
            }
            O::MissingMethod { field } => {
                if let Some(storage) = self.storage.as_mut() {
                    let _ = storage.record_adapter_change(
                        id,
                        observed_at_utc,
                        "missing_method",
                        &[field],
                    );
                }
                let entry = self.monitoring.entries.entry(id.into()).or_default();
                entry.group = provider.as_str().into();
                entry.state = MonitoringState::Paused;
                entry.due = None;
                entry.retry = None;
                entry.issue = Some(MonitoringIssue::Unsupported);
                Ok(multi_provider::ProviderRefreshResult {
                    profile_id: id.into(),
                    provider: provider.as_str(),
                    status: "unsupported",
                    message: "Provider endpoint or option is unavailable.".into(),
                    quota: None,
                })
            }
            O::SourceChanged { fields } => {
                if let Some(storage) = self.storage.as_mut() {
                    let _ = storage.record_adapter_change(
                        id,
                        observed_at_utc,
                        "changed_field",
                        &fields,
                    );
                }
                let entry = self.monitoring.entries.entry(id.into()).or_default();
                entry.group = provider.as_str().into();
                // Keep scheduled adapters Running so the next valid response clears SourceChanged.
                entry.issue = Some(MonitoringIssue::SourceChanged);
                Ok(multi_provider::ProviderRefreshResult {
                    profile_id: id.into(),
                    provider: provider.as_str(),
                    status: "source_changed",
                    message: "Provider response format changed.".into(),
                    quota: None,
                })
            }
            O::AccountChanged => {
                let entry = self.monitoring.entries.entry(id.into()).or_default();
                entry.group = provider.as_str().into();
                entry.state = MonitoringState::Paused;
                entry.due = None;
                entry.retry = None;
                entry.issue = Some(MonitoringIssue::AccountChanged);
                Ok(multi_provider::ProviderRefreshResult {
                    profile_id: id.into(),
                    provider: provider.as_str(),
                    status: "account_changed",
                    message: "Signed-in account changed. Reconnect to continue.".into(),
                    quota: None,
                })
            }
            O::Transient => Ok(multi_provider::ProviderRefreshResult {
                profile_id: id.into(),
                provider: provider.as_str(),
                status: "error",
                message: "Provider could not be reached.".into(),
                quota: None,
            }),
        }
    }

    pub(super) fn configure_routes(
        &mut self,
        declared: &str,
        redirect: &str,
    ) -> Result<(), CommandError> {
        let endpoint = loopback(declared)?;
        if !self.driven_by_clock()
            || endpoint == loopback(redirect)?
            || self
                .connections
                .endpoint
                .is_some_and(|known| known != endpoint)
        {
            return Err(CommandError::InvalidArguments);
        }
        self.connections.endpoint = Some(endpoint);
        for p in self.list_profiles()?.profiles {
            if matches!(p.provider, "fixture_api" | "fixture_device")
                && !p.archived
                && p.connection_state == "connected"
                && self.credential(&p.id).is_err()
            {
                self.storage
                    .as_mut()
                    .ok_or(CommandError::WorkspaceLocked)?
                    .record_profile_sign_out(&p.id)
                    .map_err(profile_error)?;
            }
        }
        Ok(())
    }

    fn credential(&self, id: &str) -> Result<Zeroizing<Vec<u8>>, CommandError> {
        if let Some(value) = self.connections.memory.get(id) {
            return Ok(value.clone());
        }
        ProfileVault::open(id)
            .and_then(|v| v.load())
            .ok()
            .flatten()
            .ok_or(CommandError::ProviderAuthenticationRequired)
    }

    fn protect_credential(
        &mut self,
        id: &str,
        value: Zeroizing<Vec<u8>>,
    ) -> Result<(), CommandError> {
        if value.is_empty() || value.len() > 8192 || !value.iter().all(u8::is_ascii_graphic) {
            return Err(CommandError::InvalidArguments);
        }
        match ProfileVault::open(id).and_then(|v| v.save(&value)) {
            Ok(()) => (),
            Err(VaultError::Unavailable) => {
                self.connections.memory.insert(id.into(), value);
            }
            Err(_) => return Err(CommandError::StorageUnavailable),
        }
        Ok(())
    }

    pub(super) fn forget_credential(&mut self, id: &str, provider: P) -> Result<(), CommandError> {
        if !matches!(
            provider,
            P::FixtureApi
                | P::FixtureDevice
                | P::GithubCopilot
                | P::OpenRouter
                | P::Glm
                | P::DeepSeek
                | P::Kimi
                | P::MiniMax
                | P::Cline
        ) {
            return Ok(());
        }
        self.connections.device_flows.remove(id);
        if self
            .connections
            .device
            .as_ref()
            .is_some_and(|(owner, _)| owner == id)
        {
            self.connections.device = None;
        }
        if self.connections.memory.remove(id).is_none() {
            let current = self
                .list_profiles()?
                .profiles
                .into_iter()
                .find(|p| p.id == id);
            if current.is_some_and(|p| p.connection_state == "connected") {
                ProfileVault::open(id)
                    .and_then(|vault| vault.remove())
                    .map_err(|_| CommandError::StorageUnavailable)?;
            }
        }
        self.connections.last_start.remove(id);
        Ok(())
    }

    pub(crate) fn add_key(
        &mut self,
        label: &str,
        key: Zeroizing<Vec<u8>>,
    ) -> Result<ProfileView, CommandError> {
        let before = self.list_profiles()?;
        let after = self.create_profile_for(
            label,
            P::FixtureApi,
            openusage_storage::ProfileAuthMode::ApiKey,
        )?;
        let id = after
            .profiles
            .into_iter()
            .find(|p| !before.profiles.iter().any(|old| old.id == p.id))
            .ok_or(CommandError::ProfileUnavailable)?
            .id;
        self.protect_credential(&id, key)?;
        self.refresh_key(&id)?;
        self.list_profiles()
    }

    pub(crate) fn refresh_key(
        &mut self,
        id: &str,
    ) -> Result<multi_provider::ProviderRefreshResult, CommandError> {
        let endpoint = self
            .connections
            .endpoint
            .ok_or(CommandError::ProviderUnsupported)?;
        let (provider, _, _, home) = self.cli_profile_context(id)?;
        if provider != P::FixtureApi {
            return Err(CommandError::InvalidArguments);
        }
        let now = self.monitoring.now();
        if self
            .connections
            .last_start
            .get(id)
            .is_some_and(|start| now < *start + Duration::from_secs(30))
        {
            return Err(CommandError::ProviderRefreshCooldown);
        }
        let _slot = self.provider.reserve_adapter(id)?;
        let key = self.credential(id)?;
        self.connections.last_start.insert(id.into(), now);
        let used = read_percent(endpoint, &key)?;
        let parsed = provider::multi::ParsedQuota {
            provider_version: "key-api".into(),
            observed_at_utc: restore::timestamp(self.wall_time())
                .ok_or(CommandError::ProviderQuotaSaveFailed)?,
            limits: vec![QuotaLimit {
                limit_id: "account".into(),
                limit_name: Some("Fixture API".into()),
                primary: Some(QuotaWindow {
                    used_percent: used,
                    window_duration_mins: None,
                    resets_at_unix: None,
                }),
                secondary: None,
                reached_type: None,
                monthly_credit_limit: None,
                spend_control_reached: None,
            }],
            redacted_payload: vec![used],
            format_tag: "api/used-percent/v1",
        };
        let quota = self.commit_cli_quota(id, provider, &home, parsed, None)?;
        self.monitoring.readings_changed();
        Ok(multi_provider::ProviderRefreshResult {
            profile_id: id.into(),
            provider: provider.as_str(),
            status: "saved",
            message: "Quota updated.".into(),
            quota,
        })
    }

    pub(crate) fn start_device(
        &mut self,
        id: &str,
    ) -> Result<provider::multi::ProviderCliLoginResult, CommandError> {
        if !self.available_routes() || self.cli_profile_context(id)?.0 != P::FixtureDevice {
            return Err(CommandError::InvalidArguments);
        }
        self.connections.device = Some((id.into(), self.provider.reserve_cli_login(id)?));
        Ok(provider::multi::ProviderCliLoginResult {
            profile_id: id.into(),
            provider: P::FixtureDevice.as_str(),
            started: true,
            launched_in_terminal: false,
            auth_url: None,
            message: "Waiting for device authorization.".into(),
        })
    }

    pub(super) fn authorize_device(
        &mut self,
        id: &str,
        token: Zeroizing<Vec<u8>>,
    ) -> Result<(), CommandError> {
        if !self.available_routes()
            || !self
                .connections
                .device
                .as_ref()
                .is_some_and(|(owner, _)| owner == id)
        {
            return Err(CommandError::InvalidArguments);
        }
        let (provider, _, _, home) = self.cli_profile_context(id)?;
        if provider != P::FixtureDevice {
            return Err(CommandError::InvalidArguments);
        }
        self.connections.device = None;
        self.protect_credential(id, token)?;
        self.commit_cli_connection_state(id, &home, ProfileConnectionState::Connected)
    }

    pub(crate) fn note_sync_packet(&mut self, bytes: &[u8]) {
        use sha2::{Digest, Sha256};
        if self.driven_by_clock() {
            self.connections
                .sent
                .push(format!("{:x}", Sha256::digest(bytes)));
        }
    }
}
