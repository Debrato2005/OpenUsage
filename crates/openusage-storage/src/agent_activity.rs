//! Opt-in activity of a coding tool, read from its own hooks (OU-AGENT-001, SC-059).
//! It is temporary, so it lives in private files beside the database and never inside it. That keeps
//! it out of every backup, export and sync. The hook appends events to a journal and the app folds
//! them into sessions. `state.json` is also the consent: without it the hook writes nothing.
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fs::{self, File, OpenOptions};
use std::io::{ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

pub const ACTIVITY_DIRECTORY: &str = "activity";
const STATE: &str = "state.json";
const LOCK: &str = "lock";
const JOURNAL: &str = "events.jsonl";
const OLD_JOURNAL: &str = "events.old.jsonl";
const SETTINGS: &str = "settings.json";
/// The person's settings before OpenUsage added its hooks, for an exact Undo (OU-SRC-012).
const BACKUP: &str = ".openusage-activity.raw.backup";
const MAX_SETTINGS: u64 = 1024 * 1024;
const MAX_STATE: u64 = 64 * 1024 * 1024;
/// With the app closed the journal keeps at most two files of this size, the newest events.
const MAX_JOURNAL: u64 = 4 * 1024 * 1024;
const MAX_INPUT: u64 = 64 * 1024 * 1024;
const QUIET_MS: i64 = 15 * 60_000;
const KEEP_MS: i64 = 24 * 60 * 60_000;
/// A hook must never hold up the tool, so it gives up on a busy journal.
const HOOK_WAIT: Duration = Duration::from_millis(500);
const HOOK_SUFFIX: &str = " capture claude-activity >/dev/null 2>&1 || true";

/// The Claude Code events that the states need, with their matcher.
const CLAUDE_HOOKS: [(&str, Option<&str>); 12] = [
    ("UserPromptSubmit", None),
    ("PreToolUse", None),
    ("PostToolUse", None),
    ("PostToolUseFailure", None),
    ("PermissionRequest", None),
    ("Notification", Some("permission_prompt")),
    ("Stop", None),
    ("StopFailure", None),
    ("Interrupt", None),
    ("SubagentStart", None),
    ("SubagentStop", None),
    ("SessionEnd", None),
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ActivityError {
    /// The settings file is a link, too large, or not the JSON that OpenUsage can change safely.
    SettingsUnreadable,
    WriteFailed,
}
type Result<T> = std::result::Result<T, ActivityError>;

/// The exact change that Turn on makes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsChange {
    pub file: String,
    pub command: String,
    pub hooks: Vec<AddedHook>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AddedHook {
    pub event: &'static str,
    pub matcher: Option<&'static str>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AgentState {
    Working,
    AwaitingApproval,
    Idle,
    Finished,
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionActivity {
    pub id: String,
    pub state: AgentState,
    pub requests: u64,
    pub tool_calls: usize,
    pub failures: u64,
    pub agents: Vec<SubagentActivity>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SubagentActivity {
    pub id: String,
    pub state: AgentState,
    pub tool_calls: usize,
    pub failures: u64,
}

/// The only fields that are read. The parser drops every other field.
#[derive(Default, Deserialize)]
#[serde(default)]
struct HookInput {
    session_id: Option<String>,
    hook_event_name: Option<String>,
    agent_id: Option<String>,
    tool_use_id: Option<String>,
    notification_type: Option<String>,
}

#[derive(Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Kind {
    Prompt,
    Call,
    Result,
    CallFailed,
    Approval,
    ApprovalNotice,
    TurnEnded,
    TurnFailed,
    AgentStarted,
    AgentStopped,
    SessionEnded,
}

#[derive(Serialize, Deserialize)]
struct Event {
    at: i64,
    kind: Kind,
    session: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    agent: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    call: Option<String>,
}

#[derive(Serialize, Deserialize)]
struct Saved {
    settings: PathBuf,
    sessions: Vec<Session>,
}

#[derive(Serialize, Deserialize)]
struct Session {
    id: String,
    /// None until an event of the session itself, not of a subagent, gives its state.
    state: Option<AgentState>,
    last: i64,
    requests: u64,
    failed_turns: u64,
    calls: BTreeMap<String, Call>,
    agents: Vec<Agent>,
}

#[derive(Default, Serialize, Deserialize)]
struct Call {
    agent: Option<String>,
    failed: bool,
}

#[derive(Serialize, Deserialize)]
struct Agent {
    id: String,
    state: AgentState,
    last: i64,
}

impl HookInput {
    fn event(self, at: i64) -> Option<Event> {
        let kind = match self.hook_event_name?.as_str() {
            "UserPromptSubmit" => Kind::Prompt,
            "PreToolUse" => Kind::Call,
            "PostToolUse" => Kind::Result,
            "PostToolUseFailure" => Kind::CallFailed,
            "PermissionRequest" => Kind::Approval,
            "Notification" if self.notification_type.as_deref() == Some("permission_prompt") => {
                Kind::ApprovalNotice
            }
            "Stop" | "Interrupt" => Kind::TurnEnded,
            "StopFailure" => Kind::TurnFailed,
            "SubagentStart" => Kind::AgentStarted,
            "SubagentStop" => Kind::AgentStopped,
            "SessionEnd" => Kind::SessionEnded,
            _ => return None,
        };
        Some(Event {
            at,
            kind,
            session: opaque(&self.session_id.filter(|id| !id.is_empty())?),
            agent: self
                .agent_id
                .filter(|id| !id.is_empty())
                .as_deref()
                .map(opaque),
            call: self
                .tool_use_id
                .filter(|id| !id.is_empty())
                .as_deref()
                .map(opaque),
        })
    }
}

/// An ID stays as it is. Anything else could carry words of the person, so only its digest stays.
fn opaque(id: &str) -> String {
    let plain = |b: u8| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_');
    if id.len() <= 128 && id.bytes().all(plain) {
        return id.into();
    }
    format!("{:x}", Sha256::digest(id))
}

impl Session {
    fn apply(&mut self, event: Event, at: i64) {
        // Claude Code also reports the end of its own helpers, which never started as a subagent.
        if event.kind == Kind::AgentStopped
            && !self
                .agents
                .iter()
                .any(|a| Some(&a.id) == event.agent.as_ref())
        {
            return;
        }
        self.last = self.last.max(at);
        match event.kind {
            Kind::Prompt => self.requests += 1,
            Kind::TurnFailed => self.failed_turns += 1,
            _ => {}
        }
        if let (Kind::Call | Kind::Result | Kind::CallFailed, Some(id)) = (event.kind, event.call) {
            let call = self.calls.entry(id).or_default();
            call.agent = call.agent.take().or_else(|| event.agent.clone());
            call.failed |= event.kind == Kind::CallFailed;
        }
        let state = match event.kind {
            Kind::Prompt | Kind::Call | Kind::Result | Kind::CallFailed | Kind::AgentStarted => {
                AgentState::Working
            }
            Kind::Approval | Kind::ApprovalNotice => AgentState::AwaitingApproval,
            Kind::TurnEnded | Kind::TurnFailed => AgentState::Idle,
            Kind::AgentStopped | Kind::SessionEnded => AgentState::Finished,
        };
        match event.agent {
            Some(id) => match self.agents.iter_mut().find(|a| a.id == id) {
                Some(agent) => {
                    agent.state = state;
                    agent.last = agent.last.max(at);
                }
                None => self.agents.push(Agent {
                    id,
                    state,
                    last: at,
                }),
            },
            None if event.kind == Kind::AgentStarted => {}
            // The notice repeats a request that a subagent already reported.
            None if event.kind == Kind::ApprovalNotice
                && self
                    .agents
                    .iter()
                    .any(|a| a.state == AgentState::AwaitingApproval) => {}
            None => self.state = Some(state),
        }
    }

    fn view(&self, now: i64) -> SessionActivity {
        // Time alone never ends a session. It only makes its last state unknown.
        let shown = |state: AgentState, last: i64| {
            if state != AgentState::Finished && now - last >= QUIET_MS {
                AgentState::Unknown
            } else {
                state
            }
        };
        let failed = self.calls.values().filter(|c| c.failed).count() as u64;
        SessionActivity {
            id: self.id.clone(),
            state: self
                .state
                .map_or(AgentState::Unknown, |state| shown(state, self.last)),
            requests: self.requests,
            tool_calls: self.calls.len(),
            failures: failed + self.failed_turns,
            agents: self
                .agents
                .iter()
                .map(|agent| {
                    let own = || {
                        self.calls
                            .values()
                            .filter(|c| c.agent.as_ref() == Some(&agent.id))
                    };
                    SubagentActivity {
                        id: agent.id.clone(),
                        state: shown(agent.state, agent.last),
                        tool_calls: own().count(),
                        failures: own().filter(|c| c.failed).count() as u64,
                    }
                })
                .collect(),
        }
    }
}

/// The activity files of one OpenUsage workspace.
pub struct ActivityStore {
    directory: PathBuf,
}

impl ActivityStore {
    pub fn new(workspace: &Path) -> Self {
        Self {
            directory: workspace.join(ACTIVITY_DIRECTORY),
        }
    }

    /// Called by the hook. It reads all input and reports no problem, because any answer can block
    /// a tool call or enter the session.
    pub fn record(&self, input: &mut dyn Read, now_ms: i64) {
        let mut input = std::io::BufReader::new(input.take(MAX_INPUT));
        let parsed = serde_json::from_reader::<_, HookInput>(&mut input);
        let _ = std::io::copy(&mut input, &mut std::io::sink());
        let Some(event) = parsed.ok().and_then(|input| input.event(now_ms)) else {
            return;
        };
        let Ok(mut line) = serde_json::to_vec(&event) else {
            return;
        };
        line.push(b'\n');
        let Some(_lock) = self.lock(Some(HOOK_WAIT)) else {
            return;
        };
        if !self.directory.join(STATE).is_file() {
            return;
        }
        let journal = self.directory.join(JOURNAL);
        if fs::metadata(&journal).is_ok_and(|m| m.len() > MAX_JOURNAL) {
            let _ = fs::rename(&journal, self.directory.join(OLD_JOURNAL));
        }
        if let Ok(mut file) = private_file().append(true).create(true).open(&journal) {
            let _ = file.write_all(&line);
        }
    }

    /// Folds waiting journal events into saved state without building session views or reading
    /// state when no journal file is waiting.
    pub fn ingest_pending(&self, now_ms: i64) {
        let journals = [OLD_JOURNAL, JOURNAL].map(|name| self.directory.join(name));
        if !journals
            .iter()
            .any(|path| fs::symlink_metadata(path).is_ok())
        {
            return;
        }
        let _ = self.ingest_locked(now_ms);
    }

    /// Takes in the waiting events and returns the sessions, newest first. None while activity is
    /// off, also when the person removed the hooks from the settings file.
    pub fn sessions(&self, now_ms: i64) -> Option<Vec<SessionActivity>> {
        let saved = self.ingest_locked(now_ms)?;
        Some(
            saved
                .sessions
                .iter()
                .rev()
                .map(|s| s.view(now_ms))
                .collect(),
        )
    }

    fn ingest_locked(&self, now_ms: i64) -> Option<Saved> {
        let lock = self.lock(None)?;
        let mut saved = self.saved()?;
        if hook_free(&saved.settings) {
            drop(lock);
            let _ = self.turn_off();
            return None;
        }
        let mut changed = false;
        let journals = [OLD_JOURNAL, JOURNAL].map(|name| self.directory.join(name));
        for journal in &journals {
            let Ok(lines) = read_limited(journal, 2 * MAX_JOURNAL) else {
                continue;
            };
            changed = true;
            for line in lines.split(|b| *b == b'\n') {
                if let Ok(event) = serde_json::from_slice::<Event>(line) {
                    saved.take(event, now_ms);
                }
            }
        }
        let before = saved.sessions.len();
        saved.sessions.retain(|s| now_ms - s.last < KEEP_MS);
        if (changed || saved.sessions.len() != before) && self.save(&saved).is_ok() {
            for journal in &journals {
                let _ = fs::remove_file(journal);
            }
        }
        Some(saved)
    }

    /// Adds the hooks to `settings.json` in the tool's folder. Only the person's consent calls this.
    pub fn turn_on(&self, tool_folder: &Path, cli: &Path) -> Result<()> {
        let (change, root, original) = plan(tool_folder, cli)?;
        let settings = tool_folder.join(SETTINGS);
        self.prepare()?;
        let lock = self.lock(None).ok_or(ActivityError::WriteFailed)?;
        self.clear();
        self.save(&Saved {
            settings: settings.clone(),
            sessions: Vec::new(),
        })?;
        drop(lock);
        let backup = tool_folder.join(BACKUP);
        let added = (|| {
            match &original {
                Some(bytes) => write_atomic(&backup, bytes)?,
                None => remove(&backup)?,
            }
            write_atomic(&settings, &pretty(&with_hooks(root, &change))?)
        })();
        if added.is_err()
            && let Some(_lock) = self.lock(None)
        {
            self.clear();
        }
        added
    }

    /// Restores the settings and deletes every event at once. A failure changes nothing.
    pub fn turn_off(&self) -> Result<()> {
        let settings = self
            .lock(None)
            .and_then(|_lock| self.saved())
            .map(|saved| saved.settings);
        if let Some(folder) = settings.as_deref().and_then(Path::parent) {
            restore_settings(folder)?;
        }
        self.forget();
        Ok(())
    }

    /// Deletes every event and the consent. The hook then writes nothing.
    pub fn forget(&self) {
        if let Some(_lock) = self.lock(None) {
            self.clear();
        }
    }

    /// The tool folder that holds the added hooks.
    pub fn tool_folder(&self) -> Option<PathBuf> {
        let _lock = self.lock(None)?;
        self.saved()?.settings.parent().map(Path::to_owned)
    }

    fn clear(&self) {
        // The consent goes first, so a crash cannot leave a hook that still writes.
        for name in [STATE, JOURNAL, OLD_JOURNAL] {
            let _ = fs::remove_file(self.directory.join(name));
        }
    }

    fn saved(&self) -> Option<Saved> {
        serde_json::from_slice(&read_limited(&self.directory.join(STATE), MAX_STATE).ok()?).ok()
    }

    fn save(&self, saved: &Saved) -> Result<()> {
        let bytes = serde_json::to_vec(saved).map_err(|_| ActivityError::WriteFailed)?;
        write_atomic(&self.directory.join(STATE), &bytes)
    }

    fn prepare(&self) -> Result<()> {
        let mut builder = fs::DirBuilder::new();
        builder.recursive(true);
        #[cfg(unix)]
        std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
        builder
            .create(&self.directory)
            .and_then(|()| {
                private_file()
                    .write(true)
                    .create(true)
                    .truncate(false)
                    .open(self.directory.join(LOCK))
            })
            .map(drop)
            .map_err(|_| ActivityError::WriteFailed)
    }

    /// The lock file stays for the life of the folder, so every process holds the same lock.
    fn lock(&self, wait: Option<Duration>) -> Option<File> {
        let file = OpenOptions::new()
            .write(true)
            .open(self.directory.join(LOCK))
            .ok()?;
        let Some(wait) = wait else {
            return file.lock().is_ok().then_some(file);
        };
        let start = std::time::Instant::now();
        while file.try_lock().is_err() {
            if start.elapsed() >= wait {
                return None;
            }
            std::thread::sleep(Duration::from_millis(5));
        }
        Some(file)
    }
}

impl Saved {
    fn take(&mut self, event: Event, now: i64) {
        // The hook uses the clock of the device. The app clock can be behind it.
        let at = event.at.min(now);
        match self.sessions.iter_mut().find(|s| s.id == event.session) {
            Some(session) => session.apply(event, at),
            None if event.kind == Kind::AgentStopped => {}
            None => {
                let mut session = Session {
                    id: event.session.clone(),
                    state: None,
                    last: at,
                    requests: 0,
                    failed_turns: 0,
                    calls: BTreeMap::new(),
                    agents: Vec::new(),
                };
                session.apply(event, at);
                self.sessions.push(session);
            }
        }
    }
}

/// What Turn on would change. It writes nothing.
pub fn preview(tool_folder: &Path, cli: &Path) -> Result<SettingsChange> {
    plan(tool_folder, cli).map(|(change, _, _)| change)
}

type Plan = (SettingsChange, Map<String, Value>, Option<Vec<u8>>);

/// The change, the settings to add it to, and the bytes that Undo must bring back.
fn plan(tool_folder: &Path, cli: &Path) -> Result<Plan> {
    let settings = tool_folder.join(SETTINGS);
    let mut original = read_settings(&settings)?;
    if let Some(current) = &original
        && has_hooks(&parse(current)?)
    {
        // Hooks from an earlier OpenUsage are not part of the person's settings.
        original = undone(
            current,
            read_settings(&tool_folder.join(BACKUP))?.as_deref(),
        )?;
    }
    let root = original.as_deref().map_or(Ok(Map::new()), parse)?;
    let fits = match root.get("hooks") {
        None => true,
        Some(Value::Object(hooks)) => CLAUDE_HOOKS
            .iter()
            .all(|(event, _)| hooks.get(*event).is_none_or(Value::is_array)),
        Some(_) => false,
    };
    let (Some(file), Some(cli), true) = (settings.to_str(), cli.to_str(), fits) else {
        return Err(ActivityError::SettingsUnreadable);
    };
    let change = SettingsChange {
        file: file.into(),
        command: format!("'{}'{HOOK_SUFFIX}", cli.replace('\'', "'\\''")),
        hooks: CLAUDE_HOOKS
            .iter()
            .map(|&(event, matcher)| AddedHook { event, matcher })
            .collect(),
    };
    Ok((change, root, original))
}

fn with_hooks(mut root: Map<String, Value>, change: &SettingsChange) -> Map<String, Value> {
    let hooks = root
        .entry("hooks")
        .or_insert_with(|| Value::Object(Map::new()));
    for added in &change.hooks {
        let mut group = Map::new();
        if let Some(matcher) = added.matcher {
            group.insert("matcher".into(), matcher.into());
        }
        group.insert(
            "hooks".into(),
            serde_json::json!([{ "type": "command", "command": change.command }]),
        );
        if let Some(groups) = hooks
            .as_object_mut()
            .map(|hooks| {
                hooks
                    .entry(added.event)
                    .or_insert_with(|| Value::Array(Vec::new()))
            })
            .and_then(Value::as_array_mut)
        {
            groups.push(Value::Object(group));
        }
    }
    root
}

fn is_own(handler: &Value) -> bool {
    handler
        .get("command")
        .and_then(Value::as_str)
        .is_some_and(|command| command.ends_with(HOOK_SUFFIX))
}

fn has_hooks(root: &Map<String, Value>) -> bool {
    let groups = root.get("hooks").and_then(Value::as_object);
    groups.is_some_and(|events| {
        events
            .values()
            .filter_map(Value::as_array)
            .flatten()
            .filter_map(|group| group.get("hooks")?.as_array())
            .flatten()
            .any(is_own)
    })
}

/// The settings without the OpenUsage hooks. None means that there was no file before.
fn undone(current: &[u8], backup: Option<&[u8]>) -> Result<Option<Vec<u8>>> {
    let mut root = parse(current)?;
    let original = backup.map(parse).transpose()?;
    let events_before = original
        .as_ref()
        .and_then(|o| o.get("hooks"))
        .and_then(Value::as_object);
    if let Some(events) = root.get_mut("hooks").and_then(Value::as_object_mut) {
        events.retain(|event, groups| {
            let Some(groups) = groups.as_array_mut() else {
                return true;
            };
            let mut touched = false;
            groups.retain_mut(|group| {
                let Some(handlers) = group.get_mut("hooks").and_then(Value::as_array_mut) else {
                    return true;
                };
                let before = handlers.len();
                handlers.retain(|handler| !is_own(handler));
                touched |= handlers.len() != before;
                handlers.len() == before || !handlers.is_empty()
            });
            // An empty list that OpenUsage made goes with the hook. One of the person stays.
            !(touched && groups.is_empty())
                || events_before.is_some_and(|before| before.contains_key(event))
        });
        if events.is_empty() && events_before.is_none() {
            root.remove("hooks");
        }
    }
    match (backup, original) {
        (Some(bytes), Some(original)) if original == root => Ok(Some(bytes.to_vec())),
        (None, _) if root.is_empty() => Ok(None),
        _ => pretty(&root).map(Some),
    }
}

/// Removes the OpenUsage hooks from `settings.json` in this folder and keeps every other edit.
/// True when there were hooks to remove.
pub fn restore_settings(tool_folder: &Path) -> Result<bool> {
    let settings = tool_folder.join(SETTINGS);
    let backup = tool_folder.join(BACKUP);
    let Some(current) = read_settings(&settings)? else {
        remove(&backup)?;
        return Ok(false);
    };
    let found = has_hooks(&parse(&current)?);
    if found {
        match undone(&current, read_settings(&backup)?.as_deref())? {
            Some(bytes) => write_atomic(&settings, &bytes)?,
            None => remove(&settings)?,
        }
    }
    remove(&backup)?;
    Ok(found)
}

/// True when this folder has a trace of the hooks, also when its settings cannot be read now.
pub fn needs_restore(tool_folder: &Path) -> bool {
    let settings = read_settings(&tool_folder.join(SETTINGS)).ok().flatten();
    settings.is_some_and(|bytes| parse(&bytes).is_ok_and(|root| has_hooks(&root)))
        || fs::symlink_metadata(tool_folder.join(BACKUP)).is_ok()
}

/// Only a file that can be read proves that the hooks are gone.
fn hook_free(settings: &Path) -> bool {
    match read_settings(settings) {
        Ok(Some(bytes)) => parse(&bytes).is_ok_and(|root| !has_hooks(&root)),
        Ok(None) => true,
        Err(_) => false,
    }
}

fn parse(bytes: &[u8]) -> Result<Map<String, Value>> {
    serde_json::from_slice(bytes).map_err(|_| ActivityError::SettingsUnreadable)
}

fn pretty(root: &Map<String, Value>) -> Result<Vec<u8>> {
    let mut bytes = serde_json::to_vec_pretty(root).map_err(|_| ActivityError::WriteFailed)?;
    bytes.push(b'\n');
    Ok(bytes)
}

fn read_settings(path: &Path) -> Result<Option<Vec<u8>>> {
    match read_limited(path, MAX_SETTINGS) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(_) => Err(ActivityError::SettingsUnreadable),
    }
}

/// Reads a regular file and refuses a link, so a change never lands in another file.
fn read_limited(path: &Path, limit: u64) -> std::io::Result<Vec<u8>> {
    if !fs::symlink_metadata(path)?.is_file() {
        return Err(ErrorKind::InvalidInput.into());
    }
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::custom_flags(
        &mut options,
        libc::O_NOFOLLOW | libc::O_NONBLOCK,
    );
    let mut bytes = Vec::new();
    options
        .open(path)?
        .take(limit + 1)
        .read_to_end(&mut bytes)?;
    if bytes.len() as u64 > limit {
        return Err(ErrorKind::InvalidData.into());
    }
    Ok(bytes)
}

fn private_file() -> OpenOptions {
    let mut options = OpenOptions::new();
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    options
}

/// Replaces a file in one step and keeps its permissions. A new file is private.
fn write_atomic(path: &Path, bytes: &[u8]) -> Result<()> {
    let failed = |_: std::io::Error| ActivityError::WriteFailed;
    let folder = path.parent().ok_or(ActivityError::WriteFailed)?;
    let id = crate::activity::new_uuid().map_err(|_| ActivityError::WriteFailed)?;
    let temp = folder.join(format!(".openusage-{id}.tmp"));
    let written = (|| {
        let mut file = private_file().write(true).create_new(true).open(&temp)?;
        if let Ok(current) = fs::metadata(path) {
            file.set_permissions(current.permissions())?;
        }
        file.write_all(bytes)?;
        file.sync_all()?;
        fs::rename(&temp, path)
    })();
    if written.is_err() {
        let _ = fs::remove_file(&temp);
    }
    written.map_err(failed)
}

fn remove(path: &Path) -> Result<()> {
    match fs::remove_file(path) {
        Err(error) if error.kind() != ErrorKind::NotFound => Err(ActivityError::WriteFailed),
        _ => Ok(()),
    }
}
