//! Project fields of a scan and the switches in Settings (OU-PROJ-001 to OU-PROJ-003, SC-060).
//! Without consent no field leaves this module, and no raw name or path ever does.
use crate::local_logs::{detect_user_home, tool_allowed, user_home};
use crate::workspace::{CommandError, Workspace};
use crate::{WorkspaceService, arguments};
use jiff::{Timestamp, civil::Date, tz::TimeZone};
use openusage_locallogs::{
    self as locallogs, AgentSession, ProjectDayRow, ScanCancellation, ScanRequest, SessionRow,
};
use openusage_storage::{ProjectDay, ProjectName, ProjectScan, SavedNames, valid_project_alias};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tauri::State;

/// The tools whose logs give both a project and accepted dates (SC-060).
const TOOLS: [&str; 3] = ["claude", "pi", "zcode"];
/// More unclear sessions than this lose their whole days, so that one scan stays short.
const MAX_ENTRY_SCANS: usize = 32;

/// The folder name as the tool writes it: one dash for each separator (Pi, ZCode) or for each
/// character that is not a plain letter or digit (Claude Code).
fn dashed(tool: &str, path: &str) -> String {
    path.chars()
        .flat_map(|c| {
            let dash = if tool == "claude" {
                !c.is_ascii_alphanumeric()
            } else {
                matches!(c, '/' | '\\' | ':')
            };
            let (c, times) = if dash { ('-', c.len_utf16()) } else { (c, 1) };
            std::iter::repeat_n(c, times)
        })
        .collect()
}

fn first_alias(tool: &str, raw: &str, homes: &[PathBuf]) -> Option<String> {
    let full = dashed(tool, raw);
    let full = full.trim_matches('-').trim();
    let mut alias = full;
    for home in homes.iter().filter_map(|home| home.to_str()) {
        let home = dashed(tool, home);
        let home = home.trim_matches('-');
        if home.is_empty() {
            continue;
        }
        if full == home {
            alias = "Home";
        } else if let Some(rest) = full
            .strip_prefix(home)
            .and_then(|rest| rest.strip_prefix('-'))
        {
            alias = rest.trim_matches('-').trim();
        }
    }
    valid_project_alias(alias).then(|| alias.to_owned())
}

fn folder<'a>(tool: &str, raw: &'a str) -> &'a str {
    if tool == "claude" {
        locallogs::project_folder(raw)
    } else {
        raw
    }
}

/// None for a value that names no project.
fn name(tool: &str, raw: &str, homes: &[PathBuf]) -> Option<ProjectName> {
    let raw = folder(tool, raw);
    // The scanner also reports files and folders that are not projects. Only the name that the
    // tool gives to a full path is evidence.
    let named = match tool {
        "claude" => {
            let (drive, rest) = raw.split_at_checked(1).unwrap_or_default();
            raw.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
                && (drive == "-" || rest.starts_with("--"))
        }
        "pi" => raw.len() > 4 && raw.starts_with("--") && raw.ends_with("--"),
        _ => true,
    };
    let alias = named.then(|| first_alias(tool, raw, homes)).flatten()?;
    Some(ProjectName {
        id: locallogs::sha256_hex(format!("{tool}\0{raw}").as_bytes()),
        alias,
    })
}

/// The home as the person and as the file system name it.
fn homes() -> Vec<PathBuf> {
    let home = user_home();
    let resolved = home.as_ref().and_then(|home| home.canonicalize().ok());
    home.into_iter().chain(resolved).collect()
}

/// The ID of the choice for one tool. None means that its switch is off.
pub(crate) fn grant(workspace: &Mutex<Option<Workspace>>, tool: &str) -> Option<String> {
    if !TOOLS.contains(&tool) {
        return None;
    }
    let mut state = workspace.lock().ok()?;
    let storage = state.as_mut()?.local_logs_storage().ok()?;
    storage.project_consents().ok()?.remove(tool)
}

fn unclear(tool: &str, folders: &[&Path]) -> BTreeMap<String, BTreeSet<String>> {
    locallogs::unclear_sessions(tool, folders)
}

/// The project fields of a tool whose sessions carry the only evidence.
pub(crate) fn from_sessions(
    grant_id: String,
    tool: &str,
    folders: &[&Path],
    sessions: &[AgentSession],
) -> ProjectScan {
    let (homes, unclear) = (homes(), unclear(tool, folders));
    let mut names = BTreeMap::new();
    let sessions = sessions
        .iter()
        .map(|session| {
            let name = session
                .project
                .as_deref()
                .filter(|_| !unclear.contains_key(&session.session_key))
                .and_then(|raw| name(tool, raw, &homes));
            let id = name.as_ref().map(|name| name.id.clone());
            names.extend(name.map(|name| (name.id.clone(), name)));
            (session.session_key.clone(), id)
        })
        .collect();
    ProjectScan {
        grant_id,
        names: names.into_values().collect(),
        sessions,
        days: None,
    }
}

/// The exact day counts of each Claude Code project. The scan reads them before the totals: a log
/// that grows meanwhile then leaves tokens without a project, never a project without tokens.
pub(crate) struct ProjectDays {
    grant_id: String,
    rows: Vec<ProjectDayRow>,
    unclear: BTreeMap<String, BTreeSet<String>>,
}

impl ProjectDays {
    pub(crate) fn read(
        grant_id: String,
        request: &ScanRequest<'_>,
        cancellation: &ScanCancellation,
    ) -> Option<Self> {
        Some(Self {
            grant_id,
            rows: locallogs::scan_project_days(request, cancellation).ok()?,
            unclear: unclear(request.tool, &[request.folder]),
        })
    }

    pub(crate) fn finish(
        mut self,
        request: &ScanRequest<'_>,
        sessions: &[SessionRow],
        cancellation: &ScanCancellation,
    ) -> Option<ProjectScan> {
        let zone = TimeZone::get(request.timezone).ok()?;
        let mut scans = 0;
        for session in sessions {
            let Some(folders) = self.unclear.get(&session.session_key) else {
                continue;
            };
            let folders = match &session.project {
                Some(project) => BTreeSet::from([folder(request.tool, project).to_owned()]),
                None => folders.clone(),
            };
            scans += 1;
            let entries = (scans <= MAX_ENTRY_SCANS)
                .then(|| {
                    locallogs::scan_session_entries(request, &session.session_key, cancellation)
                        .ok()
                })
                .flatten();
            if cancellation.is_cancelled() {
                return None;
            }
            self.remove(session, &folders, entries.as_deref(), &zone);
        }
        let homes = homes();
        let mut names = BTreeMap::new();
        let mut id = |raw: &str| {
            let name = name(request.tool, raw, &homes)?;
            let id = name.id.clone();
            names.insert(id.clone(), name);
            Some(id)
        };
        let sessions = sessions
            .iter()
            .map(|session| {
                let project = session
                    .project
                    .as_deref()
                    .filter(|_| !self.unclear.contains_key(&session.session_key))
                    .and_then(&mut id);
                (session.session_key.clone(), project)
            })
            .collect();
        let days = self
            .rows
            .iter()
            .filter_map(|row| {
                Some(ProjectDay {
                    project_id: id(&row.project)?,
                    local_date: row.date.clone(),
                    model: row.model.clone(),
                    input_tokens: row.input_tokens,
                    output_tokens: row.output_tokens,
                    cache_write_tokens: row.cache_write_tokens,
                    cache_read_tokens: row.cache_read_tokens,
                    total_tokens: row.total_tokens,
                    estimated_value_usd_micros: row.estimated_value_micros,
                })
            })
            .collect();
        Some(ProjectScan {
            grant_id: self.grant_id,
            names: names.into_values().collect(),
            sessions,
            days: Some(days),
        })
    }

    /// Takes the tokens of one unclear session out of the folders that can hold them. When its
    /// share of a row is not certain, the whole row loses its project.
    fn remove(
        &mut self,
        session: &SessionRow,
        folders: &BTreeSet<String>,
        entries: Option<&[locallogs::SessionEntry]>,
        zone: &TimeZone,
    ) {
        let date = |utc: &str| {
            utc.parse::<Timestamp>()
                .ok()
                .map(|at| at.to_zoned(zone.clone()).date())
        };
        let mut shares = BTreeMap::<(Date, String), [u64; 4]>::new();
        let mut known = entries.is_some();
        for entry in entries.unwrap_or_default() {
            let Some(day) = date(&entry.at_utc) else {
                known = false;
                break;
            };
            let share = shares.entry((day, entry.model.clone())).or_default();
            for (sum, part) in share.iter_mut().zip([
                entry.input_tokens,
                entry.output_tokens,
                entry.cache_write_tokens,
                entry.cache_read_tokens,
            ]) {
                *sum = sum.saturating_add(part);
            }
        }
        let total: u64 = shares.values().flatten().sum();
        if !known || total != session.total_tokens {
            let first = session.start_utc.as_deref().and_then(date);
            let last = date(&session.end_utc);
            self.rows.retain(|row| {
                !folders.contains(&row.project)
                    || row.date.parse::<Date>().is_ok_and(|day| {
                        first.is_some_and(|first| day < first)
                            || last.is_some_and(|last| day > last)
                    })
            });
            return;
        }
        for ((day, model), share) in shares {
            let day = day.to_string();
            let holds = |row: &ProjectDayRow| {
                row.date == day && row.model == model && folders.contains(&row.project)
            };
            let certain = self.rows.iter().filter(|row| holds(row)).count() == 1;
            self.rows.retain_mut(|row| {
                if !holds(row) {
                    return true;
                }
                let left = [
                    row.input_tokens.checked_sub(share[0]),
                    row.output_tokens.checked_sub(share[1]),
                    row.cache_write_tokens.checked_sub(share[2]),
                    row.cache_read_tokens.checked_sub(share[3]),
                ];
                let (true, [Some(input), Some(output), Some(write), Some(read)]) = (certain, left)
                else {
                    return false;
                };
                row.input_tokens = input;
                row.output_tokens = output;
                row.cache_write_tokens = write;
                row.cache_read_tokens = read;
                row.total_tokens = input + output + write + read;
                // The scanner prices a whole session, not its days.
                row.estimated_value_micros = None;
                row.total_tokens > 0
            });
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProjectSwitch {
    tool: String,
    /// False for a tool that can only lose its old names.
    available: bool,
    on: bool,
    saved: bool,
}

fn switches(workspace: &mut Workspace) -> Result<Vec<ProjectSwitch>, CommandError> {
    let detected = detect_user_home();
    let storage = workspace.local_logs_storage()?;
    let unavailable = |_| CommandError::StorageUnavailable;
    let on = storage.project_consents().map_err(unavailable)?;
    let saved = storage.saved_project_tools().map_err(unavailable)?;
    Ok(locallogs::tools()
        .iter()
        .map(|tool| ProjectSwitch {
            tool: tool.id.clone(),
            available: TOOLS.contains(&tool.id.as_str())
                && tool_allowed(&tool.id)
                && (on.contains_key(&tool.id) || detected.iter().any(|d| d.tool == tool.id)),
            on: on.contains_key(&tool.id),
            saved: saved.contains(&tool.id),
        })
        .filter(|switch| switch.available || switch.saved)
        .collect())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NoArgs {}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum SavedAnswer {
    Keep,
    Delete,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SwitchArgs {
    tool: String,
    on: bool,
    #[serde(default)]
    saved: Option<SavedAnswer>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ToolArgs {
    tool: String,
}

#[tauri::command]
pub async fn load_project_switches(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<Vec<ProjectSwitch>, CommandError> {
    let _: NoArgs = arguments(&request)?;
    crate::subscriptions::access(service, switches).await
}

/// Turning a switch on reads the logs again, also when they have not changed (SC-060).
#[tauri::command]
pub async fn save_project_switch(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<Vec<ProjectSwitch>, CommandError> {
    let args: SwitchArgs = arguments(&request)?;
    if !TOOLS.contains(&args.tool.as_str()) || (!args.on && args.saved.is_some()) {
        return Err(CommandError::InvalidArguments);
    }
    let worker = Arc::clone(&service.4);
    crate::subscriptions::access(service, move |workspace| {
        let now = workspace.now_utc();
        let storage = workspace.local_logs_storage()?;
        if args.on {
            let homes = homes();
            storage
                .grant_projects(
                    &args.tool,
                    args.saved.map(|answer| match answer {
                        SavedAnswer::Keep => SavedNames::Keep,
                        SavedAnswer::Delete => SavedNames::Delete,
                    }),
                    &|raw| name(&args.tool, raw, &homes),
                    &now,
                )
                .map_err(|error| match error {
                    openusage_storage::LocalLogError::NotConsented => {
                        CommandError::InvalidArguments
                    }
                    _ => CommandError::StorageUnavailable,
                })?;
            worker.queue();
        } else {
            storage
                .revoke_projects(&args.tool)
                .map_err(|_| CommandError::StorageUnavailable)?;
        }
        switches(workspace)
    })
    .await
}

#[tauri::command]
pub async fn delete_project_names(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<Vec<ProjectSwitch>, CommandError> {
    let args: ToolArgs = arguments(&request)?;
    crate::subscriptions::access(service, move |workspace| {
        workspace
            .local_logs_storage()?
            .delete_project_names(&args.tool)
            .map_err(|_| CommandError::StorageUnavailable)?;
        switches(workspace)
    })
    .await
}
