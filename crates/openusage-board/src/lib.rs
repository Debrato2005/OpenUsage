//! Bounded opt-in leaderboard transport and serialized OS enrollment.
pub mod adapter_http;
mod configuration;
mod departure;
mod device;
mod enrollment;
mod leagues;
mod protocol;
mod session;
mod transport;
mod weather;
pub use weather::{WeatherGroup, WeatherReport, WeatherVote};

pub use configuration::ClientContext;
pub use departure::{DepartureError, DepartureReceipt, DepartureSession, LocalCredentialState};
pub use device::{DeviceFlow, PollOutcome};
pub use enrollment::Enrollment;
pub use leagues::{
    Invitation, InviteCode, InvitePreview, LeagueId, LeagueMember, LeagueName, LeagueRefusal,
    LeagueStandings, LeagueSummary, MemberAction, ReportReason, Week, valid_text,
};
pub use protocol::{
    ApprovedSyncBody, AuthenticatedDeparture, DeviceId, FieldBin, GithubToken, Joined, Metric,
    OwnRank, Period, RankEntry, ServiceToken, Standings,
};
pub use session::{EnrollmentSession, EnrollmentStatus, SessionError, remove_saved_device_id};

use std::{fmt, time::Duration};

/// Safe failure classes. No foreign error, response body or credential is retained.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Error {
    Unconfigured,
    InvalidConfiguration,
    InvalidRequest,
    RequestTooLarge,
    ResponseTooLarge,
    UnexpectedResponse,
    Transport,
    Timeout,
    RedirectRefused,
    PollTooEarly { retry_at: Duration },
    ClockWentBackwards,
    FlowFinished,
    NotJoined,
    GithubRefused,
    RateLimited,
    TooManyDevices,
    ServiceUnavailable,
    Refused,
    League(LeagueRefusal),
}
impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::Unconfigured => "The leaderboard is not configured in this build.",
            Self::InvalidConfiguration => "The leaderboard build configuration is invalid.",
            Self::InvalidRequest => "The leaderboard request is invalid.",
            Self::RequestTooLarge => "The leaderboard request exceeds 64 KiB.",
            Self::ResponseTooLarge => "The leaderboard response exceeds 64 KiB.",
            Self::UnexpectedResponse => "The remote response does not match the expected contract.",
            Self::Transport => "The secure request failed.",
            Self::Timeout => "The request exceeded its time limit.",
            Self::RedirectRefused => {
                "The remote endpoint returned a redirect. No redirect was followed."
            }
            Self::PollTooEarly { .. } => "Wait until the next permitted authorization poll.",
            Self::ClockWentBackwards => "Authorization requires a monotonic clock.",
            Self::FlowFinished => {
                "This authorization flow is finished. Start a new flow explicitly."
            }
            Self::NotJoined => "The service token is absent or no longer accepted.",
            Self::GithubRefused => "GitHub refused authorization.",
            Self::RateLimited => "The service rate limit was reached.",
            Self::TooManyDevices => "The account reached the service device limit.",
            Self::ServiceUnavailable => "The leaderboard service is unavailable.",
            Self::Refused => "The service refused the request.",
            Self::League(_) => "The service refused the league request.",
        })
    }
}
impl std::error::Error for Error {}

/// Configuration comes only from explicit build settings. Missing settings stay inert.
/// Requests are synchronous. Callers must keep them off an interactive UI thread.
pub struct BoardClient {
    transport: Option<transport::Transport>,
}
impl fmt::Debug for BoardClient {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("BoardClient")
            .field("configured", &self.is_configured())
            .finish()
    }
}
impl BoardClient {
    pub fn from_build_config() -> Result<Self, Error> {
        match (
            option_env!("OPENUSAGE_BOARD_ORIGIN"),
            option_env!("OPENUSAGE_GITHUB_OAUTH_CLIENT_ID"),
        ) {
            (Some(origin), Some(client_id)) if !origin.is_empty() && !client_id.is_empty() => {
                Ok(Self {
                    transport: Some(transport::Transport::production(origin, client_id)?),
                })
            }
            _ => Ok(Self { transport: None }),
        }
    }
    /// Private native acceptance only. HTTPS, hostname checks, and loopback bounds stay active.
    #[cfg(feature = "native-test")]
    pub fn for_native_fixture(origin: &str, certificate: &[u8]) -> Result<Self, Error> {
        let mut transport = transport::Transport::production(origin, "synthetic-native-client")?;
        if !matches!(transport.origin.host_str(), Some("127.0.0.1" | "[::1]")) {
            return Err(Error::InvalidConfiguration);
        }
        transport.github_device = transport
            .origin
            .join("login/device/code")
            .map_err(|_| Error::InvalidConfiguration)?;
        transport.github_poll = transport
            .origin
            .join("login/oauth/access_token")
            .map_err(|_| Error::InvalidConfiguration)?;
        let certificate =
            reqwest::Certificate::from_pem(certificate).map_err(|_| Error::InvalidConfiguration)?;
        transport.client = transport::client_builder()
            .add_root_certificate(certificate)
            .build()
            .map_err(|_| Error::InvalidConfiguration)?;
        Ok(Self {
            transport: Some(transport),
        })
    }
    pub fn is_configured(&self) -> bool {
        self.transport.is_some()
    }
    pub fn service_origin(&self) -> Option<&str> {
        self.transport.as_ref().map(|t| t.origin.as_str())
    }
    fn transport(&self) -> Result<&transport::Transport, Error> {
        self.transport.as_ref().ok_or(Error::Unconfigured)
    }

    /// The GitHub token is consumed and dropped after this one request.
    pub fn join(&self, github: GithubToken, device_id: &DeviceId) -> Result<Joined, Error> {
        self.transport()?.join(github, device_id, true)
    }
    /// A league-only join. A new account stays off public Rank; an existing one keeps its choice.
    pub fn join_unlisted(
        &self,
        github: GithubToken,
        device_id: &DeviceId,
    ) -> Result<Joined, Error> {
        self.transport()?.join(github, device_id, false)
    }
    /// Sends the approved original bytes. It never rebuilds or normalizes the payload.
    pub fn sync(&self, token: &ServiceToken, body: &ApprovedSyncBody) -> Result<u16, Error> {
        self.transport()?.sync(token, body)
    }
    pub fn leave(&self, token: &ServiceToken) -> Result<(), Error> {
        self.transport()?.leave(token)
    }
    /// Fresh authorization can leave without creating or consuming a device slot.
    /// The optional service token is only a witness for safe local credential cleanup.
    pub fn leave_with_github(
        &self,
        github: GithubToken,
        local: Option<&ServiceToken>,
    ) -> Result<AuthenticatedDeparture, Error> {
        self.transport()?.leave_with_github(github, local)
    }
    pub fn own_rank(
        &self,
        token: &ServiceToken,
        period: Period,
        metric: Metric,
    ) -> Result<OwnRank, Error> {
        self.transport()?.own_rank(token, period, metric)
    }
    pub fn standings(&self, period: Period, metric: Metric) -> Result<Standings, Error> {
        self.transport()?.standings(period, metric)
    }
    /// Community Weather: one yes or no per group for the current three-hour block.
    pub fn weather_vote(&self, token: &ServiceToken, votes: &[WeatherVote]) -> Result<(), Error> {
        self.transport()?.weather_vote(token, votes)
    }
    /// The published share for one group. The request has no token.
    pub fn weather(&self, group: &WeatherGroup) -> Result<WeatherReport, Error> {
        self.transport()?.weather(group)
    }
}

#[cfg(test)]
mod tests;
