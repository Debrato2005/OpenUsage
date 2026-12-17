//! Read-only history and explicit, local planning commands. No provider starts.
use super::{CommandError, Workspace};
use crate::{
    WorkspaceService, arguments,
    notifications::{DeliveryOutcome, NotificationSink, ResetNotification},
    subscriptions::access,
};
use openusage_storage::{
    ActivityError,
    workbench::{Action, Coverage, Query, Report},
};
use serde::Deserialize;
use tauri::State;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Edit {
    profile_id: String,
    action: Action,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Comparison {
    first: String,
    second: String,
    from: i64,
    to: i64,
}

fn now() -> Result<String, CommandError> {
    crate::restore::timestamp(std::time::SystemTime::now()).ok_or(CommandError::StorageUnavailable)
}
fn failure(e: ActivityError) -> CommandError {
    match e {
        ActivityError::InvalidInput => CommandError::InvalidArguments,
        ActivityError::ProfileUnavailable => CommandError::ProfileNotFound,
        _ => CommandError::StorageUnavailable,
    }
}
#[tauri::command]
pub async fn load_workbench(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<Report, CommandError> {
    let query: Query = arguments(&request)?;
    access(service, move |w| {
        let live = w.live_quota(&query.profile_id);
        w.storage
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .workbench(&query, &now()?, live)
            .map_err(failure)
    })
    .await
}
#[tauri::command]
pub async fn change_workbench(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<(), CommandError> {
    let edit: Edit = arguments(&request)?;
    access(service, move |w| {
        let live = w.live_quota(&edit.profile_id);
        w.storage
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .change_workbench(&edit.profile_id, edit.action, &now()?, live)
            .map_err(failure)
    })
    .await
}
#[tauri::command]
pub async fn subscription_coverage(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<Coverage, CommandError> {
    let c: Comparison = arguments(&request)?;
    access(service, move |w| {
        w.storage
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .subscription_coverage(&c.first, &c.second, c.from, c.to, &now()?)
            .map_err(failure)
    })
    .await
}
impl Workspace {
    /// Opted-in live windows for Community Weather, with their answers (SC-041).
    pub(crate) fn weather_windows(
        &mut self,
    ) -> Result<Vec<(String, openusage_storage::workbench::WeatherVote)>, CommandError> {
        let now = now()?;
        let live: Vec<_> = self
            .quota_sessions
            .keys()
            .filter(|id| self.live_quota(id))
            .cloned()
            .collect();
        let storage = self.storage.as_mut().ok_or(CommandError::WorkspaceLocked)?;
        let mut out = Vec::new();
        for id in live {
            for vote in storage.weather_votes(&id, &now, true).map_err(failure)? {
                out.push((id.clone(), vote));
            }
        }
        Ok(out)
    }
    pub(super) fn dispatch_workbench(&mut self, now: &str, sink: &NotificationSink) {
        let live: Vec<_> = self
            .quota_sessions
            .keys()
            .filter(|id| self.live_quota(id))
            .cloned()
            .collect();
        let Some(storage) = self.storage.as_mut() else {
            return;
        };
        let Ok(Some(event)) = storage.claim_workbench(now, &live) else {
            return;
        };
        let outcome = ResetNotification::workbench(&event)
            .map_or(DeliveryOutcome::Rejected, |notification| {
                sink.submit(&notification)
            });
        match outcome {
            DeliveryOutcome::Uncertain => (),
            _ => {
                let _ = storage
                    .finish_workbench(&event.id, matches!(outcome, DeliveryOutcome::Accepted));
            }
        }
    }
}
