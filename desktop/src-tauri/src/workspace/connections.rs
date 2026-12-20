//! Secrets for sign-ins that OpenUsage owns. Provider-managed CLIs never use this vault.
use super::*;
use openusage_keys::{ProfileVault, VaultError};
use openusage_storage::{ProfileProvider as P, QuotaLimit, QuotaWindow};
use std::{
    collections::BTreeMap,
    io::{Read, Write},
    net::{Ipv4Addr, SocketAddrV4, TcpStream},
    time::{Duration, Instant},
};

#[derive(Default)]
pub(super) struct Connections {
    endpoint: Option<SocketAddrV4>,
    memory: BTreeMap<String, Zeroizing<Vec<u8>>>,
    device: Option<(String, provider::multi::CliLoginLease)>,
    last_start: BTreeMap<String, Instant>,
    pub(super) sent: Vec<String>,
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
        if !matches!(provider, P::FixtureApi | P::FixtureDevice) {
            return Ok(());
        }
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
