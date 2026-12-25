//! Read-only history and explicit, local planning commands. No provider starts.
use super::{CommandError, Workspace};
use crate::{
    Request, WorkspaceService, arguments,
    notifications::{DeliveryOutcome, NotificationSink, ResetNotification},
};
use openusage_storage::{
    ActivityError,
    workbench::{Action, Coverage, Query, Report},
};
use serde::Deserialize;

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

fn now(w: &Workspace) -> Result<String, CommandError> {
    crate::restore::timestamp(w.wall_time()).ok_or(CommandError::StorageUnavailable)
}
pub(crate) struct WeatherWindow {
    pub(crate) profile_id: String,
    pub(crate) provider: String,
    pub(crate) run_id: String,
    pub(crate) vote: openusage_storage::workbench::WeatherVote,
}
fn failure(e: ActivityError) -> CommandError {
    match e {
        ActivityError::InvalidInput => CommandError::InvalidArguments,
        ActivityError::ProfileUnavailable => CommandError::ProfileNotFound,
        _ => CommandError::StorageUnavailable,
    }
}
pub fn load_workbench(
    request: Request<'_>,
    service: &WorkspaceService,
) -> Result<Report, CommandError> {
    let query: Query = arguments(&request)?;
    service.access(move |w| {
        let live = w.live_quota_for_insights(&query.profile_id);
        let at = now(w)?;
        w.storage
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .workbench(&query, &at, live)
            .map_err(failure)
    })
}
pub fn change_workbench(
    request: Request<'_>,
    service: &WorkspaceService,
) -> Result<(), CommandError> {
    let edit: Edit = arguments(&request)?;
    service.access(move |w| {
        let live = w.live_quota(&edit.profile_id);
        let at = now(w)?;
        w.storage
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .change_workbench(&edit.profile_id, edit.action, &at, live)
            .map_err(failure)
    })
}
pub fn subscription_coverage(
    request: Request<'_>,
    service: &WorkspaceService,
) -> Result<Coverage, CommandError> {
    let c: Comparison = arguments(&request)?;
    service.access(move |w| {
        let at = now(w)?;
        w.storage
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .subscription_coverage(&c.first, &c.second, c.from, c.to, &at)
            .map_err(failure)
    })
}
impl Workspace {
    /// Live accounts that opted in to Community Weather. Reads consent before anything else.
    fn weather_profiles(&self) -> Result<Vec<(String, &'static str)>, CommandError> {
        let storage = self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        let opted_in: std::collections::BTreeSet<String> = storage
            .weather_opt_in_profiles()
            .map_err(failure)?
            .into_iter()
            .map(|(id, _)| id)
            .collect();
        if opted_in.is_empty() {
            return Ok(Vec::new());
        }
        Ok(storage
            .list_profiles()
            .map_err(|_| CommandError::StorageUnavailable)?
            .into_iter()
            .filter(|p| opted_in.contains(&p.id) && self.live_quota_for_profile(p))
            .map(|p| (p.id, p.provider.as_str()))
            .collect())
    }

    /// Whether any live account opted in. Reads no history.
    pub(crate) fn weather_wanted(&self) -> bool {
        self.weather_profiles()
            .is_ok_and(|profiles| !profiles.is_empty())
    }

    /// Disables Community Weather opt-in on every profile.
    pub(crate) fn disable_all_weather(&mut self) -> Result<(), CommandError> {
        self.storage
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .disable_all_weather()
            .map_err(failure)
    }

    pub(crate) fn record_sharing_sent(&mut self, service: &str, at_ms: u64) {
        if let Some(storage) = self.storage.as_mut() {
            let _ = storage.record_sharing_sent(service, at_ms);
        }
    }

    pub(crate) fn sharing_last_sent(&self, service: &str) -> Option<u64> {
        self.storage
            .as_ref()
            .and_then(|s| s.sharing_last_sent(service).ok().flatten())
    }

    pub(crate) fn clear_sharing_receipt(&mut self, service: &str) {
        if let Some(storage) = self.storage.as_mut() {
            let _ = storage.clear_sharing_receipt(service);
        }
    }

    #[allow(dead_code)]
    pub(crate) fn clear_sharing_receipts(&mut self) {
        if let Some(storage) = self.storage.as_mut() {
            let _ = storage.clear_sharing_receipts();
        }
    }

    /// Opted-in live windows for Community Weather, with workspace session, block and answers.
    pub(crate) fn weather_windows(
        &mut self,
    ) -> Result<(String, u64, Vec<WeatherWindow>), CommandError> {
        let session = self.weather_session().to_owned();
        let wall = self.wall_time();
        let block = wall
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |d| d.as_secs() / crate::weather::BLOCK_SECONDS);
        let live = self.weather_profiles()?;
        if live.is_empty() {
            return Ok((session, block, Vec::new()));
        }
        let now = crate::restore::timestamp(wall).ok_or(CommandError::StorageUnavailable)?;
        let storage = self.storage.as_mut().ok_or(CommandError::WorkspaceLocked)?;
        let mut out = Vec::new();
        for (id, provider) in live {
            let Some(run_id) = storage
                .current_quota(&id)
                .map_err(|_| CommandError::StorageUnavailable)?
                .map(|q| q.commit.collection_run_id)
            else {
                continue;
            };
            for vote in storage.weather_votes(&id, &now, true).map_err(failure)? {
                out.push(WeatherWindow {
                    profile_id: id.clone(),
                    provider: provider.into(),
                    run_id: run_id.clone(),
                    vote,
                });
            }
        }
        Ok((session, block, out))
    }
    pub(super) fn live_quota_ids(&self) -> Vec<String> {
        self.quota_sessions
            .keys()
            .filter(|id| self.live_quota(id))
            .cloned()
            .collect()
    }

    pub(super) fn dispatch_workbench(&mut self, now: &str, sink: &NotificationSink) -> bool {
        let live = self.live_quota_ids();
        let Some(storage) = self.storage.as_mut() else {
            return false;
        };
        let Ok(Some(event)) = storage.claim_workbench(now, &live) else {
            return false;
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
        true
    }
}
