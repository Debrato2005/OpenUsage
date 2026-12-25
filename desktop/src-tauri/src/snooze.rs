//! A pause of the notifications (SC-067). An alert from the pause is recorded as suppressed and is
//! never sent later. The quiet hours stay independent.
use crate::{
    WorkspaceService, private_file,
    workspace::{CommandError, Workspace},
};
use jiff::{Timestamp, ToSpan, tz::TimeZone};
use serde::{Deserialize, Serialize};
use std::{
    path::{Path, PathBuf},
    sync::{Mutex, MutexGuard},
};

const FILE_NAME: &str = "notification-snooze.v1.json";
const MAX_FILE: u64 = 256;

#[derive(Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Saved {
    snooze_until_utc: Option<String>,
}

struct Active {
    directory: PathBuf,
    /// It stays after the end until the alerts from the pause are recorded.
    until: Option<Timestamp>,
}

static ACTIVE: Mutex<Option<Active>> = Mutex::new(None);

fn active() -> MutexGuard<'static, Option<Active>> {
    ACTIVE.lock().unwrap_or_else(|p| p.into_inner())
}

fn text(at: Timestamp) -> String {
    at.strftime("%Y-%m-%dT%H:%M:%S%.3fZ").to_string()
}

/// Reads the saved pause. The alert worker sends nothing before the workspace opens, and the
/// workspace opens after this.
pub(crate) fn start(directory: &Path) {
    let until = private_file::read(directory, FILE_NAME, MAX_FILE)
        .and_then(|text| serde_json::from_str::<Saved>(&text).ok()?.snooze_until_utc)
        .and_then(|at| at.parse().ok());
    *active() = Some(Active {
        directory: directory.into(),
        until,
    });
}

pub(crate) fn until() -> Option<Timestamp> {
    active().as_ref()?.until
}

fn keep(until: Option<Timestamp>) -> Result<(), CommandError> {
    let mut state = active();
    let state = state.as_mut().ok_or(CommandError::StorageUnavailable)?;
    let saved = Saved {
        snooze_until_utc: until.map(text),
    };
    private_file::write(&state.directory, FILE_NAME, MAX_FILE, &saved)?;
    state.until = until;
    Ok(())
}

/// The alerts from the pause that ended at `until` are recorded.
pub(crate) fn finish(until: Timestamp) {
    if self::until() == Some(until) {
        let _ = keep(None);
    }
}

#[derive(Clone, Copy, Debug, Deserialize)]
pub enum Duration {
    #[serde(rename = "30m")]
    HalfHour,
    #[serde(rename = "1h")]
    OneHour,
    #[serde(rename = "2h")]
    TwoHours,
    #[serde(rename = "4h")]
    FourHours,
    #[serde(rename = "morning")]
    Morning,
    #[serde(rename = "off")]
    Off,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snooze {
    snooze_until_utc: Option<String>,
}

/// The next time that the clock of `zone` shows `minute` of the day.
fn next(now: Timestamp, zone: &str, minute: u16) -> Result<Timestamp, CommandError> {
    let failed = |_| CommandError::StorageUnavailable;
    let local = now.to_zoned(TimeZone::get(zone).map_err(failed)?);
    let at = |day: jiff::civil::Date| {
        day.at((minute / 60) as i8, (minute % 60) as i8, 0, 0)
            .to_zoned(local.time_zone().clone())
            .map(|time| time.timestamp())
            .map_err(failed)
    };
    let today = at(local.date())?;
    if today > now {
        return Ok(today);
    }
    at(local.date().tomorrow().map_err(failed)?)
}

fn now(workspace: &Workspace) -> Result<Timestamp, CommandError> {
    Timestamp::try_from(workspace.wall_time()).map_err(|_| CommandError::StorageUnavailable)
}

pub fn load(service: &WorkspaceService) -> Result<Snooze, CommandError> {
    let now = service.access(|workspace| now(workspace))?;
    Ok(Snooze {
        snooze_until_utc: until().filter(|until| *until > now).map(text),
    })
}

pub fn set(service: &WorkspaceService, duration: Duration) -> Result<Snooze, CommandError> {
    // The alert worker takes the workspace too, so no alert leaves between the choice and its save.
    service.access(|workspace| {
        let now = now(workspace)?;
        let after = |span: jiff::Span| now.checked_add(span);
        let until = match duration {
            Duration::HalfHour => after(30.minutes()),
            Duration::OneHour => after(1.hour()),
            Duration::TwoHours => after(2.hours()),
            Duration::FourHours => after(4.hours()),
            Duration::Morning => {
                let (zone, minute) = workspace.morning()?;
                Ok(next(now, &zone, minute)?)
            }
            // The next check records what the pause held back.
            Duration::Off => {
                if let Some(until) = until() {
                    keep(Some(until.min(now)))?;
                }
                return Ok(());
            }
        }
        .map_err(|_| CommandError::StorageUnavailable)?;
        keep(Some(until))
    })?;
    load(service)
}
