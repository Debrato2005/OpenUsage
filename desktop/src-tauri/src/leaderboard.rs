//! One owned worker keeps credentials and HTTP outside workspace and GUI locks.
use crate::{NoArgs, Request, WorkspaceService, arguments, workspace::Workspace};
use openusage_board::{
    ApprovedSyncBody, BoardClient, ClientContext, DepartureError, DepartureSession, DeviceFlow,
    EnrollmentSession, EnrollmentStatus, LocalCredentialState, Metric, Period, PollOutcome,
    SessionError, Standings,
};
use serde::{Deserialize, Serialize};
use std::{
    sync::{Arc, Condvar, Mutex, mpsc},
    thread::JoinHandle,
    time::{Duration, Instant},
};

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Issue {
    Unavailable,
    InvalidArguments,
    WorkspaceLocked,
    Busy,
    Unsupported,
    Stopped,
    Unconfigured,
    ConsentRequired,
    StaleOperation,
    CredentialUnavailable,
    InvalidCredential,
    AlreadyJoined,
    NotJoined,
    SaveFailed,
    AuthorizationDenied,
    AuthorizationExpired,
    RemoteUnavailable,
    RemoteRefused,
    RateLimited,
    TooManyDevices,
    IncompleteData,
    InvalidData,
    TooLarge,
    PreviewExpired,
    LocalCleanupFailed,
    LeagueNotFound,
    InviteUnavailable,
    AlreadyMember,
    LeagueFull,
    AliasTaken,
    OrganizerOnly,
    MemberNotFound,
    TooManyLeagues,
}
#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "snake_case")]
enum EnrollmentState {
    NotChecked,
    NotJoined,
    Pending,
    Joined,
    Invalid,
    Unavailable,
}
#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Kind {
    Join,
    /// A join for private Leagues only. A new account stays off public Rank.
    JoinPrivate,
    Reconnect,
    Sync,
    Leave,
    RecoverLeave,
    Forget,
}
#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum RemoteEffect {
    None,
    Confirmed,
    Unknown,
}
#[derive(Clone, Serialize)]
#[serde(
    tag = "state",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
enum Outcome {
    Joined {
        login: String,
    },
    Synced {
        accepted: String,
    },
    Left {
        login: Option<String>,
        credentials: LocalCredentialState,
    },
    Forgotten,
    Cancelled,
    Failed {
        issue: Issue,
        remote_effect: RemoteEffect,
    },
}
#[derive(Clone, Serialize)]
#[serde(
    tag = "phase",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
enum Progress {
    Preparing,
    Authorizing {
        user_code: String,
        verification_uri: &'static str,
        expires_in_seconds: u32,
    },
    Preview {
        body: String,
    },
    Dispatching,
    Settling,
    Cancelling,
    Finished {
        outcome: Outcome,
    },
}
#[derive(Clone, Serialize)]
struct Operation {
    id: String,
    kind: Kind,
    #[serde(flatten)]
    progress: Progress,
}
#[derive(Clone, Serialize)]
pub struct View {
    configured: bool,
    enrollment: EnrollmentState,
    login: Option<String>,
    busy: bool,
    operation: Option<Operation>,
    #[serde(rename = "statusIssue", skip_serializing_if = "Option::is_none")]
    status_issue: Option<Issue>,
}
impl Default for View {
    fn default() -> Self {
        Self {
            configured: false,
            enrollment: EnrollmentState::NotChecked,
            login: None,
            busy: false,
            operation: None,
            status_issue: None,
        }
    }
}
struct Action {
    id: String,
    kind: Kind,
    days: u16,
}
#[derive(Clone, Copy, Deserialize)]
#[serde(deny_unknown_fields)]
struct RankArgs {
    period: Period,
    metric: Metric,
    #[serde(default)]
    board: bool,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RankEntryView {
    rank: String,
    login: String,
    total_tokens: String,
    estimated_value_micros: Option<String>,
    active_days: String,
    last_active: String,
}
/// One Field bin. The service gives counts and no person.
#[derive(Serialize)]
struct FieldBinView {
    low: String,
    high: String,
    count: String,
}
fn field_view(field: Option<Vec<openusage_board::FieldBin>>) -> Option<Vec<FieldBinView>> {
    field.map(|bins| {
        bins.into_iter()
            .map(|bin| FieldBinView {
                low: bin.low.to_string(),
                high: bin.high.to_string(),
                count: bin.count.to_string(),
            })
            .collect()
    })
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RankView {
    title: String,
    period: Period,
    metric: Metric,
    /// None for the public standings, which carry no snapshot time.
    snapshot_at: Option<String>,
    /// None for the public standings, which carry no participant count.
    total_participants: Option<String>,
    entry: Option<RankEntryView>,
    /// The public top 100, on request. None means that the service did not give a valid one.
    board: Option<Vec<RankEntryView>>,
    /// All eligible participants, binned on the ranked metric. None means that the service gave no valid field.
    field: Option<Vec<FieldBinView>>,
}
impl From<openusage_board::RankEntry> for RankEntryView {
    fn from(entry: openusage_board::RankEntry) -> Self {
        Self {
            rank: entry.rank.to_string(),
            login: entry.login,
            total_tokens: entry.total_tokens.to_string(),
            estimated_value_micros: entry.estimated_value_micros.map(|value| value.to_string()),
            active_days: entry.active_days.to_string(),
            last_active: entry.last_active,
        }
    }
}
struct Control {
    stopping: bool,
    closed: bool,
    deleting_local_data: bool,
    requested: u64,
    completed: u64,
    result: Result<View, Issue>,
    queued: Option<Work>,
    working: bool,
    cancel: bool,
    dispatched: bool,
    confirmed: bool,
}
pub(crate) struct Shared {
    control: Mutex<Control>,
    signal: Condvar,
}
pub struct Worker {
    shared: Arc<Shared>,
    thread: Mutex<Option<JoinHandle<()>>>,
}
pub struct LocalDeletionLease {
    shared: Arc<Shared>,
    invalidate_cache: bool,
}
impl LocalDeletionLease {
    pub fn invalidate_cache(&mut self) {
        self.invalidate_cache = true;
    }
}
impl Drop for LocalDeletionLease {
    fn drop(&mut self) {
        let mut control = self
            .shared
            .control
            .lock()
            .unwrap_or_else(|p| p.into_inner());
        if self.invalidate_cache {
            // Admission requires idle work, so no live outcome can be lost here.
            control.result = Ok(View::default());
        }
        control.deleting_local_data = false;
        self.shared.signal.notify_all();
    }
}
enum Work {
    Inspect(u64),
    Action(Action),
    Rank(RankArgs, mpsc::SyncSender<Result<RankView, Issue>>),
    League(
        crate::leagues::LeagueArgs,
        mpsc::SyncSender<Result<serde_json::Value, Issue>>,
    ),
}
impl Worker {
    pub(crate) fn start(workspace: Arc<Mutex<Option<Workspace>>>) -> Self {
        let shared = Arc::new(Shared {
            control: Mutex::new(Control {
                stopping: false,
                closed: false,
                deleting_local_data: false,
                requested: 0,
                completed: 0,
                result: Ok(View::default()),
                queued: None,
                working: false,
                cancel: false,
                dispatched: false,
                confirmed: false,
            }),
            signal: Condvar::new(),
        });
        let owned = shared.clone();
        let thread = std::thread::spawn(move || {
            loop {
                let work = {
                    let guard = owned.control.lock().unwrap_or_else(|p| p.into_inner());
                    let mut guard = owned
                        .signal
                        .wait_while(guard, |state| {
                            !state.stopping
                                && state.queued.is_none()
                                && state.requested == state.completed
                        })
                        .unwrap_or_else(|p| p.into_inner());
                    if guard.stopping {
                        guard.queued.take();
                        break;
                    }
                    if let Some(work) = guard.queued.take() {
                        work
                    } else {
                        Work::Inspect(guard.requested)
                    }
                };
                match work {
                    Work::Rank(args, reply) => {
                        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                            read_rank(&workspace, &owned, args)
                        }))
                        .unwrap_or(Err(Issue::Unavailable));
                        let result = {
                            let mut control =
                                owned.control.lock().unwrap_or_else(|p| p.into_inner());
                            control.working = false;
                            owned.signal.notify_all();
                            if control.stopping {
                                Err(Issue::Stopped)
                            } else {
                                result
                            }
                        };
                        let _ = reply.send(result);
                    }
                    Work::League(args, reply) => {
                        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                            crate::leagues::run(&workspace, &owned, args)
                        }))
                        .unwrap_or(Err(Issue::Unavailable));
                        let result = {
                            let mut control =
                                owned.control.lock().unwrap_or_else(|p| p.into_inner());
                            control.working = false;
                            owned.signal.notify_all();
                            if control.stopping {
                                Err(Issue::Stopped)
                            } else {
                                result
                            }
                        };
                        let _ = reply.send(result);
                    }
                    Work::Inspect(request) => {
                        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                            inspect(&workspace)
                        }))
                        .unwrap_or(Err(Issue::Unavailable));
                        let mut control = owned.control.lock().unwrap_or_else(|p| p.into_inner());
                        apply_inspection(&mut control, result);
                        control.completed = request;
                        owned.signal.notify_all();
                    }
                    Work::Action(action) => {
                        let outcome =
                            std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                                run_action(&workspace, &owned, &action)
                            }))
                            .unwrap_or_else(|_| {
                                let mut control =
                                    owned.control.lock().unwrap_or_else(|p| p.into_inner());
                                let remote_effect =
                                    if control.dispatched && !matches!(action.kind, Kind::Forget) {
                                        RemoteEffect::Unknown
                                    } else {
                                        RemoteEffect::None
                                    };
                                let view = view_mut(&mut control);
                                view.enrollment = EnrollmentState::Unavailable;
                                view.login = None;
                                Err(Failure::Issue(Issue::Unavailable, remote_effect))
                            });
                        let outcome = match outcome {
                            Ok(outcome) => outcome,
                            Err(Failure::Cancelled) => Outcome::Cancelled,
                            Err(Failure::Issue(issue, remote_effect)) => Outcome::Failed {
                                issue,
                                remote_effect,
                            },
                        };
                        // Action locals, credentials, and the guard drop before this receipt.
                        let mut control = owned.control.lock().unwrap_or_else(|p| p.into_inner());
                        let view = view_mut(&mut control);
                        view.busy = false;
                        view.operation = Some(Operation {
                            id: action.id,
                            kind: action.kind,
                            progress: Progress::Finished { outcome },
                        });
                        control.working = false;
                        control.cancel = false;
                        control.dispatched = false;
                        control.confirmed = false;
                        owned.signal.notify_all();
                    }
                }
            }
            let mut control = owned.control.lock().unwrap_or_else(|p| p.into_inner());
            control.closed = true;
            owned.signal.notify_all();
        });
        Self {
            shared,
            thread: Mutex::new(Some(thread)),
        }
    }
    /// No action runs or waits for the person.
    pub(crate) fn idle(&self) -> bool {
        let control = self
            .shared
            .control
            .lock()
            .unwrap_or_else(|p| p.into_inner());
        !control.working && control.queued.is_none() && !control.deleting_local_data
    }

    pub fn local_deletion(&self) -> Result<LocalDeletionLease, Issue> {
        let mut control = self.shared.control.lock().map_err(|_| Issue::Unavailable)?;
        if control.stopping || control.closed {
            return Err(Issue::Stopped);
        }
        if control.deleting_local_data
            || control.working
            || control.queued.is_some()
            || control.requested != control.completed
        {
            return Err(Issue::Busy);
        }
        control.deleting_local_data = true;
        Ok(LocalDeletionLease {
            shared: self.shared.clone(),
            invalidate_cache: false,
        })
    }
    pub(crate) fn load(&self) -> Result<View, Issue> {
        self.read(false)
    }
    pub(crate) fn refresh(&self) -> Result<View, Issue> {
        self.read(true)
    }
    pub(crate) fn league(
        &self,
        args: crate::leagues::LeagueArgs,
    ) -> Result<serde_json::Value, Issue> {
        let (send, receive) = mpsc::sync_channel(1);
        self.queue_read(Work::League(args, send))?;
        receive.recv().unwrap_or_else(|_| {
            let control = self.shared.control.lock().map_err(|_| Issue::Unavailable)?;
            Err(if control.stopping || control.closed {
                Issue::Stopped
            } else {
                Issue::Unavailable
            })
        })
    }
    /// Admits one read at a time. Another read or a status check ends on its own, so a new read
    /// waits for it. An operation or local deletion can wait for a person, so a read gets Busy.
    /// Only blocking threads call this, never the main thread.
    fn admit(&self) -> Result<std::sync::MutexGuard<'_, Control>, Issue> {
        let control = self.shared.control.lock().map_err(|_| Issue::Unavailable)?;
        let control = self
            .shared
            .signal
            .wait_while(control, |c| {
                !c.stopping
                    && !c.closed
                    && !c.deleting_local_data
                    && !c.result.as_ref().is_ok_and(|view| view.busy)
                    && (c.working || c.queued.is_some() || c.requested != c.completed)
            })
            .map_err(|_| Issue::Unavailable)?;
        if control.stopping || control.closed {
            return Err(Issue::Stopped);
        }
        if control.deleting_local_data
            || control.working
            || control.queued.is_some()
            || control.requested != control.completed
        {
            return Err(Issue::Busy);
        }
        Ok(control)
    }
    /// One read at a time, and never during an operation, an inspection or local deletion.
    fn queue_read(&self, work: Work) -> Result<(), Issue> {
        let mut control = self.admit()?;
        control.queued = Some(work);
        control.working = true;
        self.shared.signal.notify_all();
        Ok(())
    }
    fn rank(&self, args: RankArgs) -> Result<RankView, Issue> {
        let (send, receive) = mpsc::sync_channel(1);
        self.queue_read(Work::Rank(args, send))?;
        receive.recv().unwrap_or_else(|_| {
            let control = self.shared.control.lock().map_err(|_| Issue::Unavailable)?;
            Err(if control.stopping || control.closed {
                Issue::Stopped
            } else {
                Issue::Unavailable
            })
        })
    }
    fn read(&self, refresh: bool) -> Result<View, Issue> {
        let mut control = self.shared.control.lock().map_err(|_| Issue::Unavailable)?;
        if control.stopping || control.closed {
            return Err(Issue::Stopped);
        }
        if control.deleting_local_data {
            return Err(Issue::Busy);
        }
        if control.working
            || (!refresh
                && control
                    .result
                    .as_ref()
                    .is_ok_and(|view| view.operation.is_some()))
        {
            return control.result.clone();
        }
        if control.requested == control.completed {
            control.requested = control.requested.checked_add(1).ok_or(Issue::Unavailable)?;
        }
        let request = control.requested;
        self.shared.signal.notify_all();
        let control = self
            .shared
            .signal
            .wait_while(control, |state| {
                !state.stopping && !state.closed && state.completed < request
            })
            .map_err(|_| Issue::Unavailable)?;
        if control.stopping || control.closed {
            return Err(Issue::Stopped);
        }
        if control.deleting_local_data {
            return Err(Issue::Busy);
        }
        control.result.clone()
    }
    pub(crate) fn begin(
        &self,
        kind: Kind,
        days: Option<u16>,
        confirmed: bool,
    ) -> Result<View, Issue> {
        if !confirmed {
            return Err(Issue::ConsentRequired);
        }
        if match kind {
            Kind::Sync => days.is_some_and(|days| !(1..=366).contains(&days)),
            _ => days.is_some(),
        } {
            return Err(Issue::InvalidArguments);
        }
        let mut control = self.shared.control.lock().map_err(|_| Issue::Unavailable)?;
        if control.stopping || control.closed {
            return Err(Issue::Stopped);
        }
        if control.deleting_local_data || control.working || control.requested != control.completed
        {
            return Err(Issue::Busy);
        }
        let id = uuid::Uuid::new_v4().to_string();
        let mut view = control.result.clone().unwrap_or_default();
        view.busy = true;
        view.status_issue = None;
        view.operation = Some(Operation {
            id: id.clone(),
            kind,
            progress: Progress::Preparing,
        });
        control.result = Ok(view.clone());
        control.queued = Some(Work::Action(Action {
            id,
            kind,
            days: days.unwrap_or(30),
        }));
        control.working = true;
        control.cancel = false;
        control.dispatched = false;
        control.confirmed = false;
        self.shared.signal.notify_all();
        Ok(view)
    }
    pub(crate) fn cancel(&self, id: &str) -> Result<View, Issue> {
        let mut control = self.shared.control.lock().map_err(|_| Issue::Unavailable)?;
        if control.stopping || control.closed {
            return Err(Issue::Stopped);
        }
        if control.deleting_local_data {
            return Err(Issue::Busy);
        }
        let matched = control
            .result
            .as_ref()
            .ok()
            .and_then(|v| v.operation.as_ref())
            .is_some_and(|op| op.id == id);
        if !matched {
            return Err(Issue::StaleOperation);
        }
        if !control.working || !control.result.as_ref().is_ok_and(|view| view.busy) {
            return control.result.clone();
        }
        control.cancel = true;
        let progress = if control.dispatched {
            Progress::Settling
        } else {
            Progress::Cancelling
        };
        if let Ok(view) = &mut control.result
            && let Some(op) = &mut view.operation
        {
            op.progress = progress;
        }
        self.shared.signal.notify_all();
        control.result.clone()
    }
    pub(crate) fn confirm_sync(&self, id: &str, confirmed: bool) -> Result<View, Issue> {
        if !confirmed {
            return Err(Issue::ConsentRequired);
        }
        let mut control = self.shared.control.lock().map_err(|_| Issue::Unavailable)?;
        if control.stopping || control.closed {
            return Err(Issue::Stopped);
        }
        if control.deleting_local_data {
            return Err(Issue::Busy);
        }
        if control.cancel || control.confirmed || !control.working {
            return Err(Issue::StaleOperation);
        }
        let valid = control
            .result
            .as_ref()
            .ok()
            .and_then(|v| v.operation.as_ref())
            .is_some_and(|op| {
                op.id == id
                    && matches!(op.kind, Kind::Sync)
                    && matches!(op.progress, Progress::Preview { .. })
            });
        if !valid {
            return Err(Issue::StaleOperation);
        }
        control.confirmed = true;
        if let Some(op) = &mut view_mut(&mut control).operation {
            op.progress = Progress::Preparing;
        }
        self.shared.signal.notify_all();
        control.result.clone()
    }
    pub(crate) fn open_login_page(&self, id: &str) -> Result<(), Issue> {
        let uri = {
            let control = self.shared.control.lock().map_err(|_| Issue::Unavailable)?;
            if control.stopping || control.closed || control.cancel {
                return Err(Issue::Stopped);
            }
            if control.deleting_local_data {
                return Err(Issue::Busy);
            }
            match control
                .result
                .as_ref()
                .ok()
                .and_then(|view| view.operation.as_ref())
            {
                Some(Operation {
                    id: current,
                    progress:
                        Progress::Authorizing {
                            verification_uri, ..
                        },
                    ..
                }) if current == id => *verification_uri,
                _ => return Err(Issue::StaleOperation),
            }
        };
        open::that(uri).map_err(|_| Issue::Unavailable)
    }
    pub(crate) fn request_stop(&self) {
        let mut control = self
            .shared
            .control
            .lock()
            .unwrap_or_else(|p| p.into_inner());
        control.stopping = true;
        control.cancel = true;
        self.shared.signal.notify_all();
    }
    pub(crate) fn close(&self) -> Result<(), Issue> {
        self.request_stop();
        let thread = self.thread.lock().map_err(|_| Issue::Unavailable)?.take();
        thread.map_or(Ok(()), |thread| {
            thread.join().map_err(|_| Issue::Unavailable)
        })
    }
    pub(crate) fn mark_not_joined(&self) {
        let mut control = self
            .shared
            .control
            .lock()
            .unwrap_or_else(|p| p.into_inner());
        let view = view_mut(&mut control);
        view.enrollment = EnrollmentState::NotJoined;
        view.login = None;
        view.status_issue = None;
    }
}
impl Drop for Worker {
    fn drop(&mut self) {
        let _ = self.close();
    }
}
fn view_mut(control: &mut Control) -> &mut View {
    if control.result.is_err() {
        control.result = Ok(View::default());
    }
    match &mut control.result {
        Ok(view) => view,
        Err(_) => unreachable!(),
    }
}
fn apply_inspection(control: &mut Control, result: Result<View, Issue>) {
    let previous = control.result.as_ref().ok().cloned();
    control.result = match result {
        Ok(mut view) => {
            view.operation = previous.and_then(|view| view.operation);
            Ok(view)
        }
        Err(issue) => match previous {
            Some(mut view) if view.operation.is_some() => {
                view.enrollment = EnrollmentState::Unavailable;
                view.login = None;
                view.status_issue = Some(issue);
                Ok(view)
            }
            _ => Err(issue),
        },
    };
}
pub(crate) enum Failure {
    Cancelled,
    Issue(Issue, RemoteEffect),
}
impl Failure {
    fn before(issue: Issue) -> Self {
        Self::Issue(issue, RemoteEffect::None)
    }
}
pub(crate) fn check_cancel(shared: &Shared) -> Result<(), Failure> {
    let control = shared
        .control
        .lock()
        .map_err(|_| Failure::before(Issue::Unavailable))?;
    if control.cancel || control.stopping {
        Err(Failure::Cancelled)
    } else {
        Ok(())
    }
}
fn publish(shared: &Shared, action: &Action, progress: Progress) -> Result<(), Failure> {
    let mut control = shared
        .control
        .lock()
        .map_err(|_| Failure::before(Issue::Unavailable))?;
    if control.cancel || control.stopping {
        return Err(Failure::Cancelled);
    }
    let view = view_mut(&mut control);
    view.operation = Some(Operation {
        id: action.id.clone(),
        kind: action.kind,
        progress,
    });
    Ok(())
}
fn reserve(shared: &Shared, action: &Action) -> Result<(), Failure> {
    let mut control = shared
        .control
        .lock()
        .map_err(|_| Failure::before(Issue::Unavailable))?;
    if control.cancel || control.stopping {
        return Err(Failure::Cancelled);
    }
    control.dispatched = true;
    view_mut(&mut control).operation = Some(Operation {
        id: action.id.clone(),
        kind: action.kind,
        progress: Progress::Dispatching,
    });
    Ok(())
}
pub(crate) fn update_status(shared: &Shared, session: &EnrollmentSession) {
    let mut control = shared.control.lock().unwrap_or_else(|p| p.into_inner());
    let view = view_mut(&mut control);
    view.configured = true;
    view.status_issue = None;
    view.login = None;
    match session.status() {
        EnrollmentStatus::NotJoined => view.enrollment = EnrollmentState::NotJoined,
        EnrollmentStatus::Pending => view.enrollment = EnrollmentState::Pending,
        EnrollmentStatus::Joined { login } => {
            view.enrollment = EnrollmentState::Joined;
            view.login = Some(login.into());
        }
    }
}
pub(crate) fn session_issue(error: SessionError) -> Issue {
    match error {
        SessionError::Busy => Issue::Busy,
        SessionError::Unsupported => Issue::Unsupported,
        SessionError::InvalidCredential => Issue::InvalidCredential,
        SessionError::AlreadyJoined => Issue::AlreadyJoined,
        SessionError::NotJoined => Issue::NotJoined,
        SessionError::SaveFailed => Issue::SaveFailed,
        SessionError::StoreUnavailable | SessionError::UnsafePath => Issue::CredentialUnavailable,
        SessionError::Configuration => Issue::Unconfigured,
    }
}
pub(crate) fn remote_issue(error: openusage_board::Error) -> Issue {
    match error {
        openusage_board::Error::Unconfigured | openusage_board::Error::InvalidConfiguration => {
            Issue::Unconfigured
        }
        openusage_board::Error::RateLimited => Issue::RateLimited,
        openusage_board::Error::TooManyDevices => Issue::TooManyDevices,
        openusage_board::Error::NotJoined => Issue::NotJoined,
        openusage_board::Error::GithubRefused | openusage_board::Error::Refused => {
            Issue::RemoteRefused
        }
        openusage_board::Error::League(refusal) => {
            use openusage_board::LeagueRefusal as R;
            match refusal {
                R::NotFound => Issue::LeagueNotFound,
                R::InviteUnavailable => Issue::InviteUnavailable,
                R::AlreadyMember => Issue::AlreadyMember,
                R::LeagueFull => Issue::LeagueFull,
                R::AliasTaken => Issue::AliasTaken,
                R::OrganizerOnly => Issue::OrganizerOnly,
                R::MemberNotFound => Issue::MemberNotFound,
                R::TooManyLeagues => Issue::TooManyLeagues,
            }
        }
        _ => Issue::RemoteUnavailable,
    }
}
fn authorize(
    workspace: &Arc<Mutex<Option<Workspace>>>,
    shared: &Shared,
    action: &Action,
    client: &BoardClient,
) -> Result<openusage_board::GithubToken, Failure> {
    check_cancel(shared)?;
    ready(workspace).map_err(Failure::before)?;
    let clock = Instant::now();
    let mut flow = client
        .device_start(clock.elapsed())
        .map_err(|e| Failure::before(remote_issue(e)))?;
    publish_challenge(shared, action, &flow, &clock)?;
    loop {
        let control = shared
            .control
            .lock()
            .map_err(|_| Failure::before(Issue::Unavailable))?;
        let due = flow.retry_at().min(flow.expires_at());
        let delay = due.saturating_sub(clock.elapsed());
        let (control, _) = shared
            .signal
            .wait_timeout_while(control, delay, |state| {
                !state.cancel && !state.stopping && clock.elapsed() < due
            })
            .map_err(|_| Failure::before(Issue::Unavailable))?;
        if control.cancel || control.stopping {
            return Err(Failure::Cancelled);
        }
        drop(control);
        ready(workspace).map_err(Failure::before)?;
        let result = client.device_poll(&mut flow, clock.elapsed());
        check_cancel(shared)?;
        match result.map_err(|e| Failure::before(remote_issue(e)))? {
            PollOutcome::Authorized(token) => return Ok(token),
            PollOutcome::Pending { .. } | PollOutcome::SlowDown { .. } => {
                publish_challenge(shared, action, &flow, &clock)?
            }
            PollOutcome::Denied => return Err(Failure::before(Issue::AuthorizationDenied)),
            PollOutcome::Expired => return Err(Failure::before(Issue::AuthorizationExpired)),
        }
    }
}
fn publish_challenge(
    shared: &Shared,
    action: &Action,
    flow: &DeviceFlow,
    clock: &Instant,
) -> Result<(), Failure> {
    publish(
        shared,
        action,
        Progress::Authorizing {
            user_code: flow.user_code().into(),
            verification_uri: flow.verification_uri(),
            expires_in_seconds: flow
                .expires_at()
                .saturating_sub(clock.elapsed())
                .as_secs()
                .clamp(1, 900) as u32,
        },
    )
}
fn upload_issue(error: openusage_storage::BoardUploadError) -> Issue {
    use openusage_storage::BoardUploadError;
    match error {
        BoardUploadError::InvalidSelection | BoardUploadError::InvalidData(_) => Issue::InvalidData,
        BoardUploadError::Incomplete(_) => Issue::IncompleteData,
        BoardUploadError::TooLarge => Issue::TooLarge,
        BoardUploadError::ReadFailed => Issue::Unavailable,
    }
}
fn await_confirmation(shared: &Shared) -> Result<(), Failure> {
    let deadline = Instant::now() + Duration::from_secs(300);
    let control = shared
        .control
        .lock()
        .map_err(|_| Failure::before(Issue::Unavailable))?;
    let (control, _) = shared
        .signal
        .wait_timeout_while(
            control,
            deadline.saturating_duration_since(Instant::now()),
            |state| {
                !state.stopping && !state.cancel && !state.confirmed && Instant::now() < deadline
            },
        )
        .map_err(|_| Failure::before(Issue::Unavailable))?;
    if control.stopping || control.cancel {
        return Err(Failure::Cancelled);
    }
    if !control.confirmed || Instant::now() >= deadline {
        return Err(Failure::before(Issue::PreviewExpired));
    }
    Ok(())
}
fn local_guard() -> Result<openusage_keys::BoardGuard, Issue> {
    #[cfg(all(feature = "native-test", target_os = "linux"))]
    let guard = {
        let root =
            openusage_keys::private_keyring_fixture().map_err(|_| Issue::CredentialUnavailable)?;
        openusage_keys::BoardGuard::acquire(&root.join("leaderboard"))
    };
    #[cfg(not(all(feature = "native-test", target_os = "linux")))]
    let guard = openusage_keys::BoardGuard::for_current_user();
    guard.map_err(|error| match error {
        openusage_keys::BoardGuardError::Busy => Issue::Busy,
        openusage_keys::BoardGuardError::Unsupported => Issue::Unsupported,
        _ => Issue::CredentialUnavailable,
    })
}
fn set_absent(shared: &Shared) {
    let mut control = shared.control.lock().unwrap_or_else(|p| p.into_inner());
    let view = view_mut(&mut control);
    view.enrollment = EnrollmentState::NotJoined;
    view.login = None;
}
fn set_credential_unknown(shared: &Shared) {
    let mut control = shared.control.lock().unwrap_or_else(|p| p.into_inner());
    let view = view_mut(&mut control);
    view.enrollment = EnrollmentState::Unavailable;
    view.login = None;
}
fn read_rank(
    workspace: &Arc<Mutex<Option<Workspace>>>,
    shared: &Shared,
    args: RankArgs,
) -> Result<RankView, Issue> {
    let stopped = || match check_cancel(shared) {
        Ok(()) => Ok(()),
        Err(Failure::Cancelled) => Err(Issue::Stopped),
        Err(Failure::Issue(issue, _)) => Err(issue),
    };
    stopped()?;
    ready(workspace)?;
    let pending = leave_pending(workspace);
    let context = ClientContext::from_current_build().map_err(|error| {
        if pending {
            Issue::Unavailable
        } else {
            remote_issue(error)
        }
    })?;
    let session = context.open_session().map_err(|error| {
        if pending {
            Issue::Unavailable
        } else {
            session_issue(error)
        }
    })?;
    ready(workspace)?;
    let enrollment = match session.enrollment() {
        Ok(enrollment) => {
            if pending || leave_pending(workspace) {
                return Err(Issue::Unavailable);
            }
            update_status(shared, &session);
            enrollment
        }
        // A user who has not joined reads the public standings. The request has no token.
        // Clear a stale pending-leave marker left after an external departure (e.g. CLI leave).
        Err(SessionError::NotJoined) => {
            if pending {
                clear_leave_pending(workspace);
            }
            update_status(shared, &session);
            if args.board {
                stopped()?;
                let standings = context
                    .client()
                    .standings(args.period, args.metric)
                    .map_err(remote_issue)?;
                stopped()?;
                return Ok(public_view(standings));
            }
            return Err(session_issue(SessionError::NotJoined));
        }
        Err(error) => {
            return Err(if pending {
                Issue::Unavailable
            } else {
                session_issue(error)
            });
        }
    };
    stopped()?;
    let rank = context
        .client()
        .own_rank(enrollment.token(), args.period, args.metric)
        .map_err(remote_issue)?;
    stopped()?;
    // A board that fails does not hide the own rank.
    let board = if args.board {
        context.client().standings(args.period, args.metric).ok()
    } else {
        None
    };
    stopped()?;
    let snapshot = rank
        .snapshot_at
        .parse::<jiff::Timestamp>()
        .map_err(|_| Issue::RemoteUnavailable)?;
    Ok(RankView {
        title: rank.title,
        period: rank.period,
        metric: rank.metric,
        snapshot_at: Some(snapshot.strftime("%Y-%m-%dT%H:%M:%S%.3fZ").to_string()),
        total_participants: Some(rank.total_participants.to_string()),
        entry: rank.entry.map(RankEntryView::from),
        board: board.map(|b| b.entries.into_iter().map(RankEntryView::from).collect()),
        field: field_view(rank.field),
    })
}
/// The public board with no own entry. Missing numbers stay missing.
fn public_view(standings: Standings) -> RankView {
    RankView {
        title: standings.title,
        period: standings.period,
        metric: standings.metric,
        snapshot_at: None,
        total_participants: None,
        entry: None,
        board: Some(
            standings
                .entries
                .into_iter()
                .map(RankEntryView::from)
                .collect(),
        ),
        field: field_view(standings.field),
    }
}
fn run_action(
    workspace: &Arc<Mutex<Option<Workspace>>>,
    shared: &Shared,
    action: &Action,
) -> Result<Outcome, Failure> {
    check_cancel(shared)?;
    ready(workspace).map_err(Failure::before)?;
    if matches!(action.kind, Kind::Forget) {
        let guard = local_guard().map_err(Failure::before)?;
        ready(workspace).map_err(Failure::before)?;
        reserve(shared, action)?;
        let erased = openusage_keys::BoardVault::new().and_then(|vault| vault.erase_local(&guard));
        if erased.is_err() {
            set_credential_unknown(shared);
            return Err(Failure::before(Issue::CredentialUnavailable));
        }
        clear_leave_pending(workspace);
        set_absent(shared);
        return Ok(Outcome::Forgotten);
    }
    let context =
        ClientContext::from_current_build().map_err(|e| Failure::before(remote_issue(e)))?;
    let client = context.client();
    let origin = client
        .service_origin()
        .ok_or_else(|| Failure::before(Issue::Unconfigured))?;
    {
        let mut control = shared.control.lock().unwrap_or_else(|p| p.into_inner());
        view_mut(&mut control).configured = true;
    }
    if matches!(action.kind, Kind::RecoverLeave) {
        let session = DepartureSession::from_guard(origin, local_guard().map_err(Failure::before)?)
            .map_err(|e| Failure::before(session_issue(e)))?;
        ready(workspace).map_err(Failure::before)?;
        let token = authorize(workspace, shared, action, client)?;
        ready(workspace).map_err(Failure::before)?;
        reserve(shared, action)?;
        let receipt = match session.leave(client, token) {
            Ok(receipt) => receipt,
            Err(DepartureError::Remote(error)) => {
                return Err(Failure::Issue(remote_issue(error), RemoteEffect::Unknown));
            }
            Err(DepartureError::CleanupFailed) => {
                set_credential_unknown(shared);
                return Err(Failure::Issue(
                    Issue::LocalCleanupFailed,
                    RemoteEffect::Confirmed,
                ));
            }
        };
        match receipt.credential_state {
            LocalCredentialState::Removed | LocalCredentialState::NotPresent => {
                clear_leave_pending(workspace);
                crate::weather::invalidate();
                set_absent(shared);
            }
            LocalCredentialState::Unavailable | LocalCredentialState::Retained => {
                crate::weather::invalidate();
                set_credential_unknown(shared);
            }
        }
        return Ok(Outcome::Left {
            login: Some(receipt.login),
            credentials: receipt.credential_state,
        });
    }
    if matches!(action.kind, Kind::Sync) && leave_pending(workspace) {
        return Err(Failure::before(Issue::Unavailable));
    }
    let mut session = context
        .open_session()
        .map_err(|e| Failure::before(session_issue(e)))?;
    ready(workspace).map_err(Failure::before)?;
    update_status(shared, &session);
    match action.kind {
        Kind::Join | Kind::JoinPrivate | Kind::Reconnect => {
            let id = session
                .prepare_join(matches!(action.kind, Kind::Reconnect))
                .map_err(|e| Failure::before(session_issue(e)))?;
            update_status(shared, &session);
            let token = authorize(workspace, shared, action, client)?;
            ready(workspace).map_err(Failure::before)?;
            reserve(shared, action)?;
            let joined = if matches!(action.kind, Kind::JoinPrivate) {
                client.join_unlisted(token, &id)
            } else {
                client.join(token, &id)
            };
            let joined =
                joined.map_err(|e| Failure::Issue(remote_issue(e), RemoteEffect::Unknown))?;
            let saved = session.finish_join(joined);
            update_status(shared, &session);
            saved.map_err(|_| Failure::Issue(Issue::SaveFailed, RemoteEffect::Confirmed))?;
            clear_leave_pending(workspace);
            let login = session
                .enrollment()
                .map_err(|e| Failure::Issue(session_issue(e), RemoteEffect::Confirmed))?
                .login()
                .into();
            Ok(Outcome::Joined { login })
        }
        Kind::Sync => {
            if leave_pending(workspace) {
                return Err(Failure::before(Issue::Unavailable));
            }
            let enrollment = session
                .enrollment()
                .map_err(|e| Failure::before(session_issue(e)))?;
            let now = jiff::Timestamp::now();
            let body = {
                let guard = workspace
                    .lock()
                    .map_err(|_| Failure::before(Issue::Unavailable))?;
                let workspace = guard
                    .as_ref()
                    .filter(|w| w.leaderboard_ready())
                    .ok_or_else(|| Failure::before(Issue::WorkspaceLocked))?;
                if workspace.rank_leave_pending() {
                    return Err(Failure::before(Issue::Unavailable));
                }
                workspace
                    .leaderboard_upload(
                        enrollment.device_id().as_str(),
                        i32::from(action.days),
                        now,
                    )
                    .map_err(|e| Failure::before(upload_issue(e)))?
            };
            let approved = ApprovedSyncBody::from_json(body.as_bytes().to_vec(), now)
                .map_err(|_| Failure::before(Issue::InvalidData))?;
            publish(shared, action, Progress::Preview { body })?;
            await_confirmation(shared)?;
            ready(workspace).map_err(Failure::before)?;
            if leave_pending(workspace) {
                return Err(Failure::before(Issue::Unavailable));
            }
            reserve(shared, action)?;
            let accepted = client
                .sync(enrollment.token(), &approved)
                .map_err(|e| Failure::Issue(remote_issue(e), RemoteEffect::Unknown))?;
            if let Ok(mut guard) = workspace.lock()
                && let Some(ws) = guard.as_mut()
            {
                let sent_at_ms = u64::try_from(
                    ws.wall_time()
                        .duration_since(std::time::UNIX_EPOCH)
                        .unwrap_or_default()
                        .as_millis(),
                )
                .unwrap_or(1)
                .max(1);
                ws.record_sharing_sent("rank", sent_at_ms);
            }
            Ok(Outcome::Synced {
                accepted: accepted.to_string(),
            })
        }
        Kind::Leave => {
            let enrollment = session
                .enrollment()
                .map_err(|e| Failure::before(session_issue(e)))?;
            let login = enrollment.login().to_owned();
            ready(workspace).map_err(Failure::before)?;
            reserve(shared, action)?;
            client
                .leave(enrollment.token())
                .map_err(|e| Failure::Issue(remote_issue(e), RemoteEffect::Unknown))?;
            if session.clear_after_leave().is_err() {
                crate::weather::invalidate();
                set_credential_unknown(shared);
                return Err(Failure::Issue(
                    Issue::LocalCleanupFailed,
                    RemoteEffect::Confirmed,
                ));
            }
            clear_leave_pending(workspace);
            crate::weather::invalidate();
            update_status(shared, &session);
            Ok(Outcome::Left {
                login: Some(login),
                credentials: LocalCredentialState::Removed,
            })
        }
        Kind::RecoverLeave | Kind::Forget => unreachable!(),
    }
}

pub(crate) fn leave_pending(workspace: &Arc<Mutex<Option<Workspace>>>) -> bool {
    workspace
        .lock()
        .ok()
        .and_then(|guard| guard.as_ref().map(Workspace::rank_leave_pending))
        .unwrap_or(true)
}

pub(crate) fn clear_leave_pending(workspace: &Arc<Mutex<Option<Workspace>>>) {
    if let Ok(mut guard) = workspace.lock()
        && let Some(ws) = guard.as_mut()
    {
        let _ = ws.clear_rank_leave_pending();
    }
}

pub(crate) fn ready(workspace: &Arc<Mutex<Option<Workspace>>>) -> Result<(), Issue> {
    let guard = workspace.lock().map_err(|_| Issue::Unavailable)?;
    if !guard.as_ref().is_some_and(Workspace::leaderboard_ready) {
        return Err(Issue::WorkspaceLocked);
    }
    Ok(())
}

fn inspect(workspace: &Arc<Mutex<Option<Workspace>>>) -> Result<View, Issue> {
    ready(workspace)?;
    let context = ClientContext::from_current_build().map_err(|_| Issue::Unavailable)?;
    let client = context.client();
    if !client.is_configured() {
        return Ok(View::default());
    }
    let mut view = View {
        configured: true,
        ..View::default()
    };
    let session = match context.open_session() {
        Ok(session) => session,
        Err(SessionError::Busy) => return Err(Issue::Busy),
        Err(SessionError::Unsupported) => return Err(Issue::Unsupported),
        Err(SessionError::InvalidCredential) => {
            view.enrollment = EnrollmentState::Invalid;
            return Ok(view);
        }
        Err(error) => {
            view.enrollment = EnrollmentState::Unavailable;
            view.status_issue = Some(session_issue(error));
            return Ok(view);
        }
    };
    ready(workspace)?;
    match session.status() {
        EnrollmentStatus::NotJoined => view.enrollment = EnrollmentState::NotJoined,
        EnrollmentStatus::Pending => view.enrollment = EnrollmentState::Pending,
        EnrollmentStatus::Joined { login } => {
            view.enrollment = EnrollmentState::Joined;
            view.login = Some(login.into());
        }
    }
    Ok(view)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct BeginArgs {
    kind: Kind,
    days: Option<u16>,
    confirmed: bool,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct OperationArgs {
    operation_id: String,
}

pub fn load_leaderboard(request: Request<'_>, service: &WorkspaceService) -> Result<View, Issue> {
    let _: NoArgs = arguments(&request).map_err(|_| Issue::InvalidArguments)?;
    let worker = service.5.clone();
    worker.load()
}
pub fn load_leaderboard_rank(
    request: Request<'_>,
    service: &WorkspaceService,
) -> Result<RankView, Issue> {
    let args: RankArgs = arguments(&request).map_err(|_| Issue::InvalidArguments)?;
    let worker = service.5.clone();
    worker.rank(args)
}
pub fn refresh_leaderboard(
    request: Request<'_>,
    service: &WorkspaceService,
) -> Result<View, Issue> {
    let _: NoArgs = arguments(&request).map_err(|_| Issue::InvalidArguments)?;
    let worker = service.5.clone();
    worker.refresh()
}
pub fn begin_leaderboard(request: Request<'_>, service: &WorkspaceService) -> Result<View, Issue> {
    let args: BeginArgs = arguments(&request).map_err(|_| Issue::InvalidArguments)?;
    service.5.begin(args.kind, args.days, args.confirmed)
}
pub fn cancel_leaderboard(request: Request<'_>, service: &WorkspaceService) -> Result<View, Issue> {
    let args: OperationArgs = arguments(&request).map_err(|_| Issue::InvalidArguments)?;
    service.5.cancel(&args.operation_id)
}
pub fn open_leaderboard_login_page(
    request: Request<'_>,
    service: &WorkspaceService,
) -> Result<(), Issue> {
    let args: OperationArgs = arguments(&request).map_err(|_| Issue::InvalidArguments)?;
    let worker = service.5.clone();
    worker.open_login_page(&args.operation_id)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ConfirmArgs {
    operation_id: String,
    confirmed: bool,
}
pub fn confirm_leaderboard_sync(
    request: Request<'_>,
    service: &WorkspaceService,
) -> Result<View, Issue> {
    let args: ConfirmArgs = arguments(&request).map_err(|_| Issue::InvalidArguments)?;
    service.5.confirm_sync(&args.operation_id, args.confirmed)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn worker_with_finished_operation() -> (Worker, serde_json::Value) {
        let worker = Worker::start(Arc::new(Mutex::new(None)));
        let started = worker.begin(Kind::Join, None, true).ok().unwrap();
        let deadline = Instant::now() + Duration::from_secs(2);
        loop {
            let view = worker.load().ok().unwrap();
            if !view.busy {
                assert!(matches!(
                    view.operation.as_ref().map(|operation| &operation.progress),
                    Some(Progress::Finished {
                        outcome: Outcome::Failed {
                            issue: Issue::WorkspaceLocked,
                            remote_effect: RemoteEffect::None,
                        },
                    })
                ));
                assert_eq!(view.operation.unwrap().id, started.operation.unwrap().id);
                break;
            }
            assert!(Instant::now() < deadline, "worker did not finish");
            std::thread::sleep(Duration::from_millis(1));
        }
        let receipt = serde_json::to_value(worker.refresh().ok().unwrap()).unwrap();
        assert_eq!(receipt["statusIssue"], "workspace_locked");
        (worker, receipt)
    }

    #[test]
    fn local_deletion_preflight_refusal_preserves_the_finished_operation() {
        let (worker, receipt) = worker_with_finished_operation();
        let lease = worker.local_deletion().ok().unwrap();
        assert!(matches!(worker.load(), Err(Issue::Busy)));
        assert!(matches!(worker.refresh(), Err(Issue::Busy)));
        assert!(matches!(
            worker.begin(Kind::Join, None, true),
            Err(Issue::Busy)
        ));
        assert!(matches!(worker.local_deletion(), Err(Issue::Busy)));
        drop(lease);
        assert_eq!(
            serde_json::to_value(worker.load().ok().unwrap()).unwrap(),
            receipt
        );
        assert_eq!(
            serde_json::to_value(worker.refresh().ok().unwrap()).unwrap(),
            receipt
        );
    }

    #[test]
    fn local_deletion_after_preflight_clears_the_finished_operation_on_drop() {
        for unwinding in [false, true] {
            let (worker, receipt) = worker_with_finished_operation();
            let completed = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                let mut lease = worker.local_deletion().ok().unwrap();
                lease.invalidate_cache();
                assert!(matches!(worker.load(), Err(Issue::Busy)));
                if unwinding {
                    panic!("synthetic deletion failure");
                }
            }));
            assert_eq!(completed.is_err(), unwinding);
            assert!(matches!(
                worker.cancel(receipt["operation"]["id"].as_str().unwrap()),
                Err(Issue::StaleOperation)
            ));
            assert!(matches!(worker.load(), Err(Issue::WorkspaceLocked)));
            assert!(worker.local_deletion().is_ok());
        }
    }

    #[test]
    fn begin_rejects_invalid_days_without_queueing_work() {
        let worker = Worker::start(Arc::new(Mutex::new(None)));
        for days in [0, 367, u16::MAX] {
            assert!(matches!(
                worker.begin(Kind::Sync, Some(days), true),
                Err(Issue::InvalidArguments)
            ));
        }
        for kind in [
            Kind::Join,
            Kind::Reconnect,
            Kind::Leave,
            Kind::RecoverLeave,
            Kind::Forget,
        ] {
            for days in [0, 1, 366] {
                assert!(matches!(
                    worker.begin(kind, Some(days), true),
                    Err(Issue::InvalidArguments)
                ));
            }
        }
        let control = worker.shared.control.lock().unwrap();
        assert!(control.queued.is_none());
        assert!(!control.working);
        let view = control.result.as_ref().ok().unwrap();
        assert!(!view.busy);
        assert!(view.operation.is_none());
    }

    #[test]
    fn begin_requires_consent_without_queueing_work() {
        let worker = Worker::start(Arc::new(Mutex::new(None)));
        for kind in [
            Kind::Join,
            Kind::Reconnect,
            Kind::Sync,
            Kind::Leave,
            Kind::RecoverLeave,
            Kind::Forget,
        ] {
            assert!(matches!(
                worker.begin(kind, None, false),
                Err(Issue::ConsentRequired)
            ));
        }
        let control = worker.shared.control.lock().unwrap();
        assert!(control.queued.is_none());
        assert!(!control.working);
        assert!(control.result.as_ref().ok().unwrap().operation.is_none());
    }

    #[test]
    fn begin_accepts_sync_day_boundaries_and_default() {
        for days in [None, Some(1), Some(30), Some(366)] {
            let worker = Worker::start(Arc::new(Mutex::new(None)));
            let view = worker.begin(Kind::Sync, days, true).ok().unwrap();
            assert!(view.busy);
            assert!(matches!(
                view.operation,
                Some(Operation {
                    kind: Kind::Sync,
                    progress: Progress::Preparing,
                    ..
                })
            ));
        }
    }

    #[test]
    fn public_view_carries_the_board_and_no_invented_numbers() {
        let standings = Standings {
            title: "Top".into(),
            period: Period::ThirtyDays,
            metric: Metric::Tokens,
            entries: vec![openusage_board::RankEntry {
                rank: 1,
                login: "alpha".into(),
                total_tokens: 9,
                estimated_value_micros: None,
                active_days: 4,
                last_active: "2026-11-12".into(),
            }],
            field: None,
        };
        let value = serde_json::to_value(public_view(standings)).unwrap();
        assert!(value["entry"].is_null());
        assert!(value["snapshotAt"].is_null());
        assert!(value["totalParticipants"].is_null());
        assert_eq!(value["board"][0]["login"], "alpha");
        assert_eq!(value["board"][0]["totalTokens"], "9");
        assert!(value["board"][0]["estimatedValueMicros"].is_null());
        assert_eq!(value["board"][0]["activeDays"], "4");
        assert_eq!(value["board"][0]["lastActive"], "2026-11-12");
        assert!(value["field"].is_null());
    }

    #[test]
    fn the_field_reaches_the_renderer_as_decimal_text_with_no_person() {
        let reply = r#"{"title":"Self-reported","period":"30d","metric":"tokens","entries":[],"field":[{"low":"5","high":"10","count":"2"},{"low":"10","high":"20","count":"0"},{"low":"20","high":"50","count":"1"}]}"#;
        let standings: Standings = serde_json::from_str(reply).unwrap();
        let value = serde_json::to_value(public_view(standings)).unwrap();
        assert_eq!(
            value["field"],
            serde_json::json!([
                {"low":"5","high":"10","count":"2"},
                {"low":"10","high":"20","count":"0"},
                {"low":"20","high":"50","count":"1"}
            ])
        );
        let own: openusage_board::OwnRank = serde_json::from_str(
            r#"{"title":"Self-reported","period":"all","metric":"value","snapshotAt":"2026-11-13T10:00:00.000Z","totalParticipants":1,"entry":null,"field":[{"low":"0","high":"1","count":"1"}]}"#,
        )
        .unwrap();
        assert_eq!(
            serde_json::to_value(field_view(own.field)).unwrap(),
            serde_json::json!([{"low":"0","high":"1","count":"1"}])
        );
    }

    #[test]
    fn a_bad_field_or_row_number_does_not_parse() {
        let entry = r#"{"rank":1,"login":"alpha","totalTokens":9,"estimatedValueMicros":null,"activeDays":4,"lastActive":"2026-11-12"}"#;
        for field in [
            r#"[{"low":1,"high":2,"count":1}]"#,
            r#"[{"low":"01","high":"2","count":"1"}]"#,
            r#"[{"low":"-1","high":"2","count":"1"}]"#,
            r#"[{"low":"1","high":"2","count":"1","login":"alpha"}]"#,
        ] {
            let reply = format!(
                r#"{{"title":"Self-reported","period":"30d","metric":"tokens","entries":[{entry}],"field":{field}}}"#
            );
            assert!(
                serde_json::from_str::<Standings>(&reply).is_err(),
                "{field}"
            );
        }
        let no_days = entry.replace(r#","activeDays":4"#, "");
        let reply = format!(
            r#"{{"title":"Self-reported","period":"30d","metric":"tokens","entries":[{no_days}]}}"#
        );
        assert!(serde_json::from_str::<Standings>(&reply).is_err());
    }

    #[test]
    fn rank_read_needs_an_unlocked_workspace_before_any_request() {
        let worker = Worker::start(Arc::new(Mutex::new(None)));
        let args = RankArgs {
            period: Period::SevenDays,
            metric: Metric::Tokens,
            board: true,
        };
        assert!(matches!(worker.rank(args), Err(Issue::WorkspaceLocked)));
    }
}
