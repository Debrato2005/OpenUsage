//! Runtime monitoring permission comes only from a committed, validated login.
use super::*;
use crate::clock::Moment;
use serde::Deserialize;
use std::{
    collections::BTreeMap,
    sync::Weak,
    time::{Duration, Instant},
};

/// OU-MON-001 with SC-055: every provider has this one interval.
pub(super) const CYCLE: Duration = Duration::from_secs(300);
const COOLDOWN: Duration = Duration::from_secs(30);
mod virtual_time;

#[derive(Clone, Copy, Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum MonitoringState {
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
#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum MonitoringIssue {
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
pub struct MonitoringStatus {
    pub state: MonitoringState,
    pub reading_revision: String,
    pub profiles: Vec<MonitoringProfileStatus>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitoringProfileStatus {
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
    /// True only when a runtime auth failure or sign-out confirmed SignInRequired in this session
    /// (as opposed to `Entry::stopped()` defaults inserted for an unopened/unscheduled profile).
    pub(super) auth_required_confirmed: bool,
    pub(super) due: Option<Instant>,
    previous_start: Option<Instant>,
    /// Refresh Now or a provider update set `due`.
    pub(super) early: bool,
    /// A read of this profile that has not contacted its provider yet.
    dispatching: Option<Dispatching>,
    /// Transient failures in a row (OU-MON-008). Codex keeps its own count.
    pub(super) failures: u8,
    pub(super) group: String,
    pub(super) floor: Duration,
    pub(super) retry: Option<Instant>,
    request: Option<String>,
    /// The schedule of a Codex account from the last program of this process. It waits here until
    /// the account has its permission again.
    kept: Option<KeptSchedule>,
}
#[derive(Clone, Deserialize, Serialize)]
struct KeptSchedule {
    state: MonitoringState,
    issue: Option<MonitoringIssue>,
    due: Option<Moment>,
    early: bool,
}
#[derive(Deserialize, Serialize)]
struct KeptEntry {
    id: String,
    codex: bool,
    schedule: KeptSchedule,
    previous_start: Option<Moment>,
    failures: u8,
    group: String,
    floor_seconds: u64,
    retry: Option<Moment>,
}
/// What an open workspace knows only in memory, for the next program of this process. A change of
/// the program starts no read and keeps every reading as fresh as it was (SC-063).
#[derive(Deserialize, Serialize)]
pub struct Session {
    entries: Vec<KeptEntry>,
    manual_starts: Vec<(String, Moment)>,
    quotas: Vec<(String, String, Option<Moment>)>,
    activities: Vec<(String, String, Option<Moment>)>,
}
struct Dispatching {
    /// Refresh Now or a provider update asked for the read.
    requested: bool,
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

    /// An entry that shows the same status as no entry.
    fn stopped() -> Self {
        Self {
            issue: Some(MonitoringIssue::SignInRequired),
            ..Self::default()
        }
    }

    /// The earliest scheduled start after the previous one.
    pub(super) fn next_start(&self) -> Option<Instant> {
        self.previous_start.map(|at| at + self.interval())
    }

    pub(super) fn interval(&self) -> Duration {
        CYCLE.max(self.floor)
    }

    /// Starts the schedule: one read at once, or at the next routine start after a recent read.
    pub(super) fn run_from(&mut self, now: Instant) {
        self.state = MonitoringState::Running;
        self.issue = None;
        self.auth_required_confirmed = false;
        self.due = Some(self.next_start().map_or(now, |at| at.max(now)));
        self.early = false;
    }

    fn follow(&mut self, kept: &KeptSchedule, now: Instant) {
        self.state = kept.state;
        self.issue = kept.issue;
        self.due = kept.due.map(|at| at.restore(now));
        self.early = kept.early;
    }

    /// Codex reads only with a permission from a sign-in or from the launch.
    pub(super) fn has_grant(&self) -> bool {
        self.eligibility.is_some()
    }

    fn start_group(&self) -> &str {
        if self.group.is_empty() {
            provider::CODEX_GROUP
        } else {
            &self.group
        }
    }
}
pub(super) struct RuntimeMonitoring {
    pub(super) entries: BTreeMap<String, Entry>,
    pub(super) observations: BTreeMap<String, (String, MonitoringState)>,
    /// Refresh Now reads that run outside the workspace lock. Each read owns the strong count.
    pub(super) direct: BTreeMap<String, Weak<()>>,
    manual_starts: BTreeMap<String, Instant>,
    pub(super) gate: provider::StartGate,
    simulation: Option<virtual_time::Simulation>,
    reading_revision: String,
    weather_session: String,
    weather_dirty: bool,
}
impl RuntimeMonitoring {
    pub(super) fn new(gate: provider::StartGate) -> Result<Self, CommandError> {
        let simulation = if cfg!(feature = "native-test") {
            virtual_time::Simulation::from_environment()
        } else {
            None
        };
        if let Some(clock) = &simulation {
            gate.step(clock.now());
        }
        Ok(Self {
            entries: BTreeMap::new(),
            observations: BTreeMap::new(),
            direct: BTreeMap::new(),
            manual_starts: BTreeMap::new(),
            gate,
            simulation,
            reading_revision: provider::new_id()?,
            weather_session: provider::new_id()?,
            weather_dirty: false,
        })
    }
    pub(super) fn now(&self) -> Instant {
        if let Some(clock) = &self.simulation {
            return clock.now();
        }
        crate::clock::now()
    }

    fn ready_at(&self, id: &str, entry: &Entry) -> Option<Instant> {
        if entry.state != MonitoringState::Running
            || entry.request.is_some()
            || self.direct_active(id)
        {
            return None;
        }
        let due = entry.due?.max(entry.retry.unwrap_or(entry.due?));
        Some(
            self.gate
                .ready_at(entry.start_group())
                .map_or(due, |ready| due.max(ready)),
        )
    }

    fn has_slot(&self) -> bool {
        self.entries
            .values()
            .filter(|e| e.request.is_some())
            .take(2)
            .count()
            + self.direct_with_turn()
            < 2
    }

    /// A direct read takes its slot at its turn, so a slow provider keeps no slot for the reads
    /// that wait behind it (OU-SCALE-001).
    pub(super) fn direct_with_turn(&self) -> usize {
        self.direct
            .iter()
            .filter(|(id, read)| read.strong_count() > 0 && !self.gate.waiting(id))
            .count()
    }

    fn next(&self, now: Instant) -> Option<String> {
        if self.simulation.is_some() {
            self.gate.step(now);
        }
        if !self.has_slot() {
            return None;
        }
        self.entries
            .iter()
            .filter_map(|(id, entry)| {
                let ready = self.ready_at(id, entry)?;
                (ready <= now).then_some((entry.due?.max(entry.retry.unwrap_or(entry.due?)), id))
            })
            .min()
            .map(|(_, id)| id.clone())
    }

    fn admitted(&mut self, id: &str, now: Instant, request: Option<String>) {
        let entry = self.entries.entry(id.into()).or_default();
        self.gate.record(entry.start_group(), now);
        entry.request = request;
        let manual = entry.early;
        self.started(id, now, manual);
    }

    /// Reserves a scheduled read. Its start changes the limits later, if it happens. Until then
    /// the next attempt waits one interval, so a read that is cancelled does not return at once.
    fn admit_scheduled(&mut self, id: &str, now: Instant, request: String) {
        if let Some(entry) = self.entries.get_mut(id) {
            entry.request = Some(request);
            entry.dispatching = Some(Dispatching {
                requested: entry.early,
            });
            entry.early = false;
            entry.due = Some(now + entry.interval());
        }
    }

    /// Any start sets the next scheduled start. Only a requested start sets the manual cooldown.
    pub(super) fn started(&mut self, id: &str, at: Instant, manual: bool) {
        if manual {
            self.manual_starts.insert(id.into(), at);
        }
        if let Some(entry) = self.entries.get_mut(id) {
            entry.previous_start = Some(at);
            // The provider can have answered this read already with a new retry time.
            entry.retry = entry.retry.filter(|retry| *retry > at);
            entry.early = false;
            entry.dispatching = None;
            if entry.state == MonitoringState::Running {
                entry.due = Some(at + entry.interval());
            }
        }
    }

    /// Codex workers dispatch without the workspace lock, so their starts arrive here.
    pub(super) fn collect_starts(&mut self) {
        let mut started = Vec::new();
        for (id, entry) in &mut self.entries {
            let Some(read) = &entry.dispatching else {
                continue;
            };
            match self.gate.state(id) {
                provider::StartState::Pending => {}
                provider::StartState::Started(at) => {
                    started.push((id.clone(), at, read.requested));
                }
                provider::StartState::None => entry.dispatching = None,
            }
        }
        for (id, at, manual) in started {
            self.started(&id, at, manual);
        }
    }

    /// Refuses the scheduled read of a profile that lost its permission. Call it under the lock that
    /// takes the permission away, because the worker can contact the provider before its cancellation.
    fn withdraw_scheduled(&self, id: &str) {
        if self
            .entries
            .get(id)
            .is_some_and(|entry| entry.request.is_some())
        {
            self.gate.withdraw(id);
        }
    }

    pub(super) fn forget_manual_start(&mut self, id: &str) {
        self.manual_starts.remove(id);
    }

    pub(super) fn direct_active(&self, id: &str) -> bool {
        self.direct
            .get(id)
            .is_some_and(|read| read.strong_count() > 0)
    }

    /// The limits of OU-MON-002 and OU-MON-005 on every read that a person or a provider update
    /// asks for. `None` permits it at once. A floor counts only above the interval (SC-057), and a
    /// manual adapter has no schedule for it to apply to.
    fn early_from(&self, id: &str, scheduled: bool) -> Option<Instant> {
        let cooldown = self.manual_starts.get(id).map(|at| *at + COOLDOWN);
        let entry = self.entries.get(id);
        let floor = entry
            .filter(|entry| scheduled && entry.floor > CYCLE)
            .and_then(Entry::next_start);
        cooldown.max(entry.and_then(|entry| entry.retry)).max(floor)
    }

    /// Refresh Now without a Codex worker.
    pub(super) fn refresh_ready(&self, id: &str, scheduled: bool) -> bool {
        self.early_from(id, scheduled)
            .is_none_or(|at| at <= self.now())
    }

    fn request_early(&mut self, id: &str, now: Instant) -> bool {
        if self.direct_active(id) || self.early_from(id, true).is_some_and(|at| now < at) {
            return false;
        }
        let Some(entry) = self.entries.get_mut(id) else {
            return false;
        };
        if entry.state != MonitoringState::Running || entry.request.is_some() {
            return false;
        }
        match &mut entry.kept {
            Some(kept) => {
                kept.due = Some(Moment::save(now, now));
                kept.early = true;
            }
            None => {
                entry.due = Some(entry.due.map_or(now, |due| due.min(now)));
                entry.early = true;
            }
        }
        true
    }

    pub(super) fn readings_changed(&mut self) {
        if let Ok(id) = provider::new_id() {
            self.reading_revision = id;
        }
    }

    pub(super) fn note_accepted_quota(&mut self) {
        self.weather_dirty = true;
        if self.simulation.is_none() {
            crate::weather::notify();
        }
    }

    /// Creates the entry if the profile has none, so a read of a profile without a schedule still
    /// leaves its limits.
    pub(super) fn set_group(&mut self, id: &str, group: &str, floor: Duration) {
        let entry = self.entries.entry(id.into()).or_insert_with(Entry::stopped);
        entry.group = group.into();
        entry.floor = floor;
    }

    pub(super) fn reset_after_restore(&mut self) {
        if self.simulation.is_some() {
            self.entries.clear();
        }
        // A restore does not reset the limits of a provider that this app has just read.
        self.entries = std::mem::take(&mut self.entries)
            .into_iter()
            .filter(|(_, entry)| entry.previous_start.is_some() || entry.retry.is_some())
            .map(|(id, entry)| {
                let history = Entry {
                    previous_start: entry.previous_start,
                    retry: entry.retry,
                    failures: entry.failures,
                    group: entry.group,
                    floor: entry.floor,
                    ..Entry::stopped()
                };
                (id, history)
            })
            .collect();
        self.observations.clear();
        self.direct.clear();
        self.weather_dirty = false;
        if let Ok(id) = provider::new_id() {
            self.weather_session = id;
        }
        if self.simulation.is_some() {
            self.manual_starts.clear();
            self.gate.clear();
        }
    }
}
pub(super) enum PendingRead {
    Cli(Box<provider::CompletingCollection>),
    Adapter(
        connections::AdapterRead,
        provider::AdapterSlot,
        provider::Turn,
    ),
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
    pub(crate) fn driven_by_clock(&self) -> bool {
        self.monitoring.simulation.is_some()
    }

    pub(crate) fn wall_time(&self) -> std::time::SystemTime {
        if let Some(clock) = &self.monitoring.simulation {
            return clock.wall_time();
        }
        std::time::SystemTime::now()
    }

    /// The app clock in the stored form.
    pub(crate) fn now_utc(&self) -> String {
        jiff::Timestamp::try_from(self.wall_time())
            .unwrap_or_else(|_| jiff::Timestamp::now())
            .strftime("%Y-%m-%dT%H:%M:%S%.3fZ")
            .to_string()
    }

    pub(super) fn record_manual_read(&mut self, id: &str, request: &str) {
        self.monitoring
            .entries
            .entry(id.into())
            .or_default()
            .dispatching = Some(Dispatching { requested: true });
        self.monitoring.collect_starts();
        self.record_monitoring_read(id, request);
    }

    pub fn take_weather_dirty(&mut self) -> bool {
        std::mem::take(&mut self.monitoring.weather_dirty)
    }

    pub(crate) fn weather_session(&self) -> &str {
        &self.monitoring.weather_session
    }

    fn fresh_quota_session(&self, id: &str) -> bool {
        let Some(saved) = self
            .storage
            .as_ref()
            .and_then(|s| s.current_quota(id).ok())
            .flatten()
        else {
            return false;
        };
        let session = self
            .quota_sessions
            .get(id)
            .filter(|(run, _)| run == &saved.commit.collection_run_id);
        activity_storage::freshness_for(
            session,
            &saved.commit.observed_at_utc,
            self.wall_time(),
            Duration::from_secs(600),
        ) == activity_storage::ActivityFreshness::Fresh
    }

    pub(super) fn live_quota(&self, id: &str) -> bool {
        self.monitoring.entries.get(id).is_some_and(|entry| {
            entry.state == MonitoringState::Running
                && entry.issue.is_none()
                && (entry
                    .eligibility
                    .as_ref()
                    .is_some_and(|binding| self.provider.binding_is_current(binding))
                    || self.synthetic_account(id))
        }) && self.quota_sessions.get(id).is_some_and(|(_, instant)| {
            instant.is_some_and(|t| t.elapsed() < Duration::from_secs(600))
        })
    }

    /// Provider-appropriate liveness for insights, shares and Weather votes (SC-056, OU-INS-001/005/006).
    /// Preserves archive, disconnect, pause, issue, adapter-enabled and freshness checks.
    pub(super) fn live_quota_for_profile(
        &self,
        profile: &openusage_storage::ProfileSummary,
    ) -> bool {
        if profile.archived || profile.connection_state != ProfileConnectionState::Connected {
            return false;
        }
        let id = profile.id.as_str();
        if !self.fresh_quota_session(id) {
            return false;
        }
        let entry = self.monitoring.entries.get(id);
        if self.synthetic_account(id) {
            return entry.is_some_and(|e| e.state == MonitoringState::Running && e.issue.is_none());
        }
        // Claude and manual adapters can have no entry to pause, so their setting is read here.
        if !openusage_locallogs::capabilities::provider_adapter(profile.provider.as_str())
            .is_none_or(|manifest| self.adapter_enabled(&manifest.id))
        {
            return false;
        }
        match profile.provider {
            openusage_storage::ProfileProvider::Codex => entry.is_some_and(|e| {
                e.state == MonitoringState::Running
                    && e.issue.is_none()
                    && e.eligibility
                        .as_ref()
                        .is_some_and(|binding| self.provider.binding_is_current(binding))
            }),
            openusage_storage::ProfileProvider::Claude => {
                entry.is_none_or(|e| e.state == MonitoringState::Running && e.issue.is_none())
            }
            openusage_storage::ProfileProvider::GithubCopilot
            | openusage_storage::ProfileProvider::Kiro
            | openusage_storage::ProfileProvider::OpenRouter
            | openusage_storage::ProfileProvider::Glm
            | openusage_storage::ProfileProvider::DeepSeek
            | openusage_storage::ProfileProvider::Kimi
            | openusage_storage::ProfileProvider::MiniMax
            | openusage_storage::ProfileProvider::Cline => {
                entry.is_some_and(|e| e.state == MonitoringState::Running && e.issue.is_none())
            }
            // Manual-only adapters (SC-049) stay unscheduled (Paused, issue: None); an explicit pause sets an issue.
            openusage_storage::ProfileProvider::Antigravity
            | openusage_storage::ProfileProvider::FixtureApi
            | openusage_storage::ProfileProvider::FixtureDevice => {
                entry.is_none_or(|e| e.issue.is_none())
            }
            openusage_storage::ProfileProvider::Gemini => false,
        }
    }

    pub(super) fn live_quota_for_insights(&self, id: &str) -> bool {
        let Some(profile) = self
            .storage
            .as_ref()
            .and_then(|s| s.list_profiles().ok())
            .and_then(|list| list.into_iter().find(|p| p.id == id))
        else {
            return false;
        };
        self.live_quota_for_profile(&profile)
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
            entry.run_from(now);
        }
    }

    fn entry_running(&self, entry: &Entry) -> bool {
        entry.state == MonitoringState::Running
            && (self.driven_by_clock()
                || entry
                    .eligibility
                    .as_ref()
                    .is_none_or(|b| self.provider.binding_is_current(b)))
    }
    pub(crate) fn monitoring_state(&self) -> MonitoringState {
        let entries = &self.monitoring.entries;
        if entries.values().any(|e| self.entry_running(e)) {
            MonitoringState::Running
        } else if entries
            .values()
            .any(|e| e.state != MonitoringState::Stopped)
        {
            MonitoringState::Paused
        } else {
            MonitoringState::Stopped
        }
    }
    /// This account's own schedule, for its saved readings. Another account's pause never counts,
    /// and an adapter that reads only on request has no schedule to pause.
    pub(super) fn profile_monitoring_state(&self, id: &str) -> MonitoringState {
        let Some(entry) = self.monitoring.entries.get(id) else {
            return MonitoringState::Stopped;
        };
        if self.entry_running(entry) {
            return MonitoringState::Running;
        }
        let on_request = entry.issue.is_none()
            && openusage_locallogs::capabilities::provider_adapter(&entry.group)
                .is_some_and(|manifest| manifest.schedule == "manual");
        if entry.state == MonitoringState::Stopped || on_request {
            MonitoringState::Stopped
        } else {
            MonitoringState::Paused
        }
    }
    pub(super) fn set_profile_paused_persisted(
        &mut self,
        id: &str,
        paused: bool,
    ) -> Result<(), CommandError> {
        let now_utc =
            restore::timestamp(self.wall_time()).ok_or(CommandError::StorageUnavailable)?;
        self.storage
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .set_profile_paused(id, paused, &now_utc)
            .map_err(|_| CommandError::StorageUnavailable)
    }

    fn is_connected_scheduled_adapter(
        &self,
        provider: &str,
        connection_state: &str,
        archived: bool,
        require_enabled: bool,
    ) -> bool {
        if archived
            || !matches!(connection_state, "connected" | "offline")
            || provider == openusage_storage::ProfileProvider::Codex.as_str()
        {
            return false;
        }
        let Some(manifest) = openusage_locallogs::capabilities::provider_adapter(provider) else {
            return false;
        };
        manifest.schedule != "manual"
            && manifest.schedule != "passive"
            && manifest.schedule != "local_scan"
            && (!require_enabled || self.adapter_enabled(&manifest.id))
    }

    pub(super) fn monitoring_login_committed(
        &mut self,
        binding: provider::ProfileBinding,
        grant_id: String,
    ) {
        let _ = self.set_profile_paused_persisted(&binding.profile_id, false);
        let enabled = self.require_codex_enabled().is_ok();
        let now = self.monitoring.now();
        let entry = self
            .monitoring
            .entries
            .entry(binding.profile_id.clone())
            .or_default();
        entry.eligibility = Some(binding);
        entry.grant_id = Some(grant_id);
        entry.read_grant = None;
        entry.run_from(now);
        // Turning Codex on again starts this schedule.
        if !enabled {
            entry.state = MonitoringState::Paused;
            entry.due = None;
        }
    }

    /// A completed sign-in gets one automatic reading at once (SC-057). Provider backoff still
    /// applies. The manual cooldown is a limit on Refresh Now, so this read neither waits for it
    /// nor starts it (OU-MON-005).
    pub fn request_sign_in_reading(&mut self, id: &str) {
        self.monitoring.collect_starts();
        let now = self.monitoring.now();
        let backoff = self.provider.scheduled_retry_after_seconds(id).unwrap_or(0);
        if let Some(entry) = self.monitoring.entries.get_mut(id)
            && entry.state == MonitoringState::Running
        {
            entry.due = Some(now + Duration::from_secs(backoff.into()));
        }
    }

    /// Connected Codex accounts that have no permission to read in this session and lost none.
    fn codex_to_resume(&self) -> Vec<String> {
        // The virtual clock never starts a Codex process.
        if self.driven_by_clock() || self.require_codex_enabled().is_err() {
            return Vec::new();
        }
        let Some(Ok(profiles)) = self.storage.as_ref().map(Storage::list_profiles) else {
            return Vec::new();
        };
        profiles
            .into_iter()
            .filter(|profile| {
                profile.provider == openusage_storage::ProfileProvider::Codex
                    && !profile.archived
                    && profile.connection_state == ProfileConnectionState::Connected
                    && self
                        .monitoring
                        .entries
                        .get(&profile.id)
                        .is_none_or(|entry| {
                            entry.eligibility.is_none()
                                && (entry.issue.is_none() || entry.kept.is_some())
                        })
            })
            .map(|profile| profile.id)
            .collect()
    }

    pub(crate) fn has_codex_to_resume(&self) -> bool {
        !self.codex_to_resume().is_empty()
    }

    /// Gives these accounts one read and their schedule again (OU-MON-013, SC-057), while
    /// keeping accounts with a persisted Pause paused and eligible (OU-MON-015, SC-065).
    pub(crate) fn resume_codex(&mut self, approval_id: &str) {
        let Ok(paused) = self
            .storage
            .as_ref()
            .ok_or(())
            .and_then(|s| s.paused_profiles().map_err(|_| ()))
        else {
            return;
        };
        let now = self.monitoring.now();
        for id in self.codex_to_resume() {
            let Ok((home, revision, path)) = self.selected_provider_home(&id) else {
                continue;
            };
            let (Ok(binding), Ok(grant)) = (
                self.provider
                    .bind_profile(&id, approval_id, &home, revision, &path),
                provider::new_id(),
            ) else {
                continue;
            };
            let is_paused = paused.contains(&id);
            let entry = self.monitoring.entries.entry(id).or_default();
            entry.eligibility = Some(binding);
            entry.grant_id = Some(grant);
            if let Some(kept) = entry.kept.take() {
                entry.follow(&kept, now);
            } else if is_paused {
                entry.state = MonitoringState::Paused;
                entry.issue = None;
                entry.due = None;
                entry.early = false;
            } else {
                entry.run_from(now);
            }
        }
    }

    /// Nothing reads or signs in for this workspace.
    pub(crate) fn idle(&self) -> bool {
        self.connections.device_flows.is_empty()
            && self
                .monitoring
                .entries
                .values()
                .all(|e| e.request.is_none())
            && !self
                .monitoring
                .direct
                .keys()
                .any(|id| self.monitoring.direct_active(id))
    }

    /// None when a virtual clock drives the workspace, because its times end with this program.
    pub(crate) fn session(&mut self) -> Option<Session> {
        if self.driven_by_clock() || !self.is_open() {
            return None;
        }
        self.monitoring.collect_starts();
        let now = self.monitoring.now();
        let save = |at: Instant| Moment::save(at, now);
        let entries = self
            .monitoring
            .entries
            .iter()
            .map(|(id, entry)| {
                let codex = entry.eligibility.is_some() || entry.kept.is_some();
                // A read that does not finish in this program starts again in the next one.
                let stopped = entry.request.is_some() || self.monitoring.direct_active(id);
                let schedule = entry.kept.clone().unwrap_or(KeptSchedule {
                    state: entry.state,
                    issue: entry.issue,
                    due: entry.due.map(|due| save(if stopped { now } else { due })),
                    early: entry.early,
                });
                KeptEntry {
                    id: id.clone(),
                    codex,
                    schedule,
                    previous_start: entry.previous_start.map(save),
                    failures: entry.failures,
                    group: entry.group.clone(),
                    floor_seconds: entry.floor.as_secs(),
                    retry: entry.retry.map(save),
                }
            })
            .collect();
        let awake = Instant::now();
        let readings = |sessions: &BTreeMap<String, (String, Option<Instant>)>| {
            sessions
                .iter()
                .map(|(id, (run, at))| {
                    let at = at.map(|at| Moment::save(at, awake));
                    (id.clone(), run.clone(), at)
                })
                .collect()
        };
        Some(Session {
            entries,
            manual_starts: self
                .monitoring
                .manual_starts
                .iter()
                .map(|(id, at)| (id.clone(), save(*at)))
                .collect(),
            quotas: readings(&self.quota_sessions),
            activities: readings(&self.activity_sessions),
        })
    }

    pub(crate) fn keep_session(&mut self, session: Session) {
        let now = self.monitoring.now();
        for kept in session.entries {
            let mut entry = Entry {
                previous_start: kept.previous_start.map(|at| at.restore(now)),
                failures: kept.failures,
                group: kept.group,
                floor: Duration::from_secs(kept.floor_seconds),
                retry: kept.retry.map(|at| at.restore(now)),
                ..Entry::default()
            };
            entry.follow(&kept.schedule, now);
            if kept.codex {
                entry.due = None;
                entry.kept = Some(kept.schedule);
            }
            self.monitoring.entries.insert(kept.id, entry);
        }
        for (id, at) in session.manual_starts {
            self.monitoring.manual_starts.insert(id, at.restore(now));
        }
        let awake = Instant::now();
        for (sessions, kept) in [
            (&mut self.quota_sessions, session.quotas),
            (&mut self.activity_sessions, session.activities),
        ] {
            for (id, run, at) in kept {
                sessions.insert(id, (run, at.map(|at| at.restore(awake))));
            }
        }
    }
    pub fn revoke_monitoring_profile(&mut self, id: &str, issue: MonitoringIssue) {
        self.monitoring.direct.remove(id);
        self.monitoring.withdraw_scheduled(id);
        if let Some(entry) = self.monitoring.entries.get_mut(id) {
            entry.early = false;
            entry.eligibility = None;
            entry.kept = None;
            entry.grant_id = None;
            entry.read_grant = None;
            entry.state = MonitoringState::Paused;
            entry.issue = Some(issue);
            entry.auth_required_confirmed = issue == MonitoringIssue::SignInRequired;
            entry.due = None;
        }
    }
    pub fn revoke_all_monitoring(&mut self, issue: MonitoringIssue) {
        self.monitoring.direct.clear();
        for id in self.monitoring.entries.keys() {
            self.monitoring.withdraw_scheduled(id);
        }
        for entry in self.monitoring.entries.values_mut() {
            entry.early = false;
            entry.eligibility = None;
            entry.kept = None;
            entry.grant_id = None;
            entry.read_grant = None;
            entry.state = MonitoringState::Paused;
            entry.issue = Some(issue);
            entry.auth_required_confirmed = issue == MonitoringIssue::SignInRequired;
            entry.due = None;
        }
    }
    pub(super) fn record_monitoring_read(&mut self, id: &str, request: &str) {
        if let Some(entry) = self.monitoring.entries.get_mut(id) {
            entry.read_grant = entry.grant_id.clone().map(|grant| (request.into(), grant));
        }
    }
    pub fn note_monitoring_read_error(&mut self, id: &str, request: &str, error: CommandError) {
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
    pub fn load_monitoring(&mut self) -> Result<MonitoringStatus, CommandError> {
        self.monitoring.collect_starts();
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
            let interval = entry.map_or(CYCLE, Entry::interval);
            let due = entry.and_then(|e| self.monitoring.ready_at(&profile.id, e));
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
            let reading_active = entry.is_some_and(|e| e.request.is_some())
                || self.monitoring.direct_active(&profile.id);
            let state = entry.map_or(MonitoringState::Stopped, |e| e.state);
            let issue = entry.map_or(Some(MonitoringIssue::SignInRequired), |e| e.issue);
            let codex_eligible = entry.is_some_and(|e| e.eligibility.is_some());
            let no_issue = entry.is_none_or(|e| e.issue.is_none());
            let eligible = codex_eligible
                || (no_issue
                    && self.is_connected_scheduled_adapter(
                        profile.provider,
                        profile.connection_state,
                        profile.archived,
                        true,
                    ));
            statuses.push(MonitoringProfileStatus {
                profile_id: profile.id,
                state,
                eligible,
                issue,
                next_read_in_seconds: wait,
                queue,
                interval_seconds: interval.as_secs(),
                reading_active,
            });
        }
        Ok(MonitoringStatus {
            state: self.monitoring_state(),
            reading_revision: self.monitoring.reading_revision.clone(),
            profiles: statuses,
        })
    }
    /// The reviewed program of the permission that this profile already has. After a restart the
    /// dashboard has no approval of its own (SC-057).
    pub fn monitoring_approval(&self, id: &str) -> Result<String, CommandError> {
        self.monitoring
            .entries
            .get(id)
            .and_then(|entry| entry.eligibility.as_ref())
            .filter(|binding| self.provider.binding_is_current(binding))
            .map(|binding| binding.approval_id.clone())
            .ok_or(CommandError::MonitoringNotEligible)
    }
    pub fn start_profile_monitoring(
        &mut self,
        id: &str,
        approval: &str,
    ) -> Result<MonitoringStatus, CommandError> {
        validate_profile_id(id)?;
        restore::validate_preview_id(approval)?;
        self.require_codex_enabled()?;
        self.load_monitoring()?;
        if !self.monitoring.entries.get(id).is_some_and(|e| {
            e.eligibility
                .as_ref()
                .is_some_and(|b| b.approval_id == approval)
        }) {
            return Err(CommandError::MonitoringNotEligible);
        }
        self.set_profile_paused_persisted(id, false)?;
        let entry = self
            .monitoring
            .entries
            .get_mut(id)
            .ok_or(CommandError::MonitoringNotEligible)?;
        if entry.state != MonitoringState::Running {
            entry.run_from(self.monitoring.gate.now());
        }
        self.load_monitoring()
    }
    /// Starts or resumes monitoring without a fresh Codex approval: reuses an already-prepared
    /// Codex binding or resumes a connected, enabled non-Codex scheduled adapter (OU-MON-015, SC-065).
    pub fn resume_profile_monitoring(
        &mut self,
        id: &str,
    ) -> Result<MonitoringStatus, CommandError> {
        validate_profile_id(id)?;
        if let Ok(approval) = self.monitoring_approval(id) {
            return self.start_profile_monitoring(id, &approval);
        }
        let Some(profile) = self
            .list_profiles()?
            .profiles
            .into_iter()
            .find(|p| p.id == id && !p.archived)
        else {
            return Err(CommandError::MonitoringNotEligible);
        };
        if !self.is_connected_scheduled_adapter(
            profile.provider,
            profile.connection_state,
            profile.archived,
            true,
        ) {
            return Err(CommandError::MonitoringNotEligible);
        }
        self.load_monitoring()?;
        if !self
            .monitoring
            .entries
            .get(id)
            .is_none_or(|e| e.issue.is_none())
        {
            return Err(CommandError::MonitoringNotEligible);
        }
        let manifest = openusage_locallogs::capabilities::provider_adapter(profile.provider)
            .ok_or(CommandError::MonitoringNotEligible)?;
        let floor =
            Duration::from_secs(u64::from(manifest.interval_floor_minutes.unwrap_or(5)) * 60);
        self.set_profile_paused_persisted(id, false)?;
        let now = self.monitoring.now();
        let entry = self.monitoring.entries.entry(id.into()).or_default();
        entry.group = profile.provider.into();
        entry.floor = floor;
        if entry.state != MonitoringState::Running {
            entry.run_from(now);
        }
        self.load_monitoring()
    }
    /// Mark Pause before cancellation; the exact request remains active until its worker has joined.
    pub fn pause_profile_monitoring(&mut self, id: &str) -> Result<Option<String>, CommandError> {
        validate_profile_id(id)?;
        let Some(profile) = self
            .list_profiles()?
            .profiles
            .into_iter()
            .find(|p| p.id == id && !p.archived)
        else {
            return Err(CommandError::ProfileNotFound);
        };
        self.set_profile_paused_persisted(id, true)?;
        let scheduled_adapter = self.is_connected_scheduled_adapter(
            profile.provider,
            profile.connection_state,
            profile.archived,
            false,
        );
        let entry = self.monitoring.entries.entry(id.into()).or_default();
        entry.state = MonitoringState::Paused;
        entry.due = None;
        entry.early = false;
        if let Some(kept) = &mut entry.kept {
            kept.state = MonitoringState::Paused;
            kept.due = None;
        } else if entry.eligibility.is_none() && entry.issue.is_none() && !scheduled_adapter {
            entry.issue = Some(MonitoringIssue::SignInRequired);
        }
        let request = entry.request.clone();
        self.monitoring.withdraw_scheduled(id);
        Ok(request)
    }
    pub fn cancelled_scheduled_read(&mut self, id: &str, request: &str) {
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
    pub fn scheduled_cancellations(&self) -> Vec<(String, String)> {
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
    pub(crate) fn next_scheduled_collection(&mut self) -> Option<ScheduledCollection> {
        self.next_scheduled_collection_at(crate::clock::now())
    }
    /// How long the monitoring worker should sleep before the next eligible profile becomes due.
    pub(crate) fn next_scheduled_wait(&self, now: Instant) -> Option<Duration> {
        // A virtual clock must stop at each waiting start. In real time the reads wake themselves.
        let waiting = self
            .driven_by_clock()
            .then(|| self.monitoring.gate.next_waiting())
            .flatten();
        let scheduled = self.monitoring.has_slot().then(|| {
            self.monitoring
                .entries
                .iter()
                .filter_map(|(id, e)| self.monitoring.ready_at(id, e))
                .chain(
                    self.connections
                        .device_flows
                        .values()
                        .filter(|flow| !flow.in_flight)
                        .map(|flow| flow.next_poll),
                )
                .min()
        });
        waiting
            .into_iter()
            .chain(scheduled.flatten())
            .min()
            .map(|at| at.saturating_duration_since(now))
    }
    pub(super) fn next_scheduled_collection_at(
        &mut self,
        now: Instant,
    ) -> Option<ScheduledCollection> {
        self.monitoring.collect_starts();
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
                    let entry = self.monitoring.entries.get_mut(&id)?;
                    entry.due = Some(now + CYCLE);
                    entry.early = false;
                    self.note_monitoring_error(&id, error);
                    return None;
                }
            };
            if !self
                .monitoring
                .gate
                .grant(provider.as_str(), &id, Some(now))
            {
                self.monitoring.entries.get_mut(&id)?.due = Some(now + Duration::from_secs(1));
                return None;
            }
            self.monitoring
                .admit_scheduled(&id, now, request_id.clone());
            let turn = self.monitoring.gate.turn(&id);
            return Some(ScheduledCollection {
                profile_id: id,
                revision: request_id.clone(),
                request_id,
                pending: PendingRead::Adapter(read, slot, turn),
            });
        };
        if let Some(issue) = self.monitoring_binding_issue(&id, &binding) {
            self.revoke_monitoring_profile(&id, issue);
            return None;
        }
        let revision = provider::new_id().ok()?;
        let early = self.monitoring.entries[&id].early;
        let result = (|| {
            let (home, storage_revision, path) = self.selected_provider_home(&id)?;
            let expected_binding = self
                .storage
                .as_ref()
                .ok_or(CommandError::WorkspaceLocked)?
                .profile_binding(&id)
                .map_err(|_| CommandError::ProviderCollectionSaveFailed)?
                .map(|b| b.binding_id);
            let begin = if early {
                ProviderCoordinator::begin_collection
            } else {
                ProviderCoordinator::begin_scheduled_collection
            };
            begin(
                &self.provider,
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
                let busy = matches!(
                    error,
                    CommandError::ProviderCapacityReached
                        | CommandError::ProviderCheckInProgress
                        | CommandError::ProviderLoginInProgress
                        | CommandError::ProviderQuotaInProgress
                        | CommandError::ProviderActivityInProgress
                        | CommandError::ProviderCollectionInProgress
                );
                let entry = self.monitoring.entries.get_mut(&id)?;
                // An early or sign-in read keeps its place while another operation holds the slot.
                entry.early &= busy;
                let retry = now + Duration::from_secs(u64::from(wait));
                entry.due = Some(match entry.previous_start {
                    Some(last) if !busy => retry.max(last + CYCLE),
                    _ => retry,
                });
                if !busy
                    && !matches!(
                        error,
                        CommandError::ProviderRefreshBackoff
                            | CommandError::ProviderRefreshCooldown
                    )
                {
                    self.note_monitoring_error(&id, error);
                }
                return None;
            }
        };
        self.monitoring.gate.not_before(&id, now);
        self.monitoring
            .admit_scheduled(&id, now, receipt.request_id.clone());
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
        self.monitoring.collect_starts();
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
                    entry.retry =
                        Some(self.monitoring.gate.now() + Duration::from_secs(seconds.into()));
                }
                // A read that was withdrawn says nothing about the saved reading.
                if error != CommandError::ProviderCollectionCancelled {
                    self.note_collection_failure(id, request);
                }
                self.note_monitoring_read_error(id, request, error);
            }
        }
    }
}

impl Workspace {
    fn scheduled_adapter_current(
        &mut self,
        id: &str,
        provider: openusage_storage::ProfileProvider,
        home_ref: &str,
    ) -> bool {
        self.monitoring
            .entries
            .get(id)
            .is_some_and(|entry| entry.state == MonitoringState::Running)
            && self.live_adapter_provider(id) == Some(provider)
            && self
                .cli_profile_context(id)
                .is_ok_and(|(_, _, _, home)| home == home_ref)
    }

    /// Checks eligibility again, because the profile can change before its worker runs.
    fn dispatch_scheduled_adapter(
        &mut self,
        id: &str,
        request: &str,
        read: &connections::AdapterRead,
        turn: &provider::Turn,
    ) -> bool {
        let current = self.scheduled_adapter_current(id, read.provider, &read.home_ref);
        let Some(entry) = self
            .monitoring
            .entries
            .get_mut(id)
            .filter(|entry| entry.request.as_deref() == Some(request))
        else {
            return false;
        };
        let Some(at) = current.then(|| turn.dispatch()).flatten() else {
            entry.request = None;
            return false;
        };
        let manual = entry
            .dispatching
            .as_ref()
            .is_some_and(|read| read.requested);
        self.monitoring.started(id, at, manual);
        true
    }
}

impl ScheduledCollection {
    pub(crate) fn run(self, workspace: &std::sync::Arc<std::sync::Mutex<Option<Workspace>>>) {
        // Locals drop in reverse order, so the turn ends before the slot opens.
        if let PendingRead::Adapter(read, _slot, turn) = self.pending {
            let dispatched = workspace.lock().is_ok_and(|mut state| {
                state.as_mut().is_some_and(|ws| {
                    ws.dispatch_scheduled_adapter(&self.profile_id, &self.request_id, &read, &turn)
                })
            });
            if !dispatched {
                return;
            }
            let outcome = connections::run_fetch(read.fetch);
            if let Ok(mut state) = workspace.lock()
                && let Some(ws) = state.as_mut()
            {
                ws.record_limits(&self.profile_id, &outcome);
                let Some(entry) = ws
                    .monitoring
                    .entries
                    .get_mut(&self.profile_id)
                    .filter(|entry| entry.request.as_ref() == Some(&self.request_id))
                else {
                    return;
                };
                entry.request = None;
                if ws.scheduled_adapter_current(&self.profile_id, read.provider, &read.home_ref)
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
