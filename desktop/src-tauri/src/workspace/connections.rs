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
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

pub(super) struct AdapterRead {
    pub provider: P,
    pub home_ref: String,
    pub observed: String,
    pub fetch: Box<dyn FnOnce() -> provider::adapters::AdapterOutcome + Send>,
}

const SLOT_POLL: Duration = Duration::from_millis(50);

/// One Refresh Now read that waits and fetches without the workspace lock.
struct DirectRead {
    id: String,
    provider: P,
    // Fields drop in this order: the turn must end while the read is still active.
    turn: provider::Turn,
    active: Arc<()>,
    slot: Option<provider::AdapterSlot>,
}

enum DirectStep {
    Done(Box<multi_provider::ProviderRefreshResult>),
    Fetch(DirectFetch),
}

enum DirectFetch {
    Adapter(AdapterRead),
    Key {
        endpoint: SocketAddrV4,
        key: Zeroizing<Vec<u8>>,
        home_ref: String,
    },
}

enum DirectFetched {
    Adapter {
        home_ref: String,
        observed: String,
        outcome: Box<provider::adapters::AdapterOutcome>,
    },
    Key {
        home_ref: String,
        used: Result<u8, CommandError>,
    },
}

impl DirectFetch {
    fn run(self) -> DirectFetched {
        match self {
            Self::Adapter(read) => DirectFetched::Adapter {
                home_ref: read.home_ref,
                observed: read.observed,
                outcome: Box::new(run_fetch(read.fetch)),
            },
            Self::Key {
                endpoint,
                key,
                home_ref,
            } => DirectFetched::Key {
                home_ref,
                used: read_percent(endpoint, &key),
            },
        }
    }
}

/// A panic in an adapter must not leave its read active (OU-MON-003).
pub(super) fn run_fetch(
    fetch: Box<dyn FnOnce() -> provider::adapters::AdapterOutcome + Send>,
) -> provider::adapters::AdapterOutcome {
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(fetch))
        .unwrap_or(provider::adapters::AdapterOutcome::Transient)
}

fn adapter_floor(manifest: &openusage_locallogs::capabilities::AdapterManifest) -> Duration {
    Duration::from_secs(u64::from(manifest.interval_floor_minutes.unwrap_or(5)) * 60)
}

impl DirectRead {
    fn run(
        mut self,
        service: &Mutex<Option<Workspace>>,
    ) -> Result<multi_provider::ProviderRefreshResult, CommandError> {
        if !self.turn.wait() {
            return Err(CommandError::ProviderCollectionCancelled);
        }
        let fetch = loop {
            match with_workspace(service, |ws| ws.dispatch_direct_read(&mut self)) {
                // Other reads took both slots while this one waited. The scheduler counts this read
                // now, so the next free slot is for it.
                Err(CommandError::ProviderCapacityReached) => std::thread::sleep(SLOT_POLL),
                Err(error) => return Err(error),
                Ok(DirectStep::Done(result)) => return Ok(*result),
                Ok(DirectStep::Fetch(fetch)) => break fetch,
            }
        };
        let fetched = fetch.run();
        with_workspace(service, |ws| ws.finish_direct_read(&self, fetched))
    }
}

fn with_workspace<T>(
    service: &Mutex<Option<Workspace>>,
    action: impl FnOnce(&mut Workspace) -> Result<T, CommandError>,
) -> Result<T, CommandError> {
    let mut guard = service
        .lock()
        .map_err(|_| CommandError::ProviderUnavailable)?;
    action(guard.as_mut().ok_or(CommandError::WorkspaceLocked)?)
}

/// Refresh Now for an adapter or a key. Call it without the workspace lock.
pub fn refresh_direct(
    service: &Arc<Mutex<Option<Workspace>>>,
    id: &str,
    provider: P,
) -> Result<multi_provider::ProviderRefreshResult, CommandError> {
    with_workspace(service, |ws| ws.begin_direct_read(id, provider))?.run(service)
}

/// Creates the account and reserves its first read together.
pub fn add_key_account(
    service: &Mutex<Option<Workspace>>,
    label: &str,
    key: Zeroizing<Vec<u8>>,
) -> Result<ProfileView, CommandError> {
    let read = with_workspace(service, |ws| {
        let id = ws.add_key(label, key)?;
        ws.begin_direct_read(&id, P::FixtureApi)
    })?;
    read.run(service)?;
    with_workspace(service, |ws| ws.list_profiles())
}

fn refresh_result(
    id: &str,
    provider: P,
    status: &'static str,
    message: &str,
    quota: Option<SavedProfileQuota>,
) -> multi_provider::ProviderRefreshResult {
    multi_provider::ProviderRefreshResult {
        profile_id: id.into(),
        provider: provider.as_str(),
        status,
        message: message.into(),
        quota,
    }
}

fn disabled_result(id: &str, provider: P) -> multi_provider::ProviderRefreshResult {
    refresh_result(
        id,
        provider,
        "disabled",
        "Adapter is disabled in Settings.",
        None,
    )
}

fn sign_in_result(id: &str, provider: P) -> multi_provider::ProviderRefreshResult {
    refresh_result(id, provider, "auth_required", "Sign in required.", None)
}

pub(super) struct DeviceFlowState {
    pub(super) device_code: Zeroizing<String>,
    pub(super) next_poll: Instant,
    pub(super) interval: Duration,
    pub(super) expires_at: Instant,
    pub(super) generation: u64,
    pub(super) in_flight: bool,
    pub(super) _lease: provider::multi::CliLoginLease,
}

pub struct PendingCopilotDeviceFlow {
    origin: Option<SocketAddrV4>,
    lease: provider::multi::CliLoginLease,
}

pub struct StartedCopilotDeviceFlow {
    start: provider::adapters::DeviceStart,
    lease: provider::multi::CliLoginLease,
}

impl PendingCopilotDeviceFlow {
    pub fn start(self) -> Result<StartedCopilotDeviceFlow, CommandError> {
        let start = provider::adapters::start_copilot_device(self.origin)?;
        Ok(StartedCopilotDeviceFlow {
            start,
            lease: self.lease,
        })
    }
}

pub(crate) struct DueDeviceFlow {
    profile_id: String,
    generation: u64,
    origin: Option<SocketAddrV4>,
    device_code: Zeroizing<String>,
    interval: Duration,
}

impl DueDeviceFlow {
    pub(crate) fn poll(&self) -> Result<provider::adapters::DevicePoll, CommandError> {
        provider::adapters::poll_copilot_device(self.origin, &self.device_code)
    }
}

#[derive(Default)]
pub(super) struct Connections {
    endpoint: Option<SocketAddrV4>,
    pub(super) adapter_origin: Option<SocketAddrV4>,
    memory: BTreeMap<String, Zeroizing<Vec<u8>>>,
    device: Option<(String, provider::multi::CliLoginLease)>,
    pub(super) device_flows: BTreeMap<String, DeviceFlowState>,
    next_device_flow_generation: u64,
    pub(super) rank_leave_pending: bool,
    pub(super) private_sync_stop_pending: bool,
    pub(super) sent: Vec<String>,
}

pub fn is_user_key_provider(provider: P) -> bool {
    matches!(
        provider,
        P::OpenRouter | P::Glm | P::DeepSeek | P::Kimi | P::MiniMax | P::Cline
    )
}

pub(super) fn keeps_own_secret(provider: P) -> bool {
    is_user_key_provider(provider)
        || matches!(
            provider,
            P::FixtureApi | P::FixtureDevice | P::GithubCopilot
        )
}

/// A file in the managed home that proves the OS key store holds no key for the account. Without
/// it a key may exist, so an account keeps its place until the store confirms the removal.
const NO_SAVED_KEY: &str = ".openusage-no-saved-key-v1";

pub(super) fn note_no_saved_key(home: &Path) {
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600).custom_flags(libc::O_NOFOLLOW);
    }
    let _ = options.open(home.join(NO_SAVED_KEY));
}

fn has_no_saved_key(home: &Path) -> bool {
    existing_private_directory(home).unwrap_or(false)
        && fs::symlink_metadata(home.join(NO_SAVED_KEY)).is_ok_and(|metadata| metadata.is_file())
}

/// The removal reaches the disk before the key reaches the store.
fn expect_saved_key(home: &Path) -> std::io::Result<()> {
    match fs::remove_file(home.join(NO_SAVED_KEY)) {
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        other => other?,
    }
    #[cfg(unix)]
    File::open(home)?.sync_all()?;
    Ok(())
}

pub fn is_live_adapter_provider(provider: P) -> bool {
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
    pub fn reserve_adapter(&self, id: &str) -> Result<provider::AdapterSlot, CommandError> {
        self.provider.reserve_adapter(id)
    }

    pub fn available_routes(&self) -> bool {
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
        // Settings that cannot be read do not permit a read.
        let Some(Ok(saved)) = self.storage.as_ref().map(Storage::adapter_settings) else {
            return false;
        };
        if let Some(enabled) = saved.get(adapter_id) {
            return *enabled;
        }
        openusage_locallogs::capabilities::adapter_defaults()
            .get(adapter_id)
            .copied()
            .unwrap_or(true)
    }

    pub fn load_capabilities_state(&self) -> Result<serde_json::Value, CommandError> {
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

    pub fn set_adapter_enabled(
        &mut self,
        adapter_id: &str,
        enabled: bool,
    ) -> Result<serde_json::Value, CommandError> {
        let Some(manifest) = openusage_locallogs::capabilities::adapter_by_id(adapter_id) else {
            return Err(CommandError::InvalidArguments);
        };
        // Read before the save. A failure in between would leave a tool scheduled that is off.
        let profiles = self.list_profiles()?.profiles;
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
        let paused = if enabled {
            self.storage
                .as_ref()
                .ok_or(CommandError::WorkspaceLocked)?
                .paused_profiles()
                .map_err(|_| CommandError::StorageUnavailable)?
        } else {
            std::collections::BTreeSet::new()
        };
        let now = self.monitoring.now();
        for profile in profiles
            .into_iter()
            .filter(|p| !p.archived && p.provider == target_provider)
        {
            if !enabled {
                self.monitoring.gate.withdraw(&profile.id);
            }
            if let Some(entry) = self.monitoring.entries.get_mut(&profile.id) {
                if !enabled {
                    entry.state = MonitoringState::Paused;
                    entry.due = None;
                    entry.early = false;
                } else if manifest.schedule != "manual"
                    && manifest.schedule != "passive"
                    && entry.state == MonitoringState::Paused
                    && entry.issue.is_none()
                    && !paused.contains(&profile.id)
                    && matches!(profile.connection_state, "connected" | "offline")
                    && (target_provider != P::Codex.as_str() || entry.has_grant())
                {
                    entry.run_from(now);
                }
            }
        }
        self.load_capabilities_state()
    }

    pub fn load_profile_balance(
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

    pub fn load_adapter_changes(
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

    /// Runtime schedules do not outlive the app, so the accounts that were connected get theirs again
    /// at each launch (OU-MON-013), except accounts with a persisted Pause (OU-MON-015, SC-065).
    pub(super) fn schedule_saved_adapters(&mut self) {
        let Some((Ok(profiles), Ok(paused))) = self
            .storage
            .as_ref()
            .map(|s| (s.list_profiles(), s.paused_profiles()))
        else {
            return;
        };
        for profile in profiles {
            if profile.archived || !profile.connection_state.is_signed_in() {
                continue;
            }
            let is_paused = paused.contains(&profile.id);
            if is_live_adapter_provider(profile.provider) {
                self.register_adapter_entry_with_pause(
                    &profile.id,
                    profile.provider,
                    true,
                    is_paused,
                );
            } else if profile.provider == P::Codex && is_paused {
                self.monitoring.entries.insert(
                    profile.id,
                    Entry::adapter(
                        profile.provider.as_str().into(),
                        super::monitoring::CYCLE,
                        MonitoringState::Paused,
                        None,
                        None,
                    ),
                );
            }
        }
    }

    pub(crate) fn register_adapter_entry(&mut self, id: &str, provider: P, authorized: bool) {
        self.register_adapter_entry_with_pause(id, provider, authorized, false);
    }

    fn register_adapter_entry_with_pause(
        &mut self,
        id: &str,
        provider: P,
        authorized: bool,
        paused: bool,
    ) {
        let Some(manifest) = openusage_locallogs::capabilities::provider_adapter(provider.as_str())
        else {
            return;
        };
        let floor = adapter_floor(&manifest);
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
        } else if !authorized {
            Entry::adapter(
                provider.as_str().into(),
                floor,
                MonitoringState::Paused,
                Some(MonitoringIssue::SignInRequired),
                None,
            )
        } else if paused {
            Entry::adapter(
                provider.as_str().into(),
                floor,
                MonitoringState::Paused,
                None,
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

    pub fn add_adapter_key_profile(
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
        self.register_adapter_entry(&id, provider, true);
        self.list_profiles()
    }

    pub fn prepare_adapter_device_flow(
        &mut self,
        id: &str,
    ) -> Result<PendingCopilotDeviceFlow, CommandError> {
        let (provider, _, _, _) = self.cli_profile_context(id)?;
        if provider != P::GithubCopilot {
            return Err(CommandError::InvalidArguments);
        }
        let lease = self.provider.reserve_cli_login(id)?;
        Ok(PendingCopilotDeviceFlow {
            origin: self.connections.adapter_origin,
            lease,
        })
    }

    pub fn finish_adapter_device_flow(
        &mut self,
        id: &str,
        started: StartedCopilotDeviceFlow,
    ) -> Result<provider::multi::ProviderCliLoginResult, CommandError> {
        let (provider, _, _, _) = self.cli_profile_context(id)?;
        if provider != P::GithubCopilot {
            return Err(CommandError::InvalidArguments);
        }
        let StartedCopilotDeviceFlow { start, lease } = started;
        let interval = Duration::from_secs(start.interval_seconds);
        let now = self.monitoring.now();
        let next_poll = now + interval;
        let expires_at = now + Duration::from_secs(start.expires_in_seconds);
        self.connections.next_device_flow_generation =
            self.connections.next_device_flow_generation.wrapping_add(1);
        let generation = self.connections.next_device_flow_generation;
        self.connections.device_flows.insert(
            id.into(),
            DeviceFlowState {
                device_code: start.device_code,
                next_poll,
                interval,
                expires_at,
                generation,
                in_flight: false,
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

    pub fn start_adapter_device_flow(
        &mut self,
        id: &str,
    ) -> Result<provider::multi::ProviderCliLoginResult, CommandError> {
        let started = self.prepare_adapter_device_flow(id)?.start()?;
        self.finish_adapter_device_flow(id, started)
    }

    pub(crate) fn claim_due_device_flows(&mut self, now: Instant) -> Vec<DueDeviceFlow> {
        let expired: Vec<String> = self
            .connections
            .device_flows
            .iter()
            .filter(|(_, state)| !state.in_flight && now >= state.expires_at)
            .map(|(id, _)| id.clone())
            .collect();
        for id in expired {
            self.connections.device_flows.remove(&id);
            self.revoke_monitoring_profile(&id, MonitoringIssue::SignInRequired);
        }
        let mut claimed = Vec::new();
        for (id, state) in &mut self.connections.device_flows {
            if !state.in_flight && state.next_poll <= now {
                state.in_flight = true;
                claimed.push(DueDeviceFlow {
                    profile_id: id.clone(),
                    generation: state.generation,
                    origin: self.connections.adapter_origin,
                    device_code: state.device_code.clone(),
                    interval: state.interval,
                });
            }
        }
        claimed
    }

    pub(crate) fn apply_device_flow_poll(
        &mut self,
        flow: DueDeviceFlow,
        outcome: Result<provider::adapters::DevicePoll, CommandError>,
        now: Instant,
    ) -> Result<(), CommandError> {
        let matches = self
            .connections
            .device_flows
            .get(&flow.profile_id)
            .is_some_and(|state| {
                state.generation == flow.generation && state.device_code == flow.device_code
            });
        if !matches {
            return Ok(());
        }
        match outcome {
            Ok(provider::adapters::DevicePoll::Pending) => {
                let expired = self
                    .connections
                    .device_flows
                    .get(&flow.profile_id)
                    .is_some_and(|state| now >= state.expires_at);
                if expired {
                    self.connections.device_flows.remove(&flow.profile_id);
                    self.revoke_monitoring_profile(
                        &flow.profile_id,
                        MonitoringIssue::SignInRequired,
                    );
                } else if let Some(state) = self.connections.device_flows.get_mut(&flow.profile_id)
                {
                    state.in_flight = false;
                    state.next_poll = now + flow.interval;
                }
            }
            Ok(provider::adapters::DevicePoll::SlowDown) => {
                let expired = self
                    .connections
                    .device_flows
                    .get(&flow.profile_id)
                    .is_some_and(|state| now >= state.expires_at);
                if expired {
                    self.connections.device_flows.remove(&flow.profile_id);
                    self.revoke_monitoring_profile(
                        &flow.profile_id,
                        MonitoringIssue::SignInRequired,
                    );
                } else if let Some(state) = self.connections.device_flows.get_mut(&flow.profile_id)
                {
                    state.in_flight = false;
                    state.interval += Duration::from_secs(5);
                    state.next_poll = now + state.interval;
                }
            }
            Ok(provider::adapters::DevicePoll::Token(token)) => {
                self.connections.device_flows.remove(&flow.profile_id);
                self.protect_credential(&flow.profile_id, token)?;
                let (provider, _, _, home_ref) = self.cli_profile_context(&flow.profile_id)?;
                self.commit_cli_connection_state(
                    &flow.profile_id,
                    &home_ref,
                    ProfileConnectionState::Connected,
                )?;
                self.set_profile_paused_persisted(&flow.profile_id, false)?;
                let manifest =
                    openusage_locallogs::capabilities::provider_adapter(provider.as_str());
                let enabled = manifest
                    .as_ref()
                    .is_none_or(|m| self.adapter_enabled(&m.id));
                self.monitoring.set_group(
                    &flow.profile_id,
                    provider.as_str(),
                    manifest.as_ref().map_or(Duration::ZERO, adapter_floor),
                );
                let entry = self
                    .monitoring
                    .entries
                    .entry(flow.profile_id.clone())
                    .or_default();
                entry.run_from(now);
                if !enabled {
                    entry.state = MonitoringState::Paused;
                    entry.due = None;
                }
            }
            Err(CommandError::ProviderUnavailable | CommandError::ProviderProtocolFailed) => {
                let expired = self
                    .connections
                    .device_flows
                    .get(&flow.profile_id)
                    .is_some_and(|state| now >= state.expires_at);
                if expired {
                    self.connections.device_flows.remove(&flow.profile_id);
                    self.revoke_monitoring_profile(
                        &flow.profile_id,
                        MonitoringIssue::SignInRequired,
                    );
                } else if let Some(state) = self.connections.device_flows.get_mut(&flow.profile_id)
                {
                    state.in_flight = false;
                    state.next_poll = now + state.interval;
                }
            }
            Ok(provider::adapters::DevicePoll::Failed) | Err(_) => {
                self.connections.device_flows.remove(&flow.profile_id);
                self.revoke_monitoring_profile(&flow.profile_id, MonitoringIssue::SignInRequired);
            }
        }
        Ok(())
    }

    pub(super) fn poll_due_device_flows(&mut self, now: Instant) -> Result<(), CommandError> {
        for flow in self.claim_due_device_flows(now) {
            let outcome = flow.poll();
            self.apply_device_flow_poll(flow, outcome, now)?;
        }
        Ok(())
    }

    pub(crate) fn execute_adapter_read(
        &mut self,
        id: &str,
        provider: P,
        manual_refresh: bool,
    ) -> Result<multi_provider::ProviderRefreshResult, CommandError> {
        if !self.direct_provider_enabled(provider) {
            return Ok(disabled_result(id, provider));
        }
        let Some(read) = self.prepare_adapter_read(id, provider)? else {
            return Ok(sign_in_result(id, provider));
        };
        let outcome = (read.fetch)();
        self.record_limits(id, &outcome);
        self.apply_adapter_outcome(
            id,
            provider,
            &read.home_ref,
            &read.observed,
            outcome,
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
                        entry.auth_required_confirmed = true;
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

    /// Records what an answer means for the next read. Call it for each answer before any check that
    /// can discard the reading, because the limits hold either way (OU-MON-002, OU-MON-008).
    pub(super) fn record_limits(&mut self, id: &str, outcome: &provider::adapters::AdapterOutcome) {
        use provider::adapters::AdapterOutcome as O;
        let now = self.monitoring.now();
        let Some(entry) = self.monitoring.entries.get_mut(id) else {
            return;
        };
        entry.failures = match outcome {
            O::Transient | O::Offline => entry.failures.saturating_add(1).min(8),
            _ => 0,
        };
        let wait = match outcome {
            O::RateLimited {
                retry_after_seconds,
            } => Duration::from_secs(*retry_after_seconds),
            O::Transient | O::Offline => provider::transient_delay(entry.failures),
            _ => return,
        };
        entry.retry = entry.retry.max(Some(now + wait));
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
            |storage: &openusage_storage::ReadingTransaction<'_>,
             changes: &[provider::adapters::ChangeRecord]| {
                for change in changes {
                    storage
                        .record_adapter_change(id, observed_at_utc, change.kind, &change.fields)
                        .map_err(|_| CommandError::StorageUnavailable)?;
                }
                Ok::<(), CommandError>(())
            };
        let is_manual_provider = provider == P::Antigravity;
        match outcome {
            O::Reading {
                quota,
                balance,
                changes,
                account_id,
            } => {
                let has_quota = quota.is_some();
                let prepared = quota
                    .map(|parsed| self.prepare_cli_quota(id, provider, home_ref, parsed, None))
                    .transpose()?
                    .flatten();
                let storage = self.storage.as_mut().ok_or(CommandError::WorkspaceLocked)?;
                let run_id =
                    storage.with_reading_transaction(CommandError::StorageUnavailable, |tx| {
                        record_changes(tx, &changes)?;
                        if let Some(acct) = account_id {
                            tx.set_provider_account_id(id, &acct)
                                .map_err(|_| CommandError::StorageUnavailable)?;
                        }
                        let run_id = prepared.map(|quota| quota.accept(tx)).transpose()?;
                        if let Some(bal) = &balance {
                            tx.save_profile_balance(id, observed_at_utc, &bal.entries, bal.replace)
                                .map_err(|_| CommandError::StorageUnavailable)?;
                        }
                        if has_quota || balance.is_some() {
                            tx.record_profile_connection(
                                id,
                                home_ref,
                                ProfileConnectionState::Connected,
                            )
                            .map_err(profile_error)?;
                            // OU-ID-013: unofficial adapter account IDs never become verified identity keys.
                            let (provider_group, source_label, source_level) =
                                super::identity::provider_adapter_identity(provider);
                            super::identity::record_profile_identity(
                                tx,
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
                        Ok(run_id)
                    })?;
                if let Some(run_id) = run_id {
                    self.note_cli_quota(id, run_id);
                }
                let saved_quota = if has_quota {
                    self.load_profile_quota(id)?
                } else {
                    None
                };
                let entry = self.monitoring.entries.entry(id.into()).or_default();
                entry.group = provider.as_str().into();
                entry.issue = None;
                entry.auth_required_confirmed = false;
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
                let source_kind =
                    if self.driven_by_clock() && !matches!(provider, P::Claude | P::Gemini) {
                        openusage_storage::ActivitySourceKind::TestFixture
                    } else {
                        openusage_storage::ActivitySourceKind::OfficialArtifact
                    };
                let now_utc = restore::timestamp(self.wall_time());
                let entry = self.monitoring.entries.entry(id.into()).or_default();
                entry.group = provider.as_str().into();
                entry.state = MonitoringState::Paused;
                entry.due = None;
                entry.retry = None;
                entry.issue = Some(MonitoringIssue::SignInRequired);
                entry.auth_required_confirmed = true;
                let mut first_error = None;
                if let Some(storage) = self.storage.as_mut() {
                    if let Err(err) = storage
                        .with_reading_transaction(CommandError::StorageUnavailable, |tx| {
                            record_changes(tx, &changes)
                        })
                    {
                        first_error = Some(err);
                    }
                    if let (Ok(request_id), Some(now_utc)) =
                        (provider::new_id(), now_utc.as_deref())
                    {
                        let expected_binding_id = storage
                            .profile_binding(id)
                            .ok()
                            .flatten()
                            .map(|b| b.binding_id);
                        let provider_version = storage
                            .current_quota(id)
                            .ok()
                            .flatten()
                            .map(|q| q.provider_version)
                            .unwrap_or_else(|| provider.as_str().into());
                        let recorded = storage.record_operational_failure(
                            &openusage_storage::OperationalFailure {
                                request_id,
                                profile_id: id.into(),
                                expected_home_reference: home_ref.into(),
                                expected_binding_id,
                                provider_version,
                                source_kind,
                                observed_at_utc: observed_at_utc.into(),
                                kind: openusage_storage::OperationalFailureKind::AuthenticationRequired,
                            },
                            now_utc,
                        );
                        // Missing or stale evidence simply has no alert to record (operational_alerts.rs).
                        if let Err(error) = recorded
                            && !matches!(error, StorageError::InvalidAlertEvidence)
                            && first_error.is_none()
                        {
                            first_error = Some(CommandError::StorageUnavailable);
                        }
                    }
                }
                if let Err(err) = self.commit_cli_connection_state(
                    id,
                    home_ref,
                    ProfileConnectionState::AuthenticationRequired,
                ) && first_error.is_none()
                {
                    first_error = Some(err);
                }
                if let Some(err) = first_error {
                    return Err(err);
                }
                if self.driven_by_clock() {
                    self.drain_notifications();
                }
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
                self.clear_initial_auth_required(id, home_ref)?;
                self.monitoring.entries.entry(id.into()).or_default().group =
                    provider.as_str().into();
                Ok(multi_provider::ProviderRefreshResult {
                    profile_id: id.into(),
                    provider: provider.as_str(),
                    status: "rate_limited",
                    message: format!("Rate limited. Retry in {retry_after_seconds} seconds."),
                    quota: None,
                })
            }
            O::MissingMethod { field } => {
                self.clear_initial_auth_required(id, home_ref)?;
                if let Some(storage) = self.storage.as_mut() {
                    storage
                        .record_adapter_change(id, observed_at_utc, "missing_method", &[field])
                        .map_err(|_| CommandError::StorageUnavailable)?;
                }
                let entry = self.monitoring.entries.entry(id.into()).or_default();
                entry.group = provider.as_str().into();
                entry.state = MonitoringState::Paused;
                entry.due = None;
                entry.retry = None;
                // Preserve confirmed SignInRequired until reconnect (OU-MON-011).
                if !entry.auth_required_confirmed {
                    entry.issue = Some(MonitoringIssue::Unsupported);
                }
                Ok(multi_provider::ProviderRefreshResult {
                    profile_id: id.into(),
                    provider: provider.as_str(),
                    status: "unsupported",
                    message: "Provider endpoint or option is unavailable.".into(),
                    quota: None,
                })
            }
            O::SourceChanged { fields } => {
                self.clear_initial_auth_required(id, home_ref)?;
                if let Some(storage) = self.storage.as_mut() {
                    storage
                        .record_adapter_change(id, observed_at_utc, "changed_field", &fields)
                        .map_err(|_| CommandError::StorageUnavailable)?;
                }
                let entry = self.monitoring.entries.entry(id.into()).or_default();
                entry.group = provider.as_str().into();
                // Keep scheduled adapters Running so the next valid response clears SourceChanged,
                // and preserve confirmed SignInRequired until reconnect (OU-MON-011).
                if !entry.auth_required_confirmed {
                    entry.issue = Some(MonitoringIssue::SourceChanged);
                }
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
            O::Offline => {
                self.commit_cli_connection_state(id, home_ref, ProfileConnectionState::Offline)?;
                self.monitoring.entries.entry(id.into()).or_default().group =
                    provider.as_str().into();
                Ok(multi_provider::ProviderRefreshResult {
                    profile_id: id.into(),
                    provider: provider.as_str(),
                    status: "error",
                    message: "Provider could not be reached.".into(),
                    quota: None,
                })
            }
            O::Transient => {
                self.clear_initial_auth_required(id, home_ref)?;
                self.monitoring.entries.entry(id.into()).or_default().group =
                    provider.as_str().into();
                Ok(multi_provider::ProviderRefreshResult {
                    profile_id: id.into(),
                    provider: provider.as_str(),
                    status: "error",
                    message: "Provider could not be reached.".into(),
                    quota: None,
                })
            }
        }
    }

    fn clear_initial_auth_required(
        &mut self,
        id: &str,
        home_ref: &str,
    ) -> Result<(), CommandError> {
        let sign_in_confirmed = self
            .monitoring
            .entries
            .get(id)
            .is_some_and(|e| e.auth_required_confirmed);
        let was_auth_required = !sign_in_confirmed
            && self
                .storage
                .as_ref()
                .and_then(|s| s.list_profiles().ok())
                .is_some_and(|profiles| {
                    profiles.iter().any(|p| {
                        p.id == id
                            && p.connection_state == ProfileConnectionState::AuthenticationRequired
                    })
                });
        if was_auth_required {
            self.commit_cli_connection_state(id, home_ref, ProfileConnectionState::Error)?;
        }
        Ok(())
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
        let home = self.managed_home(id)?;
        let saved = ProfileVault::open(id).and_then(|v| {
            if matches!(v.load(), Err(VaultError::Unavailable)) {
                return Err(VaultError::Unavailable);
            }
            expect_saved_key(&home).map_err(|_| VaultError::Unavailable)?;
            match v.save(&value) {
                Err(VaultError::InvalidKey) => {
                    v.remove()?;
                    v.save(&value)
                }
                other => other,
            }
        });
        match saved {
            Ok(()) => {
                self.connections.memory.remove(id);
            }
            Err(VaultError::Unavailable) => {
                self.connections.memory.insert(id.into(), value);
            }
            Err(_) => return Err(CommandError::StorageUnavailable),
        }
        Ok(())
    }

    fn managed_home(&mut self, id: &str) -> Result<PathBuf, CommandError> {
        let storage = self.storage.as_mut().ok_or(CommandError::WorkspaceLocked)?;
        let revision = storage
            .restore_state()
            .map_err(|_| CommandError::ProfileUnavailable)?
            .revision;
        let reference = storage
            .restore_home_mappings(&revision)
            .map_err(|_| CommandError::ProfileUnavailable)?
            .into_iter()
            .find(|home| home.profile_id == id)
            .ok_or(CommandError::ProfileUnavailable)?
            .managed_home_reference;
        validate_profile_id(&reference)?;
        Ok(self.directory.join("profiles").join(reference))
    }

    /// Removes the saved key whatever the connection state is (OU-SRC-007). An error means that a
    /// key may still be in the store.
    pub(super) fn forget_credential(&mut self, id: &str, provider: P) -> Result<(), CommandError> {
        if !keeps_own_secret(provider) {
            return Ok(());
        }
        let home = self.managed_home(id)?;
        if !has_no_saved_key(&home) {
            ProfileVault::open(id)
                .and_then(|vault| vault.remove())
                .map_err(|_| CommandError::ProviderCredentialStoreUnavailable)?;
            note_no_saved_key(&home);
        }
        self.connections.memory.remove(id);
        self.connections.device_flows.remove(id);
        if self
            .connections
            .device
            .as_ref()
            .is_some_and(|(owner, _)| owner == id)
        {
            self.connections.device = None;
        }
        self.monitoring.forget_manual_start(id);
        Ok(())
    }

    #[cfg(unix)]
    pub(super) fn forget_all_credentials(&mut self) -> Result<(), CommandError> {
        let profiles = self
            .storage
            .as_ref()
            .ok_or(CommandError::WorkspaceLocked)?
            .list_profiles()
            .map_err(profile_error)?;
        for profile in profiles {
            self.forget_credential(&profile.id, profile.provider)?;
        }
        Ok(())
    }

    fn add_key(&mut self, label: &str, key: Zeroizing<Vec<u8>>) -> Result<String, CommandError> {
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
        Ok(id)
    }

    fn prepare_key_read(&self, id: &str, home_ref: String) -> Result<DirectFetch, CommandError> {
        Ok(DirectFetch::Key {
            endpoint: self
                .connections
                .endpoint
                .ok_or(CommandError::ProviderUnsupported)?,
            key: self.credential(id)?,
            home_ref,
        })
    }

    fn save_key_reading(
        &mut self,
        id: &str,
        home_ref: &str,
        used: u8,
    ) -> Result<multi_provider::ProviderRefreshResult, CommandError> {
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
        let quota = self.commit_cli_quota(id, P::FixtureApi, home_ref, parsed, None)?;
        self.monitoring.readings_changed();
        Ok(refresh_result(
            id,
            P::FixtureApi,
            "saved",
            "Quota updated.",
            quota,
        ))
    }

    /// Takes a place at the gate. The read takes its slot when it has its turn.
    fn begin_direct_read(&mut self, id: &str, provider: P) -> Result<DirectRead, CommandError> {
        if self.cli_profile_context(id)?.0 != provider {
            return Err(CommandError::InvalidArguments);
        }
        let manifest = openusage_locallogs::capabilities::provider_adapter(provider.as_str());
        let scheduled = manifest
            .as_ref()
            .is_none_or(|manifest| manifest.schedule != "manual");
        self.monitoring.set_group(
            id,
            provider.as_str(),
            manifest.as_ref().map_or(Duration::ZERO, adapter_floor),
        );
        if !self.monitoring.refresh_ready(id, scheduled) {
            return Err(CommandError::ProviderRefreshCooldown);
        }
        if self.monitoring.direct_active(id) {
            return Err(CommandError::ProviderCollectionInProgress);
        }
        // Refuses at once if the profile is busy or both slots are taken.
        drop(self.provider.reserve_adapter(id)?);
        if !self.monitoring.gate.request(provider.as_str(), id) {
            return Err(CommandError::ProviderCollectionInProgress);
        }
        let active = Arc::new(());
        self.monitoring
            .direct
            .insert(id.into(), Arc::downgrade(&active));
        Ok(DirectRead {
            id: id.into(),
            provider,
            turn: self.monitoring.gate.turn(id),
            active,
            slot: None,
        })
    }

    /// A read that still waits at the gate does not count.
    pub fn direct_read_running(&self) -> bool {
        self.monitoring.direct_with_turn() > 0
    }

    fn require_direct_read(&self, read: &DirectRead) -> Result<(), CommandError> {
        if self
            .monitoring
            .direct
            .get(&read.id)
            .is_some_and(|active| active.ptr_eq(&Arc::downgrade(&read.active)))
        {
            Ok(())
        } else {
            Err(CommandError::ProviderCollectionCancelled)
        }
    }

    pub(super) fn require_codex_enabled(&self) -> Result<(), CommandError> {
        if self.direct_provider_enabled(P::Codex) {
            Ok(())
        } else {
            Err(CommandError::ProviderDisabled)
        }
    }

    fn direct_provider_enabled(&self, provider: P) -> bool {
        openusage_locallogs::capabilities::provider_adapter(provider.as_str())
            .is_none_or(|manifest| self.adapter_enabled(&manifest.id))
    }

    /// Checks eligibility again, because the profile can change while the read waits.
    fn dispatch_direct_read(&mut self, read: &mut DirectRead) -> Result<DirectStep, CommandError> {
        self.require_direct_read(read)?;
        if !self.direct_provider_enabled(read.provider) {
            return Ok(DirectStep::Done(Box::new(disabled_result(
                &read.id,
                read.provider,
            ))));
        }
        read.slot = Some(self.provider.reserve_adapter(&read.id)?);
        let (provider, _, _, home_ref) = self.cli_profile_context(&read.id)?;
        let fetch = if provider != read.provider {
            return Err(CommandError::ProviderCollectionCancelled);
        } else if provider == P::FixtureApi {
            self.prepare_key_read(&read.id, home_ref)?
        } else {
            match self.prepare_adapter_read(&read.id, provider)? {
                Some(read) => DirectFetch::Adapter(read),
                None => {
                    return Ok(DirectStep::Done(Box::new(sign_in_result(
                        &read.id, provider,
                    ))));
                }
            }
        };
        let started = read
            .turn
            .dispatch()
            .ok_or(CommandError::ProviderCollectionCancelled)?;
        self.monitoring.started(&read.id, started, true);
        Ok(DirectStep::Fetch(fetch))
    }

    fn finish_direct_read(
        &mut self,
        read: &DirectRead,
        fetched: DirectFetched,
    ) -> Result<multi_provider::ProviderRefreshResult, CommandError> {
        if let DirectFetched::Adapter { outcome, .. } = &fetched {
            self.record_limits(&read.id, outcome);
        }
        self.require_direct_read(read)?;
        if !self.direct_provider_enabled(read.provider) {
            return Ok(disabled_result(&read.id, read.provider));
        }
        let (provider, _, _, current_home) = self.cli_profile_context(&read.id)?;
        let home_ref = match &fetched {
            DirectFetched::Adapter { home_ref, .. } | DirectFetched::Key { home_ref, .. } => {
                home_ref
            }
        };
        if provider != read.provider || current_home != *home_ref {
            return Err(CommandError::ProviderCollectionCancelled);
        }
        match fetched {
            DirectFetched::Adapter {
                home_ref,
                observed,
                outcome,
            } => {
                self.apply_adapter_outcome(&read.id, provider, &home_ref, &observed, *outcome, true)
            }
            DirectFetched::Key { home_ref, used } => {
                self.save_key_reading(&read.id, &home_ref, used?)
            }
        }
    }

    pub fn start_device(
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
        self.commit_cli_connection_state(id, &home, ProfileConnectionState::Connected)?;
        self.set_profile_paused_persisted(id, false)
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
