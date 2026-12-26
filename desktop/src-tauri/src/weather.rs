//! Community Capacity Weather (WB-29, SC-041, SC-056). Off until the person opts in for an account.
//! A vote is one yes or no per group and three-hour block, sent only with a Rank sign-in.
//! Reading the published share needs no sign-in and sends no token.
use crate::{
    NoArgs, Request, WorkspaceService, arguments,
    workspace::{CommandError, Workspace, workbench::WeatherWindow},
};
use openusage_board::{ClientContext, Enrollment, WeatherGroup, WeatherReport, WeatherVote};
use serde::Serialize;
use std::{
    collections::{BTreeMap, BTreeSet},
    sync::{
        Arc, Condvar, Mutex,
        atomic::{AtomicBool, AtomicU64, Ordering},
    },
    thread::JoinHandle,
};

pub(crate) const BLOCK_SECONDS: u64 = 3 * 3600;
const MAX_BATCH: usize = 16;

type RunSet = Vec<(String, String)>;
type SharedWorkspace = Arc<Mutex<Option<Workspace>>>;
type SenderSignal = Arc<(AtomicBool, Mutex<bool>, Condvar)>;

#[derive(Clone, Debug, PartialEq, Eq)]
struct EnrollmentKey {
    origin: String,
    device_id: String,
    login: String,
}

impl From<&Enrollment> for EnrollmentKey {
    fn from(enrollment: &Enrollment) -> Self {
        Self {
            origin: enrollment.service_origin().to_owned(),
            device_id: enrollment.device_id().as_str().to_owned(),
            login: enrollment.login().to_owned(),
        }
    }
}

struct VoteState {
    epoch: u64,
    workspace_session: Option<String>,
    enrollment: Option<EnrollmentKey>,
    /// Last answer accepted by the service for each group in its three-hour block.
    accepted: BTreeMap<WeatherGroup, (u64, bool)>,
    /// Last refused answer for each group with the contributing `(profile_id, run_id)` set.
    refused: BTreeMap<WeatherGroup, (u64, bool, RunSet)>,
}

impl VoteState {
    const fn new() -> Self {
        Self {
            epoch: 0,
            workspace_session: None,
            enrollment: None,
            accepted: BTreeMap::new(),
            refused: BTreeMap::new(),
        }
    }

    fn reset(&mut self, epoch: u64, workspace_session: Option<String>) {
        self.epoch = epoch;
        self.workspace_session = workspace_session;
        self.enrollment = None;
        self.accepted.clear();
        self.refused.clear();
    }
}

/// Lock ordering: `SEND_LOCK` is always acquired before locking `workspace`, and never while
/// holding `workspace`. HTTP runs with `SEND_LOCK` held so concurrent callers cannot queue stale
/// snapshots, and with no `workspace` lock held.
static SEND_LOCK: Mutex<VoteState> = Mutex::new(VoteState::new());
static INVALIDATE_EPOCH: AtomicU64 = AtomicU64::new(0);
static SIGNAL: Mutex<Option<SenderSignal>> = Mutex::new(None);

/// Wait-free invalidation for enrollment departure or scenario reset.
pub fn invalidate() {
    INVALIDATE_EPOCH.fetch_add(1, Ordering::Release);
}

/// Non-blocking wakeup for the single bounded background Weather sender thread.
pub(crate) fn notify() {
    let signal = SIGNAL.lock().unwrap_or_else(|p| p.into_inner()).clone();
    if let Some(signal) = signal {
        *signal.1.lock().unwrap_or_else(|p| p.into_inner()) = true;
        signal.2.notify_one();
    }
}

/// Single bounded background sender that coalesces bursts of accepted readings without stalling
/// provider dispatch or holding the workspace mutex across HTTP.
pub struct Sender {
    stop: SenderSignal,
    thread: Mutex<Option<JoinHandle<()>>>,
}

impl Sender {
    pub(crate) fn start(workspace: SharedWorkspace) -> Self {
        let stop = Arc::new((AtomicBool::new(false), Mutex::new(false), Condvar::new()));
        *SIGNAL.lock().unwrap_or_else(|p| p.into_inner()) = Some(Arc::clone(&stop));
        let signal = Arc::clone(&stop);
        let thread = std::thread::spawn(move || {
            while !signal.0.load(Ordering::Acquire) {
                let pending = {
                    let guard = signal.1.lock().unwrap_or_else(|p| p.into_inner());
                    let mut woken = signal
                        .2
                        .wait_while(guard, |woken| !*woken && !signal.0.load(Ordering::Acquire))
                        .unwrap_or_else(|p| p.into_inner());
                    let was = *woken;
                    *woken = false;
                    was
                };
                if signal.0.load(Ordering::Acquire) {
                    break;
                }
                if pending {
                    send_now(&workspace);
                }
            }
        });
        Self {
            stop,
            thread: Mutex::new(Some(thread)),
        }
    }

    pub(crate) fn close(&self) {
        self.stop.0.store(true, Ordering::Release);
        *self.stop.1.lock().unwrap_or_else(|p| p.into_inner()) = true;
        self.stop.2.notify_all();
        {
            let mut slot = SIGNAL.lock().unwrap_or_else(|p| p.into_inner());
            if slot.as_ref().is_some_and(|s| Arc::ptr_eq(s, &self.stop)) {
                *slot = None;
            }
        }
        if let Some(thread) = self.thread.lock().unwrap_or_else(|p| p.into_inner()).take() {
            let _ = thread.join();
        }
    }
}

impl Drop for Sender {
    fn drop(&mut self) {
        self.close();
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GroupView {
    provider: String,
    plan: String,
    minutes: u32,
    profile_ids: Vec<String>,
    /// Null when the service could not be reached.
    report: Option<WeatherReport>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WeatherView {
    groups: Vec<GroupView>,
    /// Whether all current answers for this block are accepted by the service.
    voted: bool,
}

pub fn exchange_weather(
    request: Request<'_>,
    service: &WorkspaceService,
) -> Result<WeatherView, CommandError> {
    let _: NoArgs = arguments(&request)?;
    exchange(&service.0)
}

/// Sends all due votes right now, serializing before reading workspace state and draining every
/// batch of at most 16 groups without retrying a failed batch in the same pass.
pub fn send_now(workspace: &SharedWorkspace) {
    let Ok(context) = ClientContext::from_current_build() else {
        return;
    };
    send_locked(workspace, &context);
}

type GroupEntry = (Vec<String>, BTreeMap<String, String>, Option<bool>);

fn read_workspace(
    workspace: &SharedWorkspace,
) -> Result<(String, u64, Vec<WeatherWindow>), CommandError> {
    let mut guard = workspace
        .lock()
        .map_err(|_| CommandError::StorageUnavailable)?;
    guard
        .as_mut()
        .ok_or(CommandError::WorkspaceLocked)?
        .weather_windows()
}

fn group_windows(
    windows: Vec<WeatherWindow>,
) -> (
    BTreeMap<WeatherGroup, GroupEntry>,
    Vec<(WeatherVote, RunSet)>,
) {
    // One answer per group: yes if any of this person's accounts in it sees unusual drain.
    let mut groups: BTreeMap<WeatherGroup, GroupEntry> = BTreeMap::new();
    for window in windows {
        let Some(group) =
            WeatherGroup::new(&window.provider, &window.vote.plan, window.vote.minutes)
        else {
            continue;
        };
        let entry = groups.entry(group).or_default();
        if !entry.0.contains(&window.profile_id) {
            entry.0.push(window.profile_id.clone());
        }
        if let Some(unusual) = window.vote.unusual {
            entry.1.insert(window.profile_id, window.run_id);
            entry.2 = Some(entry.2.unwrap_or(false) || unusual);
        }
    }
    let votes = groups
        .iter()
        .filter_map(|(group, (_, runs, unusual))| {
            let run_set = runs.iter().map(|(k, v)| (k.clone(), v.clone())).collect();
            Some((
                WeatherVote {
                    group: group.clone(),
                    unusual: (*unusual)?,
                },
                run_set,
            ))
        })
        .collect();
    (groups, votes)
}

fn exchange(workspace: &SharedWorkspace) -> Result<WeatherView, CommandError> {
    let Ok(context) = ClientContext::from_current_build() else {
        let (_, _, windows) = read_workspace(workspace)?;
        let (groups, _) = group_windows(windows);
        return Ok(WeatherView {
            groups: view(groups, |_| None),
            voted: false,
        });
    };
    let voted = send_locked(workspace, &context);
    // Re-read current consent after voting so shares are never fetched for revoked accounts.
    let (_, _, windows) = read_workspace(workspace)?;
    let (groups, _) = group_windows(windows);
    Ok(WeatherView {
        groups: view(groups, |group| context.client().weather(group).ok()),
        voted,
    })
}

fn send_locked(workspace: &SharedWorkspace, context: &ClientContext) -> bool {
    let mut state = SEND_LOCK.lock().unwrap_or_else(|p| p.into_inner());
    let mut failed_this_pass = BTreeSet::new();
    loop {
        if !workspace.lock().is_ok_and(|guard| {
            guard
                .as_ref()
                .is_some_and(|ws| ws.weather_wanted() && !ws.rank_leave_pending())
        }) {
            return false;
        }
        // The credential store can wait for the person, and answers, consent, resets and the block
        // can change meanwhile. So it opens first, and nothing read before it is ever sent.
        let Ok(session) = context.open_session() else {
            return false;
        };
        let epoch = INVALIDATE_EPOCH.load(Ordering::Acquire);
        let (ws_session, block, windows) = {
            let Ok(mut guard) = workspace.lock() else {
                return false;
            };
            let Some(ws) = guard.as_mut() else {
                return false;
            };
            if !ws.weather_wanted() || ws.rank_leave_pending() {
                return false;
            }
            let Ok(snapshot) = ws.weather_windows() else {
                return false;
            };
            snapshot
        };
        if state.epoch != epoch || state.workspace_session.as_deref() != Some(ws_session.as_str()) {
            state.reset(epoch, Some(ws_session));
        }
        let Ok(enrollment) = session.enrollment() else {
            state.enrollment = None;
            state.accepted.clear();
            state.refused.clear();
            return false;
        };
        let (_, votes) = group_windows(windows);
        if votes.is_empty() {
            return false;
        }
        let key = EnrollmentKey::from(enrollment);
        if state.enrollment.as_ref() != Some(&key) {
            state.enrollment = Some(key);
            state.accepted.clear();
            state.refused.clear();
        }
        state.accepted.retain(|_, (b, _)| *b == block);
        state.refused.retain(|_, (b, _, _)| *b == block);
        let batch: Vec<(WeatherVote, RunSet)> = votes
            .iter()
            .filter(|(vote, runs)| {
                !failed_this_pass.contains(&vote.group)
                    && state.accepted.get(&vote.group) != Some(&(block, vote.unusual))
                    && state.refused.get(&vote.group).is_none_or(|(b, ans, prev)| {
                        *b != block || *ans != vote.unusual || prev != runs
                    })
            })
            .take(MAX_BATCH)
            .cloned()
            .collect();
        if batch.is_empty() {
            return votes
                .iter()
                .all(|(vote, _)| state.accepted.get(&vote.group) == Some(&(block, vote.unusual)));
        }
        let payload: Vec<WeatherVote> = batch.iter().map(|(vote, _)| vote.clone()).collect();
        let result = context.client().weather_vote(enrollment.token(), &payload);
        drop(session);
        let after_epoch = INVALIDATE_EPOCH.load(Ordering::Acquire);
        if after_epoch != epoch {
            state.reset(after_epoch, None);
            return false;
        }
        match result {
            Ok(()) => {
                if let Ok(mut guard) = workspace.lock()
                    && let Some(ws) = guard.as_mut()
                    && let Ok(ms) = u64::try_from(
                        ws.wall_time()
                            .duration_since(std::time::UNIX_EPOCH)
                            .unwrap_or_default()
                            .as_millis(),
                    )
                {
                    ws.record_sharing_sent("weather", ms.max(1));
                }
                for (vote, _) in batch {
                    state
                        .accepted
                        .insert(vote.group.clone(), (block, vote.unusual));
                    state.refused.remove(&vote.group);
                }
            }
            Err(_) => {
                for (vote, runs) in batch {
                    failed_this_pass.insert(vote.group.clone());
                    state
                        .refused
                        .insert(vote.group.clone(), (block, vote.unusual, runs));
                }
            }
        }
    }
}

fn view(
    groups: BTreeMap<WeatherGroup, GroupEntry>,
    read: impl Fn(&WeatherGroup) -> Option<WeatherReport>,
) -> Vec<GroupView> {
    groups
        .into_iter()
        .map(|(group, (profile_ids, _, _))| GroupView {
            report: read(&group),
            provider: group.provider,
            plan: group.plan,
            minutes: group.minutes,
            profile_ids,
        })
        .collect()
}
