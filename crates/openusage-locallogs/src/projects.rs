//! Strict parsers for the project fields of the pinned ccusage version (OU-PROJ-002, OU-PROJ-004), and
//! the file names that show an unclear session. No log is opened here.

use crate::report::{MAX_ROWS, Model, ReportError, Sum, counts, micros, valid_date, valid_model};
use crate::session::{valid_key, valid_project, valid_utc};
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

/// One local day of one reported project and one model.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProjectDayRow {
    pub project: String,
    pub date: String,
    pub model: String,
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub cache_write_tokens: u64,
    pub cache_read_tokens: u64,
    pub total_tokens: u64,
    pub estimated_value_micros: Option<u64>,
}

/// One message of one session, without its text.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SessionEntry {
    pub at_utc: String,
    pub model: String,
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub cache_write_tokens: u64,
    pub cache_read_tokens: u64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct InstanceReport {
    #[serde(default)]
    projects: BTreeMap<String, Vec<InstanceDay>>,
    /// The plain daily report, which ccusage prints only for an empty log folder.
    #[serde(default)]
    daily: [(); 0],
    totals: InstanceTotals,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct InstanceDay {
    date: String,
    project: String,
    input_tokens: u64,
    output_tokens: u64,
    cache_creation_tokens: u64,
    cache_read_tokens: u64,
    total_tokens: u64,
    total_cost: f64,
    models_used: Vec<String>,
    model_breakdowns: Vec<Model>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct InstanceTotals {
    input_tokens: u64,
    output_tokens: u64,
    cache_creation_tokens: u64,
    cache_read_tokens: u64,
    total_tokens: u64,
    total_cost: f64,
    #[serde(default)]
    unpriced_models: Vec<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct SessionReport {
    entries: Vec<Entry>,
    session_id: String,
    total_cost: f64,
    total_tokens: u64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Entry {
    timestamp: String,
    model: String,
    input_tokens: u64,
    output_tokens: u64,
    cache_creation_tokens: u64,
    cache_read_tokens: u64,
    #[serde(rename = "costUSD")]
    cost_usd: Option<f64>,
}

fn shape(what: &str) -> ReportError {
    ReportError::Shape(what.into())
}

/// Parses `ccusage claude daily --instances --json`. An empty log folder gives an empty report.
pub fn parse_project_days(bytes: &[u8]) -> Result<Vec<ProjectDayRow>, ReportError> {
    let report: InstanceReport =
        serde_json::from_slice(bytes).map_err(|error| ReportError::Shape(error.to_string()))?;
    let [] = report.daily;
    let (mut rows, mut grand, mut unpriced) = (Vec::new(), Sum::default(), BTreeSet::new());
    for (project, days) in report.projects {
        if !valid_project(&project) {
            return Err(shape("project"));
        }
        let mut dates = BTreeSet::new();
        for day in days {
            if day.project != project || !valid_date(&day.date) || !dates.insert(day.date.clone()) {
                return Err(shape("project day"));
            }
            let (mut sum, mut models) = (Sum::default(), BTreeSet::new());
            for model in &day.model_breakdowns {
                if !valid_model(&model.model_name) || !models.insert(model.model_name.as_str()) {
                    return Err(shape("project model"));
                }
                let part = counts(
                    model.input_tokens,
                    model.output_tokens,
                    model.cache_creation_tokens,
                    model.cache_read_tokens,
                )?;
                sum.add(part)?;
                let value = micros(model.cost)?;
                if model.missing_pricing {
                    unpriced.insert(model.model_name.clone());
                }
                rows.push(ProjectDayRow {
                    project: project.clone(),
                    date: day.date.clone(),
                    model: model.model_name.clone(),
                    input_tokens: part.input,
                    output_tokens: part.output,
                    cache_write_tokens: part.write,
                    cache_read_tokens: part.read,
                    total_tokens: part.total()?,
                    estimated_value_micros: (!model.missing_pricing).then_some(value),
                });
                if rows.len() > MAX_ROWS {
                    return Err(shape("too many project rows"));
                }
            }
            let stated = counts(
                day.input_tokens,
                day.output_tokens,
                day.cache_creation_tokens,
                day.cache_read_tokens,
            )?;
            let used: BTreeSet<&str> = day.models_used.iter().map(String::as_str).collect();
            if stated != sum
                || day.total_tokens != sum.total()?
                || used != models
                || !day.total_cost.is_finite()
            {
                return Err(ReportError::Inconsistent(format!(
                    "project day {}",
                    day.date
                )));
            }
            grand.add(sum)?;
        }
    }
    let totals = report.totals;
    let stated = counts(
        totals.input_tokens,
        totals.output_tokens,
        totals.cache_creation_tokens,
        totals.cache_read_tokens,
    )?;
    let listed: BTreeSet<String> = totals.unpriced_models.into_iter().collect();
    if stated != grand
        || totals.total_tokens != grand.total()?
        || listed != unpriced
        || !totals.total_cost.is_finite()
    {
        return Err(ReportError::Inconsistent("project totals".into()));
    }
    Ok(rows)
}

/// Parses `ccusage claude session --id ID --json`. The report is `null` when no message has the ID.
pub fn parse_session_entries(
    session: &str,
    bytes: &[u8],
) -> Result<Vec<SessionEntry>, ReportError> {
    let report: Option<SessionReport> =
        serde_json::from_slice(bytes).map_err(|error| ReportError::Shape(error.to_string()))?;
    let Some(report) = report else {
        return Ok(Vec::new());
    };
    let (mut entries, mut grand) = (Vec::new(), Sum::default());
    if report.session_id != session || report.entries.len() > MAX_ROWS {
        return Err(shape("session entries"));
    }
    for entry in report.entries {
        let sum = counts(
            entry.input_tokens,
            entry.output_tokens,
            entry.cache_creation_tokens,
            entry.cache_read_tokens,
        )?;
        if !valid_utc(&entry.timestamp)
            || !valid_model(&entry.model)
            || entry.cost_usd.is_some_and(|cost| !cost.is_finite())
        {
            return Err(shape("session entry"));
        }
        grand.add(sum)?;
        entries.push(SessionEntry {
            at_utc: entry.timestamp,
            model: entry.model,
            input_tokens: sum.input,
            output_tokens: sum.output,
            cache_write_tokens: sum.write,
            cache_read_tokens: sum.read,
        });
    }
    if report.total_tokens != grand.total()? || !report.total_cost.is_finite() {
        return Err(ReportError::Inconsistent("session entries".into()));
    }
    Ok(entries)
}

const MAX_FILES: usize = 200_000;

/// The project folder in a project path of the scanner. Claude Code keeps the logs of helpers in
/// deeper folders, and the scanner then reports all of them.
pub fn project_folder(raw: &str) -> &str {
    raw.split(['/', '\\']).next().unwrap_or(raw)
}

/// Each session whose logs lie in more than one project folder, with those folder names.
/// The scanner counts such a session once and names only one of them (SC-060).
pub fn unclear_sessions(tool: &str, folders: &[&Path]) -> BTreeMap<String, BTreeSet<String>> {
    let place = match tool {
        "claude" => claude_place,
        "pi" => pi_place,
        _ => return BTreeMap::new(),
    };
    let mut found = BTreeMap::<String, BTreeSet<String>>::new();
    let mut left = MAX_FILES;
    for folder in folders {
        // A detected Pi folder already is the folder of the sessions, also with PI_AGENT_DIR.
        let root = match tool {
            "claude" => folder.join("projects"),
            _ => folder.to_path_buf(),
        };
        let mut parts: Vec<String> = match tool {
            "claude" => Vec::new(),
            _ => root
                .iter()
                .map(|part| part.to_string_lossy().into_owned())
                .collect(),
        };
        each_log(&root, &mut parts, &mut left, &mut |parts| {
            if let Some((project, key)) = place(parts)
                && valid_key(key)
            {
                found
                    .entry(key.to_owned())
                    .or_default()
                    .insert(project.to_owned());
            }
        });
    }
    found.retain(|_, projects| projects.len() > 1);
    found
}

/// The project folder and the session of a log, by its place below `projects`.
fn claude_place(parts: &[String]) -> Option<(&str, &str)> {
    let (file, folders) = parts.split_last()?;
    let key = match folders {
        [] => return None,
        [_] => file.strip_suffix(".jsonl")?,
        [_, .., session, last] if last == "subagents" => session,
        [.., last] => last,
    };
    Some((&folders[0], key))
}

/// The same for Pi, by the whole path. Pi puts the start time before the session ID.
fn pi_place(parts: &[String]) -> Option<(&str, &str)> {
    if parts.iter().any(|part| part == "subagent-artifacts") {
        return None;
    }
    let sessions = parts.iter().position(|part| part == "sessions")?;
    let stem = parts.last()?.strip_suffix(".jsonl")?;
    Some((
        parts.get(sessions + 1)?,
        stem.split_once('_').map_or(stem, |(_, id)| id),
    ))
}

/// Every log below `folder`, as the scanner finds them: it follows no links.
fn each_log(
    folder: &Path,
    parts: &mut Vec<String>,
    left: &mut usize,
    found: &mut dyn FnMut(&[String]),
) {
    for entry in std::fs::read_dir(folder).into_iter().flatten().flatten() {
        let Some(next) = left.checked_sub(1) else {
            return;
        };
        *left = next;
        let (Ok(kind), Ok(name)) = (entry.file_type(), entry.file_name().into_string()) else {
            continue;
        };
        let log = kind.is_file() && name.ends_with(".jsonl");
        parts.push(name);
        if log {
            found(parts);
        } else if kind.is_dir() {
            each_log(&entry.path(), parts, left, found);
        }
        parts.pop();
    }
}
