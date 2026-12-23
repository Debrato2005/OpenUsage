//! The switch and the list for Claude Code activity (OU-AGENT-001, SC-059).
use super::*;
use openusage_storage::agent_activity::{
    ActivityError, ActivityStore, SessionActivity, SettingsChange, preview,
};
use std::path::Path;

#[derive(Debug, Serialize, PartialEq, Eq)]
pub(crate) struct AgentActivityView {
    enabled: bool,
    sessions: Vec<SessionActivity>,
}

fn settings_error(error: ActivityError) -> CommandError {
    match error {
        ActivityError::SettingsUnreadable => CommandError::ToolSettingsUnreadable,
        ActivityError::WriteFailed => CommandError::ToolSettingsNotSaved,
    }
}

impl Workspace {
    fn activity_store(&self) -> ActivityStore {
        ActivityStore::new(&self.directory)
    }

    /// Takes in the waiting events and shows the state of each session at the app clock.
    pub(crate) fn agent_activity(&self) -> AgentActivityView {
        let now = self
            .wall_time()
            .duration_since(std::time::UNIX_EPOCH)
            .ok()
            .and_then(|time| i64::try_from(time.as_millis()).ok())
            .unwrap_or(0);
        let sessions = self.activity_store().sessions(now);
        AgentActivityView {
            enabled: sessions.is_some(),
            sessions: sessions.unwrap_or_default(),
        }
    }

    pub(crate) fn turn_on_agent_activity(
        &self,
        tool_folder: &Path,
        cli: &Path,
    ) -> Result<AgentActivityView, CommandError> {
        fs::create_dir_all(tool_folder).map_err(|_| CommandError::ToolSettingsNotSaved)?;
        self.activity_store()
            .turn_on(tool_folder, cli)
            .map_err(settings_error)?;
        Ok(self.agent_activity())
    }

    pub(crate) fn turn_off_agent_activity(&self) -> Result<AgentActivityView, CommandError> {
        self.activity_store().turn_off().map_err(settings_error)?;
        Ok(self.agent_activity())
    }

    /// The tool folder that still holds the hooks, for a cleanup after this workspace is gone.
    pub(crate) fn agent_activity_folder(&self) -> Option<PathBuf> {
        self.activity_store().tool_folder()
    }
}

pub(crate) fn preview_agent_activity(
    tool_folder: &Path,
    cli: &Path,
) -> Result<SettingsChange, CommandError> {
    preview(tool_folder, cli).map_err(settings_error)
}
