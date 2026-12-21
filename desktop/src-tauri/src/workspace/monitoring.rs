//! Runtime monitoring permission comes only from a committed, validated login.
use super::*;
use std::{
    collections::BTreeMap,
    time::{Duration, Instant},
};

const DEFAULT_CYCLE: Duration = Duration::from_secs(300);
const STAGGER: Duration = Duration::from_secs(2);
const COOLDOWN: Duration = Duration::from_secs(30);
mod virtual_time;

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum MonitoringState {
    #[default]
    Stopped,
    Running,
    Paused,
}
impl MonitoringState {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Stopped => "stopped",
            Self::Running => "running",
            Self::Paused => "paused",
        }
    }
}
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum MonitoringIssue {
    SignInRequired,
    AccountChanged,
    SourceChanged,
    ProfileUnavailable,
    Unsupported,
    StorageUnavailable,
    ProviderError,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MonitoringStatus {
    pub state: MonitoringState,
    pub reading_revision: String,
    pub profiles: Vec<MonitoringProfileStatus>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MonitoringProfileStatus {
    profile_id: String,
    state: MonitoringState,
    eligible: bool,
    issue: Option<MonitoringIssue>,
    next_read_in_seconds: Option<u16>,
    reading_active: bool,
    queue: Option<&'static str>,
    interval_seconds: u64,
}
#[derive(Default)]
pub(super) struct Entry {
    eligibility: Option<provider::ProfileBinding>,
    grant_id: Option<String>,
    read_grant: Option<(String, String)>,
    pub(super) state: MonitoringState,
    pub(super) issue: Option<MonitoringIssue>,
    pub(super) due: Option<Instant>,
    previous_start: Option<Instant>,
    pub(super) group: String,
    pub(super) floor: Duration,
    pub(super) retry: Option<Instant>,
    request: Option<String>,
}
impl Entry {
    pub(super) fn adapter(
        group: String,
        floor: Duration,
        state: MonitoringState,
        issue: Option<MonitoringIssue>,
        due: Option<Instant>,
    ) -> Self {
        Self {
            state,
            issue,
            due,
            group,
            floor,
            ..Self::default()
        }
    }
}
pub(super) struct RuntimeMonitoring {
    pub(super) entries: BTreeMap<String, Entry>,
    pub(super) observations: BTreeMap<String, (String, MonitoringState)>,
    starts: BTreeMap<String, Instant>,
    cycle: Duration,
    simulation: Option<virtual_time::Simulation>,
    reading_revision: String,
}
impl RuntimeMonitoring {
    pub(super) fn new() -> Result<Self, CommandError> {
        Ok(Self {
            entries: BTreeMap::new(),
            observations: BTreeMap::new(),
            starts: BTreeMap::new(),
            cycle: DEFAULT_CYCLE,
            simulation: if cfg!(feature = "native-test") {
                virtual_time::Simulation::from_environment()
            } else {
                None
            },
            reading_revision: provider::new_id()?,
        })
    }
    pub(super) fn now(&self) -> Instant {
        if let Some(clock) = &self.simulation {
            return clock.now();
        }
        Instant::now()
    }

    pub(super) fn load_interval(&mut self, storage: &Storage) {
        self.cycle = Duration::from_secs(u64::from(storage.collection_minutes().unwrap_or(5)) * 60);
        for entry in self.entries.values_mut() {
            if entry.state == MonitoringState::Running
                && let Some(previous) = entry.previous_start
            {
                entry.due = Some(previous + self.cycle.max(entry.floor));
            }
        }
    }

    fn ready_at(&self, entry: &Entry) -> Option<Instant> {
        if entry.state != MonitoringState::Running || entry.request.is_some() {
            return None;
        }
        let due = entry.due?.max(entry.retry.unwrap_or(entry.due?));
        Some(
            self.starts
                .get(&entry.group)
                .map_or(due, |last| due.max(*last + STAGGER)),
        )
    }

    fn has_slot(&self) -> bool {
        self.entries
            .values()
            .filter(|e| e.request.is_some())
            .take(2)
            .count()
            < 2
    }

    fn next(&self, now: Instant) -> Option<String> {
        if !self.has_slot() {
            return None;
        }
        self.entries
            .iter()
            .filter_map(|(id, entry)| {
                let ready = self.ready_at(entry)?;
                (ready <= now).then_some((entry.due?.max(entry.retry.unwrap_or(entry.due?)), id))
            })
            .min()
            .map(|(_, id)| id.clone())
    }

    fn admitted(&mut self, id: &str, now: Instant, request: Option<String>) {
        let entry = self.entries.entry(id.into()).or_default();
        self.starts.insert(entry.group.clone(), now);
        entry.previous_start = Some(now);
        entry.retry = None;
        entry.request = request;
        if entry.state == MonitoringState::Running {
            entry.due = Some(now + self.cycle.max(entry.floor));
        }
    }

    fn request_early(&mut self, id: &str, now: Instant) -> bool {
        let Some(entry) = self.entries.get_mut(id) else {
            return false;
        };
        if entry.state != MonitoringState::Running
            || entry.request.is_some()
            || entry.retry.is_some_and(|at| now < at)
            || entry
                .previous_start
                .is_some_and(|at| now < at + COOLDOWN.max(entry.floor))
        {
            return false;
        }
        entry.due = Some(entry.due.map_or(now, |due| due.min(now)));
        true
    }

    pub(super) fn readings_changed(&mut self) {
        if let Ok(id) = provider::new_id() {
            self.reading_revision = id;
        }
    }

    pub(super) fn reset_after_restore(&mut self) {
        self.entries.clear();
        self.observations.clear();
        self.starts.clear();
    }
}
pub(super) enum PendingRead {
    Cli(Box<provider::CompletingCollection>),
    Adapter(connections::AdapterRead, provider::AdapterSlot),
}

impl PendingRead {
    pub(super) fn wait_with_failure(
        self,
    ) -> Result<provider::CompletedCollection, provider::JoinedReadError> {
        match self {
            Self::Cli(read) => read.wait_with_failure(),
            Self::Adapter(..) => Err(provider::JoinedReadError {
                error: CommandError::InvalidArguments,
                failure: None,
            }),
        }
    }
}

pub(crate) struct ScheduledCollection {
    pub profile_id: String,
    pub request_id: String,
    pub(super) pending: PendingRead,
    pub(super) revision: String,
}

impl Workspace {
    pub(crate) fn collection_minutes(&mut self, value: Option<u16>) -> Result<u16, CommandError> {
        let storage = self.storage.as_mut().ok_or(CommandError::WorkspaceLocked)?;
        if let Some(minutes) = value {
            if !(1..=60).contains(&minutes) {
                return Err(CommandError::InvalidArguments);
            }
            storage
                .set_collection_minutes(minutes)
                .map_err(|_| CommandError::StorageUnavailable)?;
            self.monitoring.load_interval(storage);
            self.restore_preview.clear();
        }
        storage
            .collection_minutes()
            .map_err(|_| CommandError::StorageUnavailable)
    }

    pub(crate) fn driven_by_clock(&self) -> bool {
        if self.monitoring.simulation.is_some() {
            return true;
        }
        false
    }

    pub(crate) fn wall_time(&self) -> std::time::SystemTime {
        if let Some(clock) = &self.monitoring.simulation {
            return clock.wall_time();
        }
        std::time::SystemTime::now()
    }

    pub(super) fn record_manual_read(&mut self, id: &str, request: &str) {
        self.monitoring.admitted(id, self.monitoring.now(), None);
        self.record_monitoring_read(id, request);
    }

    pub(super) fn live_quota(&self, id: &str) -> bool {
        self.monitoring.entries.get(id).is_some_and(|entry| {
            entry.state == MonitoringState::Running
                && entry.issue.is_none()
                && entry
                    .eligibility
                    .as_ref()
                    .is_some_and(|binding| self.provider.binding_is_current(binding))
        }) && self.quota_sessions.get(id).is_some_and(|(_, instant)| {
            instant.is_some_and(|t| t.elapsed() < Duration::from_secs(600))
        })
    }

    pub(super) fn resume_archived(&mut self, id: &str) {
        let permitted = self
            .monitoring
            .simulation
            .as_ref()
            .is_some_and(|clock| clock.eligible(id));
        let now = self.monitoring.now();
        if let Some(entry) = self.monitoring.entries.get_mut(id)
            && entry.issue == Some(MonitoringIssue::ProfileUnavailable)
            && (permitted || entry.eligibility.is_some())
        {
            entry.state = MonitoringState::Running;
            entry.issue = None;
            entry.due = Some(
                entry
                    .previous_start
                    .map_or(now, |at| at + self.monitoring.cycle.max(entry.floor)),
            );
        }
    }

    pub(crate) fn monitoring_state(&self) -> MonitoringState {
        if self.monitoring.entries.values().any(|e| {
            e.state == MonitoringState::Running
                && (self.driven_by_clock()
                    || e.eligibility
                        .as_ref()
                        .is_some_and(|b| self.provider.binding_is_current(b)))
        }) {
            MonitoringState::Running
        } else if self
            .monitoring
            .entries
            .values()
            .any(|e| e.state != MonitoringState::Stopped)
        {
            MonitoringState::Paused
        } else {
            MonitoringState::Stopped
        }
    }
    pub(super) fn monitoring_login_committed(
        &mut self,
        binding: provider::ProfileBinding,
        grant_id: String,
    ) {
        let entry = self
            .monitoring
            .entries
            .entry(binding.profile_id.clone())
            .or_default();
        entry.eligibility = Some(binding);
        entry.grant_id = Some(grant_id);
        entry.read_grant = None;
        entry.state = MonitoringState::Stopped;
        entry.issue = None;
        entry.due = None;
    }
    pub(crate) fn revoke_monitoring_profile(&mut self, id: &str, issue: MonitoringIssue) {
        if let Some(entry) = self.monitoring.entries.get_mut(id) {
            entry.eligibility = None;
            entry.grant_id = None;
            entry.read_grant = None;
            entry.state = MonitoringState::Paused;
            entry.issue = Some(issue);
            entry.due = None;
        }
    }
    pub(crate) fn revoke_all_monitoring(&mut self, issue: MonitoringIssue) {
        for entry in self.monitoring.entries.values_mut() {
            entry.eligibility = None;
            entry.grant_id = None;
            entry.read_grant = None;
            entry.state = MonitoringState::Paused;
            entry.issue = Some(issue);
            entry.due = None;
        }
    }
    pub(super) fn record_monitoring_read(&mut self, id: &str, request: &str) {
        if let Some(entry) = self.monitoring.entries.get_mut(id) {
            entry.read_grant = entry.grant_id.clone().map(|grant| (request.into(), grant));
        }
    }
    pub(crate) fn note_monitoring_read_error(
        &mut self,
        id: &str,
        request: &str,
        error: CommandError,
    ) {
        if matches!(
            error,
            CommandError::ProviderCollectionCancelled
                | CommandError::ProviderQuotaCancelled
                | CommandError::ProviderActivityCancelled
        ) {
            return;
        }
        if self.monitoring.entries.get(id).is_some_and(|entry| {
            entry.read_grant.as_ref().is_some_and(|(reading, grant)| {
                reading == request && entry.grant_id.as_ref() == Some(grant)
            })
        }) {
            self.note_monitoring_error(id, error);
        }
    }
    pub(crate) fn note_monitoring_error(&mut self, id: &str, error: CommandError) {
        let issue = match error {
            CommandError::ProviderAccountChanged
            | CommandError::ProviderCollectionAssociationChanged
            | CommandError::ProviderActivityAssociationChanged
            | CommandError::ProviderQuotaAssociationChanged => {
                Some(MonitoringIssue::AccountChanged)
            }
            CommandError::ProviderAuthenticationRequired => Some(MonitoringIssue::SignInRequired),
            CommandError::ProviderUnsupported => Some(MonitoringIssue::Unsupported),
            CommandError::ProviderHomeUnavailable
            | CommandError::ProviderProfileArchived
            | CommandError::ProfileNotFound => Some(MonitoringIssue::ProfileUnavailable),
            CommandError::StaleProviderApproval
            | CommandError::ProviderExecutableNotApproved
            | CommandError::ProviderSourceUnverified => Some(MonitoringIssue::SourceChanged),
            CommandError::WorkspaceLocked
            | CommandError::StorageUnavailable
            | CommandError::ProviderCollectionSaveFailed => {
                Some(MonitoringIssue::StorageUnavailable)
            }
            _ => None,
        };
        if let Some(issue) = issue {
            self.revoke_monitoring_profile(id, issue);
        } else if let Some(entry) = self.monitoring.entries.get_mut(id) {
            entry.issue = Some(MonitoringIssue::ProviderError);
        }
    }
    fn monitoring_binding_issue(
        &mut self,
        id: &str,
        binding: &provider::ProfileBinding,
    ) -> Option<MonitoringIssue> {
        match self.selected_provider_home(id) {
            Ok((home, _, _)) if home == binding.home_reference => {}
            Err(CommandError::WorkspaceLocked | CommandError::StorageUnavailable) => {
                return Some(MonitoringIssue::StorageUnavailable);
            }
            _ => return Some(MonitoringIssue::ProfileUnavailable),
        }
        if !self.provider.binding_is_current(binding) {
            Some(MonitoringIssue::SourceChanged)
        } else {
            None
        }
    }
    pub(crate) fn load_monitoring(&mut self) -> Result<MonitoringStatus, CommandError> {
        let profiles = self.list_profiles()?.profiles;
        let unavailable = self
            .monitoring
            .entries
            .keys()
            .filter(|id| !profiles.iter().any(|p| !p.archived && &p.id == *id))
            .cloned()
            .collect::<Vec<_>>();
        for id in unavailable {
            self.revoke_monitoring_profile(&id, MonitoringIssue::ProfileUnavailable);
        }
        let now = self.monitoring.now();
        let mut statuses = Vec::new();
        for profile in profiles.into_iter().filter(|p| !p.archived) {
            let binding = self
                .monitoring
                .entries
                .get(&profile.id)
                .and_then(|e| e.eligibility.clone());
            if let Some(binding) = binding
                && let Some(issue) = self.monitoring_binding_issue(&profile.id, &binding)
            {
                self.revoke_monitoring_profile(&profile.id, issue);
            }
            let entry = self.monitoring.entries.get(&profile.id);
            let interval = self
                .monitoring
                .cycle
                .max(entry.map_or(Duration::ZERO, |e| e.floor));
            let due = entry.and_then(|e| self.monitoring.ready_at(e));
            let wait = due.map(|at| {
                let duration = at.saturating_duration_since(now);
                (duration.as_secs() + u64::from(duration.subsec_nanos() > 0)).min(4320) as u16
            });
            let queue = entry
                .filter(|e| {
                    e.state == MonitoringState::Running
                        && e.request.is_none()
                        && e.retry.is_none_or(|retry| retry <= now)
                })
                .and_then(|e| e.due)
                .filter(|at| *at <= now)
                .map(|at| {
                    if now >= at + interval {
                        "delayed"
                    } else {
                        "queued"
                    }
                });
            statuses.push(MonitoringProfileStatus {
                profile_id: profile.id,
                state: entry.map_or(MonitoringState::Stopped, |e| e.state),
                eligible: entry.is_some_and(|e| e.eligibility.is_some()),
                issue: entry.map_or(Some(MonitoringIssue::SignInRequired), |e| e.issue),
                next_read_in_seconds: wait,
                queue,
                interval_seconds: interval.as_secs(),
                reading_active: entry.is_some_and(|e| e.request.is_some()),
            });
        }
        Ok(MonitoringStatus {
            state: self.monitoring_state(),
            reading_revision: self.monitoring.reading_revision.clone(),
            profiles: statuses,
        })
    }
    pub(crate) fn start_profile_monitoring(
        &mut self,
        id: &str,
        approval: &str,
    ) -> Result<MonitoringStatus, CommandError> {
        validate_profile_id(id)?;
        restore::validate_preview_id(approval)?;
        self.load_monitoring()?;
        let entry = self
            .monitoring
            .entries
            .get_mut(id)
            .filter(|e| {
                e.eligibility
                    .as_ref()
                    .is_some_and(|b| b.approval_id == approval)
            })
            .ok_or(CommandError::MonitoringNotEligible)?;
        if entry.state != MonitoringState::Running {
            entry.state = MonitoringState::Running;
            entry.issue = None;
            let now = Instant::now();
            entry.due = Some(
                entry
                    .previous_start
                    .map_or(now, |last| now.max(last + self.monitoring.cycle)),
            );
        }
        self.load_monitoring()
    }
    /// Mark Pause before cancellation; the exact request remains active until its worker has joined.
    pub(crate) fn pause_profile_monitoring(
        &mut self,
        id: &str,
    ) -> Result<Option<String>, CommandError> {
        validate_profile_id(id)?;
        if !self
            .list_profiles()?
            .profiles
            .iter()
            .any(|p| p.id == id && !p.archived)
        {
            return Err(CommandError::ProfileNotFound);
        }
        let entry = self.monitoring.entries.entry(id.into()).or_default();
        entry.state = MonitoringState::Paused;
        entry.due = None;
        if entry.eligibility.is_none() && entry.issue.is_none() {
            entry.issue = Some(MonitoringIssue::SignInRequired);
        }
        Ok(entry.request.clone())
    }
    pub(crate) fn cancelled_scheduled_read(&mut self, id: &str, request: &str) {
        if let Some(entry) = self.monitoring.entries.get_mut(id)
            && entry.request.as_deref() == Some(request)
        {
            entry.request = None;
        }
    }
    pub(super) fn monitoring_profile_cancelled(&mut self, id: &str) {
        if let Some(clock) = self.monitoring.simulation.as_mut() {
            clock.archive(id);
        }
        if let Some(entry) = self.monitoring.entries.get_mut(id) {
            entry.request = None;
        }
    }
    pub(crate) fn scheduled_cancellations(&self) -> Vec<(String, String)> {
        self.monitoring
            .entries
            .iter()
            .filter(|(_, e)| e.state != MonitoringState::Running)
            .filter_map(|(id, e)| e.request.as_ref().map(|r| (id.clone(), r.clone())))
            .collect()
    }
    /// A website refresh request (OU-SYNC-017). Running profiles become due now. Provider
    /// backoff and the manual-refresh cooldown still apply when the collection starts.
    /// Returns false when no profile is running.
    pub(crate) fn request_refresh_now(&mut self) -> bool {
        let now = self.monitoring.now();
        let ids: Vec<_> = self.monitoring.entries.keys().cloned().collect();
        let mut any = false;
        for id in ids {
            any |= self.monitoring.request_early(&id, now);
        }
        any
    }
    /// Advances monotonic monitoring deadlines after a detected suspend/resume so overdue
    /// profiles run at most one catch-up collection while respecting stagger and backoff
    /// (OU-PROC-013, OU-MON-013).
    pub(crate) fn request_wake_recheck(&mut self, sleep_gap: Duration) {
        let now = Instant::now();
        for entry in self.monitoring.entries.values_mut() {
            if entry.state != MonitoringState::Running || entry.request.is_some() {
                continue;
            }
            if let Some(prev) = entry.previous_start {
                entry.previous_start = prev.checked_sub(sleep_gap);
            }
            if let Some(due) = entry.due {
                entry.due = Some(due.checked_sub(sleep_gap).unwrap_or(now));
            }
        }
    }
    pub(crate) fn next_scheduled_collection(&mut self) -> Option<ScheduledCollection> {
        self.next_scheduled_collection_at(Instant::now())
    }
    /// How long the monitoring worker should sleep before the next eligible profile becomes due.
    pub(crate) fn next_scheduled_wait(&self, now: Instant) -> Option<Duration> {
        if !self.monitoring.has_slot() {
            return None;
        }
        self.monitoring
            .entries
            .values()
            .filter_map(|e| self.monitoring.ready_at(e))
            .chain(
                self.connections
                    .device_flows
                    .values()
                    .map(|flow| flow.next_poll),
            )
            .min()
            .map(|at| at.saturating_duration_since(now))
    }
    pub(super) fn next_scheduled_collection_at(
        &mut self,
        now: Instant,
    ) -> Option<ScheduledCollection> {
        let _ = self.poll_due_device_flows(now);
        let id = self.monitoring.next(now)?;
        let Some(binding) = self.monitoring.entries[&id].eligibility.clone() else {
            let Some(provider) = self.live_adapter_provider(&id) else {
                self.monitoring.entries.get_mut(&id)?.due = None;
                return None;
            };
            let Ok(slot) = self.provider.reserve_adapter(&id) else {
                self.monitoring.entries.get_mut(&id)?.due = Some(now + Duration::from_secs(1));
                return None;
            };
            let request_id = provider::new_id().ok()?;
            let read = match self.prepare_adapter_read(&id, provider) {
                Ok(Some(read)) => read,
                Ok(None) => return None,
                Err(error) => {
                    self.monitoring.entries.get_mut(&id)?.due = Some(now + self.monitoring.cycle);
                    self.note_monitoring_error(&id, error);
                    return None;
                }
            };
            self.monitoring.admitted(&id, now, Some(request_id.clone()));
            return Some(ScheduledCollection {
                profile_id: id,
                revision: request_id.clone(),
                request_id,
                pending: PendingRead::Adapter(read, slot),
            });
        };
        if let Some(issue) = self.monitoring_binding_issue(&id, &binding) {
            self.revoke_monitoring_profile(&id, issue);
            return None;
        }
        let revision = provider::new_id().ok()?;
        let result = (|| {
            let (home, storage_revision, path) = self.selected_provider_home(&id)?;
            let expected_binding = self
                .storage
                .as_ref()
                .ok_or(CommandError::WorkspaceLocked)?
                .profile_binding(&id)
                .map_err(|_| CommandError::ProviderCollectionSaveFailed)?
                .map(|b| b.binding_id);
            self.provider.begin_scheduled_collection(
                &id,
                &binding.approval_id,
                &home,
                storage_revision,
                &path,
                provider::ReadAssociation {
                    expected_binding,
                    review: None,
                },
            )
        })();
        let receipt = match result {
            Ok(r) => r,
            Err(error) => {
                let wait = if error == CommandError::ProviderRefreshBackoff {
                    self.provider
                        .scheduled_retry_after_seconds(&id)
                        .unwrap_or(1)
                        .max(1)
                } else {
                    1
                };
                let entry = self.monitoring.entries.get_mut(&id)?;
                entry.due = Some(
                    (now + Duration::from_secs(u64::from(wait))).max(
                        entry
                            .previous_start
                            .map_or(now, |last| last + self.monitoring.cycle),
                    ),
                );
                if !matches!(
                    error,
                    CommandError::ProviderRefreshBackoff
                        | CommandError::ProviderCapacityReached
                        | CommandError::ProviderCheckInProgress
                        | CommandError::ProviderLoginInProgress
                        | CommandError::ProviderQuotaInProgress
                        | CommandError::ProviderActivityInProgress
                        | CommandError::ProviderCollectionInProgress
                ) {
                    self.note_monitoring_error(&id, error);
                }
                return None;
            }
        };
        self.monitoring.admitted(
            &id,
            now.max(Instant::now()),
            Some(receipt.request_id.clone()),
        );
        self.record_monitoring_read(&id, &receipt.request_id);
        self.quota_requests
            .insert(id.clone(), receipt.request_id.clone());
        self.activity_requests
            .insert(id.clone(), receipt.request_id.clone());
        match self.provider.complete_collection(&id, &receipt.request_id) {
            Ok(pending) => Some(ScheduledCollection {
                profile_id: id,
                request_id: receipt.request_id,
                pending: PendingRead::Cli(Box::new(pending)),
                revision,
            }),
            Err(error) => {
                self.monitoring.entries.get_mut(&id)?.request = None;
                self.note_monitoring_error(&id, error);
                None
            }
        }
    }
    pub(crate) fn finish_scheduled_collection(
        &mut self,
        id: &str,
        request: &str,
        revision: String,
        result: Result<provider::CompletedCollection, provider::JoinedReadError>,
    ) {
        let current = self.monitoring.entries.get(id).is_some_and(|e| {
            e.state == MonitoringState::Running
                && e.eligibility.is_some()
                && e.request.as_deref() == Some(request)
        });
        if !current {
            if let Ok(completed) = result {
                completed.abort();
            }
            self.cancelled_scheduled_read(id, request);
            return;
        }
        let result = match result {
            Ok(completed) => self.finish_profile_collection_read(completed),
            Err(joined) => {
                let recorded = joined
                    .failure
                    .map_or(Ok(()), |failure| self.record_profile_read_failure(failure));
                recorded.and(Err(joined.error))
            }
        };
        self.cancelled_scheduled_read(id, request);
        match result {
            Ok(value) => {
                if value.accepted {
                    self.monitoring.reading_revision = revision;
                }
                if let Some(entry) = self.monitoring.entries.get_mut(id) {
                    if value.accepted {
                        entry.issue = None;
                    } else {
                        entry.state = MonitoringState::Paused;
                        entry.due = None;
                        entry.issue = Some(MonitoringIssue::Unsupported);
                    }
                }
            }
            Err(error) => {
                if let Ok(seconds) = self.provider.scheduled_retry_after_seconds(id)
                    && seconds > 0
                    && let Some(entry) = self.monitoring.entries.get_mut(id)
                {
                    entry.retry = Some(Instant::now() + Duration::from_secs(seconds.into()));
                }
                self.note_collection_failure(id, request);
                self.note_monitoring_read_error(id, request, error);
            }
        }
    }
}

impl ScheduledCollection {
    pub(crate) fn run(self, workspace: &std::sync::Arc<std::sync::Mutex<Option<Workspace>>>) {
        if let PendingRead::Adapter(read, _slot) = self.pending {
            let outcome = (read.fetch)();
            if let Ok(mut state) = workspace.lock()
                && let Some(ws) = state.as_mut()
                && let Some(entry) = ws.monitoring.entries.get_mut(&self.profile_id)
                && entry.request.as_ref() == Some(&self.request_id)
            {
                entry.request = None;
                if entry.state == MonitoringState::Running
                    && ws.live_adapter_provider(&self.profile_id) == Some(read.provider)
                    && ws
                        .cli_profile_context(&self.profile_id)
                        .is_ok_and(|(_, _, _, home)| home == read.home_ref)
                    && let Err(error) = ws.apply_adapter_outcome(
                        &self.profile_id,
                        read.provider,
                        &read.home_ref,
                        &read.observed,
                        outcome,
                        false,
                    )
                {
                    ws.note_monitoring_error(&self.profile_id, error);
                }
            }
            return;
        }
        let result = self.pending.wait_with_failure();
        if let Ok(mut state) = workspace.lock()
            && let Some(workspace) = state.as_mut()
        {
            workspace.finish_scheduled_collection(
                &self.profile_id,
                &self.request_id,
                self.revision,
                result,
            );
        }
    }
}
