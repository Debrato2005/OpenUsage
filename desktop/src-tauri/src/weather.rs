//! Community Capacity Weather (WB-29, SC-041). Off until the person opts in for an account.
//! A vote is one yes or no per group and three-hour block, sent only with a Rank sign-in.
//! Reading the published share needs no sign-in and sends no token.
use crate::{
    WorkspaceService, arguments,
    workspace::{CommandError, workbench::WeatherWindow},
};
use openusage_board::{ClientContext, WeatherGroup, WeatherReport, WeatherVote};
use serde::Serialize;
use std::{
    collections::BTreeMap,
    sync::{Arc, Mutex},
};
use tauri::State;

pub(crate) const BLOCK_SECONDS: u64 = 3 * 3600;

type RunSet = Vec<(String, String)>;

#[derive(Default)]
struct VoteState {
    /// Last answer accepted by the service for each group in its three-hour block.
    accepted: BTreeMap<WeatherGroup, (u64, bool)>,
    /// Last refused answer for each group with the contributing `(profile_id, run_id)` set.
    refused: BTreeMap<WeatherGroup, (u64, bool, RunSet)>,
}

static SENT: Mutex<Option<VoteState>> = Mutex::new(None);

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
pub(crate) struct WeatherView {
    groups: Vec<GroupView>,
    /// Whether this exchange sent or already held all current answers for this block.
    voted: bool,
}

#[tauri::command]
pub(crate) async fn exchange_weather(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<WeatherView, CommandError> {
    let _: crate::ListProfilesArgs = arguments(&request)?;
    let workspace = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        // The workspace lock is held only to read local windows, never during HTTP.
        let (block, windows) = {
            let mut guard = workspace
                .lock()
                .map_err(|_| CommandError::StorageUnavailable)?;
            guard
                .as_mut()
                .ok_or(CommandError::WorkspaceLocked)?
                .weather_windows()?
        };
        Ok(exchange(block, windows))
    })
    .await
    .map_err(|_| CommandError::StorageUnavailable)?
}

/// Sends due votes after a new reading without touching the workspace lock during HTTP.
pub(crate) fn send_if_due(workspace: &Arc<Mutex<Option<crate::workspace::Workspace>>>) {
    let Ok((block, windows)) = workspace.lock().map_err(|_| ()).and_then(|mut guard| {
        guard
            .as_mut()
            .ok_or(())?
            .weather_windows()
            .map_err(|_| ())
    }) else {
        return;
    };
    if windows.is_empty() {
        return;
    }
    let (_, votes) = group_windows(windows);
    if votes.is_empty() {
        return;
    }
    let Ok(context) = ClientContext::from_current_build() else {
        return;
    };
    send(&context, block, &votes);
}

type GroupEntry = (Vec<String>, BTreeMap<String, String>, Option<bool>);

fn group_windows(
    windows: Vec<WeatherWindow>,
) -> (BTreeMap<WeatherGroup, GroupEntry>, Vec<(WeatherVote, RunSet)>) {
    // One answer per group: yes if any of this person's accounts in it is unusual.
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

fn exchange(block: u64, windows: Vec<WeatherWindow>) -> WeatherView {
    let (groups, votes) = group_windows(windows);
    let Ok(context) = ClientContext::from_current_build() else {
        return WeatherView {
            groups: view(groups, |_| None),
            voted: false,
        };
    };
    let voted = !votes.is_empty() && send(&context, block, &votes);
    WeatherView {
        groups: view(groups, |group| context.client().weather(group).ok()),
        voted,
    }
}

fn send(context: &ClientContext, block: u64, votes: &[(WeatherVote, RunSet)]) -> bool {
    let mut slot = SENT.lock().unwrap_or_else(|p| p.into_inner());
    let state = slot.get_or_insert_with(VoteState::default);
    state.accepted.retain(|_, (b, _)| *b == block);
    state.refused.retain(|_, (b, _, _)| *b == block);
    let due: Vec<(&WeatherVote, &RunSet)> = votes
        .iter()
        .filter(|(vote, runs)| {
            state.accepted.get(&vote.group) != Some(&(block, vote.unusual))
                && state
                    .refused
                    .get(&vote.group)
                    .is_none_or(|(b, ans, prev)| *b != block || *ans != vote.unusual || prev != runs)
        })
        .take(16)
        .map(|(vote, runs)| (vote, runs))
        .collect();
    if due.is_empty() {
        return votes
            .iter()
            .all(|(vote, _)| state.accepted.get(&vote.group) == Some(&(block, vote.unusual)));
    }
    // No Rank sign-in, a busy credential store or a refused request: no vote this time.
    let Ok(session) = context.open_session() else {
        return false;
    };
    let Ok(enrollment) = session.enrollment() else {
        return false;
    };
    let payload: Vec<WeatherVote> = due.iter().map(|(vote, _)| (*vote).clone()).collect();
    if context
        .client()
        .weather_vote(enrollment.token(), &payload)
        .is_err()
    {
        for (vote, runs) in due {
            state
                .refused
                .insert(vote.group.clone(), (block, vote.unusual, runs.clone()));
        }
        return false;
    }
    for (vote, _) in due {
        state
            .accepted
            .insert(vote.group.clone(), (block, vote.unusual));
        state.refused.remove(&vote.group);
    }
    votes
        .iter()
        .all(|(vote, _)| state.accepted.get(&vote.group) == Some(&(block, vote.unusual)))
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
