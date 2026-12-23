//! Splits the tokens of the selected dates and tools by project (OU-PROJ-002, OU-PROJ-004, SC-060).
//! Projects plus Unknown always equal the total, because each project draws on the saved day totals.
use super::*;
use crate::workspace::Workspace;
use openusage_storage::{SavedProject, SavedProjectSession, SavedProjects};
use std::io::Write;
use tauri::{AppHandle, Manager};

const UNKNOWN: &str = "Unknown project";

/// One project of one tool in the selected dates.
struct Entry {
    project: SavedProject,
    tokens: u128,
    /// Uncached input, output, cache writes and cache reads. None when a part is not known.
    counts: [Option<u128>; 4],
    value: Option<u128>,
    value_complete: bool,
    models: BTreeMap<Option<String>, u128>,
    days: BTreeMap<(Date, Date), u128>,
    sessions: Vec<DetailSession>,
}

pub(super) struct Attribution {
    entries: Vec<Entry>,
    /// Session tool and key to its project.
    by_session: BTreeMap<(String, String), String>,
    total: BTreeMap<String, u128>,
}

/// What the view of the same dates selected.
pub(super) struct Selected<'a> {
    pub(super) sources: BTreeSet<String>,
    pub(super) tools: BTreeSet<String>,
    pub(super) days: &'a BTreeMap<(String, Date), u128>,
}

impl Entry {
    fn new(project: SavedProject) -> Self {
        Self {
            project,
            tokens: 0,
            counts: [Some(0); 4],
            value: None,
            value_complete: true,
            models: BTreeMap::new(),
            days: BTreeMap::new(),
            sessions: Vec::new(),
        }
    }

    fn add(
        &mut self,
        tokens: u64,
        counts: [Option<u64>; 4],
        value: Option<u64>,
        models: Vec<(Option<String>, u128)>,
        days: (Date, Date),
    ) {
        self.tokens += u128::from(tokens);
        for (sum, part) in self.counts.iter_mut().zip(counts) {
            *sum = sum.zip(part).map(|(sum, part)| sum + u128::from(part));
        }
        match value {
            Some(value) => *self.value.get_or_insert(0) += u128::from(value),
            None => self.value_complete = false,
        }
        for (model, tokens) in models {
            *self.models.entry(model).or_default() += tokens;
        }
        *self.days.entry(days).or_default() += u128::from(tokens);
    }
}

fn models(session: &SavedProjectSession) -> Vec<(Option<String>, u128)> {
    let known: Option<Vec<_>> = session
        .models
        .iter()
        .map(|(model, tokens)| Some((Some(model.clone()), u128::from((*tokens)?))))
        .collect();
    known
        .filter(|models| {
            models.iter().map(|(_, tokens)| tokens).sum::<u128>()
                == u128::from(session.total_tokens)
        })
        .unwrap_or_else(|| vec![(None, u128::from(session.total_tokens))])
}

pub(super) fn attribute(
    saved: SavedProjects,
    selected: &Selected<'_>,
    (start, end): (Date, Date),
    zone: &TimeZone,
) -> Attribution {
    let mut left = selected.days.clone();
    let mut entries: BTreeMap<String, Entry> = saved
        .projects
        .into_iter()
        .map(|project| (project.id.clone(), Entry::new(project)))
        .collect();
    for row in saved.days {
        let (Some(entry), Ok(date)) = (
            entries.get_mut(&row.day.project_id),
            row.day.local_date.parse::<Date>(),
        ) else {
            continue;
        };
        if !selected.sources.contains(&row.log_source_id) {
            continue;
        }
        let day = &row.day;
        let Some(left) = left.get_mut(&(entry.project.tool.clone(), date)) else {
            continue;
        };
        let Some(rest) = left.checked_sub(u128::from(day.total_tokens)) else {
            continue;
        };
        *left = rest;
        entry.add(
            day.total_tokens,
            [
                Some(day.input_tokens),
                Some(day.output_tokens),
                Some(day.cache_write_tokens),
                Some(day.cache_read_tokens),
            ],
            day.estimated_value_usd_micros,
            vec![(Some(day.model.clone()), u128::from(day.total_tokens))],
            (date, date),
        );
    }
    let local = |utc: Option<&str>| {
        utc?.parse::<jiff::Timestamp>()
            .ok()
            .map(|at| at.to_zoned(zone.clone()).date())
    };
    // A session that ends first takes its tokens first, so that the most sessions find a place.
    let mut sessions: Vec<_> = saved
        .sessions
        .into_iter()
        .filter(|session| match &session.log_source_id {
            Some(source) => selected.sources.contains(source),
            None => selected.tools.contains(&session.tool),
        })
        .filter_map(|session| {
            let first = local(session.start_utc.as_deref())?;
            let last = local(session.end_utc.as_deref())?;
            Some((last, first, session))
        })
        .collect();
    sessions.sort_by(|a, b| (a.0, a.1, &a.2.session_key).cmp(&(b.0, b.1, &b.2.session_key)));
    let mut by_session = BTreeMap::new();
    for (last, first, session) in sessions {
        let Some(entry) = entries.get_mut(&session.project_id) else {
            continue;
        };
        let inside = first >= start && last <= end;
        let mut counted = session.by_day && inside;
        if inside && !session.by_day {
            let place = (session.tool.clone(), first)..=(session.tool.clone(), last);
            let mut need = u128::from(session.total_tokens);
            counted = left
                .range(place.clone())
                .map(|(_, left)| left)
                .sum::<u128>()
                >= need;
            if counted {
                for (_, left) in left.range_mut(place) {
                    let part = need.min(*left);
                    *left -= part;
                    need -= part;
                }
                entry.add(
                    session.total_tokens,
                    [
                        session.input_tokens,
                        session.output_tokens,
                        session.cache_write_tokens,
                        session.cache_read_tokens,
                    ],
                    session.estimated_value_usd_micros,
                    models(&session),
                    (first, last),
                );
            }
        }
        by_session.insert(
            (session.tool.clone(), session.session_key.clone()),
            session.project_id,
        );
        entry.sessions.push(DetailSession {
            tool: session.tool,
            start_date: first.to_string(),
            end_date: last.to_string(),
            tokens: counted.then(|| session.total_tokens.to_string()),
        });
    }
    let mut total = BTreeMap::new();
    for ((tool, _), tokens) in selected.days {
        *total.entry(tool.clone()).or_default() += tokens;
    }
    Attribution {
        entries: entries.into_values().collect(),
        by_session,
        total,
    }
}

/// The linked projects that the page shows as one, the one that names them first.
fn groups(entries: &[Entry]) -> Vec<Vec<&Entry>> {
    let mut groups = BTreeMap::<&str, Vec<&Entry>>::new();
    for entry in entries {
        groups
            .entry(entry.project.group_id.as_str())
            .or_default()
            .push(entry);
    }
    for (group, members) in &mut groups {
        members.sort_by_key(|entry| (entry.project.id != *group, entry.project.id.clone()));
    }
    groups.into_values().collect()
}

impl Attribution {
    fn total(&self) -> u128 {
        self.total.values().sum()
    }

    /// The tokens of one tool that no project has.
    fn unknown(&self, tool: &str) -> u128 {
        let projects = self.entries.iter().filter(|e| e.project.tool == tool);
        self.total
            .get(tool)
            .copied()
            .unwrap_or(0)
            .saturating_sub(projects.map(|entry| entry.tokens).sum())
    }

    fn keep_only(&mut self, tool: &str) {
        self.entries.retain(|entry| entry.project.tool == tool);
        self.total.retain(|other, _| other == tool);
    }

    /// Fills the fields that the other views read. Two projects of one tool never share a label there.
    pub(super) fn describe(&self, view: &mut LocalUsageView) {
        let mut labels = BTreeMap::<&str, String>::new();
        let mut used = BTreeSet::new();
        let mut projects = BTreeMap::<(String, String), (usize, u128)>::new();
        for group in groups(&self.entries) {
            let alias = &group[0].project.alias;
            let mut label = alias.clone();
            let mut number = 2;
            while group
                .iter()
                .any(|entry| used.contains(&(entry.project.tool.clone(), label.clone())))
            {
                label = format!("{alias} ({number})");
                number += 1;
            }
            for entry in group {
                let tool = entry.project.tool.clone();
                used.insert((tool.clone(), label.clone()));
                labels.insert(&entry.project.id, label.clone());
                if entry.tokens > 0 {
                    let row = projects.entry((tool, label.clone())).or_default();
                    row.0 += entry.sessions.len();
                    row.1 += entry.tokens;
                }
            }
        }
        for session in &mut view.sessions {
            session.project = self
                .by_session
                .get(&(session.tool.clone(), session.key.clone()))
                .and_then(|id| labels.get(id.as_str()).cloned());
        }
        let mut projects: Vec<_> = projects.into_iter().collect();
        projects.sort_by(|a, b| b.1.1.cmp(&a.1.1).then(a.0.cmp(&b.0)));
        view.projects = projects
            .into_iter()
            .map(|((tool, project), (sessions, total))| ProjectView {
                tool,
                project,
                // Its tokens came from at least one session, also when the dates of that one are unknown.
                sessions: sessions.max(1),
                total_tokens: total.to_string(),
            })
            .collect();
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProjectRow {
    /// None for tokens without a project.
    id: Option<String>,
    alias: String,
    tools: Vec<String>,
    sessions: Option<usize>,
    tokens: String,
    share_percent: String,
    estimated_value_usd_micros: Option<String>,
    estimate_complete: bool,
    /// Against the same number of days just before. None when that count is not known.
    change_tokens: Option<String>,
    change_percent: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProjectsReport {
    start_date: String,
    end_date: String,
    time_zone: String,
    projects: Vec<ProjectRow>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LinkedProject {
    id: String,
    alias: String,
    tools: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DetailPart {
    name: Option<String>,
    tokens: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DetailSession {
    tool: String,
    start_date: String,
    end_date: String,
    /// None when only a part of the session lies in the dates.
    tokens: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DetailDay {
    start_date: String,
    end_date: String,
    tokens: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProjectDetail {
    row: ProjectRow,
    input_tokens: Option<String>,
    output_tokens: Option<String>,
    cache_write_tokens: Option<String>,
    cache_read_tokens: Option<String>,
    tools: Vec<DetailPart>,
    models: Vec<DetailPart>,
    sessions: Vec<DetailSession>,
    days: Vec<DetailDay>,
    linked: Vec<LinkedProject>,
    /// Projects that this one can join, the likely ones first.
    others: Vec<LinkedProject>,
}

/// One decimal, rounded half up.
fn percent(part: u128, whole: u128) -> Option<String> {
    let tenths = part
        .checked_mul(1000)?
        .checked_add(whole / 2)?
        .checked_div(whole)?;
    Some(format!("{}.{}", tenths / 10, tenths % 10))
}

fn share(part: u128, whole: u128) -> String {
    match percent(part, whole) {
        Some(share) if share == "0.0" && part > 0 => "<0.1".into(),
        Some(share) => share,
        None => "0.0".into(),
    }
}

fn change(now: u128, before: Option<u128>) -> (Option<String>, Option<String>) {
    let Some(before) = before else {
        return (None, None);
    };
    let sign = if now < before { "-" } else { "" };
    let difference = now.abs_diff(before);
    (
        Some(format!("{sign}{difference}")),
        percent(difference, before).map(|value| format!("{sign}{value}")),
    )
}

fn tools_of(group: &[&Entry]) -> Vec<String> {
    let tools: BTreeSet<&String> = group.iter().map(|entry| &entry.project.tool).collect();
    let mut tools: Vec<String> = tools.into_iter().cloned().collect();
    tools.sort_by_key(|id| tool(id).map(|tool| tool.order));
    tools
}

fn linked(group: &[&Entry]) -> LinkedProject {
    LinkedProject {
        id: group[0].project.id.clone(),
        alias: group[0].project.alias.clone(),
        tools: tools_of(group),
    }
}

/// Two adjacent periods of the same length.
struct Report {
    view: LocalUsageView,
    now: Attribution,
    before: Option<Attribution>,
    /// The tools that saved nothing yet on the first of the earlier days.
    new: BTreeSet<String>,
}

impl Report {
    fn load(workspace: &mut Workspace, args: &ReportArgs) -> Result<Self, CommandError> {
        let date = |text: &str| {
            text.parse::<Date>()
                .map_err(|_| CommandError::InvalidArguments)
        };
        let (since, until) = (date(&args.since)?, date(&args.until)?);
        let days = since
            .until(until)
            .map_err(|_| CommandError::InvalidArguments)?
            .get_days();
        if args.tool.as_deref().is_some_and(|id| tool(id).is_none()) {
            return Err(CommandError::InvalidArguments);
        }
        let mut load = |since: Date, until: Date| {
            scopes::load_projects(
                workspace,
                &LoadArgs {
                    days: None,
                    since: Some(since.to_string()),
                    until: Some(until.to_string()),
                    period: Period::Day,
                    scope: args.scope.clone(),
                },
            )
        };
        let (view, now) = load(since, until)?;
        let earlier = since
            .checked_sub(Span::new().days(1))
            .and_then(|last| Ok((last.checked_sub(Span::new().days(days))?, last)));
        let (before, first) = match earlier {
            Ok((first, last)) => (load(first, last)?.1, first),
            Err(_) => (None, since),
        };
        let new = scopes::first_days(workspace, args.scope.as_deref())?
            .into_iter()
            .filter(|(_, saved)| *saved > first)
            .map(|(tool, _)| tool)
            .collect();
        let mut report = Self {
            view,
            now: now.ok_or(CommandError::InvalidArguments)?,
            before,
            new,
        };
        if let Some(only) = &args.tool {
            report.now.keep_only(only);
            if let Some(before) = &mut report.before {
                before.keep_only(only);
            }
            report.view.tools.retain(|totals| totals.tool == *only);
        }
        Ok(report)
    }

    /// None unless both counts of the project are complete (SC-060).
    fn earlier(&self, group: &[&Entry]) -> Option<u128> {
        let before = self.before.as_ref()?;
        let complete = |tool: &String| {
            !self.new.contains(tool) && self.now.unknown(tool) == 0 && before.unknown(tool) == 0
        };
        let ids: BTreeSet<&str> = group
            .iter()
            .map(|entry| entry.project.id.as_str())
            .collect();
        tools_of(group).iter().all(complete).then(|| {
            before
                .entries
                .iter()
                .filter(|entry| ids.contains(entry.project.id.as_str()))
                .map(|entry| entry.tokens)
                .sum()
        })
    }

    fn earlier_unknown(&self) -> Option<u128> {
        let before = self.before.as_ref()?;
        let mut tools = self.now.total.keys().chain(before.total.keys());
        tools
            .all(|tool| !self.new.contains(tool))
            .then(|| before.total.keys().map(|tool| before.unknown(tool)).sum())
    }

    fn row(&self, group: &[&Entry]) -> ProjectRow {
        let tokens = group.iter().map(|entry| entry.tokens).sum();
        let (change_tokens, change_percent) = change(tokens, self.earlier(group));
        let values: Vec<u128> = group.iter().filter_map(|entry| entry.value).collect();
        ProjectRow {
            id: Some(group[0].project.id.clone()),
            alias: group[0].project.alias.clone(),
            tools: tools_of(group),
            sessions: Some(group.iter().map(|entry| entry.sessions.len()).sum()),
            tokens: tokens.to_string(),
            share_percent: share(tokens, self.now.total()),
            estimated_value_usd_micros: (!values.is_empty())
                .then(|| values.iter().sum::<u128>().to_string()),
            estimate_complete: group.iter().all(|entry| entry.value_complete),
            change_tokens,
            change_percent,
        }
    }

    fn unknown(&self) -> Option<ProjectRow> {
        let tokens = self
            .now
            .total
            .keys()
            .map(|tool| self.now.unknown(tool))
            .sum();
        if tokens == 0 {
            return None;
        }
        let (change_tokens, change_percent) = change(tokens, self.earlier_unknown());
        let complete = self.view.tools.iter().all(|tool| tool.estimate_complete)
            && self.now.entries.iter().all(|entry| entry.value_complete);
        // A part without a price leaves the value of the rest unknown.
        let value = complete
            .then(|| {
                let total = self.view.tools.iter().try_fold(0u128, |sum, tool| {
                    sum.checked_add(tool.estimated_value_usd_micros.as_ref()?.parse().ok()?)
                })?;
                let projects: u128 = self.now.entries.iter().filter_map(|e| e.value).sum();
                Some(total.saturating_sub(projects).to_string())
            })
            .flatten();
        Some(ProjectRow {
            id: None,
            alias: UNKNOWN.into(),
            tools: Vec::new(),
            sessions: None,
            tokens: tokens.to_string(),
            share_percent: share(tokens, self.now.total()),
            estimate_complete: value.is_some(),
            estimated_value_usd_micros: value,
            change_tokens,
            change_percent,
        })
    }

    fn rows(&self) -> Vec<ProjectRow> {
        let mut groups = groups(&self.now.entries);
        groups.retain(|group| group.iter().any(|entry| entry.tokens > 0));
        let tokens = |group: &[&Entry]| group.iter().map(|entry| entry.tokens).sum::<u128>();
        groups.sort_by_key(|group| std::cmp::Reverse(tokens(group)));
        groups
            .iter()
            .map(|group| self.row(group))
            .chain(self.unknown())
            .collect()
    }

    fn detail(&self, id: &str) -> Option<ProjectDetail> {
        let groups = groups(&self.now.entries);
        let place = groups
            .iter()
            .position(|group| group.iter().any(|entry| entry.project.id == id))?;
        let group = &groups[place];
        let count = |index: usize| {
            group
                .iter()
                .map(|entry| entry.counts[index])
                .sum::<Option<u128>>()
                .map(|sum| sum.to_string())
        };
        let mut tools = BTreeMap::<&String, u128>::new();
        let mut models = BTreeMap::<&Option<String>, u128>::new();
        let mut days = BTreeMap::<(Date, Date), u128>::new();
        for entry in group {
            *tools.entry(&entry.project.tool).or_default() += entry.tokens;
            for (model, tokens) in &entry.models {
                *models.entry(model).or_default() += tokens;
            }
            for (day, tokens) in &entry.days {
                *days.entry(*day).or_default() += tokens;
            }
        }
        let parts = |parts: Vec<(Option<String>, u128)>| {
            let mut parts = parts;
            parts.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
            parts
                .into_iter()
                .map(|(name, tokens)| DetailPart {
                    name,
                    tokens: tokens.to_string(),
                })
                .collect()
        };
        let mut sessions: Vec<DetailSession> = group
            .iter()
            .flat_map(|entry| &entry.sessions)
            .map(|session| DetailSession {
                tool: session.tool.clone(),
                start_date: session.start_date.clone(),
                end_date: session.end_date.clone(),
                tokens: session.tokens.clone(),
            })
            .collect();
        sessions.sort_by(|a, b| {
            b.end_date
                .cmp(&a.end_date)
                .then(b.start_date.cmp(&a.start_date))
        });
        sessions.truncate(MAX_SESSIONS);
        let alias = &group[0].project.alias;
        let mut others: Vec<_> = groups
            .iter()
            .enumerate()
            .filter(|(index, _)| *index != place)
            .map(|(_, group)| {
                let tokens: u128 = group.iter().map(|entry| entry.tokens).sum();
                let other = linked(group);
                (other.alias != *alias, std::cmp::Reverse(tokens), other)
            })
            .collect();
        others.sort_by(|a, b| (a.0, a.1, &a.2.alias).cmp(&(b.0, b.1, &b.2.alias)));
        Some(ProjectDetail {
            row: self.row(group),
            input_tokens: count(0),
            output_tokens: count(1),
            cache_write_tokens: count(2),
            cache_read_tokens: count(3),
            tools: parts(
                tools
                    .into_iter()
                    .map(|(tool, tokens)| (Some(tool.clone()), tokens))
                    .collect(),
            ),
            models: parts(
                models
                    .into_iter()
                    .map(|(model, tokens)| (model.clone(), tokens))
                    .collect(),
            ),
            sessions,
            days: days
                .into_iter()
                .map(|((first, last), tokens)| DetailDay {
                    start_date: first.to_string(),
                    end_date: last.to_string(),
                    tokens: tokens.to_string(),
                })
                .collect(),
            linked: group[1..].iter().map(|entry| linked(&[entry])).collect(),
            others: others.into_iter().map(|(_, _, other)| other).collect(),
        })
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ReportArgs {
    since: String,
    until: String,
    #[serde(default)]
    scope: Option<String>,
    #[serde(default)]
    tool: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct DetailArgs {
    id: String,
    range: ReportArgs,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RenameArgs {
    id: String,
    alias: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct LinkArgs {
    id: String,
    other: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct UnlinkArgs {
    id: String,
}

#[derive(Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Format {
    Csv,
    Json,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ExportArgs {
    format: Format,
    range: ReportArgs,
}

fn consented(workspace: &mut Workspace) -> Result<bool, CommandError> {
    workspace
        .local_logs_storage()?
        .project_consents()
        .map(|on| !on.is_empty())
        .map_err(|_| CommandError::StorageUnavailable)
}

#[tauri::command]
pub async fn load_projects(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<ProjectsReport, CommandError> {
    let args: ReportArgs = arguments(&request)?;
    crate::subscriptions::access(service, move |workspace| {
        let report = Report::load(workspace, &args)?;
        Ok(ProjectsReport {
            start_date: report.view.start_date.clone(),
            end_date: report.view.end_date.clone(),
            time_zone: report.view.time_zone.clone(),
            projects: report.rows(),
        })
    })
    .await
}

#[tauri::command]
pub async fn load_project(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<ProjectDetail, CommandError> {
    let args: DetailArgs = arguments(&request)?;
    crate::subscriptions::access(service, move |workspace| {
        Report::load(workspace, &args.range)?
            .detail(&args.id)
            .ok_or(CommandError::InvalidArguments)
    })
    .await
}

fn changed(result: Result<(), openusage_storage::LocalLogError>) -> Result<(), CommandError> {
    result.map_err(|error| match error {
        openusage_storage::LocalLogError::InvalidInput => CommandError::InvalidArguments,
        _ => CommandError::StorageUnavailable,
    })
}

#[tauri::command]
pub async fn rename_project(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<(), CommandError> {
    let args: RenameArgs = arguments(&request)?;
    crate::subscriptions::access(service, move |workspace| {
        changed(
            workspace
                .local_logs_storage()?
                .rename_project(&args.id, args.alias.trim()),
        )
    })
    .await
}

#[tauri::command]
pub async fn link_projects(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<(), CommandError> {
    let args: LinkArgs = arguments(&request)?;
    crate::subscriptions::access(service, move |workspace| {
        changed(
            workspace
                .local_logs_storage()?
                .link_projects(&args.id, &args.other),
        )
    })
    .await
}

#[tauri::command]
pub async fn unlink_project(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<(), CommandError> {
    let args: UnlinkArgs = arguments(&request)?;
    crate::subscriptions::access(service, move |workspace| {
        changed(workspace.local_logs_storage()?.unlink_project(&args.id))
    })
    .await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ExportedProject {
    project: String,
    tools: Vec<String>,
    total_tokens: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ExportedProjects {
    start_date: String,
    end_date: String,
    time_zone: String,
    projects: Vec<ExportedProject>,
}

/// A text cell that a spreadsheet could run gets an apostrophe in front (OU-PROJ-003).
fn cell(text: &str) -> String {
    let guard = if text.starts_with(['=', '+', '-', '@', '\t', '\r']) {
        "'"
    } else {
        ""
    };
    format!("\"{guard}{}\"", text.replace('"', "\"\""))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProjectsExportReceipt {
    file_name: String,
    directory: String,
}

/// The names leave the app only in this file and the two others that the person asks for.
#[tauri::command]
pub async fn export_projects(
    request: tauri::ipc::Request<'_>,
    app: AppHandle,
    service: State<'_, WorkspaceService>,
) -> Result<ProjectsExportReceipt, CommandError> {
    let args: ExportArgs = arguments(&request)?;
    let directory = app
        .path()
        .download_dir()
        .map_err(|_| CommandError::ExportUnavailable)?
        .join("OpenUsage");
    crate::subscriptions::access(service, move |workspace| {
        if !consented(workspace)? {
            return Err(CommandError::InvalidExportSelection);
        }
        let report = Report::load(workspace, &args.range)?;
        let name = |id: &String| tool(id).map_or_else(|| id.clone(), |tool| tool.name.clone());
        let file = ExportedProjects {
            start_date: report.view.start_date.clone(),
            end_date: report.view.end_date.clone(),
            time_zone: report.view.time_zone.clone(),
            projects: report
                .rows()
                .into_iter()
                .map(|row| ExportedProject {
                    project: row.alias,
                    tools: row.tools.iter().map(name).collect(),
                    total_tokens: row.tokens,
                })
                .collect(),
        };
        let extension = match args.format {
            Format::Csv => "csv",
            Format::Json => "json",
        };
        let (published, ()) = crate::readings_export::publish(
            &directory,
            "openusage-projects-",
            extension,
            16 * 1024 * 1024,
            |writer| {
                write_projects(writer, args.format, &file).map_err(|error| match error.kind() {
                    std::io::ErrorKind::StorageFull => CommandError::InsufficientSpace,
                    _ => CommandError::ExportUnavailable,
                })
            },
        )?;
        Ok(ProjectsExportReceipt {
            file_name: published.file_name,
            directory: published.directory,
        })
    })
    .await
}

fn write_projects(
    writer: &mut dyn Write,
    format: Format,
    file: &ExportedProjects,
) -> std::io::Result<()> {
    if format == Format::Json {
        serde_json::to_writer_pretty(&mut *writer, file)?;
        return writer.write_all(b"\n");
    }
    writer.write_all(b"project,tools,total_tokens\r\n")?;
    for row in &file.projects {
        write!(
            writer,
            "{},{},{}\r\n",
            cell(&row.project),
            cell(&row.tools.join(", ")),
            row.total_tokens
        )?;
    }
    Ok(())
}
