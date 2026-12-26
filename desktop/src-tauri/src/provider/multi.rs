//! Multi-provider CLI runners for Claude Code, Antigravity, and Gemini CLI (SC-042).
//!
//! Credentials stay strictly inside each tool's isolated profile home (and OS keyring where the
//! vendor tool uses one). OpenUsage never reads tokens, never stores emails as verified identity,
//! never overrides `HOME` for Claude Code or Gemini CLI, and never polls Antigravity in the
//! background or calls private Google endpoints.

use super::{ProviderCoordinator, ProviderState, new_id, require_open, require_profile_available};
use crate::workspace::CommandError;
use openusage_storage::{ProfileProvider, QuotaLimit, QuotaWindow, sign_in::SignInMark};
use serde::Serialize;
use serde_json::{Map, Value};
use std::{
    fs::{self, OpenOptions},
    io::{Read, Write},
    path::{Path, PathBuf},
    process::{Child, ChildStdin, ChildStdout, Command, Stdio},
    sync::{
        Arc, Condvar, Mutex, Weak,
        atomic::{AtomicBool, Ordering},
        mpsc,
    },
    thread,
    time::{Duration, Instant},
};

const MAX_JSON_BYTES: usize = 1024 * 1024;
const MAX_CAPTURE_BYTES: usize = 64 * 1024;
const MAX_AUTH_URL_BYTES: usize = 4096;
const MAX_AUTH_URL_SCAN_BYTES: usize = 64 * 1024;
const HOOK_BACKUP_FILE: &str = ".openusage-claude-hook-backup.json";
const HOOK_RAW_BACKUP_FILE: &str = ".openusage-settings.raw.backup";
const CLI_TIMEOUT: Duration = Duration::from_secs(30);
const STATUS_TIMEOUT: Duration = Duration::from_secs(15);
const CLI_LOGIN_WAIT_LIMIT: Duration = Duration::from_secs(900);
const CLI_LOGIN_POLL_INTERVAL: Duration = Duration::from_millis(100);
const AUTH_URL_TIMEOUT: Duration = Duration::from_secs(15);
const AUTH_URL_IDLE_WAIT: Duration = Duration::from_millis(250);
const EOF_GRACE: Duration = Duration::from_millis(250);
const TERM_GRACE: Duration = Duration::from_millis(500);
const FORCED_REAP_TIMEOUT: Duration = Duration::from_millis(1500);
const REAP_POLL_INTERVAL: Duration = Duration::from_millis(25);
const WAIT_FOR_REAP_TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderCliStatus {
    pub profile_id: String,
    pub provider: &'static str,
    pub installed: bool,
    pub executable_path: Option<String>,
    pub cli_version: Option<String>,
    pub hook_installed: bool,
    pub hook_chained: bool,
    pub hook_blocked_reason: Option<String>,
    pub quota_supported: bool,
    pub sign_in_mode: &'static str,
    pub sign_in_command: String,
    pub last_capture_at_utc: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderCliLoginResult {
    pub profile_id: String,
    pub provider: &'static str,
    pub started: bool,
    pub launched_in_terminal: bool,
    pub auth_url: Option<String>,
    pub message: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderCliCodeResult {
    pub profile_id: String,
    pub accepted: bool,
    pub message: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeHookResult {
    pub profile_id: String,
    pub hook_installed: bool,
    pub hook_chained: bool,
    pub hook_blocked_reason: Option<String>,
}

#[derive(Clone, Debug)]
pub struct ParsedQuota {
    pub limits: Vec<QuotaLimit>,
    pub provider_version: String,
    pub observed_at_utc: String,
    pub redacted_payload: Vec<u8>,
    pub format_tag: &'static str,
}

struct ReapState {
    reaped: bool,
    result: Result<(), CommandError>,
}

pub(super) struct CliLoginControl {
    stop: AtomicBool,
    reap: Mutex<ReapState>,
    changed: Condvar,
}

impl CliLoginControl {
    fn new() -> Arc<Self> {
        Arc::new(Self {
            stop: AtomicBool::new(false),
            reap: Mutex::new(ReapState {
                reaped: false,
                result: Ok(()),
            }),
            changed: Condvar::new(),
        })
    }

    fn request_stop(&self) {
        self.stop.store(true, Ordering::Release);
        // Notify under lock so wait_for_stop cannot miss the wakeup.
        let _guard = self.reap.lock().unwrap_or_else(|p| p.into_inner());
        self.changed.notify_all();
    }

    fn stop_requested(&self) -> bool {
        self.stop.load(Ordering::Acquire)
    }

    fn wait_for_stop(&self, timeout: Duration) -> bool {
        let guard = self.reap.lock().unwrap_or_else(|p| p.into_inner());
        if self.stop.load(Ordering::Acquire) {
            return true;
        }
        let _ = self.changed.wait_timeout_while(guard, timeout, |state| {
            !state.reaped && !self.stop.load(Ordering::Acquire)
        });
        self.stop.load(Ordering::Acquire)
    }

    fn mark_reaped(&self, result: Result<(), CommandError>) {
        let mut state = self.reap.lock().unwrap_or_else(|p| p.into_inner());
        if !state.reaped {
            state.reaped = true;
            state.result = result;
        }
        self.changed.notify_all();
    }

    fn wait_until_reaped(&self, timeout: Duration) -> Result<(), CommandError> {
        let deadline = Instant::now() + timeout;
        let mut guard = self.reap.lock().unwrap_or_else(|p| p.into_inner());
        while !guard.reaped {
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                return Err(CommandError::ProviderCleanupFailed);
            }
            let (next, timed_out) = self
                .changed
                .wait_timeout(guard, remaining)
                .unwrap_or_else(|p| p.into_inner());
            guard = next;
            if timed_out.timed_out() && !guard.reaped {
                return Err(CommandError::ProviderCleanupFailed);
            }
        }
        guard.result
    }
}

pub(super) enum CliLoginPhase {
    Starting,
    Running {
        child: Child,
        stdin: Option<ChildStdin>,
    },
    Stopping,
}

pub(super) struct CliLoginEntry {
    profile_id: String,
    attempt_id: String,
    control: Arc<CliLoginControl>,
    phase: CliLoginPhase,
    _mark: Option<SignInMark>,
}

impl CliLoginEntry {
    pub(super) fn profile_id(&self) -> &str {
        &self.profile_id
    }
}

enum CliLoginStopInner {
    Kill {
        coordinator: Weak<Mutex<ProviderState>>,
        attempt_id: String,
        control: Arc<CliLoginControl>,
        child: Child,
        stdin: Option<ChildStdin>,
        graceful: bool,
    },
    Wait {
        control: Arc<CliLoginControl>,
    },
}

pub(super) struct CliLoginStop(Option<CliLoginStopInner>);

impl CliLoginStop {
    pub(super) fn finish(mut self) -> Result<(), CommandError> {
        let Some(inner) = self.0.take() else {
            return Ok(());
        };
        finish_stop_inner(inner)
    }
}

impl Drop for CliLoginStop {
    fn drop(&mut self) {
        if let Some(inner) = self.0.take() {
            let _ = finish_stop_inner(inner);
        }
    }
}

pub struct CliLoginLease {
    coordinator: Weak<Mutex<ProviderState>>,
    attempt_id: String,
    control: Arc<CliLoginControl>,
    active: bool,
}

impl CliLoginLease {
    fn coordinator_weak(&self) -> Weak<Mutex<ProviderState>> {
        self.coordinator.clone()
    }

    fn stop_requested(&self) -> bool {
        self.control.stop_requested()
    }

    fn abort_with_child(
        mut self,
        child: Child,
        stdin: Option<ChildStdin>,
    ) -> Result<(), CommandError> {
        self.active = false;
        if let Some(state_arc) = self.coordinator.upgrade() {
            let mut state = state_arc.lock().unwrap_or_else(|p| p.into_inner());
            if let Some(entry) = state.cli_login.as_mut()
                && entry.attempt_id == self.attempt_id
            {
                entry.phase = CliLoginPhase::Stopping;
            }
        }
        finish_stop_inner(CliLoginStopInner::Kill {
            coordinator: self.coordinator.clone(),
            attempt_id: self.attempt_id.clone(),
            control: Arc::clone(&self.control),
            child,
            stdin,
            graceful: false,
        })
    }

    fn attach(
        mut self,
        child: Child,
        stdin: Option<ChildStdin>,
    ) -> Result<(String, Arc<CliLoginControl>), CommandError> {
        let Some(state_arc) = self.coordinator.upgrade() else {
            self.active = false;
            let _ = stop_and_reap(child, stdin, false);
            self.control
                .mark_reaped(Err(CommandError::ProviderShuttingDown));
            return Err(CommandError::ProviderShuttingDown);
        };
        let mut child = Some(child);
        let mut stdin = stdin;
        let early_error = {
            let mut state = state_arc.lock().unwrap_or_else(|p| p.into_inner());
            let still_valid = !state.closed
                && !self.control.stop_requested()
                && state.cli_login.as_ref().is_some_and(|entry| {
                    entry.attempt_id == self.attempt_id
                        && matches!(entry.phase, CliLoginPhase::Starting)
                });
            if still_valid {
                if let Some(entry) = state.cli_login.as_mut()
                    && let Some(spawned) = child.take()
                {
                    entry.phase = CliLoginPhase::Running {
                        child: spawned,
                        stdin: stdin.take(),
                    };
                }
                None
            } else {
                if let Some(entry) = state.cli_login.as_mut()
                    && entry.attempt_id == self.attempt_id
                {
                    entry.phase = CliLoginPhase::Stopping;
                }
                Some(if state.closed {
                    CommandError::ProviderShuttingDown
                } else {
                    CommandError::ProviderLoginCancelled
                })
            }
        };
        if let Some(error) = early_error {
            self.active = false;
            let stop = if let Some(spawned) = child.take() {
                finish_stop_inner(CliLoginStopInner::Kill {
                    coordinator: self.coordinator.clone(),
                    attempt_id: self.attempt_id.clone(),
                    control: Arc::clone(&self.control),
                    child: spawned,
                    stdin: stdin.take(),
                    graceful: false,
                })
            } else {
                Ok(())
            };
            return Err(match stop {
                Err(cleanup) => cleanup,
                Ok(()) => error,
            });
        }
        let watch_state = self.coordinator.clone();
        let watch_attempt = self.attempt_id.clone();
        let watch_control = Arc::clone(&self.control);
        let deadline = Instant::now() + CLI_LOGIN_WAIT_LIMIT;
        if thread::Builder::new()
            .name("openusage-cli-login-watch".into())
            .spawn(move || watch_cli_login(watch_state, watch_attempt, watch_control, deadline))
            .is_err()
        {
            self.active = false;
            let stop = {
                let mut state = state_arc.lock().unwrap_or_else(|p| p.into_inner());
                begin_cli_login_stop(&self.coordinator, &mut state, None, Some(&self.attempt_id))
            };
            if let Some(stop) = stop {
                stop.finish()?;
            }
            return Err(CommandError::ProviderLoginFailed);
        }
        self.active = false;
        Ok((self.attempt_id.clone(), Arc::clone(&self.control)))
    }
}

impl Drop for CliLoginLease {
    fn drop(&mut self) {
        if !self.active {
            return;
        }
        if let Some(state_arc) = self.coordinator.upgrade() {
            let mut state = state_arc.lock().unwrap_or_else(|p| p.into_inner());
            if state
                .cli_login
                .as_ref()
                .is_some_and(|entry| entry.attempt_id == self.attempt_id)
            {
                state.cli_login = None;
            }
        }
        self.control.mark_reaped(Ok(()));
    }
}

pub enum CliLoginPlan {
    Claude {
        executable: PathBuf,
    },
    Antigravity {
        executable: PathBuf,
        no_browser: bool,
    },
    Gemini {
        executable: PathBuf,
        terminal: PathBuf,
        prefix: &'static [&'static str],
    },
}

#[cfg(unix)]
fn child_exit_observed(child: &mut Child) -> Result<bool, CommandError> {
    let mut status: libc::siginfo_t = unsafe { std::mem::zeroed() };
    // WNOWAIT observes exit without releasing the PID, keeping process-group kills safe.
    let result = unsafe {
        libc::waitid(
            libc::P_PID,
            child.id() as libc::id_t,
            &mut status,
            libc::WEXITED | libc::WNOHANG | libc::WNOWAIT,
        )
    };
    if result == 0 {
        return Ok(unsafe { status.si_pid() } != 0);
    }
    if std::io::Error::last_os_error().kind() == std::io::ErrorKind::Interrupted {
        return Ok(false);
    }
    Err(CommandError::ProviderCleanupFailed)
}

#[cfg(not(unix))]
fn child_exit_observed(child: &mut Child) -> Result<bool, CommandError> {
    child
        .try_wait()
        .map(|status| status.is_some())
        .map_err(|_| CommandError::ProviderCleanupFailed)
}

#[cfg(unix)]
fn wait_for_exit(child: &mut Child, timeout: Duration) -> Result<bool, CommandError> {
    let deadline = Instant::now() + timeout;
    loop {
        if child_exit_observed(child)? {
            return Ok(true);
        }
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return Ok(false);
        }
        thread::sleep(remaining.min(REAP_POLL_INTERVAL));
    }
}

#[cfg(unix)]
pub(super) fn stop_and_reap(
    mut child: Child,
    stdin: Option<ChildStdin>,
    graceful: bool,
) -> Result<(), CommandError> {
    drop(stdin);
    let pgid = child.id() as libc::pid_t;
    if graceful && !wait_for_exit(&mut child, EOF_GRACE)? {
        if pgid > 1 {
            let _ = unsafe { libc::killpg(pgid, libc::SIGTERM) };
        }
        let _ = wait_for_exit(&mut child, TERM_GRACE)?;
    }
    // Kill the process group while the leader PID is still reserved so descendants cannot leak.
    let group_failed = if pgid > 1 {
        let group_killed = unsafe { libc::killpg(pgid, libc::SIGKILL) };
        group_killed != 0 && std::io::Error::last_os_error().raw_os_error() != Some(libc::ESRCH)
    } else {
        false
    };
    let _ = child.kill();
    let deadline = Instant::now() + FORCED_REAP_TIMEOUT;
    loop {
        if child_exit_observed(&mut child)? {
            break;
        }
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return Err(CommandError::ProviderCleanupFailed);
        }
        thread::sleep(remaining.min(REAP_POLL_INTERVAL));
    }
    loop {
        match child.wait() {
            Ok(_) => break,
            Err(err)
                if err.kind() == std::io::ErrorKind::Interrupted && Instant::now() < deadline =>
            {
                continue;
            }
            Err(_) => return Err(CommandError::ProviderCleanupFailed),
        }
    }
    if group_failed {
        Err(CommandError::ProviderCleanupFailed)
    } else {
        Ok(())
    }
}

#[cfg(not(unix))]
pub(super) fn stop_and_reap(
    mut child: Child,
    stdin: Option<ChildStdin>,
    graceful: bool,
) -> Result<(), CommandError> {
    drop(stdin);
    if graceful {
        let deadline = Instant::now() + EOF_GRACE;
        loop {
            match child.try_wait() {
                Ok(Some(_)) => return Ok(()),
                Ok(None) => {
                    let remaining = deadline.saturating_duration_since(Instant::now());
                    if remaining.is_zero() {
                        break;
                    }
                    thread::sleep(remaining.min(REAP_POLL_INTERVAL));
                }
                Err(_) => return Err(CommandError::ProviderCleanupFailed),
            }
        }
    }
    let _ = child.kill();
    let deadline = Instant::now() + FORCED_REAP_TIMEOUT;
    loop {
        match child.try_wait() {
            Ok(Some(_)) => return Ok(()),
            Ok(None) => {
                let remaining = deadline.saturating_duration_since(Instant::now());
                if remaining.is_zero() {
                    return Err(CommandError::ProviderCleanupFailed);
                }
                thread::sleep(remaining.min(REAP_POLL_INTERVAL));
            }
            Err(_) => return Err(CommandError::ProviderCleanupFailed),
        }
    }
}

fn finish_stop_inner(inner: CliLoginStopInner) -> Result<(), CommandError> {
    match inner {
        CliLoginStopInner::Kill {
            coordinator,
            attempt_id,
            control,
            child,
            stdin,
            graceful,
        } => {
            let result = stop_and_reap(child, stdin, graceful);
            if let Some(state_arc) = coordinator.upgrade() {
                let mut state = state_arc.lock().unwrap_or_else(|p| p.into_inner());
                if state
                    .cli_login
                    .as_ref()
                    .is_some_and(|entry| entry.attempt_id == attempt_id)
                {
                    state.cli_login = None;
                }
            }
            control.mark_reaped(result);
            result
        }
        CliLoginStopInner::Wait { control } => control.wait_until_reaped(WAIT_FOR_REAP_TIMEOUT),
    }
}

pub(super) fn begin_cli_login_stop(
    coordinator: &Weak<Mutex<ProviderState>>,
    state: &mut ProviderState,
    profile_id: Option<&str>,
    attempt_id: Option<&str>,
) -> Option<CliLoginStop> {
    let entry = state.cli_login.as_mut()?;
    if profile_id.is_some_and(|expected| entry.profile_id != expected)
        || attempt_id.is_some_and(|expected| entry.attempt_id != expected)
    {
        return None;
    }
    entry.control.request_stop();
    let inner = match std::mem::replace(&mut entry.phase, CliLoginPhase::Stopping) {
        CliLoginPhase::Running { child, stdin } => CliLoginStopInner::Kill {
            coordinator: coordinator.clone(),
            attempt_id: entry.attempt_id.clone(),
            control: Arc::clone(&entry.control),
            child,
            stdin,
            graceful: true,
        },
        CliLoginPhase::Starting => {
            entry.phase = CliLoginPhase::Starting;
            CliLoginStopInner::Wait {
                control: Arc::clone(&entry.control),
            }
        }
        CliLoginPhase::Stopping => CliLoginStopInner::Wait {
            control: Arc::clone(&entry.control),
        },
    };
    Some(CliLoginStop(Some(inner)))
}

pub(super) fn drop_cli_login_entry(entry: CliLoginEntry) {
    entry.control.request_stop();
    match entry.phase {
        CliLoginPhase::Running { child, stdin } => {
            let result = stop_and_reap(child, stdin, true);
            entry.control.mark_reaped(result);
        }
        CliLoginPhase::Starting | CliLoginPhase::Stopping => {
            let _ = entry.control.wait_until_reaped(WAIT_FOR_REAP_TIMEOUT);
        }
    }
}

fn watch_cli_login(
    coordinator: Weak<Mutex<ProviderState>>,
    attempt_id: String,
    control: Arc<CliLoginControl>,
    deadline: Instant,
) {
    loop {
        if control.stop_requested() {
            return;
        }
        let remaining = deadline.saturating_duration_since(Instant::now());
        if !remaining.is_zero() && control.wait_for_stop(remaining.min(CLI_LOGIN_POLL_INTERVAL)) {
            return;
        }
        let Some(state_arc) = coordinator.upgrade() else {
            return;
        };
        let stop = {
            let mut state = state_arc.lock().unwrap_or_else(|p| p.into_inner());
            let Some(entry) = state.cli_login.as_mut() else {
                return;
            };
            if entry.attempt_id != attempt_id {
                return;
            }
            let timed_out = Instant::now() >= deadline;
            let should_stop = match &mut entry.phase {
                CliLoginPhase::Running { child, .. } => {
                    if timed_out {
                        Some(true)
                    } else {
                        match child_exit_observed(child) {
                            Ok(true) => Some(false),
                            Ok(false) => None,
                            Err(_) => Some(true),
                        }
                    }
                }
                CliLoginPhase::Starting | CliLoginPhase::Stopping => return,
            };
            let Some(graceful) = should_stop else {
                continue;
            };
            entry.control.request_stop();
            match std::mem::replace(&mut entry.phase, CliLoginPhase::Stopping) {
                CliLoginPhase::Running { child, stdin } => CliLoginStopInner::Kill {
                    coordinator: coordinator.clone(),
                    attempt_id: attempt_id.clone(),
                    control: Arc::clone(&entry.control),
                    child,
                    stdin,
                    graceful,
                },
                CliLoginPhase::Starting | CliLoginPhase::Stopping => return,
            }
        };
        let _ = finish_stop_inner(stop);
        return;
    }
}

fn cancel_cli_login_attempt_weak(
    coordinator: &Weak<Mutex<ProviderState>>,
    profile_id: &str,
    attempt_id: &str,
) -> Result<bool, CommandError> {
    let Some(state_arc) = coordinator.upgrade() else {
        return Ok(false);
    };
    let stop = {
        let mut state = state_arc
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?;
        require_open(&state)?;
        begin_cli_login_stop(coordinator, &mut state, Some(profile_id), Some(attempt_id))
    };
    match stop {
        Some(stop) => stop.finish().map(|()| true),
        None => Ok(false),
    }
}

impl ProviderCoordinator {
    pub fn reserve_cli_login(&self, profile_id: &str) -> Result<CliLoginLease, CommandError> {
        crate::workspace::validate_profile_id(profile_id)?;
        let mut state = self
            .0
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?;
        require_open(&state)?;
        require_profile_available(&state, profile_id)?;
        if state.has_active_login() {
            return Err(CommandError::ProviderCapacityReached);
        }
        let attempt_id = new_id()?;
        let control = CliLoginControl::new();
        let mark = state.sign_in_mark()?;
        state.cli_login = Some(CliLoginEntry {
            profile_id: profile_id.into(),
            attempt_id: attempt_id.clone(),
            control: Arc::clone(&control),
            phase: CliLoginPhase::Starting,
            _mark: mark,
        });
        Ok(CliLoginLease {
            coordinator: Arc::downgrade(&self.0),
            attempt_id,
            control,
            active: true,
        })
    }

    pub fn cancel_cli_login(&self, profile_id: &str) -> Result<bool, CommandError> {
        crate::workspace::validate_profile_id(profile_id)?;
        let coordinator = Arc::downgrade(&self.0);
        let stop = {
            let mut state = self
                .0
                .lock()
                .map_err(|_| CommandError::ProviderUnavailable)?;
            require_open(&state)?;
            begin_cli_login_stop(&coordinator, &mut state, Some(profile_id), None)
        };
        match stop {
            Some(stop) => stop.finish().map(|()| true),
            None => Ok(false),
        }
    }

    pub fn submit_cli_code(&self, profile_id: &str, code: &str) -> Result<bool, CommandError> {
        crate::workspace::validate_profile_id(profile_id)?;
        let trimmed = code.trim();
        if trimmed.is_empty()
            || trimmed.len() > 2048
            || trimmed.bytes().any(|b| b < 0x20 || b == 0x7f)
        {
            return Err(CommandError::InvalidArguments);
        }
        let mut state = self
            .0
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?;
        require_open(&state)?;
        let Some(entry) = state.cli_login.as_mut() else {
            return Ok(false);
        };
        if entry.profile_id != profile_id || entry.control.stop_requested() {
            return Ok(false);
        }
        let CliLoginPhase::Running { child, stdin } = &mut entry.phase else {
            return Ok(false);
        };
        if matches!(child_exit_observed(child), Ok(true)) {
            return Ok(false);
        }
        let Some(stdin) = stdin.as_mut() else {
            return Ok(false);
        };
        writeln!(stdin, "{trimmed}")
            .and_then(|()| stdin.flush())
            .map_err(|_| CommandError::ProviderLoginFailed)?;
        Ok(true)
    }
}

pub(super) fn configure_process_group(cmd: &mut Command) {
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    #[cfg(not(unix))]
    {
        let _ = cmd;
    }
}

fn extract_https_url(text: &str) -> Option<(String, bool)> {
    for (start, _) in text.match_indices("https://") {
        let rest = &text[start..];
        let end_ws = rest.find(char::is_whitespace);
        let terminated = end_ws.is_some();
        let candidate = end_ws.map_or(rest, |i| &rest[..i]);
        let trimmed = candidate.trim_end_matches([',', '.', ')', ']', '>', '"', '\'']);
        if trimmed.len() <= "https://".len()
            || trimmed.len() > MAX_AUTH_URL_BYTES
            || trimmed.bytes().any(|b| b < 0x20 || b == 0x7f)
        {
            if !terminated {
                return None;
            }
            continue;
        }
        let host = trimmed["https://".len()..]
            .split(['/', '?', '#'])
            .next()
            .unwrap_or("");
        if !host.is_empty() {
            return Some((trimmed.to_owned(), terminated));
        }
    }
    None
}

#[cfg(unix)]
fn stdout_has_more_soon(stdout: &ChildStdout, wait: Duration) -> bool {
    use std::os::fd::AsRawFd;
    let fd = stdout.as_raw_fd();
    let deadline = Instant::now() + wait;
    loop {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return false;
        }
        let timeout_ms = remaining.as_millis().clamp(1, i32::MAX as u128) as i32;
        let mut pfd = libc::pollfd {
            fd,
            events: libc::POLLIN,
            revents: 0,
        };
        let ready = unsafe { libc::poll(&mut pfd, 1, timeout_ms) };
        if ready < 0 {
            if std::io::Error::last_os_error().kind() == std::io::ErrorKind::Interrupted {
                continue;
            }
            return false;
        }
        return ready > 0 && (pfd.revents & libc::POLLIN) != 0;
    }
}

#[cfg(not(unix))]
fn stdout_has_more_soon(_stdout: &ChildStdout, _wait: Duration) -> bool {
    true
}

fn spawn_auth_url_reader(
    mut stdout: ChildStdout,
) -> Result<mpsc::Receiver<Option<String>>, CommandError> {
    let (tx, rx) = mpsc::sync_channel::<Option<String>>(1);
    thread::Builder::new()
        .name("openusage-cli-login-stdout".into())
        .spawn(move || {
            let mut acc = Vec::with_capacity(1024);
            let mut buf = [0u8; 4096];
            let mut sent = false;
            loop {
                match stdout.read(&mut buf) {
                    Ok(0) => break,
                    Ok(n) => {
                        if !sent {
                            let remaining = MAX_AUTH_URL_SCAN_BYTES.saturating_sub(acc.len());
                            let take = n.min(remaining);
                            acc.extend_from_slice(&buf[..take]);
                            let text = String::from_utf8_lossy(&acc);
                            if let Some((url, terminated)) = extract_https_url(&text) {
                                if terminated || !stdout_has_more_soon(&stdout, AUTH_URL_IDLE_WAIT)
                                {
                                    let _ = tx.try_send(Some(url));
                                    sent = true;
                                    acc.clear();
                                }
                            } else if acc.len() >= MAX_AUTH_URL_SCAN_BYTES {
                                let _ = tx.try_send(None);
                                sent = true;
                                acc.clear();
                            }
                        }
                    }
                    Err(err) if err.kind() == std::io::ErrorKind::Interrupted => continue,
                    Err(_) => break,
                }
            }
            if !sent {
                let final_url = if acc.is_empty() {
                    None
                } else {
                    let text = String::from_utf8_lossy(&acc);
                    extract_https_url(&text).map(|(url, _)| url)
                };
                let _ = tx.try_send(final_url);
            }
        })
        .map_err(|_| CommandError::ProviderLoginFailed)?;
    Ok(rx)
}

pub(crate) fn shell_quote(value: &str) -> String {
    let mut out = String::with_capacity(value.len() + 2);
    out.push('\'');
    for ch in value.chars() {
        if ch == '\'' {
            out.push_str("'\\''");
        } else {
            out.push(ch);
        }
    }
    out.push('\'');
    out
}

pub(crate) fn sign_in_command(provider: ProfileProvider, home: &Path) -> String {
    let quoted = shell_quote(&home.to_string_lossy());
    match provider {
        ProfileProvider::Codex => format!("CODEX_HOME={quoted} codex"),
        ProfileProvider::Claude => format!("CLAUDE_CONFIG_DIR={quoted} claude auth login"),
        // agy 1.6.1 ignores ANTIGRAVITY_DATA_DIR for auth and isolates by HOME; pass both.
        ProfileProvider::Antigravity => {
            format!("HOME={quoted} ANTIGRAVITY_DATA_DIR={quoted} agy login")
        }
        ProfileProvider::FixtureApi
        | ProfileProvider::FixtureDevice
        | ProfileProvider::GithubCopilot
        | ProfileProvider::Kiro
        | ProfileProvider::OpenRouter
        | ProfileProvider::Glm
        | ProfileProvider::DeepSeek
        | ProfileProvider::Kimi
        | ProfileProvider::MiniMax
        | ProfileProvider::Cline => String::new(),
        ProfileProvider::Gemini => format!("GEMINI_CLI_HOME={quoted} gemini"),
    }
}

pub(super) fn is_executable_file(path: &Path) -> bool {
    let Ok(meta) = fs::metadata(path) else {
        return false;
    };
    if !meta.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        meta.permissions().mode() & 0o111 != 0
    }
    #[cfg(not(unix))]
    {
        true
    }
}

pub fn find_cli(name: &str) -> Option<PathBuf> {
    if !matches!(name, "claude" | "agy" | "gemini" | "kiro-cli" | "openusage") {
        return None;
    }
    if name == "openusage"
        && let Ok(current) = std::env::current_exe()
        && let Some(dir) = current.parent()
    {
        let sibling = dir.join("openusage");
        if is_executable_file(&sibling) {
            return Some(sibling);
        }
    }
    if let Some(path_env) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_env) {
            if !dir.is_absolute() {
                continue;
            }
            let candidate = dir.join(name);
            if is_executable_file(&candidate) {
                return Some(candidate);
            }
        }
    }
    if let Some(home) = std::env::var_os("HOME").map(PathBuf::from) {
        for rel in [".local/bin", ".opencode/bin", ".bun/bin"] {
            let candidate = home.join(rel).join(name);
            if is_executable_file(&candidate) {
                return Some(candidate);
            }
        }
        // Gemini CLI is often installed under an nvm Node version not on GUI PATH.
        let nvm_versions = home.join(".nvm/versions/node");
        if let Ok(entries) = fs::read_dir(&nvm_versions) {
            let mut candidates: Vec<PathBuf> = entries
                .flatten()
                .map(|e| e.path().join("bin").join(name))
                .filter(|p| is_executable_file(p))
                .collect();
            candidates.sort();
            if let Some(latest) = candidates.pop() {
                return Some(latest);
            }
        }
    }
    None
}

fn find_terminal() -> Option<(PathBuf, &'static [&'static str])> {
    let candidates: &[(&str, &[&str])] = &[
        ("kitty", &["--"]),
        ("alacritty", &["-e"]),
        ("foot", &[]),
        ("wezterm", &["start", "--"]),
        ("gnome-terminal", &["--"]),
        ("konsole", &["-e"]),
        ("xfce4-terminal", &["-x"]),
        ("xterm", &["-e"]),
    ];
    let path_env = std::env::var_os("PATH")?;
    for (bin, prefix) in candidates {
        for dir in std::env::split_paths(&path_env) {
            if !dir.is_absolute() {
                continue;
            }
            let candidate = dir.join(bin);
            if is_executable_file(&candidate) {
                return Some((candidate, prefix));
            }
        }
    }
    None
}

fn run_capped(
    mut cmd: Command,
    timeout: Duration,
    max_bytes: usize,
) -> Result<(bool, Vec<u8>), CommandError> {
    configure_process_group(&mut cmd);
    let mut child = cmd
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| CommandError::ProviderUnavailable)?;
    let stdout = child
        .stdout
        .take()
        .ok_or(CommandError::ProviderUnavailable)?;
    let deadline = Instant::now() + timeout;
    // Keep the leader unreaped until EOF so a pipe inherited by a descendant
    // cannot outlive the deadline or prevent safe process-group cleanup.
    let result = (|| {
        let (send, receive) = mpsc::sync_channel(1);
        thread::Builder::new()
            .spawn(move || {
                let mut bytes = Vec::new();
                let read = stdout.take(max_bytes as u64 + 1).read_to_end(&mut bytes);
                let _ = send.send(read.map(|_| bytes));
            })
            .map_err(|_| CommandError::ProviderUnavailable)?;
        let bytes = receive
            .recv_timeout(deadline.saturating_duration_since(Instant::now()))
            .map_err(|_| CommandError::ProviderQuotaTimedOut)?
            .map_err(|_| CommandError::ProviderUnavailable)?;
        if bytes.len() > max_bytes {
            return Err(CommandError::ProviderUnavailable);
        }
        loop {
            if let Some(status) = child
                .try_wait()
                .map_err(|_| CommandError::ProviderUnavailable)?
            {
                return Ok((status.success(), bytes));
            }
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                return Err(CommandError::ProviderQuotaTimedOut);
            }
            thread::sleep(remaining.min(REAP_POLL_INTERVAL));
        }
    })();
    if result.is_err() {
        stop_and_reap(child, None, false)?;
    }
    result
}

fn read_regular_capped(path: &Path, max_bytes: usize) -> Result<Vec<u8>, CommandError> {
    let meta = fs::symlink_metadata(path).map_err(|_| CommandError::ProviderUnavailable)?;
    if !meta.is_file() || meta.file_type().is_symlink() || meta.len() > max_bytes as u64 {
        return Err(CommandError::ProviderUnavailable);
    }
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    let mut file = options
        .open(path)
        .map_err(|_| CommandError::ProviderUnavailable)?;
    let mut out = Vec::new();
    std::io::Read::by_ref(&mut file)
        .take((max_bytes + 1) as u64)
        .read_to_end(&mut out)
        .map_err(|_| CommandError::ProviderUnavailable)?;
    if out.len() > max_bytes {
        return Err(CommandError::ProviderUnavailable);
    }
    Ok(out)
}

fn read_optional_regular_capped(
    path: &Path,
    max_bytes: usize,
) -> Result<Option<Vec<u8>>, CommandError> {
    match fs::symlink_metadata(path) {
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(_) => Err(CommandError::ProviderUnavailable),
        Ok(_) => read_regular_capped(path, max_bytes).map(Some),
    }
}

fn ensure_writable_regular_or_missing(path: &Path) -> Result<(), CommandError> {
    match fs::symlink_metadata(path) {
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(_) => Err(CommandError::ProviderUnavailable),
        Ok(meta) if meta.is_file() && !meta.file_type().is_symlink() => Ok(()),
        Ok(_) => Err(CommandError::ProviderUnavailable),
    }
}

fn remove_regular_file(path: &Path) {
    if let Ok(meta) = fs::symlink_metadata(path)
        && meta.is_file()
        && !meta.file_type().is_symlink()
    {
        let _ = fs::remove_file(path);
    }
}

fn write_atomic_private(path: &Path, bytes: &[u8]) -> Result<(), CommandError> {
    let parent = path.parent().ok_or(CommandError::ProviderUnavailable)?;
    let mut temp =
        tempfile::NamedTempFile::new_in(parent).map_err(|_| CommandError::ProviderUnavailable)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = temp
            .as_file()
            .set_permissions(fs::Permissions::from_mode(0o600));
    }
    temp.write_all(bytes)
        .and_then(|()| temp.as_file().sync_all())
        .map_err(|_| CommandError::ProviderUnavailable)?;
    temp.persist(path)
        .map_err(|_| CommandError::ProviderUnavailable)?;
    #[cfg(unix)]
    if let Ok(dir) = fs::File::open(parent) {
        let _ = dir.sync_all();
    }
    Ok(())
}

fn is_safe_chain_executable(command: &str) -> bool {
    if command.is_empty()
        || command.contains('\0')
        || command.starts_with('-')
        || command.starts_with('~')
        || command.starts_with('#')
    {
        return false;
    }
    if command.bytes().any(|b| {
        b.is_ascii_whitespace()
            || matches!(
                b,
                b'|' | b'&'
                    | b';'
                    | b'<'
                    | b'>'
                    | b'$'
                    | b'`'
                    | b'"'
                    | b'\''
                    | b'\\'
                    | b'('
                    | b')'
                    | b'*'
                    | b'?'
                    | b'['
                    | b']'
            )
    }) {
        return false;
    }
    true
}

fn extract_chained_command(command: &str) -> Option<String> {
    let needle = " --chain ";
    let start = command.find(needle)? + needle.len();
    let rest = &command[start..];
    let end = rest.find([' ', '\'', ';']).unwrap_or(rest.len());
    let target = &rest[..end];
    is_safe_chain_executable(target).then(|| target.to_owned())
}

/// The normal Claude Code config directory (`$CLAUDE_CONFIG_DIR` or `~/.claude`).
/// Under `native-test`, only honors explicit `OPENUSAGE_NATIVE_CLAUDE_DIR` so tests never touch real homes.
pub fn default_claude_config_dir() -> Option<PathBuf> {
    #[cfg(any(test, feature = "native-test"))]
    {
        std::env::var_os("OPENUSAGE_NATIVE_CLAUDE_DIR")
            .map(PathBuf::from)
            .filter(|p| p.is_absolute())
    }
    #[cfg(not(any(test, feature = "native-test")))]
    {
        if let Ok(explicit) = std::env::var("CLAUDE_CONFIG_DIR")
            && !explicit.contains(',')
        {
            let path = PathBuf::from(explicit);
            if path.is_absolute() {
                return Some(path);
            }
        }
        let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })?;
        let path = PathBuf::from(home);
        path.is_absolute().then(|| path.join(".claude"))
    }
}

fn valid_profile_token(id: &str) -> bool {
    id == "default" || (id.len() == 36 && id.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-'))
}

fn is_openusage_cli_token(token: &str) -> bool {
    let inner = token
        .strip_prefix('"')
        .and_then(|s| s.strip_suffix('"'))
        .unwrap_or(token);
    token == "\"$cli\"" || inner == "openusage" || inner.ends_with("/openusage")
}

fn is_openusage_hook_match(command: &str, profile_id: Option<&str>) -> bool {
    let needle = " capture claude --profile ";
    command.match_indices(needle).any(|(start, _)| {
        let before = &command[..start];
        let token_start = before.rfind([' ', '\'', ';']).map_or(0, |i| i + 1);
        if !is_openusage_cli_token(&before[token_start..]) {
            return false;
        }
        let rest = &command[start + needle.len()..];
        let end = rest.find([' ', '\'', ';']).unwrap_or(rest.len());
        let found = &rest[..end];
        valid_profile_token(found) && profile_id.is_none_or(|expected| found == expected)
    })
}

fn is_openusage_hook(command: &str) -> bool {
    is_openusage_hook_match(command, None)
}

fn is_openusage_hook_for(command: &str, profile_id: &str) -> bool {
    is_openusage_hook_match(command, Some(profile_id))
}

fn plan_hook_restore(
    current_root: &Map<String, Value>,
    current_cmd: &str,
    raw_backup: Option<&[u8]>,
    hook_backup: Option<&[u8]>,
) -> Result<Vec<u8>, CommandError> {
    let orig_obj = match raw_backup {
        None => None,
        Some(bytes) => match serde_json::from_slice::<Value>(bytes) {
            Ok(Value::Object(map)) => Some(map),
            _ => return Err(CommandError::ProviderUnavailable),
        },
    };
    let hook_backup_val = match hook_backup {
        None => None,
        Some(bytes) => match serde_json::from_slice::<Value>(bytes) {
            Ok(v @ Value::Object(_)) => Some(v),
            _ => return Err(CommandError::ProviderUnavailable),
        },
    };
    let raw_status = orig_obj.as_ref().and_then(|obj| obj.get("statusLine"));
    let previous_status_line = match (raw_status, hook_backup_val) {
        (Some(raw_val), Some(backup_val)) => {
            if raw_val != &backup_val {
                return Err(CommandError::ProviderUnavailable);
            }
            Some(raw_val.clone())
        }
        (Some(raw_val), None) => Some(raw_val.clone()),
        (None, Some(backup_val)) => {
            if orig_obj.is_some() {
                return Err(CommandError::ProviderUnavailable);
            }
            Some(backup_val)
        }
        (None, None) => {
            if orig_obj.is_none() && current_cmd.contains(" --chain ") {
                let target = extract_chained_command(current_cmd)
                    .ok_or(CommandError::ProviderUnavailable)?;
                let mut recovered = Map::new();
                recovered.insert("type".into(), Value::String("command".into()));
                recovered.insert("command".into(), Value::String(target));
                Some(Value::Object(recovered))
            } else {
                None
            }
        }
    };
    let curr_status_only_hook = current_root
        .get("statusLine")
        .and_then(Value::as_object)
        .is_some_and(|obj| {
            obj.len() == 2
                && obj.get("type").and_then(Value::as_str) == Some("command")
                && obj.get("command").and_then(Value::as_str) == Some(current_cmd)
        });
    if let (Some(raw_bytes), Some(orig)) = (raw_backup, orig_obj.as_ref())
        && curr_status_only_hook
    {
        let mut orig_other = orig.clone();
        orig_other.remove("statusLine");
        let mut curr_other = current_root.clone();
        curr_other.remove("statusLine");
        if orig_other == curr_other {
            return Ok(raw_bytes.to_vec());
        }
    }
    let mut restored = current_root.clone();
    let mut extra_status_keys = Map::new();
    if let Some(Value::Object(curr_status)) = current_root.get("statusLine") {
        for (k, v) in curr_status {
            if k != "type" && k != "command" {
                extra_status_keys.insert(k.clone(), v.clone());
            }
        }
    }
    match previous_status_line {
        Some(Value::Object(mut prev_obj)) => {
            for (k, v) in extra_status_keys {
                prev_obj.insert(k, v);
            }
            restored.insert("statusLine".into(), Value::Object(prev_obj));
        }
        Some(other) => {
            restored.insert("statusLine".into(), other);
        }
        None => {
            if extra_status_keys.is_empty() {
                restored.remove("statusLine");
            } else {
                restored.insert("statusLine".into(), Value::Object(extra_status_keys));
            }
        }
    }
    serde_json::to_vec_pretty(&Value::Object(restored))
        .map_err(|_| CommandError::ProviderUnavailable)
}

pub fn claude_hook_status_for(home: &Path, profile_id: &str) -> (bool, bool, Option<String>) {
    claude_hook_status_inner(home, Some(profile_id))
}

fn claude_hook_status_inner(home: &Path, profile_id: Option<&str>) -> (bool, bool, Option<String>) {
    let settings_path = home.join("settings.json");
    let bytes = match read_optional_regular_capped(&settings_path, MAX_JSON_BYTES) {
        Ok(Some(bytes)) => bytes,
        Ok(None) => return (false, false, None),
        Err(_) => {
            return (
                false,
                false,
                Some("settings.json could not be read safely.".into()),
            );
        }
    };
    let Ok(root) = serde_json::from_slice::<Value>(&bytes) else {
        return (
            false,
            false,
            Some("settings.json contains invalid JSON.".into()),
        );
    };
    let Some(cmd) = root
        .get("statusLine")
        .and_then(|s| s.get("command"))
        .and_then(Value::as_str)
    else {
        return (false, false, None);
    };
    if is_openusage_hook(cmd) {
        if let Some(pid) = profile_id
            && !is_openusage_hook_for(cmd, pid)
        {
            return (
                false,
                false,
                Some("Another OpenUsage Claude profile already owns this statusLine hook.".into()),
            );
        }
        return (true, cmd.contains(" --chain "), None);
    }
    if !is_safe_chain_executable(cmd) {
        return (
            false,
            false,
            Some(
                "Existing statusLine command uses shell syntax; OpenUsage will not overwrite it."
                    .into(),
            ),
        );
    }
    (false, false, None)
}

pub fn install_claude_hook(
    home: &Path,
    profile_id: &str,
    openusage_cli: &Path,
    confirmed: bool,
) -> Result<ClaudeHookResult, CommandError> {
    if !confirmed {
        return Err(CommandError::InvalidArguments);
    }
    crate::workspace::validate_profile_id(profile_id)?;
    let cli_str = openusage_cli
        .to_str()
        .ok_or(CommandError::ProviderUnavailable)?;
    if !is_safe_chain_executable(cli_str) {
        return Ok(ClaudeHookResult {
            profile_id: profile_id.into(),
            hook_installed: false,
            hook_chained: false,
            hook_blocked_reason: Some(
                "OpenUsage CLI path contains unsupported characters for a statusLine hook.".into(),
            ),
        });
    }
    let settings_path = home.join("settings.json");
    let backup_path = home.join(HOOK_BACKUP_FILE);
    let raw_backup_path = home.join(HOOK_RAW_BACKUP_FILE);
    let mut original_raw: Option<Vec<u8>> = None;
    let mut root: Map<String, Value> = match fs::symlink_metadata(&settings_path) {
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Map::new(),
        Err(_) => return Err(CommandError::ProviderUnavailable),
        Ok(_) => {
            let bytes = read_regular_capped(&settings_path, MAX_JSON_BYTES)?;
            original_raw = Some(bytes.clone());
            match serde_json::from_slice::<Value>(&bytes) {
                Ok(Value::Object(map)) => map,
                _ => {
                    return Ok(ClaudeHookResult {
                        profile_id: profile_id.into(),
                        hook_installed: false,
                        hook_chained: false,
                        hook_blocked_reason: Some("settings.json is not a JSON object.".into()),
                    });
                }
            }
        }
    };
    if let Some(existing) = root.get("statusLine")
        && let Some(cmd) = existing.get("command").and_then(Value::as_str)
    {
        if is_openusage_hook(cmd) {
            if !is_openusage_hook_for(cmd, profile_id) {
                return Ok(ClaudeHookResult {
                    profile_id: profile_id.into(),
                    hook_installed: false,
                    hook_chained: false,
                    hook_blocked_reason: Some(
                        "Another OpenUsage Claude profile already owns this statusLine hook."
                            .into(),
                    ),
                });
            }
            return Ok(ClaudeHookResult {
                profile_id: profile_id.into(),
                hook_installed: true,
                hook_chained: cmd.contains(" --chain "),
                hook_blocked_reason: None,
            });
        }
        if !is_safe_chain_executable(cmd) {
            return Ok(ClaudeHookResult {
                profile_id: profile_id.into(),
                hook_installed: false,
                hook_chained: false,
                hook_blocked_reason: Some(
                    "Existing statusLine command uses shell syntax; OpenUsage will not overwrite it.".into(),
                ),
            });
        }
        ensure_writable_regular_or_missing(&backup_path)?;
        ensure_writable_regular_or_missing(&raw_backup_path)?;
        // Save the original statusLine and raw settings bytes so Undo restores byte-for-byte (AT-119).
        let saved =
            serde_json::to_vec_pretty(existing).map_err(|_| CommandError::ProviderUnavailable)?;
        write_atomic_private(&backup_path, &saved)?;
        if let Some(raw) = &original_raw {
            write_atomic_private(&raw_backup_path, raw)?;
        }
        // Check that the CLI is a non-empty executable regular file before exec so a missing or
        // unusable CLI falls back cleanly, while post-exec exits (including 126/127) are never
        // replayed (OU-SRC-016).
        let chained_cmd = format!(
            "sh -c 'cli=$(command -v {cli_str} 2>/dev/null) || cli=\"\"; if [ -n \"$cli\" ] && [ -f \"$cli\" ] && [ -x \"$cli\" ] && [ -s \"$cli\" ]; then exec \"$cli\" capture claude --profile {profile_id} --chain {cmd}; fi; exec {cmd}'"
        );
        let mut hook = Map::new();
        hook.insert("type".into(), Value::String("command".into()));
        hook.insert("command".into(), Value::String(chained_cmd));
        root.insert("statusLine".into(), Value::Object(hook));
        let encoded = serde_json::to_vec_pretty(&Value::Object(root))
            .map_err(|_| CommandError::ProviderUnavailable)?;
        write_atomic_private(&settings_path, &encoded)?;
        return Ok(ClaudeHookResult {
            profile_id: profile_id.into(),
            hook_installed: true,
            hook_chained: true,
            hook_blocked_reason: None,
        });
    }
    ensure_writable_regular_or_missing(&backup_path)?;
    ensure_writable_regular_or_missing(&raw_backup_path)?;
    if let Some(raw) = &original_raw {
        write_atomic_private(&raw_backup_path, raw)?;
    } else {
        remove_regular_file(&raw_backup_path);
    }
    remove_regular_file(&backup_path);
    let command = format!(
        "sh -c 'cli=$(command -v {cli_str} 2>/dev/null) || cli=\"\"; if [ -n \"$cli\" ] && [ -f \"$cli\" ] && [ -x \"$cli\" ] && [ -s \"$cli\" ]; then exec \"$cli\" capture claude --profile {profile_id}; fi'"
    );
    let mut hook = Map::new();
    hook.insert("type".into(), Value::String("command".into()));
    hook.insert("command".into(), Value::String(command));
    root.insert("statusLine".into(), Value::Object(hook));
    let encoded = serde_json::to_vec_pretty(&Value::Object(root))
        .map_err(|_| CommandError::ProviderUnavailable)?;
    write_atomic_private(&settings_path, &encoded)?;
    Ok(ClaudeHookResult {
        profile_id: profile_id.into(),
        hook_installed: true,
        hook_chained: false,
        hook_blocked_reason: None,
    })
}

pub fn uninstall_claude_hook(
    home: &Path,
    workspace_dir: &Path,
    profile_id: &str,
) -> Result<ClaudeHookResult, CommandError> {
    crate::workspace::validate_profile_id(profile_id)?;
    let settings_path = home.join("settings.json");
    let backup_path = home.join(HOOK_BACKUP_FILE);
    let raw_backup_path = home.join(HOOK_RAW_BACKUP_FILE);
    if let Some(bytes) = read_optional_regular_capped(&settings_path, MAX_JSON_BYTES)?
        && let Ok(Value::Object(root)) = serde_json::from_slice::<Value>(&bytes)
        && let Some(cmd) = root
            .get("statusLine")
            .and_then(|s| s.get("command"))
            .and_then(Value::as_str)
        && is_openusage_hook_for(cmd, profile_id)
    {
        let raw_backup = read_optional_regular_capped(&raw_backup_path, MAX_JSON_BYTES)?;
        let hook_backup = read_optional_regular_capped(&backup_path, MAX_JSON_BYTES)?;
        let restored =
            plan_hook_restore(&root, cmd, raw_backup.as_deref(), hook_backup.as_deref())?;
        write_atomic_private(&settings_path, &restored)?;
        remove_regular_file(&backup_path);
        remove_regular_file(&raw_backup_path);
    }
    let capture = workspace_dir
        .join("captured")
        .join(format!("claude-{profile_id}.json"));
    remove_regular_file(&capture);
    Ok(ClaudeHookResult {
        profile_id: profile_id.into(),
        hook_installed: false,
        hook_chained: false,
        hook_blocked_reason: None,
    })
}

pub(crate) fn load_status(
    profile_id: &str,
    provider: ProfileProvider,
    home: &Path,
    workspace_dir: &Path,
) -> ProviderCliStatus {
    let bin_name = match provider {
        ProfileProvider::Codex => "codex",
        ProfileProvider::Claude => "claude",
        ProfileProvider::Antigravity => "agy",
        ProfileProvider::Gemini => "gemini",
        ProfileProvider::FixtureApi
        | ProfileProvider::FixtureDevice
        | ProfileProvider::GithubCopilot
        | ProfileProvider::OpenRouter
        | ProfileProvider::Glm
        | ProfileProvider::DeepSeek
        | ProfileProvider::Kimi
        | ProfileProvider::MiniMax
        | ProfileProvider::Cline => "",
        ProfileProvider::Kiro => "kiro-cli",
    };
    let exe = (!bin_name.is_empty()).then(|| find_cli(bin_name)).flatten();
    let (hook_installed, hook_chained, hook_blocked_reason) = if provider == ProfileProvider::Claude
    {
        let isolated = claude_hook_status_for(home, profile_id);
        if isolated.0 {
            isolated
        } else if let Some(default_dir) = default_claude_config_dir() {
            let normal = claude_hook_status_for(&default_dir, profile_id);
            if normal.0 || normal.2.is_some() {
                normal
            } else {
                isolated
            }
        } else {
            isolated
        }
    } else {
        (false, false, None)
    };
    let last_capture_at_utc = if provider == ProfileProvider::Claude {
        let capture = workspace_dir
            .join("captured")
            .join(format!("claude-{profile_id}.json"));
        read_regular_capped(&capture, MAX_CAPTURE_BYTES)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
            .and_then(|v| {
                v.get("observedAtUtc")
                    .and_then(Value::as_str)
                    .map(str::to_owned)
            })
    } else {
        None
    };
    ProviderCliStatus {
        profile_id: profile_id.into(),
        provider: provider.as_str(),
        installed: exe.is_some(),
        executable_path: exe.as_ref().map(|p| p.to_string_lossy().into_owned()),
        cli_version: None,
        hook_installed,
        hook_chained,
        hook_blocked_reason,
        quota_supported: provider != ProfileProvider::Gemini,
        sign_in_mode: match provider {
            ProfileProvider::Codex => "codex",
            ProfileProvider::Claude | ProfileProvider::Antigravity => "command",
            ProfileProvider::Gemini => "interactive_terminal",
            ProfileProvider::FixtureApi
            | ProfileProvider::FixtureDevice
            | ProfileProvider::GithubCopilot
            | ProfileProvider::OpenRouter
            | ProfileProvider::Glm
            | ProfileProvider::DeepSeek
            | ProfileProvider::Kimi
            | ProfileProvider::MiniMax
            | ProfileProvider::Cline => "in_app",
            ProfileProvider::Kiro => "command",
        },
        sign_in_command: sign_in_command(provider, home),
        last_capture_at_utc,
    }
}

/// Checks Claude Code auth status strictly for `loggedIn` and optional `planTier`.
/// Email, orgId, orgName, and tokens are explicitly discarded (AGENTS.md).
pub fn check_claude_logged_in(home: &Path) -> Option<(bool, Option<String>)> {
    let exe = find_cli("claude")?;
    let mut cmd = Command::new(exe);
    cmd.arg("auth").arg("status").env("CLAUDE_CONFIG_DIR", home);
    // Do NOT override HOME for Claude Code — it breaks OS keychain access.
    let (_, bytes) = run_capped(cmd, STATUS_TIMEOUT, MAX_CAPTURE_BYTES).ok()?;
    let value: Value = serde_json::from_slice(&bytes).ok()?;
    let logged_in = value.get("loggedIn").and_then(Value::as_bool)?;
    let plan = value
        .get("planTier")
        .and_then(Value::as_str)
        .filter(|s| {
            !s.is_empty()
                && s.len() <= 32
                && s.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
        })
        .map(str::to_owned);
    Some((logged_in, plan))
}

pub fn resolve_cli_login_plan(
    provider: ProfileProvider,
    no_browser: bool,
) -> Result<Option<CliLoginPlan>, CommandError> {
    match provider {
        ProfileProvider::Codex
        | ProfileProvider::FixtureApi
        | ProfileProvider::FixtureDevice
        | ProfileProvider::GithubCopilot
        | ProfileProvider::Kiro
        | ProfileProvider::OpenRouter
        | ProfileProvider::Glm
        | ProfileProvider::DeepSeek
        | ProfileProvider::Kimi
        | ProfileProvider::MiniMax
        | ProfileProvider::Cline => Err(CommandError::InvalidArguments),
        ProfileProvider::Claude => Ok(Some(CliLoginPlan::Claude {
            executable: find_cli("claude").ok_or(CommandError::ProviderUnavailable)?,
        })),
        ProfileProvider::Antigravity => Ok(Some(CliLoginPlan::Antigravity {
            executable: find_cli("agy").ok_or(CommandError::ProviderUnavailable)?,
            no_browser,
        })),
        ProfileProvider::Gemini => {
            let executable = find_cli("gemini").ok_or(CommandError::ProviderUnavailable)?;
            Ok(
                find_terminal().map(|(terminal, prefix)| CliLoginPlan::Gemini {
                    executable,
                    terminal,
                    prefix,
                }),
            )
        }
    }
}

pub fn run_cli_login(
    lease: CliLoginLease,
    plan: CliLoginPlan,
    profile_id: &str,
    provider: ProfileProvider,
    home: &Path,
) -> Result<ProviderCliLoginResult, CommandError> {
    if lease.stop_requested() {
        return Err(CommandError::ProviderLoginCancelled);
    }
    match plan {
        CliLoginPlan::Claude { executable } => {
            let mut cmd = Command::new(executable);
            // Never override HOME for Claude Code.
            cmd.arg("auth")
                .arg("login")
                .env("CLAUDE_CONFIG_DIR", home)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null());
            configure_process_group(&mut cmd);
            let child = cmd.spawn().map_err(|_| CommandError::ProviderLoginFailed)?;
            let (_, control) = lease.attach(child, None)?;
            if control.stop_requested() {
                return Err(CommandError::ProviderLoginCancelled);
            }
            Ok(ProviderCliLoginResult {
                profile_id: profile_id.into(),
                provider: provider.as_str(),
                started: true,
                launched_in_terminal: false,
                auth_url: None,
                message: "Finish Claude Code sign-in in your browser, then click Refresh.".into(),
            })
        }
        CliLoginPlan::Antigravity {
            executable,
            no_browser,
        } => {
            let mut cmd = Command::new(executable);
            // agy 1.6.1 isolates auth via HOME; also set ANTIGRAVITY_DATA_DIR for future compatibility.
            cmd.arg("login");
            if no_browser {
                cmd.arg("--no-browser");
            }
            cmd.env("HOME", home)
                .env("ANTIGRAVITY_DATA_DIR", home)
                .stdin(if no_browser {
                    Stdio::piped()
                } else {
                    Stdio::null()
                })
                .stdout(if no_browser {
                    Stdio::piped()
                } else {
                    Stdio::null()
                })
                .stderr(Stdio::null());
            configure_process_group(&mut cmd);
            let mut child = cmd.spawn().map_err(|_| CommandError::ProviderLoginFailed)?;
            let stdin = child.stdin.take();
            if no_browser {
                let Some(stdout) = child.stdout.take() else {
                    lease.abort_with_child(child, stdin)?;
                    return Err(CommandError::ProviderLoginFailed);
                };
                let url_rx = match spawn_auth_url_reader(stdout) {
                    Ok(rx) => rx,
                    Err(err) => {
                        lease.abort_with_child(child, stdin)?;
                        return Err(err);
                    }
                };
                let coord_weak = lease.coordinator_weak();
                let (attempt_id, control) = lease.attach(child, stdin)?;
                let deadline = Instant::now() + AUTH_URL_TIMEOUT;
                let auth_url = loop {
                    if control.stop_requested() {
                        return Err(CommandError::ProviderLoginCancelled);
                    }
                    let remaining = deadline.saturating_duration_since(Instant::now());
                    if remaining.is_zero() {
                        cancel_cli_login_attempt_weak(&coord_weak, profile_id, &attempt_id)?;
                        return Err(CommandError::ProviderLoginTimedOut);
                    }
                    match url_rx.recv_timeout(remaining.min(CLI_LOGIN_POLL_INTERVAL)) {
                        Ok(Some(url)) => break url,
                        Ok(None) | Err(mpsc::RecvTimeoutError::Disconnected) => {
                            if control.stop_requested() {
                                return Err(CommandError::ProviderLoginCancelled);
                            }
                            cancel_cli_login_attempt_weak(&coord_weak, profile_id, &attempt_id)?;
                            return Err(CommandError::ProviderLoginFailed);
                        }
                        Err(mpsc::RecvTimeoutError::Timeout) => continue,
                    }
                };
                if control.stop_requested() {
                    return Err(CommandError::ProviderLoginCancelled);
                }
                Ok(ProviderCliLoginResult {
                    profile_id: profile_id.into(),
                    provider: provider.as_str(),
                    started: true,
                    launched_in_terminal: false,
                    auth_url: Some(auth_url),
                    message: "Open the sign-in link, then paste the authorization code below."
                        .into(),
                })
            } else {
                let (_, control) = lease.attach(child, stdin)?;
                if control.stop_requested() {
                    return Err(CommandError::ProviderLoginCancelled);
                }
                Ok(ProviderCliLoginResult {
                    profile_id: profile_id.into(),
                    provider: provider.as_str(),
                    started: true,
                    launched_in_terminal: false,
                    auth_url: None,
                    message:
                        "Finish Antigravity sign-in in your browser, then click Refresh usage."
                            .into(),
                })
            }
        }
        CliLoginPlan::Gemini {
            executable,
            terminal,
            prefix,
        } => {
            let mut cmd = Command::new(terminal);
            cmd.args(prefix)
                .arg(&executable)
                .env("GEMINI_CLI_HOME", home)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null());
            // Never override HOME for Gemini CLI.
            configure_process_group(&mut cmd);
            let child = cmd.spawn().map_err(|_| CommandError::ProviderLoginFailed)?;
            let (_, control) = lease.attach(child, None)?;
            if control.stop_requested() {
                return Err(CommandError::ProviderLoginCancelled);
            }
            Ok(ProviderCliLoginResult {
                profile_id: profile_id.into(),
                provider: provider.as_str(),
                started: true,
                launched_in_terminal: true,
                auth_url: None,
                message: "Complete Gemini CLI sign-in in the terminal window.".into(),
            })
        }
    }
}

#[allow(dead_code)]
pub(crate) fn start_cli_login(
    coordinator: &ProviderCoordinator,
    profile_id: &str,
    provider: ProfileProvider,
    home: &Path,
    no_browser: bool,
) -> Result<ProviderCliLoginResult, CommandError> {
    let Some(plan) = resolve_cli_login_plan(provider, no_browser)? else {
        return Ok(ProviderCliLoginResult {
            profile_id: profile_id.into(),
            provider: provider.as_str(),
            started: false,
            launched_in_terminal: false,
            auth_url: None,
            message: "No terminal emulator found. Run the sign-in command shown below.".into(),
        });
    };
    let lease = coordinator.reserve_cli_login(profile_id)?;
    run_cli_login(lease, plan, profile_id, provider, home)
}

pub fn read_claude_capture(
    workspace_dir: &Path,
    profile_id: &str,
) -> Result<Option<ParsedQuota>, CommandError> {
    crate::workspace::validate_profile_id(profile_id)?;
    let path = workspace_dir
        .join("captured")
        .join(format!("claude-{profile_id}.json"));
    let Some(bytes) = read_optional_regular_capped(&path, MAX_CAPTURE_BYTES)? else {
        return Ok(None);
    };
    parse_claude_capture_json(&bytes).map(Some)
}

pub(crate) fn parse_claude_capture_json(bytes: &[u8]) -> Result<ParsedQuota, CommandError> {
    let value: Value =
        serde_json::from_slice(bytes).map_err(|_| CommandError::ProviderQuotaFailed)?;
    if value.get("provider").and_then(Value::as_str) != Some("claude")
        || value.get("sourceMethod").and_then(Value::as_str)
            != Some("claude/statusLine/rate_limits")
    {
        return Err(CommandError::ProviderQuotaFailed);
    }
    let observed_at_utc = value
        .get("observedAtUtc")
        .and_then(Value::as_str)
        .filter(|s| s.len() <= 32 && s.ends_with('Z') && s.parse::<jiff::Timestamp>().is_ok())
        .ok_or(CommandError::ProviderQuotaFailed)?
        .to_owned();
    let limits_obj = value
        .get("rateLimits")
        .and_then(Value::as_object)
        .ok_or(CommandError::ProviderQuotaFailed)?;
    let parse_win = |key: &str, mins: u64| -> Option<QuotaWindow> {
        let obj = limits_obj.get(key)?.as_object()?;
        let pct = obj.get("usedPercent")?.as_f64()?;
        if !pct.is_finite() || !(0.0..=100.0).contains(&pct) {
            return None;
        }
        let resets_at_unix = obj
            .get("resetsAtUnix")
            .and_then(Value::as_i64)
            .filter(|&t| t > 0);
        Some(QuotaWindow {
            used_percent: pct.round().clamp(0.0, 100.0) as u8,
            window_duration_mins: Some(mins),
            resets_at_unix,
        })
    };
    let primary = parse_win("fiveHour", 300);
    let secondary = parse_win("sevenDay", 10_080);
    let limits = if primary.is_some() || secondary.is_some() {
        vec![QuotaLimit {
            limit_id: "claude".into(),
            limit_name: Some("Claude Code".into()),
            primary,
            secondary,
            reached_type: None,
            monthly_credit_limit: None,
            spend_control_reached: Some(false),
        }]
    } else {
        Vec::new()
    };
    let redacted_payload = serde_json::to_vec(&serde_json::json!({
        "provider": "claude",
        "observedAtUtc": observed_at_utc,
        "fiveHour": limits.first().and_then(|l| l.primary.as_ref()).map(|w| serde_json::json!({ "used": w.used_percent, "resetsAtUnix": w.resets_at_unix })),
        "sevenDay": limits.first().and_then(|l| l.secondary.as_ref()).map(|w| serde_json::json!({ "used": w.used_percent, "resetsAtUnix": w.resets_at_unix })),
    })).map_err(|_| CommandError::ProviderQuotaFailed)?;
    Ok(ParsedQuota {
        limits,
        provider_version: "statusLine".into(),
        observed_at_utc,
        redacted_payload,
        format_tag: "claude/statusLine/rate_limits/v1",
    })
}

/// Runs `agy -p /usage --output-format json` manually on explicit user action only.
/// Never polls in the background and never calls private Google endpoints.
pub fn fetch_antigravity_usage(home: &Path, now_utc: String) -> Result<ParsedQuota, CommandError> {
    let exe = find_cli("agy").ok_or(CommandError::ProviderUnavailable)?;
    let mut cmd = Command::new(exe);
    cmd.args(["-p", "/usage", "--output-format", "json"])
        .env("HOME", home)
        .env("ANTIGRAVITY_DATA_DIR", home);
    let (ok, bytes) = run_capped(cmd, CLI_TIMEOUT, MAX_JSON_BYTES)?;
    if !ok {
        return Err(CommandError::ProviderAuthenticationRequired);
    }
    parse_agy_usage_json(&bytes, now_utc)
}

fn slugify(value: &str) -> String {
    let mut out = String::new();
    let mut dash = false;
    for b in value.bytes() {
        if b.is_ascii_alphanumeric() {
            out.push(b.to_ascii_lowercase() as char);
            dash = false;
        } else if !dash && !out.is_empty() {
            out.push('-');
            dash = true;
        }
    }
    out.trim_matches('-').chars().take(48).collect()
}

pub(crate) fn parse_agy_usage_json(
    bytes: &[u8],
    observed_at_utc: String,
) -> Result<ParsedQuota, CommandError> {
    let value: Value =
        serde_json::from_slice(bytes).map_err(|_| CommandError::ProviderQuotaFailed)?;
    if value.get("status").and_then(Value::as_str) != Some("SUCCESS") {
        return Err(CommandError::ProviderAuthenticationRequired);
    }
    let command = value
        .get("command")
        .and_then(Value::as_object)
        .ok_or(CommandError::ProviderQuotaFailed)?;
    if command.get("name").and_then(Value::as_str) != Some("usage") {
        return Err(CommandError::ProviderQuotaFailed);
    }
    let groups = command
        .get("data")
        .and_then(|d| d.get("groups"))
        .and_then(Value::as_array)
        .ok_or(CommandError::ProviderQuotaFailed)?;

    let mut limits = Vec::new();
    for group in groups {
        let group_name = group
            .get("name")
            .and_then(Value::as_str)
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("Antigravity");
        let group_slug = slugify(group_name);
        let group_slug = if group_slug.is_empty() {
            "pool".to_string()
        } else {
            group_slug
        };
        let Some(buckets) = group.get("buckets").and_then(Value::as_array) else {
            continue;
        };
        let mut primary: Option<QuotaWindow> = None;
        let mut secondary: Option<QuotaWindow> = None;
        let mut extras: Vec<(String, String, QuotaWindow)> = Vec::new();
        for bucket in buckets {
            let Some(frac) = bucket.get("remaining_fraction").and_then(Value::as_f64) else {
                continue;
            };
            if !frac.is_finite() || !(0.0..=1.0).contains(&frac) {
                continue;
            }
            let used_percent = ((1.0 - frac) * 100.0).round().clamp(0.0, 100.0) as u8;
            let window_duration_mins = match bucket.get("window").and_then(Value::as_str) {
                Some("5h") => Some(300),
                Some("weekly") => Some(10_080),
                _ => None,
            };
            let resets_at_unix = bucket
                .get("reset_time")
                .and_then(Value::as_str)
                .and_then(|s| s.parse::<jiff::Timestamp>().ok())
                .map(|t| t.as_second());
            let win = QuotaWindow {
                used_percent,
                window_duration_mins,
                resets_at_unix,
            };
            if window_duration_mins == Some(300) && primary.is_none() {
                primary = Some(win);
            } else if window_duration_mins == Some(10_080) && secondary.is_none() {
                secondary = Some(win);
            } else if primary.is_none() {
                primary = Some(win);
            } else if secondary.is_none() {
                secondary = Some(win);
            } else {
                let bid = bucket.get("id").and_then(Value::as_str).unwrap_or("bucket");
                let bname = bucket.get("name").and_then(Value::as_str).unwrap_or(bid);
                extras.push((slugify(bid), bname.to_owned(), win));
            }
        }
        if primary.is_some() || secondary.is_some() {
            limits.push(QuotaLimit {
                limit_id: format!("antigravity:{group_slug}"),
                limit_name: Some(group_name.to_owned()),
                primary,
                secondary,
                reached_type: None,
                monthly_credit_limit: None,
                spend_control_reached: Some(false),
            });
        }
        for (bslug, bname, win) in extras {
            limits.push(QuotaLimit {
                limit_id: format!("antigravity:{group_slug}:{bslug}"),
                limit_name: Some(format!("{group_name} · {bname}")),
                primary: Some(win),
                secondary: None,
                reached_type: None,
                monthly_credit_limit: None,
                spend_control_reached: Some(false),
            });
        }
    }
    let redacted_payload = serde_json::to_vec(&serde_json::json!({
        "provider": "antigravity",
        "observedAtUtc": observed_at_utc,
        "limitCount": limits.len(),
    }))
    .map_err(|_| CommandError::ProviderQuotaFailed)?;
    Ok(ParsedQuota {
        limits,
        provider_version: "agy-cli".into(),
        observed_at_utc,
        redacted_payload,
        format_tag: "agy/usage/json/v1",
    })
}

#[cfg(test)]
#[path = "tests/status_line.rs"]
mod status_line;

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::{PermissionsExt, symlink};

    #[test]
    fn parses_real_agy_1_6_1_usage_json_shape() {
        let sample = br#"{
            "conversation_id": "",
            "status": "SUCCESS",
            "duration_seconds": 0,
            "num_turns": 0,
            "command": {
                "name": "usage",
                "data": {
                    "groups": [{
                        "name": "Gemini Models",
                        "buckets": [
                            {"id": "gemini-weekly", "name": "Weekly Limit Remaining", "window": "weekly", "remaining_fraction": 0.8255555555555555, "reset_time": "2026-12-26T00:00:00Z"},
                            {"id": "gemini-5h", "name": "Five Hour Limit Remaining", "window": "5h", "remaining_fraction": 0.3044444444444444, "reset_time": "2026-12-19T05:00:00Z"}
                        ]
                    }]
                }
            }
        }"#;
        let parsed = parse_agy_usage_json(sample, "2026-12-19T01:45:00.000Z".into()).unwrap();
        assert_eq!(parsed.limits.len(), 1);
        let limit = &parsed.limits[0];
        assert_eq!(limit.limit_id, "antigravity:gemini-models");
        assert_eq!(limit.limit_name.as_deref(), Some("Gemini Models"));
        let p = limit.primary.as_ref().unwrap();
        let s = limit.secondary.as_ref().unwrap();
        assert_eq!(p.window_duration_mins, Some(300));
        assert_eq!(p.used_percent, 70);
        assert_eq!(s.window_duration_mins, Some(10_080));
        assert_eq!(s.used_percent, 17);
        assert!(
            parse_agy_usage_json(br#"{"status":"ERROR"}"#, "2026-12-19T01:45:00.000Z".into())
                .is_err()
        );
    }

    #[test]
    fn claude_hook_install_chains_existing_executable_and_undoes_cleanly() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path().join("claude-home");
        let ws = dir.path().join("workspace");
        fs::create_dir_all(&home).unwrap();
        fs::set_permissions(&home, fs::Permissions::from_mode(0o700)).unwrap();
        fs::create_dir_all(ws.join("captured")).unwrap();
        let pid = "11111111-1111-4111-8111-111111111111";
        let cli = Path::new("/usr/bin/openusage");
        fs::write(
            home.join("settings.json"),
            br#"{"theme":"dark","statusLine":{"type":"command","command":"/usr/local/bin/my-status"}}"#,
        )
        .unwrap();
        // Refuses without explicit consent.
        assert_eq!(
            install_claude_hook(&home, pid, cli, false).unwrap_err(),
            CommandError::InvalidArguments
        );
        let res = install_claude_hook(&home, pid, cli, true).unwrap();
        assert!(res.hook_installed && res.hook_chained);
        let raw: Value =
            serde_json::from_slice(&fs::read(home.join("settings.json")).unwrap()).unwrap();
        assert_eq!(raw["theme"], "dark");
        assert!(
            raw["statusLine"]["command"]
                .as_str()
                .unwrap()
                .contains("--chain /usr/local/bin/my-status")
        );
        // Undo restores the exact original statusLine and removes capture file.
        let cap = ws.join("captured").join(format!("claude-{pid}.json"));
        fs::write(&cap, b"{}").unwrap();
        let undone = uninstall_claude_hook(&home, &ws, pid).unwrap();
        assert!(!undone.hook_installed && !undone.hook_chained);
        let after: Value =
            serde_json::from_slice(&fs::read(home.join("settings.json")).unwrap()).unwrap();
        assert_eq!(after["statusLine"]["command"], "/usr/local/bin/my-status");
        assert!(!cap.exists());
        assert!(!home.join(HOOK_BACKUP_FILE).exists());
    }

    #[test]
    fn claude_hook_refuses_symlink_settings_and_shell_commands() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path().join("claude-home");
        fs::create_dir_all(&home).unwrap();
        let outside = dir.path().join("outside.json");
        fs::write(&outside, b"{}").unwrap();
        symlink(&outside, home.join("settings.json")).unwrap();
        let pid = "11111111-1111-4111-8111-111111111111";
        assert!(install_claude_hook(&home, pid, Path::new("/usr/bin/openusage"), true).is_err());
        fs::remove_file(home.join("settings.json")).unwrap();
        fs::write(
            home.join("settings.json"),
            br#"{"statusLine":{"type":"command","command":"echo hi | cat"}}"#,
        )
        .unwrap();
        let blocked =
            install_claude_hook(&home, pid, Path::new("/usr/bin/openusage"), true).unwrap();
        assert!(!blocked.hook_installed && blocked.hook_blocked_reason.is_some());
    }

    #[test]
    fn parses_sanitized_claude_capture_json_only() {
        let raw = br#"{
            "schemaVersion": 1,
            "provider": "claude",
            "sourceMethod": "claude/statusLine/rate_limits",
            "identityVerified": false,
            "observedAtUtc": "2026-12-19T01:00:00.000Z",
            "rateLimits": {
                "fiveHour": {"usedPercent": 45.2, "resetsAtUnix": 1797652800},
                "sevenDay": {"usedPercent": 89.6, "resetsAtUnix": 1797814800}
            }
        }"#;
        let parsed = parse_claude_capture_json(raw).unwrap();
        assert_eq!(parsed.limits.len(), 1);
        assert_eq!(parsed.limits[0].limit_id, "claude");
        assert_eq!(parsed.limits[0].primary.as_ref().unwrap().used_percent, 45);
        assert_eq!(
            parsed.limits[0].secondary.as_ref().unwrap().used_percent,
            90
        );
    }
}
