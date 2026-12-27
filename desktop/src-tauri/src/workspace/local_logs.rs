//! Local log sources and scans in the encrypted store (SRS Section 5C).
use super::*;
use crate::local_logs::ScanGroup;
use openusage_locallogs::{self as locallogs, CCUSAGE_VERSION, HourRow, SessionRow, UsageRow};
use openusage_storage::{
    LocalHourScan, LocalSessionScan, LocalUsageDay, LocalUsageDifference, LocalUsageHour,
    LocalUsageRow, LocalUsageScan, LocalUsageSession, LogConsent, LogSource, ProjectScan,
    SavedLocalHour, SavedLocalSession,
};
use std::collections::BTreeMap;
use std::path::Path;

pub(crate) struct LocalUsageRange {
    pub days: Vec<LocalUsageDay>,
    pub differences: Vec<LocalUsageDifference>,
    pub sources: Vec<LogSource>,
    /// Sessions that ended in the range, newest first (SC-021).
    pub sessions: Vec<SavedLocalSession>,
    /// Hours that start in the range, in time order (SC-021).
    pub hours: Vec<SavedLocalHour>,
    /// The UTC instants of the range start and of the day after it ends.
    pub window: Option<(String, String)>,
}

impl Workspace {
    pub(crate) fn local_logs_storage(&mut self) -> Result<&mut Storage, CommandError> {
        self.storage.as_mut().ok_or(CommandError::WorkspaceLocked)
    }

    pub(crate) fn log_sources(&mut self) -> Result<Vec<LogSource>, CommandError> {
        self.local_logs_storage()?
            .log_sources()
            .map_err(|_| CommandError::StorageUnavailable)
    }

    /// Grants the detected folders of the chosen tools and withdraws only the tools the person
    /// explicitly unticked (OU-LOG-001, OU-LOG-022). Never withdraws a hidden, unrendered, or
    /// newly discovered tool that is merely absent from `tools`.
    pub(crate) fn set_local_log_consent(
        &mut self,
        detected: &[(&str, &str)],
        tools: &[String],
        withdrawn: &[String],
        now_utc: &str,
    ) -> Result<(), CommandError> {
        let chosen = |tool: &str| tools.iter().any(|t| t == tool);
        let unticked = |tool: &str| withdrawn.iter().any(|t| t == tool);
        let storage = self.local_logs_storage()?;
        let saved = storage
            .log_sources()
            .map_err(|_| CommandError::StorageUnavailable)?;
        let mut changes = Vec::new();
        for &(tool, folder) in detected {
            if unticked(tool) {
                changes.push((tool, folder, Some(LogConsent::Withdrawn)));
            } else if !saved.iter().any(|s| s.tool == tool) {
                changes.push((tool, folder, None));
            } else if chosen(tool)
                && !saved
                    .iter()
                    .any(|s| s.tool == tool && s.consent == LogConsent::Granted)
            {
                // The UI also sends unchanged checked tools. Never follow those
                // to a different folder while saving an unrelated edit.
                changes.push((tool, folder, Some(LogConsent::Granted)));
            }
        }
        // Turning off a tool also applies to its temporarily absent folders.
        for source in &saved {
            if unticked(&source.tool)
                && !detected.contains(&(source.tool.as_str(), source.folder.as_str()))
            {
                changes.push((
                    source.tool.as_str(),
                    source.folder.as_str(),
                    Some(LogConsent::Withdrawn),
                ));
            }
        }
        self.save_log_choices(&saved, &changes, now_utc)
    }

    pub(crate) fn replace_log_folders(
        &mut self,
        tool: &str,
        detected: &[locallogs::Detected],
        now: &str,
    ) -> Result<(), CommandError> {
        let storage = self.local_logs_storage()?;
        let saved = storage
            .log_sources()
            .map_err(|_| CommandError::StorageUnavailable)?;
        let mut changes: Vec<_> = saved
            .iter()
            .filter(|s| s.tool == tool && s.consent == LogConsent::Granted)
            .map(|s| (tool, s.folder.as_str(), Some(LogConsent::Withdrawn)))
            .collect();
        changes.extend(
            detected
                .iter()
                .filter(|d| d.tool == tool)
                .map(|d| (tool, d.folder.as_str(), Some(LogConsent::Granted))),
        );
        self.save_log_choices(&saved, &changes, now)
    }

    fn save_log_choices(
        &mut self,
        saved: &[LogSource],
        changes: &[(&str, &str, Option<LogConsent>)],
        now: &str,
    ) -> Result<(), CommandError> {
        let changed: Vec<_> = saved
            .iter()
            .filter(|source| {
                changes.iter().any(|&(tool, folder, choice)| {
                    source.tool == tool
                        && source.folder == folder
                        && choice.is_some_and(|c| c != source.consent)
                })
            })
            .map(|source| source.id.as_str())
            .collect();
        if !changed.is_empty() {
            self.scan_generation = Default::default();
            crate::local_logs::forget_checks(&self.directory, &changed);
        }
        self.local_logs_storage()?
            .save_log_choices(changes, now)
            .map_err(|_| CommandError::StorageUnavailable)
    }

    // OU-LOG-001: first discovery defaults on. Never change an existing tool's
    // choice or follow an already known tool to a replacement folder.
    pub(crate) fn register_new_log_tools(
        &mut self,
        detected: &[locallogs::Detected],
    ) -> Result<(), CommandError> {
        let folders: Vec<_> = detected
            .iter()
            .map(|s| (s.tool, s.folder.as_str()))
            .collect();
        let now = self.now_utc();
        self.set_local_log_consent(&folders, &[], &[], &now)
    }

    pub(crate) fn discovered_log_plan(
        &mut self,
        detected: &[locallogs::Detected],
    ) -> Result<Vec<ScanGroup>, CommandError> {
        self.register_new_log_tools(detected)?;
        self.local_log_scan_plan()
    }

    /// Additional tools use one scope. Legacy consumers keep their source zones until L-1f10.
    pub(crate) fn local_log_scan_plan(&mut self) -> Result<Vec<ScanGroup>, CommandError> {
        let storage = self.local_logs_storage()?;
        let zone = storage
            .time_zone()
            .map_err(|_| CommandError::StorageUnavailable)?;
        let sources = storage
            .log_sources()
            .map_err(|_| CommandError::StorageUnavailable)?;
        scan_groups(
            storage,
            sources
                .into_iter()
                .filter(|s| crate::local_logs::tool_allowed(&s.tool))
                .collect(),
            &zone,
        )
    }

    pub(crate) fn save_grouped_log_reports(
        &mut self,
        group: &ScanGroup,
        scanned_at: &str,
        scanner_version: &str,
        report: &locallogs::GroupedScanResult,
    ) -> Result<(), CommandError> {
        self.save_grouped_log_reports_with_projects(
            group,
            scanned_at,
            scanner_version,
            report,
            None,
        )
    }

    pub(crate) fn save_grouped_log_reports_with_projects(
        &mut self,
        group: &ScanGroup,
        scanned_at: &str,
        scanner_version: &str,
        report: &locallogs::GroupedScanResult,
        projects: Option<&ProjectScan>,
    ) -> Result<(), CommandError> {
        let storage = self.local_logs_storage()?;
        validate_sources(storage, &group.sources, true)?;
        // The reported name can be a path, so it stops here (OU-PROJ-002).
        let sessions: Vec<_> = report
            .sessions
            .iter()
            .map(|session| locallogs::AgentSession {
                project: None,
                ..session.clone()
            })
            .collect();
        let ids: Vec<_> = group.sources.iter().map(|s| s.id.clone()).collect();
        storage
            .save_grouped_local_scan_with_projects(
                &openusage_storage::GroupedLocalScan {
                    tool: &group.sources[0].tool,
                    source_ids: &ids,
                    time_zone: group.zone.as_deref(),
                    scanner_version,
                    observed_at_utc: scanned_at,
                    periods: &report.periods,
                    sessions: Some(&sessions),
                },
                projects,
            )
            .map(|_| ())
            .map_err(|_| CommandError::StorageUnavailable)
    }

    pub(crate) fn check_local_scan_sources(
        &mut self,
        sources: &[LogSource],
        grouped: bool,
    ) -> Result<(), CommandError> {
        validate_sources(self.local_logs_storage()?, sources, grouped)
    }

    pub(crate) fn local_scan_sources_granted(
        &mut self,
        sources: &[LogSource],
        grouped: bool,
    ) -> bool {
        let Ok(storage) = self.local_logs_storage() else {
            return false;
        };
        let Some(first) = sources.first() else {
            return false;
        };
        let Ok(current) = storage.log_sources() else {
            return false;
        };
        let all_granted = sources.iter().all(|source| {
            source.tool == first.tool
                && current.iter().any(|s| {
                    s.id == source.id
                        && s.tool == source.tool
                        && s.folder == source.folder
                        && s.consent == LogConsent::Granted
                })
        });
        all_granted
            && (!grouped
                || !current.iter().any(|s| {
                    s.tool == first.tool
                        && s.consent == LogConsent::Granted
                        && Path::new(&s.folder).exists()
                        && !sources.iter().any(|x| x.id == s.id)
                }))
    }

    /// Save days, sessions and required hours together after the final consent check.
    pub(crate) fn save_complete_log_reports(
        &mut self,
        source: &LogSource,
        zone: &str,
        scanned_at_utc: &str,
        rows: &[UsageRow],
        session_rows: &[SessionRow],
        hour_rows: Option<&[HourRow]>,
    ) -> Result<(), CommandError> {
        self.save_complete_log_reports_with_evidence(
            source,
            zone,
            scanned_at_utc,
            rows,
            session_rows,
            hour_rows,
            &BTreeMap::new(),
            &[],
            None,
        )
    }

    #[allow(clippy::too_many_arguments)]
    pub(crate) fn save_complete_log_reports_with_evidence(
        &mut self,
        source: &LogSource,
        zone: &str,
        scanned_at_utc: &str,
        rows: &[UsageRow],
        session_rows: &[SessionRow],
        hour_rows: Option<&[HourRow]>,
        session_accounts: &BTreeMap<String, String>,
        observations: &[openusage_storage::RawUsageObservation],
        projects: Option<&ProjectScan>,
    ) -> Result<(), CommandError> {
        let rows: Vec<LocalUsageRow> = rows
            .iter()
            .map(|row| LocalUsageRow {
                local_date: row.date.clone(),
                tool: row.tool.into(),
                model: row.model.clone(),
                input_tokens: row.input_tokens,
                output_tokens: row.output_tokens,
                cache_write_tokens: row.cache_write_tokens,
                cache_read_tokens: row.cache_read_tokens,
                total_tokens: row.total_tokens,
                estimated_value_usd_micros: row.estimated_value_micros,
            })
            .collect();
        let sessions: Vec<LocalUsageSession> = session_rows
            .iter()
            .map(|row| LocalUsageSession {
                tool: row.tool.into(),
                session_key: row.session_key.clone(),
                // The reported name can be a path, so it stops here (OU-PROJ-002).
                project_name: None,
                start_utc: row.start_utc.clone(),
                end_utc: row.end_utc.clone(),
                input_tokens: row.input_tokens,
                output_tokens: row.output_tokens,
                cache_write_tokens: row.cache_write_tokens,
                cache_read_tokens: row.cache_read_tokens,
                reasoning_tokens: row.reasoning_tokens,
                total_tokens: row.total_tokens,
                estimated_value_usd_micros: row.estimated_value_micros,
            })
            .collect();
        let hours: Vec<LocalUsageHour> = hour_rows
            .unwrap_or_default()
            .iter()
            .map(|row| LocalUsageHour {
                tool: row.tool.into(),
                hour_start_utc: row.start_utc.clone(),
                input_tokens: row.input_tokens,
                output_tokens: row.output_tokens,
                cache_write_tokens: row.cache_write_tokens,
                cache_read_tokens: row.cache_read_tokens,
                total_tokens: row.total_tokens,
            })
            .collect();
        let storage = self.local_logs_storage()?;
        validate_sources(storage, std::slice::from_ref(source), false)?;
        storage
            .save_complete_local_scan_with_projects(
                &LocalUsageScan {
                    log_source_ids: std::slice::from_ref(&source.id),
                    scanner_version: CCUSAGE_VERSION,
                    time_zone: zone,
                    since: None,
                    scanned_at_utc,
                    rows: &rows,
                },
                &LocalSessionScan {
                    log_source_id: &source.id,
                    scanner_version: CCUSAGE_VERSION,
                    scanned_at_utc,
                    sessions: &sessions,
                },
                hour_rows
                    .map(|_| LocalHourScan {
                        log_source_id: &source.id,
                        scanner_version: CCUSAGE_VERSION,
                        scanned_at_utc,
                        hours: &hours,
                    })
                    .as_ref(),
                session_accounts,
                observations,
                projects.map(|projects| (source.tool.as_str(), projects)),
            )
            .map_err(|_| CommandError::StorageUnavailable)
    }

    pub(crate) fn mark_log_source_scanned_with_observations(
        &mut self,
        source: &LogSource,
        zone: &str,
        scanned_at_utc: &str,
        observations: &[openusage_storage::RawUsageObservation],
    ) -> Result<(), CommandError> {
        let storage = self.local_logs_storage()?;
        validate_sources(storage, std::slice::from_ref(source), false)?;
        storage
            .mark_log_source_scanned_with_observations(
                &source.id,
                &source.tool,
                zone,
                scanned_at_utc,
                observations,
            )
            .map_err(|_| CommandError::StorageUnavailable)
    }

    pub(crate) fn usage_evidence_summary(
        &mut self,
        from: &str,
        to: &str,
        sources: &std::collections::BTreeSet<&str>,
        combined: bool,
        days: &[openusage_storage::LocalUsageDay],
    ) -> Result<openusage_storage::UsageEvidenceSummary, CommandError> {
        self.local_logs_storage()?
            .observation_evidence_with_days(from, to, Some(sources), combined, days)
            .map_err(|_| CommandError::StorageUnavailable)
    }

    pub(crate) fn replace_usage_evidence(
        &mut self,
        batch: &openusage_storage::UsageEvidenceBatch,
        recorded_at_utc: &str,
    ) -> Result<(), CommandError> {
        self.local_logs_storage()?
            .replace_usage_evidence(batch, recorded_at_utc)
            .map_err(|_| CommandError::StorageUnavailable)
    }

    /// The dates with a saved entry of one log source, in order (SC-059).
    pub(crate) fn saved_log_dates(&mut self, source: &str) -> Result<Vec<String>, CommandError> {
        self.local_logs_storage()?
            .saved_log_dates(source)
            .map_err(|_| CommandError::StorageUnavailable)
    }

    pub(crate) fn saved_grouped_dates(&mut self, tool: &str) -> Result<Vec<String>, CommandError> {
        self.local_logs_storage()?
            .saved_grouped_dates(tool)
            .map_err(|_| CommandError::StorageUnavailable)
    }

    pub(crate) fn local_usage_scopes(
        &mut self,
    ) -> Result<Vec<openusage_storage::LocalToolScope>, CommandError> {
        self.local_logs_storage()?
            .local_tool_scopes()
            .map_err(|_| CommandError::StorageUnavailable)
    }

    /// Reads only legacy sessions and hours for the UTC window when the caller already loaded
    /// days, differences, and sources from `local_usage_snapshot`.
    pub(crate) fn local_usage_sessions_and_hours(
        &mut self,
        (since_utc, until_utc): (&str, &str),
    ) -> Result<LocalUsageRange, CommandError> {
        let storage = self.local_logs_storage()?;
        let unavailable = |_| CommandError::StorageUnavailable;
        Ok(LocalUsageRange {
            days: Vec::new(),
            differences: Vec::new(),
            sources: Vec::new(),
            sessions: storage
                .local_usage_sessions(since_utc, until_utc)
                .map_err(unavailable)?,
            hours: storage
                .local_usage_hours(since_utc, until_utc)
                .map_err(unavailable)?,
            window: Some((since_utc.into(), until_utc.into())),
        })
    }

    /// Saved days and differences from `since` to `until`, and the sources that own them. With a
    /// UTC window, also the sessions that ended in it and the hours that start in it. Share images
    /// ask for neither (OU-LOG-004).
    // Retained for the inline `local_logs` unit test; production reads use `local_usage_snapshot`
    // and `local_usage_sessions_and_hours`.
    #[allow(dead_code)]
    pub(crate) fn local_usage_range(
        &mut self,
        (since, until): (&str, &str),
        sessions: Option<(&str, &str)>,
    ) -> Result<LocalUsageRange, CommandError> {
        let storage = self.local_logs_storage()?;
        let unavailable = |_| CommandError::StorageUnavailable;
        Ok(LocalUsageRange {
            days: storage
                .local_usage_days(since, until)
                .map_err(unavailable)?,
            differences: storage
                .local_usage_differences(since, until)
                .map_err(unavailable)?,
            sources: storage.log_sources().map_err(unavailable)?,
            sessions: match sessions {
                Some((since_utc, until_utc)) => storage
                    .local_usage_sessions(since_utc, until_utc)
                    .map_err(unavailable)?,
                None => Vec::new(),
            },
            hours: match sessions {
                Some((since_utc, until_utc)) => storage
                    .local_usage_hours(since_utc, until_utc)
                    .map_err(unavailable)?,
                None => Vec::new(),
            },
            window: sessions.map(|(since_utc, until_utc)| (since_utc.into(), until_utc.into())),
        })
    }

    #[cfg(test)]
    pub(crate) fn local_logs_days_for_test(&mut self) -> Vec<openusage_storage::LocalUsageDay> {
        self.local_logs_storage()
            .unwrap()
            .local_usage_days("2000-01-01", "2099-12-31")
            .unwrap()
    }
}

// Run under the workspace lock immediately before the storage transaction.
fn validate_sources(
    storage: &Storage,
    selected: &[LogSource],
    grouped: bool,
) -> Result<(), CommandError> {
    let first = selected.first().ok_or(CommandError::InvalidArguments)?;
    let current = storage
        .log_sources()
        .map_err(|_| CommandError::StorageUnavailable)?;
    if selected.iter().any(|source| {
        source.tool != first.tool
            || !locallogs::valid_resolved_folder(Path::new(&source.folder))
            || !current.iter().any(|s| {
                s.id == source.id
                    && s.tool == source.tool
                    && s.folder == source.folder
                    && s.consent == LogConsent::Granted
            })
    }) || (grouped
        && current.iter().any(|s| {
            s.tool == first.tool
                && s.consent == LogConsent::Granted
                && Path::new(&s.folder).exists()
                && !selected.iter().any(|x| x.id == s.id)
        }))
    {
        return Err(CommandError::InvalidArguments);
    }
    Ok(())
}

fn scan_groups(
    storage: &Storage,
    sources: Vec<LogSource>,
    zone: &str,
) -> Result<Vec<ScanGroup>, CommandError> {
    let mut grouped: BTreeMap<String, Vec<LogSource>> = BTreeMap::new();
    let mut plan = Vec::new();
    for source in sources
        .into_iter()
        .filter(|s| s.consent == LogConsent::Granted)
    {
        if locallogs::tool(&source.tool).is_none() {
            continue;
        }
        // Missing roots do not erase accepted history. Invalid extant roots fail validation.
        if !Path::new(&source.folder).exists() {
            continue;
        }
        if crate::local_logs::grouped_period(&source.tool).is_some() {
            grouped.entry(source.tool.clone()).or_default().push(source);
        } else {
            plan.push(ScanGroup {
                zone: Some(source.time_zone.clone().unwrap_or_else(|| zone.to_string())),
                sources: vec![source],
            });
        }
    }
    for (tool_id, mut sources) in grouped {
        sources.sort_by(|a, b| a.folder.cmp(&b.folder));
        let dated = crate::local_logs::grouped_period(&tool_id)
            == Some(locallogs::tools::PeriodPolicy::Day);
        let pinned = storage
            .local_tool_scope(&tool_id)
            .map_err(|_| CommandError::StorageUnavailable)?;
        plan.push(ScanGroup {
            sources,
            zone: if dated {
                Some(
                    pinned
                        .and_then(|s| s.time_zone)
                        .unwrap_or_else(|| zone.to_string()),
                )
            } else {
                None
            },
        });
    }
    Ok(plan)
}

#[cfg(all(test, unix))]
mod tests;
