//! Private website sync. One owned worker runs GitHub sign-in, uploads and website refresh
//! requests. HTTP never runs under the workspace lock, and no credential crosses IPC.
use crate::{
    Request, WorkspaceService, arguments,
    clock::{self, Moment},
    workspace::Workspace,
};
use openusage_board::{ClientContext, PollOutcome};
use openusage_storage::{
    LogConsent, Storage,
    private_sync::{
        BuildError, LocalSyncError, MAX_SNAPSHOT_LEAGUES, SharedSource, SnapshotLeague,
        SnapshotLeagueMember,
    },
};
use openusage_sync::{DesktopCredential, Error as SyncError, PrivateSyncClient};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeSet,
    sync::{Arc, Condvar, Mutex, MutexGuard},
    thread::JoinHandle,
    time::{Duration, Instant},
};
use uuid::Uuid;
use zeroize::Zeroizing;

/// A new snapshot at most this often while the desktop runs.
const UPLOAD_INTERVAL: Duration = Duration::from_secs(300);
/// How often a linked desktop asks the service for website refresh requests.
const REFRESH_POLL: Duration = Duration::from_secs(30);
/// The same while no window is open (SC-063).
const CLOSED_REFRESH_POLL: Duration = Duration::from_secs(60);
/// Initial backed-off interval (strictly > 60s) when zero browser sockets are open.
const IDLE_STATE_POLL_BASE_MS: u64 = 120_000;
const IDLE_STATE_POLL_STEP_MS: u64 = 60_000;
const IDLE_STATE_POLL_MAX_MS: u64 = 240_000;
const FIRST_BACKOFF_MS: u64 = 30_000;
const MAX_BACKOFF_MS: u64 = 3_600_000;

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Issue {
    Unavailable,
    InvalidArguments,
    WorkspaceLocked,
    Busy,
    Stopped,
    Unconfigured,
    #[cfg_attr(target_os = "linux", allow(dead_code))]
    Unsupported,
    NotLinked,
    AlreadyLinked,
    AuthorizationDenied,
    AuthorizationExpired,
    NotAuthorized,
    RateLimited,
    TooManyDesktops,
    RemoteUnavailable,
    RemoteRefused,
    SaveFailed,
    TooLarge,
    InvalidData,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
enum LinkState {
    NotLinked,
    Linking,
    Linked,
    Paused,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Challenge {
    user_code: String,
    verification_uri: &'static str,
    expires_in_seconds: u32,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
enum RefreshResult {
    Ran,
    Deferred,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct RefreshNote {
    result: RefreshResult,
    at_ms: u64,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct View {
    configured: bool,
    state: LinkState,
    authorizing: Option<Challenge>,
    last_sync_at_ms: Option<u64>,
    pending: bool,
    retry_at_ms: Option<u64>,
    browsers: Option<Vec<String>>,
    issue: Option<Issue>,
    last_refresh: Option<RefreshNote>,
    sharing: Option<Sharing>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SharedChoice {
    id: String,
    label: String,
    shared: bool,
}

/// What a linked desktop may send. Nothing uploads until `reviewed` is true.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Sharing {
    reviewed: bool,
    accounts: Vec<SharedChoice>,
    tools: Vec<SharedChoice>,
    /// The Rank account's league standings for the current week.
    leagues: bool,
}

/// Active accounts and consented tools, each with whether this link shares it.
fn sharing(
    storage: &Storage,
    reviewed: bool,
    excluded: &BTreeSet<SharedSource>,
) -> Result<Sharing, Issue> {
    let accounts = storage
        .list_profiles()
        .map_err(|_| Issue::InvalidData)?
        .into_iter()
        .filter(|profile| !profile.archived)
        .map(|profile| SharedChoice {
            shared: SharedSource::Account(profile.id.clone()).is_shared(excluded),
            id: profile.id,
            label: profile.label,
        })
        .collect();
    let granted: BTreeSet<String> = storage
        .log_sources()
        .map_err(|_| Issue::InvalidData)?
        .into_iter()
        .filter(|source| source.consent == LogConsent::Granted)
        .map(|source| source.tool)
        .collect();
    let mut tools: Vec<(u8, SharedChoice)> = granted
        .into_iter()
        .filter_map(|id| {
            let tool = openusage_locallogs::tools::tool(&id)?;
            Some((
                tool.order,
                SharedChoice {
                    shared: SharedSource::Tool(id.clone()).is_shared(excluded),
                    label: tool.name.clone(),
                    id,
                },
            ))
        })
        .collect();
    tools.sort_by_key(|(order, _)| *order);
    Ok(Sharing {
        reviewed,
        accounts,
        tools: tools.into_iter().map(|(_, choice)| choice).collect(),
        leagues: SharedSource::Leagues.is_shared(excluded),
    })
}

const UPLOAD_KEEPALIVE_MS: u64 = 7 * 86_400_000;

#[derive(Default)]
struct Control {
    stopping: bool,
    closed: bool,
    link_requested: bool,
    cancel: bool,
    linking: bool,
    challenge: Option<Challenge>,
    sync_requested: bool,
    issue: Option<Issue>,
    browsers: Option<Vec<String>>,
    last_refresh: Option<RefreshNote>,
    backoff_ms: u64,
    last_content_digest: Option<[u8; 32]>,
    last_uploaded_at_ms: Option<u64>,
    /// Cached weekly league standings from the last accepted upload (`Some(None)` if unavailable).
    /// `None` means no value has been cached in this process yet.
    last_leagues: Option<Option<Vec<SnapshotLeague>>>,
    link_expires_at_ms: Option<u64>,
    next_browsers_check_ms: Option<u64>,
    idle_poll_ms: u64,
    retry_at_ms: Option<u64>,
    /// Live open-socket count reported by services supporting `open-browsers`, or `None` for legacy peers.
    open_browsers: Option<u32>,
    /// True after Stop all sharing failed to revoke remotely; blocks all outbound polls until resolved.
    stop_pending: bool,
}

impl Control {
    fn update_presence(&mut self, count: Option<u32>, at_ms: u64) {
        self.open_browsers = count;
        if count == Some(0) {
            let delay = if self.idle_poll_ms == 0 {
                IDLE_STATE_POLL_BASE_MS
            } else {
                self.idle_poll_ms
                    .saturating_add(IDLE_STATE_POLL_STEP_MS)
                    .min(IDLE_STATE_POLL_MAX_MS)
            };
            self.idle_poll_ms = delay;
            self.next_browsers_check_ms = Some(at_ms.saturating_add(delay));
        } else {
            self.idle_poll_ms = 0;
            self.next_browsers_check_ms = None;
        }
    }
}

/// What this worker knows about the service, for the next program of this process.
#[derive(Deserialize, Serialize)]
pub struct Session {
    next_upload: Moment,
    backoff_ms: u64,
    last_content_digest: Option<[u8; 32]>,
    last_uploaded_at_ms: Option<u64>,
    link_expires_at_ms: Option<u64>,
    browsers: Option<Vec<String>>,
    open_browsers: Option<u32>,
    last_refresh: Option<RefreshNote>,
    issue: Option<Issue>,
}

struct Shared {
    control: Mutex<Control>,
    signal: Condvar,
    /// Serializes requests that change remote or local sync state.
    network: Mutex<()>,
    client: Option<PrivateSyncClient>,
    next_upload: Mutex<Instant>,
}

pub struct Worker {
    shared: Arc<Shared>,
    thread: Mutex<Option<JoinHandle<()>>>,
}

type SharedWorkspace = Arc<Mutex<Option<Workspace>>>;

fn remote_issue(error: SyncError) -> Issue {
    match error {
        SyncError::InvalidOrigin => Issue::Unconfigured,
        SyncError::InvalidRequest => Issue::InvalidArguments,
        SyncError::Transport
        | SyncError::Timeout
        | SyncError::RedirectRefused
        | SyncError::ResponseTooLarge
        | SyncError::UnexpectedResponse
        | SyncError::ServiceUnavailable => Issue::RemoteUnavailable,
        SyncError::NotAuthorized => Issue::NotAuthorized,
        SyncError::GithubRefused => Issue::AuthorizationDenied,
        SyncError::RateLimited => Issue::RateLimited,
        SyncError::TooManyDesktops => Issue::TooManyDesktops,
        SyncError::WrongEpoch
        | SyncError::RevisionConflict
        | SyncError::MultipartUnsupported
        | SyncError::Refused => Issue::RemoteRefused,
    }
}

fn now_ms() -> u64 {
    u64::try_from(jiff::Timestamp::now().as_millisecond()).unwrap_or(1)
}

fn clock_now_timestamp(workspace: &SharedWorkspace) -> jiff::Timestamp {
    if let Ok(guard) = workspace.lock()
        && let Some(ws) = guard.as_ref()
        && ws.driven_by_clock()
        && let Ok(dur) = ws.wall_time().duration_since(std::time::UNIX_EPOCH)
        && let Ok(ts) = jiff::Timestamp::new(dur.as_secs() as i64, dur.subsec_nanos() as i32)
    {
        return ts;
    }
    jiff::Timestamp::now()
}

fn clock_now_ms(workspace: &SharedWorkspace) -> u64 {
    u64::try_from(clock_now_timestamp(workspace).as_millisecond())
        .unwrap_or(1)
        .max(1)
}

fn workspace_mode(workspace: &SharedWorkspace) -> (bool, bool) {
    workspace
        .lock()
        .ok()
        .and_then(|guard| guard.as_ref().map(|ws| (true, ws.driven_by_clock())))
        .unwrap_or((false, false))
}

fn ready_for_background(workspace: &SharedWorkspace) -> bool {
    let (open, clock_driven) = workspace_mode(workspace);
    open && !clock_driven
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|p| p.into_inner())
}

/// Reads the saved enrollment as a credential, without holding the lock afterward.
fn credential(workspace: &SharedWorkspace) -> Result<(DesktopCredential, u64, bool), Issue> {
    let guard = workspace.lock().map_err(|_| Issue::Unavailable)?;
    let storage = guard
        .as_ref()
        .and_then(Workspace::private_sync_storage)
        .ok_or(Issue::WorkspaceLocked)?;
    let state = storage
        .private_sync_enrollment()
        .map_err(|_| Issue::Unavailable)?
        .ok_or(Issue::NotLinked)?;
    let id = state.key().device_id();
    let epoch = state.key().browser_link_key().0;
    let credential =
        DesktopCredential::restore(state.origin(), id, Zeroizing::new(state.token().to_owned()))
            .map_err(|_| Issue::InvalidData)?;
    Ok((credential, epoch, state.enabled))
}

fn stop_pending(workspace: &SharedWorkspace) -> bool {
    workspace
        .lock()
        .ok()
        .and_then(|guard| guard.as_ref().map(Workspace::private_sync_stop_pending))
        .unwrap_or(true)
}

fn rank_leave_pending(workspace: &SharedWorkspace) -> bool {
    workspace
        .lock()
        .ok()
        .and_then(|guard| guard.as_ref().map(Workspace::rank_leave_pending))
        .unwrap_or(true)
}

fn with_storage<T>(
    workspace: &SharedWorkspace,
    operation: impl FnOnce(&mut openusage_storage::Storage) -> Result<T, Issue>,
) -> Result<T, Issue> {
    let mut guard = workspace.lock().map_err(|_| Issue::Unavailable)?;
    let storage = guard
        .as_mut()
        .and_then(Workspace::private_sync_storage_mut)
        .ok_or(Issue::WorkspaceLocked)?;
    operation(storage)
}

fn local_issue(error: LocalSyncError) -> Issue {
    match error {
        LocalSyncError::Inactive => Issue::NotLinked,
        LocalSyncError::Pending | LocalSyncError::Stale => Issue::Busy,
        LocalSyncError::Invalid | LocalSyncError::RevisionExhausted => Issue::InvalidData,
        LocalSyncError::Unavailable => Issue::Unavailable,
    }
}

/// Moves this desktop to the service's current key epoch. Every browser then needs a new link.
fn follow_epoch(
    shared: &Shared,
    workspace: &SharedWorkspace,
    credential: &DesktopCredential,
    current: u64,
) -> Result<(), Issue> {
    let client = shared.client.as_ref().ok_or(Issue::Unconfigured)?;
    let state = client.desktop_state(credential).map_err(remote_issue)?;
    let browsers: Vec<String> = state
        .browsers
        .iter()
        .map(|browser| browser.browser_id.to_string())
        .collect();
    let has_browsers = !browsers.is_empty();
    let at_ms = clock_now_ms(workspace);
    {
        let mut control = lock(&shared.control);
        control.browsers = Some(browsers);
        control.update_presence(state.open_browsers, at_ms);
        if has_browsers {
            control.link_expires_at_ms = None;
        }
    }
    let required = state.key_epoch.get();
    if required > current {
        with_storage(workspace, |storage| {
            storage
                .rotate_private_sync_key(credential.device_id(), current, required)
                .map_err(local_issue)
        })?;
        let mut control = lock(&shared.control);
        control.last_content_digest = None;
        control.last_uploaded_at_ms = None;
        control.last_leagues = None;
        control.link_expires_at_ms = None;
        control.next_browsers_check_ms = None;
        control.idle_poll_ms = 0;
        control.retry_at_ms = None;
    }
    Ok(())
}

impl Worker {
    #[cfg(test)]
    pub(crate) fn start(
        workspace: SharedWorkspace,
        scanner: Arc<crate::local_logs::LocalLogWorker>,
    ) -> Self {
        Self::start_with_wake(workspace, scanner, Arc::new(|| {}))
    }

    #[allow(dead_code)]
    pub(crate) fn start_with_wake(
        workspace: SharedWorkspace,
        scanner: Arc<crate::local_logs::LocalLogWorker>,
        wake_monitoring: Arc<dyn Fn() + Send + Sync>,
    ) -> Self {
        Self::resume(workspace, scanner, wake_monitoring, None, false)
    }

    /// `closed` is true for the program that runs while no window is open.
    pub(crate) fn resume(
        workspace: SharedWorkspace,
        scanner: Arc<crate::local_logs::LocalLogWorker>,
        wake_monitoring: Arc<dyn Fn() + Send + Sync>,
        session: Option<Session>,
        closed: bool,
    ) -> Self {
        let client = PrivateSyncClient::from_build_config().ok().flatten();
        let refresh_poll = if closed {
            CLOSED_REFRESH_POLL
        } else {
            REFRESH_POLL
        };
        let mut first_upload = Instant::now();
        let mut control = Control::default();
        if let Some(session) = session {
            let now = clock::now();
            first_upload += session
                .next_upload
                .restore(now)
                .saturating_duration_since(now);
            control = Control {
                backoff_ms: session.backoff_ms,
                last_content_digest: session.last_content_digest,
                last_uploaded_at_ms: session.last_uploaded_at_ms,
                link_expires_at_ms: session.link_expires_at_ms,
                browsers: session.browsers,
                last_refresh: session.last_refresh,
                issue: session.issue,
                ..Control::default()
            };
            control.update_presence(session.open_browsers, now_ms());
        }
        let shared = Arc::new(Shared {
            control: Mutex::new(control),
            signal: Condvar::new(),
            network: Mutex::new(()),
            client,
            next_upload: Mutex::new(first_upload),
        });
        let owned = shared.clone();
        let thread = std::thread::spawn(move || {
            let mut next_upload = first_upload;
            let mut next_refresh_poll = Instant::now();
            loop {
                *lock(&owned.next_upload) = next_upload;
                let (workspace_open, clock_driven) = workspace_mode(&workspace);
                let background_ready = workspace_open && !clock_driven;
                let (link, forced, stale_sync) = {
                    let control = lock(&owned.control);
                    let wait = if clock_driven {
                        Duration::from_millis(50)
                    } else if !workspace_open {
                        // Avoid waking every 50 ms when workspace setup fails for the session (S2).
                        refresh_poll
                    } else {
                        let due = next_upload.min(next_refresh_poll);
                        due.saturating_duration_since(Instant::now())
                    };
                    let (mut control, _) = owned
                        .signal
                        .wait_timeout_while(control, wait, |state| {
                            !state.stopping
                                && !state.link_requested
                                && (clock_driven || !state.sync_requested)
                        })
                        .unwrap_or_else(|p| p.into_inner());
                    if control.stopping {
                        break;
                    }
                    let link = std::mem::take(&mut control.link_requested);
                    // Preserve sync_requested across the closed-at-launch -> open transition so
                    // sync_private_now wakes immediately instead of sleeping refresh_poll (OU-SYNC-007).
                    let (forced, stale_sync) = if !background_ready {
                        (false, control.sync_requested)
                    } else {
                        (std::mem::take(&mut control.sync_requested), false)
                    };
                    (link, forced, stale_sync)
                };
                if owned.client.is_none() {
                    next_upload = Instant::now() + UPLOAD_INTERVAL;
                    next_refresh_poll = next_upload;
                    continue;
                }
                if link {
                    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                        run_link(&owned, &workspace)
                    }))
                    .unwrap_or(Err(Issue::Unavailable));
                    let mut control = lock(&owned.control);
                    control.linking = false;
                    control.challenge = None;
                    control.cancel = false;
                    control.issue = result.err();
                    if control.issue.is_none() && ready_for_background(&workspace) {
                        next_upload = Instant::now();
                    }
                    owned.signal.notify_all();
                    continue;
                }
                if stale_sync {
                    let (open, clock) = workspace_mode(&workspace);
                    if !open && !clock {
                        lock(&owned.control).sync_requested = false;
                    }
                    continue;
                }
                if !ready_for_background(&workspace) {
                    continue;
                }
                let now = Instant::now();
                if now >= next_refresh_poll {
                    next_refresh_poll = now + refresh_poll;
                    let refresh = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                        poll_refresh(&owned, &workspace, &scanner, wake_monitoring.as_ref())
                    }))
                    .unwrap_or(false);
                    if refresh {
                        // The collection and scan finish first. Then the next pass uploads.
                        next_upload = now + Duration::from_secs(45);
                    }
                }
                if forced || now >= next_upload {
                    let wait = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                        run_upload(&owned, &workspace, forced)
                    }))
                    .unwrap_or(UPLOAD_INTERVAL);
                    next_upload = Instant::now() + wait;
                }
            }
            let mut control = lock(&owned.control);
            control.closed = true;
            owned.signal.notify_all();
        });
        Self {
            shared,
            thread: Mutex::new(Some(thread)),
        }
    }

    pub(crate) fn origin(&self) -> Option<&str> {
        self.shared.client.as_ref().map(PrivateSyncClient::origin)
    }

    /// No sign-in, upload or other request runs or waits.
    pub(crate) fn idle(&self) -> bool {
        let control = lock(&self.shared.control);
        !control.linking
            && !control.link_requested
            && !control.sync_requested
            && self.shared.network.try_lock().is_ok()
    }

    pub(crate) fn session(&self) -> Session {
        let ahead = lock(&self.shared.next_upload).saturating_duration_since(Instant::now());
        let now = clock::now();
        let control = lock(&self.shared.control);
        Session {
            next_upload: Moment::save(now + ahead, now),
            backoff_ms: control.backoff_ms,
            last_content_digest: control.last_content_digest,
            last_uploaded_at_ms: control.last_uploaded_at_ms,
            link_expires_at_ms: control.link_expires_at_ms,
            browsers: control.browsers.clone(),
            open_browsers: control.open_browsers,
            last_refresh: control.last_refresh.clone(),
            issue: control.issue,
        }
    }

    fn view(&self, workspace: &SharedWorkspace) -> Result<View, Issue> {
        let configured = self.shared.client.is_some();
        let saved = {
            let mut guard = workspace.lock().map_err(|_| Issue::Unavailable)?;
            let storage = guard
                .as_mut()
                .and_then(Workspace::private_sync_storage_mut)
                .ok_or(Issue::WorkspaceLocked)?;
            match storage.private_sync_enrollment() {
                Ok(Some(state)) => {
                    let sharing = sharing(storage, state.reviewed, &state.excluded)?;
                    let pending = storage.pending_private_sync().ok().flatten();
                    Some((
                        state.enabled,
                        state.last_sync_at_ms,
                        pending.is_some(),
                        pending.and_then(|p| p.retry_at_ms),
                        sharing,
                    ))
                }
                Ok(None) => None,
                Err(_) => return Err(Issue::InvalidData),
            }
        };
        let control = lock(&self.shared.control);
        let state = match saved {
            _ if control.linking => LinkState::Linking,
            Some((true, ..)) => LinkState::Linked,
            Some((false, ..)) => LinkState::Paused,
            None => LinkState::NotLinked,
        };
        let linked = saved.is_some();
        let (last_sync_at_ms, pending, retry_at_ms, sharing) = saved
            .map(|(_, last, pending, retry, sharing)| (last, pending, retry, Some(sharing)))
            .unwrap_or((None, false, None, None));
        Ok(View {
            configured,
            state,
            authorizing: control.challenge.clone(),
            last_sync_at_ms,
            pending,
            retry_at_ms: retry_at_ms.or(control.retry_at_ms),
            browsers: if linked {
                control.browsers.clone()
            } else {
                None
            },
            issue: control.issue,
            last_refresh: control.last_refresh.clone(),
            sharing,
        })
    }

    fn begin_link(&self) -> Result<(), Issue> {
        if self.shared.client.is_none() {
            return Err(Issue::Unconfigured);
        }
        let mut control = lock(&self.shared.control);
        if control.stopping || control.closed {
            return Err(Issue::Stopped);
        }
        if control.linking {
            return Err(Issue::Busy);
        }
        control.linking = true;
        control.link_requested = true;
        control.cancel = false;
        control.issue = None;
        self.shared.signal.notify_all();
        Ok(())
    }

    fn cancel_link(&self) {
        let mut control = lock(&self.shared.control);
        if control.linking {
            control.cancel = true;
            self.shared.signal.notify_all();
        }
    }

    fn request_sync(&self) {
        let mut control = lock(&self.shared.control);
        control.sync_requested = true;
        control.backoff_ms = 0;
        self.shared.signal.notify_all();
    }

    pub(crate) fn request_stop(&self) {
        let mut control = lock(&self.shared.control);
        control.stopping = true;
        control.cancel = true;
        self.shared.signal.notify_all();
    }

    pub(crate) fn close(&self) -> Result<(), Issue> {
        self.request_stop();
        let thread = lock(&self.thread).take();
        thread.map_or(Ok(()), |thread| {
            thread.join().map_err(|_| Issue::Unavailable)
        })
    }
}

impl Drop for Worker {
    fn drop(&mut self) {
        let _ = self.close();
    }
}

fn cancelled(shared: &Shared) -> bool {
    let control = lock(&shared.control);
    control.cancel || control.stopping
}

fn run_link(shared: &Shared, workspace: &SharedWorkspace) -> Result<(), Issue> {
    let client = shared.client.as_ref().ok_or(Issue::Unconfigured)?;
    let context = ClientContext::from_current_build().map_err(|_| Issue::Unconfigured)?;
    let board = context.client();
    if !board.is_configured() {
        return Err(Issue::Unconfigured);
    }
    match credential(workspace) {
        Err(Issue::NotLinked) => {}
        Ok(_) => return Err(Issue::AlreadyLinked),
        Err(issue) => return Err(issue),
    }
    let clock = Instant::now();
    let mut flow = board
        .device_start(clock.elapsed())
        .map_err(|_| Issue::RemoteUnavailable)?;
    let publish = |flow: &openusage_board::DeviceFlow| {
        lock(&shared.control).challenge = Some(Challenge {
            user_code: flow.user_code().into(),
            verification_uri: flow.verification_uri(),
            expires_in_seconds: flow
                .expires_at()
                .saturating_sub(clock.elapsed())
                .as_secs()
                .clamp(1, 900) as u32,
        });
    };
    publish(&flow);
    let token = loop {
        let due = flow.retry_at().min(flow.expires_at());
        {
            let control = lock(&shared.control);
            let delay = due.saturating_sub(clock.elapsed());
            let (control, _) = shared
                .signal
                .wait_timeout_while(control, delay, |state| {
                    !state.cancel && !state.stopping && clock.elapsed() < due
                })
                .unwrap_or_else(|p| p.into_inner());
            if control.cancel || control.stopping {
                return Err(Issue::Stopped);
            }
        }
        match board.device_poll(&mut flow, clock.elapsed()) {
            Ok(PollOutcome::Authorized(token)) => break token,
            Ok(PollOutcome::Pending { .. } | PollOutcome::SlowDown { .. }) => publish(&flow),
            Ok(PollOutcome::Denied) => return Err(Issue::AuthorizationDenied),
            Ok(PollOutcome::Expired) => return Err(Issue::AuthorizationExpired),
            Err(openusage_board::Error::PollTooEarly { .. }) => publish(&flow),
            Err(_) => return Err(Issue::RemoteUnavailable),
        }
    };
    drop(flow);
    if cancelled(shared) {
        return Err(Issue::Stopped);
    }
    let _network = lock(&shared.network);
    if cancelled(shared) {
        return Err(Issue::Stopped);
    }
    let enrollment = client.enroll(token.into_secret()).map_err(remote_issue)?;
    let saved = with_storage(workspace, |storage| {
        storage
            .enroll_private_sync(
                enrollment.credential.origin(),
                enrollment.credential.device_id(),
                enrollment.credential.token_for_storage(),
                enrollment.key_epoch.get(),
            )
            .map_err(|_| Issue::SaveFailed)
    });
    if let Err(issue) = saved {
        // Do not leave a desktop on the service that this workspace cannot use.
        let _ = client.revoke_desktop(&enrollment.credential, enrollment.credential.device_id());
        return Err(issue);
    }
    if let Ok(mut guard) = workspace.lock()
        && let Some(ws) = guard.as_mut()
    {
        let _ = ws.clear_private_sync_stop_pending();
    }
    let mut control = lock(&shared.control);
    control.stop_pending = false;
    control.browsers = Some(Vec::new());
    control.open_browsers = Some(0);
    control.last_content_digest = None;
    control.last_uploaded_at_ms = None;
    control.last_leagues = None;
    control.link_expires_at_ms = None;
    control.next_browsers_check_ms = None;
    control.idle_poll_ms = 0;
    control.retry_at_ms = None;
    Ok(())
}

/// Fetches current weekly league standings from the Rank service without holding the workspace lock.
/// Returns `None` when not configured, not joined, or temporarily unavailable.
fn fetch_snapshot_leagues() -> Option<Vec<SnapshotLeague>> {
    let context = ClientContext::from_current_build().ok()?;
    let session = context.open_session().ok()?;
    let enrollment = session.enrollment().ok()?;
    let summaries = context.client().leagues(enrollment.token()).ok()?;
    let mut leagues = Vec::with_capacity(summaries.len());
    for summary in summaries.into_iter().take(MAX_SNAPSHOT_LEAGUES) {
        let standings = context
            .client()
            .league_standings(enrollment.token(), &summary.id, None)
            .ok()?;
        let league = SnapshotLeague {
            name: standings.league.name,
            week_start: standings.week.start,
            week_end: standings.week.end,
            members: standings
                .members
                .into_iter()
                .map(|m| SnapshotLeagueMember {
                    rank: m.rank,
                    alias: m.alias,
                    organizer: m.organizer,
                    you: m.you,
                    total_tokens: m.total_tokens,
                    estimated_value_micros: m.estimated_value_micros,
                    active_days: m.active_days,
                    tiles: m.tiles,
                })
                .collect(),
        };
        if !league.is_valid() {
            return None;
        }
        leagues.push(league);
    }
    Some(leagues)
}

/// Returns how long to wait before the next pass.
fn run_upload(shared: &Shared, workspace: &SharedWorkspace, forced: bool) -> Duration {
    let client = match shared.client.as_ref() {
        Some(client) => client,
        None => return UPLOAD_INTERVAL,
    };
    let _network = lock(&shared.network);
    if lock(&shared.control).stop_pending || stop_pending(workspace) {
        return UPLOAD_INTERVAL;
    }
    let (credential, epoch, enabled) = match credential(workspace) {
        Ok(found) => found,
        Err(_) => return UPLOAD_INTERVAL,
    };
    if !enabled {
        return UPLOAD_INTERVAL;
    }
    let share_leagues = with_storage(workspace, |storage| {
        Ok(storage
            .private_sync_enrollment()
            .ok()
            .flatten()
            .is_some_and(|state| {
                state.reviewed && SharedSource::Leagues.is_shared(&state.excluded)
            }))
    })
    .unwrap_or(false);
    let now = clock_now_timestamp(workspace);
    let now_ms = u64::try_from(now.as_millisecond()).unwrap_or(1).max(1);
    let (idle_no_browsers, past_keepalive, memory_retry, previous_digest, cached_leagues) = {
        let control = lock(&shared.control);
        let idle = control.open_browsers == Some(0) || control.browsers.as_deref() == Some(&[]);
        let keepalive = control
            .last_uploaded_at_ms
            .is_none_or(|at| now_ms.saturating_sub(at) >= UPLOAD_KEEPALIVE_MS);
        let prev = if !forced && !keepalive {
            control.last_content_digest
        } else {
            None
        };
        (
            idle,
            keepalive,
            control.retry_at_ms,
            prev,
            control.last_leagues.clone(),
        )
    };
    if let Some(retry) = memory_retry.filter(|retry| !forced && *retry > now_ms) {
        return Duration::from_millis(retry - now_ms).min(UPLOAD_INTERVAL);
    }
    let has_pending = with_storage(workspace, |storage| {
        Ok(storage.pending_private_sync().ok().flatten().is_some())
    })
    .unwrap_or(false);
    // On idle ticks with no open browsers, reuse the last accepted league standings instead of
    // hitting Board HTTP or the keyring, while still checking whether local usage changed.
    let (leagues, fetched_leagues) =
        if share_leagues && !has_pending && !rank_leave_pending(workspace) {
            if idle_no_browsers
                && !forced
                && !past_keepalive
                && let Some(cached) = cached_leagues
            {
                (cached, false)
            } else {
                (fetch_snapshot_leagues(), true)
            }
        } else {
            (None, false)
        };
    let built = with_storage(workspace, |storage| {
        let zone = storage.time_zone().unwrap_or_else(|_| "UTC".into());
        let today = now
            .in_tz(&zone)
            .map(|zoned| zoned.date().to_string())
            .map_err(|_| Issue::InvalidData)?;
        let captured = now.strftime("%Y-%m-%dT%H:%M:%S%.3fZ").to_string();
        let queued_digest = match storage.queue_private_sync_snapshot_full(
            &captured,
            &zone,
            &today,
            leagues.as_deref(),
            previous_digest,
        ) {
            Ok(Some((_, digest))) => Some(digest),
            Ok(None) => return Ok((None, None)),
            Err(BuildError::Pending) => None,
            // Nothing leaves this desktop until the user chooses what the website gets.
            Err(BuildError::Unreviewed) => return Ok((None, None)),
            Err(BuildError::Inactive) => return Err(Issue::NotLinked),
            Err(BuildError::TooLarge) => return Err(Issue::TooLarge),
            Err(_) => return Err(Issue::InvalidData),
        };
        let pending = storage
            .pending_private_sync()
            .map_err(|_| Issue::InvalidData)?;
        Ok((pending, queued_digest))
    });
    let (pending, queued_digest) = match built {
        Ok((Some(pending), queued_digest)) => (pending, queued_digest),
        Ok((None, _)) => {
            if fetched_leagues {
                lock(&shared.control).last_leagues = Some(leagues);
            }
            return UPLOAD_INTERVAL;
        }
        Err(issue) => {
            lock(&shared.control).issue = Some(issue);
            return UPLOAD_INTERVAL;
        }
    };
    if let Some(retry) = pending
        .retry_at_ms
        .filter(|retry| !forced && *retry > now_ms)
    {
        return Duration::from_millis(retry - now_ms).min(UPLOAD_INTERVAL);
    }
    let revision = pending.packet.revision();
    if cfg!(feature = "native-test")
        && let Some(ws) = lock(workspace).as_mut()
    {
        ws.note_sync_packet(pending.packet.as_bytes());
    }
    let record_failure = |error: SyncError| -> Duration {
        let issue = remote_issue(error);
        let backoff = {
            let mut control = lock(&shared.control);
            control.issue = Some(issue);
            control.backoff_ms = control
                .backoff_ms
                .saturating_mul(2)
                .clamp(FIRST_BACKOFF_MS, MAX_BACKOFF_MS);
            if issue == Issue::NotAuthorized {
                MAX_BACKOFF_MS
            } else {
                control.backoff_ms
            }
        };
        let deferred = with_storage(workspace, |storage| {
            storage
                .defer_private_sync(credential.device_id(), revision, now_ms + backoff)
                .map_err(local_issue)
        });
        if deferred.is_err() {
            let mut control = lock(&shared.control);
            control.issue = Some(Issue::SaveFailed);
            control.retry_at_ms = Some(now_ms + backoff);
        }
        Duration::from_millis(backoff).min(UPLOAD_INTERVAL)
    };
    let accept_uploaded = |accepted_revision: u64,
                           received_at_ms: u64,
                           accepted_leagues: Option<Option<Vec<SnapshotLeague>>>|
     -> Duration {
        let saved = with_storage(workspace, |storage| {
            storage
                .accept_private_sync(credential.device_id(), accepted_revision, received_at_ms)
                .map_err(local_issue)
        });
        let mut control = lock(&shared.control);
        control.backoff_ms = 0;
        control.retry_at_ms = None;
        if saved.is_ok() {
            control.last_content_digest = queued_digest;
            control.last_uploaded_at_ms = Some(now_ms);
            if let Some(leagues) = accepted_leagues {
                control.last_leagues = Some(leagues);
            }
        }
        control.issue = saved.err();
        UPLOAD_INTERVAL
    };
    let leagues_to_cache = (fetched_leagues && queued_digest.is_some()).then_some(leagues);
    if let Some(parts) = pending.packet.parts() {
        let part_count = parts.len() as u16;
        for (index, part_bytes) in parts.iter().enumerate() {
            match client.upload_part(&credential, revision, index as u16, part_count, part_bytes) {
                Ok(receipt) => {
                    if receipt.status == "committed"
                        && let Some(received) = receipt.received_at_ms
                    {
                        return accept_uploaded(receipt.revision.get(), received, leagues_to_cache);
                    }
                }
                Err(SyncError::WrongEpoch) => {
                    let result = follow_epoch(shared, workspace, &credential, epoch);
                    lock(&shared.control).issue = result.err();
                    return Duration::from_secs(1);
                }
                Err(error) => return record_failure(error),
            }
        }
        return record_failure(SyncError::UnexpectedResponse);
    }
    match client.upload(&credential, &pending.packet) {
        Ok(receipt) => accept_uploaded(
            receipt.revision.get(),
            receipt.received_at_ms,
            leagues_to_cache,
        ),
        Err(SyncError::WrongEpoch) => {
            // A browser was revoked. The pending packet uses the old key and is discarded.
            let result = follow_epoch(shared, workspace, &credential, epoch);
            lock(&shared.control).issue = result.err();
            Duration::from_secs(1)
        }
        Err(error) => record_failure(error),
    }
}

/// Asks the service for a website refresh request and runs it as Refresh Now plus one scan.
/// Returns true when a refresh ran.
fn poll_refresh(
    shared: &Shared,
    workspace: &SharedWorkspace,
    scanner: &crate::local_logs::LocalLogWorker,
    wake_monitoring: &(dyn Fn() + Send + Sync),
) -> bool {
    let Some(client) = shared.client.as_ref() else {
        return false;
    };
    let _network = lock(&shared.network);
    if lock(&shared.control).stop_pending || stop_pending(workspace) {
        return false;
    }
    let Ok((credential, epoch, enabled)) = credential(workspace) else {
        return false;
    };
    let at_ms = clock_now_ms(workspace);
    // A paused desktop can acknowledge a pending request as deferred without running a scan.
    let check_due = {
        let mut control = lock(&shared.control);
        if control
            .link_expires_at_ms
            .is_some_and(|expires| at_ms >= expires)
        {
            control.link_expires_at_ms = None;
        }
        let needs_state = match control.browsers.as_deref() {
            None => true,
            Some([]) => control.link_expires_at_ms.is_some(),
            Some(_) => control.open_browsers == Some(0),
        };
        needs_state && control.next_browsers_check_ms.is_none_or(|at| at_ms >= at)
    };
    if check_due && follow_epoch(shared, workspace, &credential, epoch).is_err() {
        let mut control = lock(&shared.control);
        let delay = if control.idle_poll_ms == 0 {
            IDLE_STATE_POLL_BASE_MS
        } else {
            control
                .idle_poll_ms
                .saturating_add(IDLE_STATE_POLL_STEP_MS)
                .min(IDLE_STATE_POLL_MAX_MS)
        };
        control.idle_poll_ms = delay;
        control.next_browsers_check_ms = Some(at_ms.saturating_add(delay));
        return false;
    }
    {
        let control = lock(&shared.control);
        if control.browsers.as_ref().is_none_or(Vec::is_empty) || control.open_browsers == Some(0) {
            return false;
        }
    }
    let claim = match client.take_refresh_claim(&credential) {
        Ok(claim) => claim,
        Err(_) => return false,
    };
    lock(&shared.control).update_presence(claim.open_browsers, at_ms);
    let Some(proof) = claim.proof else {
        return false;
    };
    // The service relays requests and can lie about them, so only a new proof from the current key runs (OU-SYNC-018).
    let proved = with_storage(workspace, |storage| {
        storage
            .accept_refresh_proof(credential.device_id(), &proof, at_ms)
            .map_err(local_issue)
    });
    if !matches!(proved, Ok(true)) {
        let _ = client.report_refresh(&credential, false);
        return false;
    }
    // A paused desktop runs nothing. A running one collects due accounts and scans once.
    let result = if enabled {
        if let Ok(mut guard) = workspace.lock()
            && let Some(workspace) = guard.as_mut()
        {
            workspace.request_refresh_now();
        }
        wake_monitoring();
        scanner.wake();
        RefreshResult::Ran
    } else {
        RefreshResult::Deferred
    };
    let _ = client.report_refresh(&credential, result == RefreshResult::Ran);
    lock(&shared.control).last_refresh = Some(RefreshNote { result, at_ms });
    enabled
}

/// Runs one synchronous non-forced refresh poll + upload pass (for `native-test` `syncTick`).
pub fn native_sync_tick(service: &WorkspaceService) {
    let (worker, workspace) = parts(service);
    let scanner = Arc::clone(&service.4);
    let wake = service.3.waker();
    let forced = std::mem::take(&mut lock(&worker.shared.control).sync_requested);
    let _ = poll_refresh(&worker.shared, &workspace, &scanner, wake.as_ref());
    let _ = run_upload(&worker.shared, &workspace, forced);
}

/// Revokes Private Sync for Stop all sharing. Always halts local uploads even on remote failure.
pub(crate) fn stop_sharing(service: &WorkspaceService) -> Result<(), Issue> {
    let (worker, workspace) = parts(service);
    let _network = lock(&worker.shared.network);
    // Cancel any active or authorized link while holding the network lock so it cannot enroll.
    worker.cancel_link();
    let (credential, _, _) = match credential(&workspace) {
        Ok(found) => found,
        Err(Issue::NotLinked) => {
            if let Ok(mut guard) = workspace.lock()
                && let Some(ws) = guard.as_mut()
            {
                let _ = ws.clear_private_sync_stop_pending();
            }
            drop(_network);
            lock(&worker.shared.control).stop_pending = false;
            return Ok(());
        }
        Err(issue) => {
            if let Ok(mut guard) = workspace.lock()
                && let Some(ws) = guard.as_mut()
            {
                let _ = ws.mark_private_sync_stop_pending();
            }
            drop(_network);
            lock(&worker.shared.control).stop_pending = true;
            return Err(issue);
        }
    };
    // Persist stop-pending BEFORE remote revocation so crashes or errors fail closed (R2c).
    let marked = if let Ok(mut guard) = workspace.lock()
        && let Some(ws) = guard.as_mut()
    {
        ws.mark_private_sync_stop_pending()
    } else {
        Err(crate::workspace::CommandError::StorageUnavailable)
    };
    lock(&worker.shared.control).stop_pending = true;
    let remote = match worker.shared.client.as_ref() {
        Some(client) => client.revoke_desktop(&credential, credential.device_id()),
        None => Err(SyncError::InvalidOrigin),
    };
    match remote {
        Ok(()) | Err(SyncError::NotAuthorized) => {
            with_storage(&workspace, |storage| {
                storage
                    .forget_private_sync(credential.device_id())
                    .map_err(local_issue)
            })?;
            if let Ok(mut guard) = workspace.lock()
                && let Some(ws) = guard.as_mut()
            {
                let _ = ws.clear_private_sync_stop_pending();
            }
            drop(_network);
            let mut control = lock(&worker.shared.control);
            control.stop_pending = false;
            control.browsers = None;
            control.open_browsers = None;
            control.issue = None;
            control.last_refresh = None;
            control.last_content_digest = None;
            control.last_uploaded_at_ms = None;
            control.last_leagues = None;
            control.link_expires_at_ms = None;
            control.next_browsers_check_ms = None;
            control.idle_poll_ms = 0;
            control.retry_at_ms = None;
            Ok(())
        }
        Err(error) => {
            // Stop all local outbound uploads immediately even when remote revocation returns 503.
            let saved = with_storage(&workspace, |storage| {
                storage
                    .set_private_sync_enabled(credential.device_id(), false)
                    .map_err(local_issue)
            });
            drop(_network);
            let issue = match (saved, marked) {
                (Ok(()), Ok(())) => remote_issue(error),
                _ => Issue::SaveFailed,
            };
            let mut control = lock(&worker.shared.control);
            control.stop_pending = true;
            control.last_leagues = None;
            control.issue = Some(issue);
            control.retry_at_ms = None;
            Err(issue)
        }
    }
}

fn network_issue_after(shared: &Shared, issue: Issue) -> Issue {
    lock(&shared.control).issue = Some(issue);
    issue
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NoArgs {}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct BrowserArgs {
    browser_id: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PauseArgs {
    paused: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SharingArgs {
    hidden_accounts: Vec<String>,
    hidden_tools: Vec<String>,
    #[serde(default)]
    hide_leagues: bool,
}

impl SharingArgs {
    fn excluded(self) -> Result<BTreeSet<SharedSource>, Issue> {
        let count =
            self.hidden_accounts.len() + self.hidden_tools.len() + usize::from(self.hide_leagues);
        let excluded: BTreeSet<SharedSource> = self
            .hidden_accounts
            .into_iter()
            .map(SharedSource::Account)
            .chain(self.hidden_tools.into_iter().map(SharedSource::Tool))
            .chain(self.hide_leagues.then_some(SharedSource::Leagues))
            .collect();
        if excluded.len() != count || !excluded.iter().all(SharedSource::valid) {
            return Err(Issue::InvalidArguments);
        }
        Ok(excluded)
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct UnlinkArgs {
    confirmed: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserLinkView {
    expires_at_ms: u64,
    /// An SVG QR code of the link. Only present for the QR action.
    qr_svg: Option<String>,
}

fn parts(service: &WorkspaceService) -> (Arc<Worker>, SharedWorkspace) {
    (Arc::clone(&service.6), Arc::clone(&service.0))
}

pub fn load_private_sync(request: Request<'_>, service: &WorkspaceService) -> Result<View, Issue> {
    let _: NoArgs = arguments(&request).map_err(|_| Issue::InvalidArguments)?;
    let (worker, workspace) = parts(service);
    worker.view(&workspace)
}

pub fn begin_private_sync_link(
    request: Request<'_>,
    service: &WorkspaceService,
) -> Result<View, Issue> {
    let _: NoArgs = arguments(&request).map_err(|_| Issue::InvalidArguments)?;
    let (worker, workspace) = parts(service);
    match credential(&workspace) {
        Err(Issue::NotLinked) => {}
        Ok(_) => return Err(Issue::AlreadyLinked),
        Err(issue) => return Err(issue),
    }
    worker.begin_link()?;
    worker.view(&workspace)
}

pub fn cancel_private_sync_link(
    request: Request<'_>,
    service: &WorkspaceService,
) -> Result<View, Issue> {
    let _: NoArgs = arguments(&request).map_err(|_| Issue::InvalidArguments)?;
    let (worker, workspace) = parts(service);
    worker.cancel_link();
    worker.view(&workspace)
}

pub fn open_private_sync_login_page(
    request: Request<'_>,
    service: &WorkspaceService,
) -> Result<(), Issue> {
    let _: NoArgs = arguments(&request).map_err(|_| Issue::InvalidArguments)?;
    let (worker, _) = parts(service);
    let uri = lock(&worker.shared.control)
        .challenge
        .as_ref()
        .map(|challenge| challenge.verification_uri)
        .ok_or(Issue::Stopped)?;
    open::that(uri).map_err(|_| Issue::Unavailable)
}

pub fn sync_private_now(request: Request<'_>, service: &WorkspaceService) -> Result<View, Issue> {
    let _: NoArgs = arguments(&request).map_err(|_| Issue::InvalidArguments)?;
    let (worker, workspace) = parts(service);
    if lock(&worker.shared.control).stop_pending || stop_pending(&workspace) {
        return Err(Issue::Stopped);
    }
    credential(&workspace)?;
    worker.request_sync();
    worker.view(&workspace)
}

pub fn set_private_sync_paused(
    request: Request<'_>,
    service: &WorkspaceService,
) -> Result<View, Issue> {
    let args: PauseArgs = arguments(&request).map_err(|_| Issue::InvalidArguments)?;
    let (worker, workspace) = parts(service);
    let _network = lock(&worker.shared.network);
    let (credential, _, _) = credential(&workspace)?;
    if args.paused {
        let had_multipart = with_storage(&workspace, |storage| {
            Ok(storage
                .pending_private_sync()
                .ok()
                .flatten()
                .is_some_and(|pending| pending.packet.is_multipart()))
        })
        .unwrap_or(false);
        if had_multipart && let Some(client) = worker.shared.client.as_ref() {
            let _ = client.abort_multipart(&credential);
        }
    }
    with_storage(&workspace, |storage| {
        storage
            .set_private_sync_enabled(credential.device_id(), !args.paused)
            .map_err(local_issue)
    })?;
    if !args.paused
        && let Ok(mut guard) = workspace.lock()
        && let Some(ws) = guard.as_mut()
    {
        let _ = ws.clear_private_sync_stop_pending();
    }
    drop(_network);
    {
        let mut control = lock(&worker.shared.control);
        if !args.paused {
            control.stop_pending = false;
        }
        control.last_content_digest = None;
        control.last_uploaded_at_ms = None;
        control.last_leagues = None;
        control.retry_at_ms = None;
    }
    if !args.paused {
        worker.request_sync();
    }
    worker.view(&workspace)
}

/// Saves what the website gets and starts sharing. Unchecked sources never leave this desktop.
pub fn set_private_sync_sharing(
    request: Request<'_>,
    service: &WorkspaceService,
) -> Result<View, Issue> {
    let args: SharingArgs = arguments(&request).map_err(|_| Issue::InvalidArguments)?;
    let excluded = args.excluded()?;
    let (worker, workspace) = parts(service);
    let _network = lock(&worker.shared.network);
    let (credential, _, enabled) = credential(&workspace)?;
    with_storage(&workspace, |storage| {
        storage
            .set_private_sync_sharing(credential.device_id(), &excluded)
            .map_err(local_issue)
    })?;
    drop(_network);
    {
        let mut control = lock(&worker.shared.control);
        control.last_content_digest = None;
        control.last_uploaded_at_ms = None;
        control.last_leagues = None;
    }
    if enabled {
        worker.request_sync();
    }
    worker.view(&workspace)
}

pub fn load_private_sync_browsers(
    request: Request<'_>,
    service: &WorkspaceService,
) -> Result<View, Issue> {
    let _: NoArgs = arguments(&request).map_err(|_| Issue::InvalidArguments)?;
    let (worker, workspace) = parts(service);
    let _network = lock(&worker.shared.network);
    if lock(&worker.shared.control).stop_pending || stop_pending(&workspace) {
        drop(_network);
        return worker.view(&workspace);
    }
    let (credential, epoch, _) = credential(&workspace)?;
    follow_epoch(&worker.shared, &workspace, &credential, epoch)
        .map_err(|issue| network_issue_after(&worker.shared, issue))?;
    drop(_network);
    worker.view(&workspace)
}

pub fn revoke_private_sync_browser(
    request: Request<'_>,
    service: &WorkspaceService,
) -> Result<View, Issue> {
    let args: BrowserArgs = arguments(&request).map_err(|_| Issue::InvalidArguments)?;
    let browser = Uuid::parse_str(&args.browser_id)
        .ok()
        .filter(|id| id.to_string() == args.browser_id)
        .ok_or(Issue::InvalidArguments)?;
    let (worker, workspace) = parts(service);
    let client = worker.shared.client.as_ref().ok_or(Issue::Unconfigured)?;
    let _network = lock(&worker.shared.network);
    if lock(&worker.shared.control).stop_pending || stop_pending(&workspace) {
        return Err(Issue::Stopped);
    }
    let (credential, epoch, _) = credential(&workspace)?;
    client
        .revoke_browser(&credential, browser)
        .map_err(|error| network_issue_after(&worker.shared, remote_issue(error)))?;
    // The service advanced the key epoch. Rotate now so no later packet reaches that browser.
    follow_epoch(&worker.shared, &workspace, &credential, epoch)
        .map_err(|issue| network_issue_after(&worker.shared, issue))?;
    drop(_network);
    worker.request_sync();
    worker.view(&workspace)
}

pub fn unlink_private_sync(
    request: Request<'_>,
    service: &WorkspaceService,
) -> Result<View, Issue> {
    let args: UnlinkArgs = arguments(&request).map_err(|_| Issue::InvalidArguments)?;
    if !args.confirmed {
        return Err(Issue::InvalidArguments);
    }
    let (worker, workspace) = parts(service);
    let client = worker.shared.client.as_ref().ok_or(Issue::Unconfigured)?;
    let _network = lock(&worker.shared.network);
    let (credential, _, _) = credential(&workspace)?;
    match client.revoke_desktop(&credential, credential.device_id()) {
        // A refused credential is already gone from the service.
        Ok(()) | Err(SyncError::NotAuthorized) => {}
        Err(error) => return Err(network_issue_after(&worker.shared, remote_issue(error))),
    }
    with_storage(&workspace, |storage| {
        storage
            .forget_private_sync(credential.device_id())
            .map_err(local_issue)
    })?;
    if let Ok(mut guard) = workspace.lock()
        && let Some(ws) = guard.as_mut()
    {
        let _ = ws.clear_private_sync_stop_pending();
    }
    drop(_network);
    let mut control = lock(&worker.shared.control);
    control.stop_pending = false;
    control.browsers = None;
    control.open_browsers = None;
    control.issue = None;
    control.last_refresh = None;
    control.last_content_digest = None;
    control.last_uploaded_at_ms = None;
    control.last_leagues = None;
    control.link_expires_at_ms = None;
    control.next_browsers_check_ms = None;
    control.idle_poll_ms = 0;
    control.retry_at_ms = None;
    drop(control);
    worker.view(&workspace)
}

fn issue_link(
    worker: &Worker,
    workspace: &SharedWorkspace,
) -> Result<openusage_sync::BrowserLink, Issue> {
    let client = worker.shared.client.as_ref().ok_or(Issue::Unconfigured)?;
    let _network = lock(&worker.shared.network);
    let (credential, epoch, enabled) = credential(workspace)?;
    if !enabled {
        return Err(Issue::NotLinked);
    }
    let key = {
        let guard = workspace.lock().map_err(|_| Issue::Unavailable)?;
        let storage = guard
            .as_ref()
            .and_then(Workspace::private_sync_storage)
            .ok_or(Issue::WorkspaceLocked)?;
        let state = storage
            .private_sync_enrollment()
            .map_err(|_| Issue::Unavailable)?
            .ok_or(Issue::NotLinked)?;
        let (saved_epoch, bytes) = state.key().browser_link_key();
        if saved_epoch != epoch {
            return Err(Issue::Busy);
        }
        openusage_storage::private_sync::DeviceSnapshotKey::new(
            credential.device_id(),
            epoch,
            bytes,
        )
        .map_err(|_| Issue::InvalidData)?
    };
    match client.issue_browser_link(&credential, &key) {
        Ok(link) => {
            let mut control = lock(&worker.shared.control);
            control.link_expires_at_ms = Some(link.expires_at_ms);
            control.next_browsers_check_ms = None;
            control.idle_poll_ms = 0;
            Ok(link)
        }
        Err(SyncError::WrongEpoch) => {
            follow_epoch(&worker.shared, workspace, &credential, epoch)?;
            Err(Issue::Busy)
        }
        other => other.map_err(|error| network_issue_after(&worker.shared, remote_issue(error))),
    }
}

pub fn show_private_sync_qr(
    request: Request<'_>,
    service: &WorkspaceService,
) -> Result<BrowserLinkView, Issue> {
    let _: NoArgs = arguments(&request).map_err(|_| Issue::InvalidArguments)?;
    let (worker, workspace) = parts(service);
    let link = issue_link(&worker, &workspace)?;
    let code = qrcode::QrCode::with_error_correction_level(
        link.url_for_qr_or_clipboard().as_bytes(),
        qrcode::EcLevel::M,
    )
    .map_err(|_| Issue::TooLarge)?;
    let svg = code
        .render::<qrcode::render::svg::Color<'_>>()
        .quiet_zone(true)
        .min_dimensions(240, 240)
        .dark_color(qrcode::render::svg::Color("#000000"))
        .light_color(qrcode::render::svg::Color("#ffffff"))
        .build();
    Ok(BrowserLinkView {
        expires_at_ms: link.expires_at_ms,
        qr_svg: Some(svg),
    })
}

pub fn copy_private_sync_link(
    request: Request<'_>,
    service: &WorkspaceService,
    copy: impl FnOnce(Zeroizing<String>) -> Result<(), Issue>,
) -> Result<BrowserLinkView, Issue> {
    let _: NoArgs = arguments(&request).map_err(|_| Issue::InvalidArguments)?;
    let (worker, workspace) = parts(service);
    let link = issue_link(&worker, &workspace)?;
    copy(Zeroizing::new(link.url_for_qr_or_clipboard().to_owned()))?;
    Ok(BrowserLinkView {
        expires_at_ms: link.expires_at_ms,
        qr_svg: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn worker() -> (Worker, SharedWorkspace) {
        let workspace: SharedWorkspace = Arc::new(Mutex::new(None));
        let scanner = Arc::new(crate::local_logs::LocalLogWorker::start(workspace.clone()));
        (Worker::start(workspace.clone(), scanner), workspace)
    }

    #[test]
    fn an_unconfigured_build_never_starts_sign_in_and_reports_a_locked_workspace() {
        let (worker, workspace) = worker();
        if worker.shared.client.is_none() {
            assert_eq!(worker.begin_link(), Err(Issue::Unconfigured));
        }
        assert!(matches!(
            worker.view(&workspace),
            Err(Issue::WorkspaceLocked)
        ));
        assert!(matches!(
            credential(&workspace),
            Err(Issue::WorkspaceLocked)
        ));
        worker.close().unwrap();
    }

    #[test]
    fn a_full_length_link_fits_a_scannable_svg_qr_code() {
        let url = format!(
            "https://openusage.example/link#ou1.{}.18446744073709551615.{}.ou1.9007199254740991.{}",
            Uuid::nil(),
            "A".repeat(43),
            "B".repeat(43)
        );
        let svg = qrcode::QrCode::with_error_correction_level(url.as_bytes(), qrcode::EcLevel::M)
            .unwrap()
            .render::<qrcode::render::svg::Color<'_>>()
            .min_dimensions(240, 240)
            .build();
        assert!(svg.contains("<svg") && svg.len() < 400_000);
    }

    #[test]
    fn service_errors_map_to_plain_issues_without_detail() {
        assert_eq!(remote_issue(SyncError::NotAuthorized), Issue::NotAuthorized);
        assert_eq!(remote_issue(SyncError::Timeout), Issue::RemoteUnavailable);
        assert_eq!(remote_issue(SyncError::RateLimited), Issue::RateLimited);
        assert_eq!(
            remote_issue(SyncError::TooManyDesktops),
            Issue::TooManyDesktops
        );
        assert_eq!(local_issue(LocalSyncError::Inactive), Issue::NotLinked);
    }

    #[test]
    fn the_view_serializes_no_credential_fields() {
        let view = View {
            configured: true,
            state: LinkState::Linked,
            authorizing: None,
            last_sync_at_ms: Some(1),
            pending: false,
            retry_at_ms: None,
            browsers: Some(vec![]),
            issue: None,
            last_refresh: Some(RefreshNote {
                result: RefreshResult::Ran,
                at_ms: 2,
            }),
            sharing: Some(Sharing {
                reviewed: false,
                accounts: vec![],
                tools: vec![SharedChoice {
                    id: "codex".into(),
                    label: "Codex".into(),
                    shared: true,
                }],
                leagues: true,
            }),
        };
        let json = serde_json::to_value(view).unwrap();
        let keys: Vec<_> = json.as_object().unwrap().keys().cloned().collect();
        assert_eq!(
            keys,
            [
                "authorizing",
                "browsers",
                "configured",
                "issue",
                "lastRefresh",
                "lastSyncAtMs",
                "pending",
                "retryAtMs",
                "sharing",
                "state"
            ]
        );
        assert_eq!(json["lastRefresh"]["result"], "ran");
        assert_eq!(json["sharing"]["tools"][0]["shared"], true);
        assert_eq!(json["sharing"]["leagues"], true);
    }

    #[test]
    fn sharing_arguments_refuse_duplicates_and_unsafe_ids() {
        let args = |accounts: &[&str], tools: &[&str]| SharingArgs {
            hidden_accounts: accounts.iter().map(|id| id.to_string()).collect(),
            hidden_tools: tools.iter().map(|id| id.to_string()).collect(),
            hide_leagues: false,
        };
        let excluded = args(&["12345678-1234-4abc-9def-00000000000a"], &["codex"])
            .excluded()
            .unwrap();
        assert!(excluded.contains(&SharedSource::Tool("codex".into())));
        assert_eq!(
            args(&[], &["codex", "codex"]).excluded(),
            Err(Issue::InvalidArguments)
        );
        assert_eq!(
            args(&["../x"], &[]).excluded(),
            Err(Issue::InvalidArguments)
        );
        assert_eq!(args(&[], &[""]).excluded(), Err(Issue::InvalidArguments));
    }
}
