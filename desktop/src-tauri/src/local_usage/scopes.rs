use super::projects::{Attribution, Selected, attribute};
use super::*;
use openusage_storage::{
    GroupedUsageRead, LocalToolScope, LocalUsageKey, LocalUsageRead, LogSource,
};

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ScopeInfo {
    id: String,
    kind: &'static str,
    tool: Option<String>,
    time_zone: Option<String>,
    folder: Option<String>,
    total_tokens: Option<String>,
}

/// Legacy sources that count in Combined. A tool's grouped dated scope covers the same logs,
/// so its legacy rows stay out of Combined and remain selectable on their own.
fn combined_legacy<'a>(sources: &'a [LogSource], groups: &[LocalToolScope]) -> Vec<&'a LogSource> {
    sources
        .iter()
        .filter(|s| s.time_zone.is_some())
        .filter(|s| {
            !groups
                .iter()
                .any(|g| g.tool == s.tool && g.time_zone.is_some())
        })
        .collect()
}

/// Combined needs one folder per tool and one time zone.
fn compatible(sources: &[LogSource], groups: &[LocalToolScope]) -> bool {
    let legacy = combined_legacy(sources, groups);
    let dated: Vec<_> = groups.iter().filter(|s| s.time_zone.is_some()).collect();
    let unique_tools: BTreeSet<_> = legacy.iter().map(|s| &s.tool).collect();
    let zones: BTreeSet<_> = legacy
        .iter()
        .filter_map(|s| s.time_zone.as_deref())
        .chain(dated.iter().filter_map(|s| s.time_zone.as_deref()))
        .collect();
    unique_tools.len() == legacy.len() && zones.len() <= 1
}

fn scope_zone(
    selection: &str,
    sources: &[LogSource],
    groups: &[LocalToolScope],
    fallback: String,
) -> Result<String, CommandError> {
    if selection == "combined" {
        return Ok(if compatible(sources, groups) {
            combined_legacy(sources, groups)
                .iter()
                .find_map(|s| s.time_zone.clone())
                .or_else(|| groups.iter().find_map(|s| s.time_zone.clone()))
                .unwrap_or(fallback)
        } else {
            fallback
        });
    }
    if let Some(id) = selection.strip_prefix("legacy:") {
        return sources
            .iter()
            .find(|s| s.id == id)
            .and_then(|s| s.time_zone.clone())
            .ok_or(CommandError::InvalidArguments);
    }
    let (kind, id) = selection
        .split_once(':')
        .ok_or(CommandError::InvalidArguments)?;
    let group = groups
        .iter()
        .find(|s| s.tool == id)
        .ok_or(CommandError::InvalidArguments)?;
    match kind {
        "grouped" => group
            .time_zone
            .clone()
            .ok_or(CommandError::InvalidArguments),
        "unplaced" => Ok(group.time_zone.clone().unwrap_or(fallback)),
        _ => Err(CommandError::InvalidArguments),
    }
}

fn options(read: &LocalUsageRead) -> Vec<ScopeInfo> {
    let mut scopes = vec![ScopeInfo {
        id: "combined".into(),
        kind: "combined",
        tool: None,
        time_zone: None,
        folder: None,
        total_tokens: None,
    }];
    for group in &read.grouped {
        for (kind, total, present) in [
            (
                "grouped",
                &group.dated_total,
                group.scope.time_zone.is_some(),
            ),
            (
                "unplaced",
                &group.unplaced_total,
                group.unplaced.is_some() || !group.unplaced_sessions.is_empty(),
            ),
        ] {
            if present {
                scopes.push(ScopeInfo {
                    id: format!("{kind}:{}", group.scope.tool),
                    kind,
                    tool: Some(group.scope.tool.clone()),
                    time_zone: if kind == "grouped" {
                        group.scope.time_zone.clone()
                    } else {
                        None
                    },
                    folder: None,
                    total_tokens: total.as_ref().map(|t| t.total_tokens.to_string()),
                });
            }
        }
    }
    for legacy in &read.legacy {
        if legacy.source.time_zone.is_some() {
            scopes.push(ScopeInfo {
                id: format!("legacy:{}", legacy.source.id),
                kind: "legacy",
                tool: Some(legacy.source.tool.clone()),
                time_zone: legacy.source.time_zone.clone(),
                folder: Some(legacy.source.folder.clone()),
                total_tokens: (!legacy.days.is_empty()).then(|| {
                    legacy
                        .days
                        .iter()
                        .map(|d| u128::from(d.counts.total_tokens))
                        .sum::<u128>()
                        .to_string()
                }),
            });
        }
    }
    scopes
}

pub(crate) fn load_view(
    workspace: &mut crate::workspace::Workspace,
    args: &LoadArgs,
    with_sessions: bool,
) -> Result<LocalUsageView, CommandError> {
    Ok(load_selected_view(workspace, args, with_sessions, None)?.0)
}

/// The same view with its tokens split by project. None when the selection has no dates.
pub(super) fn load_projects(
    workspace: &mut crate::workspace::Workspace,
    args: &LoadArgs,
) -> Result<(LocalUsageView, Option<Attribution>), CommandError> {
    load_selected_view(workspace, args, true, None)
}

pub(crate) fn load_share_view(
    workspace: &mut crate::workspace::Workspace,
    args: &LoadArgs,
    range: crate::share::ShareRange,
) -> Result<LocalUsageView, CommandError> {
    Ok(load_selected_view(workspace, args, false, Some(range))?.0)
}

fn load_selected_view(
    workspace: &mut crate::workspace::Workspace,
    args: &LoadArgs,
    with_sessions: bool,
    share_range: Option<crate::share::ShareRange>,
) -> Result<(LocalUsageView, Option<Attribution>), CommandError> {
    let selection = args.scope.as_deref().unwrap_or("combined");
    let wall_time = workspace.wall_time();
    let mut selected_context = None;
    let snapshot = workspace
        .local_logs_storage()?
        .local_usage_snapshot(|sources, groups, fallback_zone| {
            let zone = scope_zone(selection, sources, groups, fallback_zone.to_owned())?;
            let tz = TimeZone::get(&zone).map_err(|_| CommandError::StorageUnavailable)?;
            let today = jiff::Timestamp::try_from(wall_time)
                .map_err(|_| CommandError::StorageUnavailable)?
                .to_zoned(tz.clone())
                .date();
            let (start, end) = match share_range {
                Some(range) => range.dates(today)?,
                None => requested_range(args, today).ok_or(CommandError::InvalidArguments)?,
            };
            if args.period == Period::Hour
                && start
                    .until(end)
                    .map_err(|_| CommandError::InvalidArguments)?
                    .get_days()
                    + 1
                    > MAX_HOURLY_DAYS
            {
                return Err(CommandError::InvalidArguments);
            }
            let next = end
                .checked_add(Span::new().days(1))
                .map_err(|_| CommandError::InvalidArguments)?;
            let since = day_start_utc(start, &tz).ok_or(CommandError::StorageUnavailable)?;
            let until = day_start_utc(next, &tz).ok_or(CommandError::StorageUnavailable)?;
            selected_context = Some((zone, tz, start, end, since, until));
            Ok((start.to_string(), end.to_string()))
        })
        .map_err(|_| CommandError::StorageUnavailable)??;
    let (zone, tz, start, end, since, until) =
        selected_context.ok_or(CommandError::StorageUnavailable)?;
    let mut read = snapshot.read;
    let sources = snapshot.sources;
    let legacy_days = snapshot.legacy_days;
    // A selected saved source can have no rows in a shorter period.
    if let Some(id) = selection.strip_prefix("legacy:")
        && !read.legacy.iter().any(|legacy| legacy.source.id == id)
        && let Some(source) = sources.iter().find(|source| source.id == id)
    {
        read.legacy.push(openusage_storage::LegacyUsageRead {
            source: source.clone(),
            days: Vec::new(),
            differences: Vec::new(),
        });
    }
    let legacy_details =
        if with_sessions && (selection == "combined" || selection.starts_with("legacy:")) {
            workspace.local_usage_sessions_and_hours((&since, &until))?
        } else {
            LocalUsageRange {
                days: Vec::new(),
                differences: Vec::new(),
                sources: Vec::new(),
                sessions: Vec::new(),
                hours: Vec::new(),
                window: Some((since.clone(), until.clone())),
            }
        };
    let mut view = project(
        &read,
        legacy_details,
        selection,
        start,
        end,
        if args.period == Period::Hour {
            Period::Hour
        } else {
            Period::Day
        },
        zone,
    )?;
    if with_sessions {
        let (_, ids) = selected_legacy(&read, selection);
        if !ids.is_empty() {
            view.log_allocations = workspace.scoped_log_allocations((&since, &until), &ids)?;
        }
    }
    if view.available && view.dated && (selection == "combined" || selection.starts_with("legacy:"))
    {
        let (_, ids) = selected_legacy(&read, selection);
        let mut evidence = workspace.usage_evidence_summary(
            &start.to_string(),
            &end.to_string(),
            &ids,
            selection == "combined",
            &legacy_days,
        )?;
        if selection == "combined" {
            evidence
                .include_grouped_cost(
                    read.grouped
                        .iter()
                        .filter(|g| g.scope.time_zone.is_some())
                        .flat_map(|g| &g.dated),
                )
                .map_err(|_| CommandError::StorageUnavailable)?;
        }
        let mut models = Vec::new();
        for summary in evidence.tools {
            view.buckets.retain(|b| b.tool != summary.tool);
            for (date, total) in summary.day_totals {
                view.buckets.push(Bucket {
                    start_date: date,
                    tool: summary.tool.clone(),
                    total_tokens: total.to_string(),
                });
            }
            view.models.retain(|row| row.tool != summary.tool);
            for (model, row) in summary.models {
                models.push((
                    std::cmp::Reverse(row.total_tokens),
                    summary.tool.clone(),
                    model,
                    row.estimated_value_usd_micros,
                ));
            }
            let logs_gone = view
                .tools
                .iter()
                .any(|t| t.tool == summary.tool && t.logs_gone);
            view.tools.retain(|t| t.tool != summary.tool);
            view.tools.push(ToolTotals {
                tool: summary.tool.clone(),
                input_tokens: summary.input_tokens.map(|v| v.to_string()),
                output_tokens: summary.output_tokens.map(|v| v.to_string()),
                cache_write_tokens: summary.cache_write_tokens.map(|v| v.to_string()),
                cache_read_tokens: summary.cache_read_tokens.map(|v| v.to_string()),
                reasoning_tokens: summary.reasoning_tokens.map(|v| v.to_string()),
                input_cache_hit_percent: summary.input_cache_hit_percent,
                cache_hit_reason: summary.cache_hit_reason,
                total_tokens: summary.total_tokens.to_string(),
                estimated_value_usd_micros: summary
                    .estimated_value_usd_micros
                    .map(|v| v.to_string()),
                estimate_complete: summary.estimate_complete,
                logs_gone,
            });
        }
        // Keep the same cross-tool ordering as summarize.
        models.sort_unstable();
        view.models.extend(models.into_iter().map(
            |(std::cmp::Reverse(total), tool, model, estimate)| ModelTotals {
                tool,
                model,
                total_tokens: Some(total.to_string()),
                estimated_value_usd_micros: estimate.map(|v| v.to_string()),
            },
        ));
        view.cost = evidence.cost;
        view.tools.sort_by_key(|t| tool(&t.tool).map(|t| t.order));
    }
    let mut tool_days = BTreeMap::<(String, Date), u128>::new();
    if !view.buckets.is_empty() {
        let mut by_day = BTreeMap::<Date, u128>::new();
        let mut buckets = BTreeMap::<_, u128>::new();
        for b in view.buckets.drain(..) {
            let date = b
                .start_date
                .parse::<Date>()
                .map_err(|_| CommandError::StorageUnavailable)?;
            let total = b
                .total_tokens
                .parse::<u128>()
                .map_err(|_| CommandError::StorageUnavailable)?;
            let day = by_day.entry(date).or_default();
            *day = day
                .checked_add(total)
                .ok_or(CommandError::StorageUnavailable)?;
            *tool_days.entry((b.tool.clone(), date)).or_default() += total;
            let bucket = buckets
                .entry((bucket_start(date, args.period), b.tool))
                .or_default();
            *bucket = bucket
                .checked_add(total)
                .ok_or(CommandError::StorageUnavailable)?;
        }
        view.buckets = buckets
            .into_iter()
            .map(|((date, tool), total)| Bucket {
                start_date: date.to_string(),
                tool,
                total_tokens: total.to_string(),
            })
            .collect();
        let (active, streak, busiest) = records(&by_day, start, end);
        view.active_days = Some(active);
        view.longest_streak_days = Some(streak);
        view.busiest_day = busiest;
    }
    // Only the selection's denominator determines whether there is any input.
    let zero = openusage_storage::CacheHitReason::ZeroInput.message();
    let reason = view
        .tools
        .iter()
        .filter_map(|t| t.cache_hit_reason.as_deref())
        .find(|&reason| reason != zero);
    if let Some(reason) = reason {
        view.cache_hit_reason = Some(reason.to_owned());
    } else if !view.tools.is_empty() {
        let sum = |pick: fn(&ToolTotals) -> &Option<String>| {
            view.tools.iter().try_fold(0u128, |total, row| {
                total.checked_add(pick(row).as_ref()?.parse().ok()?)
            })
        };
        let (rate, reason) = openusage_storage::compute_cache_hit_rate(
            sum(|t| &t.input_tokens),
            sum(|t| &t.cache_read_tokens),
            sum(|t| &t.cache_write_tokens),
            None,
        );
        view.input_cache_hit_percent = rate;
        view.cache_hit_reason = reason.map(|r| r.message().to_owned());
    }
    if with_sessions && view.available && view.dated {
        let coverage = coverage(workspace, &read, selection)?;
        view.token_rates = rate::token_rates(&view.tools, &coverage, start, end, &tz)
            .ok_or(CommandError::StorageUnavailable)?;
        // A shared image never holds a project name.
        if share_range.is_some() {
            return Ok((view, None));
        }
        let (_, ids) = selected_legacy(&read, selection);
        let saved = workspace
            .local_logs_storage()?
            .saved_projects((&start.to_string(), &end.to_string()), (&since, &until))
            .map_err(|_| CommandError::StorageUnavailable)?;
        let split = attribute(
            saved,
            &Selected {
                sources: ids.into_iter().map(str::to_owned).collect(),
                tools: read
                    .grouped
                    .iter()
                    .filter(|g| {
                        g.scope.time_zone.is_some()
                            && (selection == "combined"
                                || selection == format!("grouped:{}", g.scope.tool))
                    })
                    .map(|g| g.scope.tool.clone())
                    .collect(),
                days: &tool_days,
            },
            (start, end),
            &tz,
        );
        split.describe(&mut view);
        return Ok((view, Some(split)));
    }
    Ok((view, None))
}

/// The first date with saved usage of each selected tool.
pub(super) fn first_days(
    workspace: &mut crate::workspace::Workspace,
    scope: Option<&str>,
) -> Result<BTreeMap<String, Date>, CommandError> {
    let selection = scope.unwrap_or("combined");
    let sources = workspace.log_sources()?;
    let groups = workspace.local_usage_scopes()?;
    let combined = selection == "combined";
    let mut dates = Vec::new();
    for source in combined_legacy(&sources, if combined { &groups } else { &[] }) {
        if combined || selection == format!("legacy:{}", source.id) {
            dates.push((&source.tool, workspace.saved_log_dates(&source.id)?));
        }
    }
    for group in groups.iter().filter(|group| group.time_zone.is_some()) {
        if combined || selection == format!("grouped:{}", group.tool) {
            dates.push((&group.tool, workspace.saved_grouped_dates(&group.tool)?));
        }
    }
    let mut first = BTreeMap::new();
    for (tool, dates) in dates {
        let Some(date) = dates.first() else { continue };
        let date: Date = date.parse().map_err(|_| CommandError::StorageUnavailable)?;
        let saved = first.entry(tool.clone()).or_insert(date);
        *saved = date.min(*saved);
    }
    Ok(first)
}

/// What the logs of each selected tool cover, at any date.
fn coverage(
    workspace: &mut crate::workspace::Workspace,
    read: &LocalUsageRead,
    selection: &str,
) -> Result<Vec<rate::Coverage>, CommandError> {
    let (_, ids) = selected_legacy(read, selection);
    let checks = crate::local_logs::unchanged_checks(&workspace.directory_path());
    let mut coverage = Vec::new();
    for legacy in &read.legacy {
        let source = &legacy.source;
        if ids.contains(source.id.as_str())
            && let Some(at) = crate::local_logs::last_finished_scan(source, &checks)
        {
            let dates = workspace.saved_log_dates(&source.id)?;
            coverage.push((&source.tool, dates, at));
        }
    }
    for group in &read.grouped {
        let scope = &group.scope;
        if scope.time_zone.is_some()
            && (selection == "combined" || selection == format!("grouped:{}", scope.tool))
        {
            let dates = workspace.saved_grouped_dates(&scope.tool)?;
            coverage.push((
                &scope.tool,
                dates,
                scope.latest_scan.observed_at_utc.clone(),
            ));
        }
    }
    coverage
        .into_iter()
        .map(|(tool, dates, at)| rate::Coverage::new(tool, &dates, &at))
        .collect::<Option<_>>()
        .ok_or(CommandError::StorageUnavailable)
}

fn selected_legacy<'a>(read: &'a LocalUsageRead, selection: &str) -> (bool, BTreeSet<&'a str>) {
    let saved_sources: Vec<_> = read.legacy.iter().map(|s| s.source.clone()).collect();
    let saved_groups: Vec<_> = read.grouped.iter().map(|s| s.scope.clone()).collect();
    let compatible = compatible(&saved_sources, &saved_groups);
    let available = selection != "combined" || compatible;
    let combined: BTreeSet<&str> = combined_legacy(&saved_sources, &saved_groups)
        .into_iter()
        .map(|s| s.id.as_str())
        .collect();
    let legacy_ids: BTreeSet<&str> = read
        .legacy
        .iter()
        .filter(|l| {
            available
                && l.source.time_zone.is_some()
                && if selection == "combined" {
                    combined.contains(l.source.id.as_str())
                } else {
                    selection == format!("legacy:{}", l.source.id)
                }
        })
        .map(|l| l.source.id.as_str())
        .collect();
    (available, legacy_ids)
}

fn project(
    read: &LocalUsageRead,
    mut legacy: LocalUsageRange,
    selection: &str,
    start: Date,
    end: Date,
    period: Period,
    zone: String,
) -> Result<LocalUsageView, CommandError> {
    let scopes = options(read);
    if !scopes.iter().any(|s| s.id == selection) {
        return Err(CommandError::InvalidArguments);
    }
    let (available, legacy_ids) = selected_legacy(read, selection);
    let dated = !selection.starts_with("unplaced:");
    legacy.days = read
        .legacy
        .iter()
        .filter(|l| legacy_ids.contains(l.source.id.as_str()))
        .flat_map(|l| l.days.clone())
        .collect();
    legacy.differences = read
        .legacy
        .iter()
        .filter(|l| legacy_ids.contains(l.source.id.as_str()))
        .flat_map(|l| l.differences.clone())
        .collect();
    legacy.sources = read
        .legacy
        .iter()
        .filter(|l| legacy_ids.contains(l.source.id.as_str()))
        .map(|l| l.source.clone())
        .collect();
    legacy
        .sessions
        .retain(|s| legacy_ids.contains(s.log_source_id.as_str()));
    legacy
        .hours
        .retain(|s| legacy_ids.contains(s.log_source_id.as_str()));
    let mut legacy_days: BTreeMap<Date, u128> = BTreeMap::new();
    for day in &legacy.days {
        if let Ok(date) = day.counts.local_date.parse::<Date>() {
            *legacy_days.entry(date).or_default() += u128::from(day.counts.total_tokens);
        }
    }
    let legacy_tools: BTreeSet<String> = legacy.sources.iter().map(|s| s.tool.clone()).collect();
    let mut view = summarize(&legacy, start, end, period, zone);
    view.scope = selection.into();
    view.scopes = scopes;
    view.available = available;
    view.dated = dated;
    let groups: Vec<_> = read
        .grouped
        .iter()
        .filter(|g| {
            available
                && ((selection == "combined" && g.scope.time_zone.is_some())
                    || selection == format!("grouped:{}", g.scope.tool)
                    || selection == format!("unplaced:{}", g.scope.tool))
        })
        .collect();
    if !groups.is_empty() {
        // Combined adds grouped tools to the legacy tools that have no grouped scope.
        view.hour_tools.retain(|tool| legacy_tools.contains(tool));
        if selection != "combined" {
            let mut coverage = openusage_storage::UsageEvidenceSummary::default();
            for group in &groups {
                if dated {
                    coverage.include_grouped_cost(&group.dated)
                } else {
                    coverage.include_grouped_cost(&group.unplaced)
                }
                .map_err(|_| CommandError::StorageUnavailable)?;
            }
            view.cost = coverage.cost;
        }
        grouped(&mut view, &groups, dated, start, end, period, legacy_days);
    }
    if !dated || !available {
        view.start_utc = None;
        view.end_utc = None;
        view.hours.clear();
        view.hour_tools.clear();
        view.buckets.clear();
        view.active_days = None;
        view.longest_streak_days = None;
        view.busiest_day = None;
    }
    if !dated {
        view.time_zone = "UTC".into();
    }
    Ok(view)
}

fn grouped(
    view: &mut LocalUsageView,
    groups: &[&GroupedUsageRead],
    dated: bool,
    start: Date,
    end: Date,
    period: Period,
    mut by_day: BTreeMap<Date, u128>,
) {
    // Start from the legacy summary already in the view, so Combined adds both.
    let mut buckets: BTreeMap<(Date, String), u128> = BTreeMap::new();
    for bucket in view.buckets.drain(..) {
        if let (Ok(date), Ok(total)) = (
            bucket.start_date.parse::<Date>(),
            bucket.total_tokens.parse::<u128>(),
        ) {
            *buckets.entry((date, bucket.tool)).or_default() += total;
        }
    }
    let mut versions: BTreeSet<String> = view.scanner_versions.drain(..).collect();
    for group in groups {
        let tool = &group.scope.tool;
        let differences = if dated {
            &group.dated_differences
        } else {
            &group.unplaced_differences
        };
        let total = if dated {
            &group.dated_total
        } else {
            &group.unplaced_total
        };
        if let Some(total) = total {
            let d = &total.details;
            let (input_cache_hit_percent, cache_hit_reason) =
                openusage_storage::compute_cache_hit_rate(
                    d.input_tokens,
                    d.cache_read_tokens,
                    d.cache_write_tokens,
                    None,
                );
            view.tools.push(ToolTotals {
                tool: tool.clone(),
                input_tokens: d.input_tokens.map(|v| v.to_string()),
                output_tokens: d.output_tokens.map(|v| v.to_string()),
                cache_write_tokens: d.cache_write_tokens.map(|v| v.to_string()),
                cache_read_tokens: d.cache_read_tokens.map(|v| v.to_string()),
                reasoning_tokens: d.reasoning_tokens.map(|v| v.to_string()),
                input_cache_hit_percent,
                cache_hit_reason: cache_hit_reason.map(|r| r.message().to_string()),
                total_tokens: total.total_tokens.to_string(),
                estimated_value_usd_micros: total.estimated_value_micros.map(|v| v.to_string()),
                estimate_complete: total.estimated_value_micros.is_some(),
                logs_gone: !differences.is_empty(),
            });
            view.models.extend(total.models.iter().map(|m| ModelTotals {
                tool: tool.clone(),
                model: m.model.clone(),
                total_tokens: m.total_tokens.map(|v| v.to_string()),
                estimated_value_usd_micros: m.estimated_value_micros.map(|v| v.to_string()),
            }));
        }
        let periods: Vec<_> = if dated {
            group.dated.iter().collect()
        } else {
            group.unplaced.iter().collect()
        };
        for saved in periods {
            versions.insert(saved.scan.scanner_version.clone());
            if let openusage_locallogs::UsagePeriod::Day(date) = &saved.period.period
                && let Ok(date) = date.parse::<Date>()
            {
                *by_day.entry(date).or_default() += u128::from(saved.period.total_tokens);
                *buckets
                    .entry((bucket_start(date, period), tool.clone()))
                    .or_default() += u128::from(saved.period.total_tokens);
            }
        }
        view.differences
            .extend(differences.iter().map(|d| Difference {
                date: if let LocalUsageKey::Day(date) = &d.key {
                    Some(date.clone())
                } else {
                    None
                },
                tool: tool.clone(),
                model: None,
                saved_total_tokens: d.saved_total_tokens.to_string(),
                new_total_tokens: d.new_total_tokens.to_string(),
                scan_at_utc: d.scan.observed_at_utc.clone(),
            }));
        for saved in if dated {
            &group.dated_sessions
        } else {
            &group.unplaced_sessions
        } {
            let s = &saved.session;
            versions.insert(saved.scan.scanner_version.clone());
            view.sessions.push(SessionView {
                key: s.session_key.clone(),
                tool: tool.clone(),
                project: None,
                start_utc: s.first_activity_utc.clone(),
                end_utc: s.last_activity_utc.clone(),
                total_tokens: s.total_tokens.to_string(),
                reasoning_tokens: s.details.reasoning_tokens.map(|v| v.to_string()),
                estimated_value_usd_micros: s.estimated_value_micros.map(|v| v.to_string()),
            });
        }
    }
    let (active, streak, busiest) = records(&by_day, start, end);
    view.active_days = (!by_day.is_empty()).then_some(active);
    view.longest_streak_days = (!by_day.is_empty()).then_some(streak);
    view.busiest_day = busiest;
    view.buckets = buckets
        .into_iter()
        .map(|((date, tool), total)| Bucket {
            start_date: date.to_string(),
            tool,
            total_tokens: total.to_string(),
        })
        .collect();
    view.scanner_versions = versions.into_iter().collect();
    view.sessions.sort_by(|a, b| {
        b.end_utc
            .cmp(&a.end_utc)
            .then(a.tool.cmp(&b.tool))
            .then(a.key.cmp(&b.key))
    });
    view.sessions.truncate(MAX_SESSIONS);
    view.tools.sort_by_key(|t| tool(&t.tool).map(|t| t.order));
}

#[cfg(test)]
mod tests;
