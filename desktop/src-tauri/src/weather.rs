//! Community Capacity Weather (WB-29, SC-041). Off until the person opts in for an account.
//! A vote is one yes or no per group and three-hour block, sent only with a Rank sign-in.
//! Reading the published share needs no sign-in and sends no token.
use crate::{WorkspaceService, arguments, workspace::CommandError};
use openusage_board::{ClientContext, WeatherGroup, WeatherReport, WeatherVote};
use serde::Serialize;
use std::{
    collections::BTreeMap,
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::State;

/// Votes already sent this block. A changed answer is sent again; the service keeps the latest.
static SENT: Mutex<Option<(u64, Vec<WeatherVote>)>> = Mutex::new(None);
const BLOCK_SECONDS: u64 = 3 * 3600;
/// Only Codex reports quota percentages today.
const PROVIDER: &str = "codex";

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
    /// Whether this exchange sent this device's answers.
    voted: bool,
}

#[tauri::command]
pub(crate) async fn exchange_weather(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<WeatherView, CommandError> {
    let _: crate::ListProfilesArgs = arguments(&request)?;
    let workspace = std::sync::Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        // The workspace lock is held only to read local windows, never during HTTP.
        let windows = {
            let mut guard = workspace
                .lock()
                .map_err(|_| CommandError::StorageUnavailable)?;
            guard
                .as_mut()
                .ok_or(CommandError::WorkspaceLocked)?
                .weather_windows()?
        };
        Ok(exchange(windows))
    })
    .await
    .map_err(|_| CommandError::StorageUnavailable)?
}

fn exchange(windows: Vec<(String, openusage_storage::workbench::WeatherVote)>) -> WeatherView {
    // One answer per group: yes if any of this person's accounts in it is unusual.
    let mut groups: BTreeMap<WeatherGroup, (Vec<String>, Option<bool>)> = BTreeMap::new();
    for (profile, window) in windows {
        let Some(group) = WeatherGroup::new(PROVIDER, &window.plan, window.minutes) else {
            continue;
        };
        let entry = groups.entry(group).or_default();
        entry.0.push(profile);
        entry.1 = match (entry.1, window.unusual) {
            (Some(a), Some(b)) => Some(a || b),
            (a, b) => a.or(b),
        };
    }
    let votes: Vec<WeatherVote> = groups
        .iter()
        .filter_map(|(group, (_, unusual))| {
            Some(WeatherVote {
                group: group.clone(),
                unusual: (*unusual)?,
            })
        })
        .take(16)
        .collect();
    let Ok(context) = ClientContext::from_current_build() else {
        return WeatherView {
            groups: view(groups, |_| None),
            voted: false,
        };
    };
    let voted = !votes.is_empty() && send(&context, votes);
    WeatherView {
        groups: view(groups, |group| context.client().weather(group).ok()),
        voted,
    }
}

fn send(context: &ClientContext, votes: Vec<WeatherVote>) -> bool {
    let block = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs() / BLOCK_SECONDS);
    let mut sent = SENT.lock().unwrap_or_else(|p| p.into_inner());
    if sent.as_ref() == Some(&(block, votes.clone())) {
        return true;
    }
    // No Rank sign-in, a busy credential store or a refused request: no vote this time.
    let Ok(session) = context.open_session() else {
        return false;
    };
    let Ok(enrollment) = session.enrollment() else {
        return false;
    };
    if context
        .client()
        .weather_vote(enrollment.token(), &votes)
        .is_err()
    {
        return false;
    }
    *sent = Some((block, votes));
    true
}

fn view(
    groups: BTreeMap<WeatherGroup, (Vec<String>, Option<bool>)>,
    read: impl Fn(&WeatherGroup) -> Option<WeatherReport>,
) -> Vec<GroupView> {
    groups
        .into_iter()
        .map(|(group, (profile_ids, _))| GroupView {
            report: read(&group),
            provider: group.provider,
            plan: group.plan,
            minutes: group.minutes,
            profile_ids,
        })
        .collect()
}
