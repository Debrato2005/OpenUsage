//! Persisted presentation layout for the Compare accounts roster (OU-FLEET-001, AT-139).
use super::*;
use serde::Deserialize;

const MAX_ROSTER_IDS: usize = 2_048;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum RosterDirection {
    Left,
    Used,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct RosterLayout {
    pub hidden: Vec<String>,
    pub order: Vec<String>,
    pub direction: RosterDirection,
}

fn validate_layout(layout: &RosterLayout) -> Result<(), CommandError> {
    if layout.hidden.len() > MAX_ROSTER_IDS || layout.order.len() > MAX_ROSTER_IDS {
        return Err(CommandError::InvalidArguments);
    }
    for id in layout.hidden.iter().chain(layout.order.iter()) {
        validate_profile_id(id)?;
    }
    Ok(())
}

impl Workspace {
    pub(crate) fn load_roster_layout(&self) -> Result<Option<RosterLayout>, CommandError> {
        let storage = self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        let Some(raw) = storage
            .load_roster_layout()
            .map_err(|_| CommandError::StorageUnavailable)?
        else {
            return Ok(None);
        };
        let layout: RosterLayout =
            serde_json::from_str(&raw).map_err(|_| CommandError::StorageUnavailable)?;
        validate_layout(&layout)?;
        Ok(Some(layout))
    }

    pub(crate) fn save_roster_layout(
        &mut self,
        layout: Option<RosterLayout>,
    ) -> Result<Option<RosterLayout>, CommandError> {
        let storage = self.storage.as_mut().ok_or(CommandError::WorkspaceLocked)?;
        match layout {
            None => {
                storage
                    .save_roster_layout(None)
                    .map_err(|_| CommandError::StorageUnavailable)?;
                Ok(None)
            }
            Some(value) => {
                validate_layout(&value)?;
                let encoded =
                    serde_json::to_string(&value).map_err(|_| CommandError::InvalidArguments)?;
                storage
                    .save_roster_layout(Some(&encoded))
                    .map_err(|_| CommandError::StorageUnavailable)?;
                Ok(Some(value))
            }
        }
    }
}
