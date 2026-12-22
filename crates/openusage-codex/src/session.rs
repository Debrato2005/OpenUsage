//! Bounded provider operations in isolated, explicitly selected managed homes.

use crate::{AccountSnapshot, ProtocolError, ServerInfo};
use std::{fmt, path::Path};

pub const TESTED_PROVIDER_VERSION: &str = "0.163.0";
/// OpenUsage's local limit for a pending login. This is not provider-reported expiry.
pub const DEVICE_LOGIN_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(15 * 60);

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum SessionError {
    UnsupportedPlatform,
    InvalidExecutable,
    InvalidManagedDirectory,
    CredentialStoreUnavailable,
    UnsupportedVersion,
    StartFailed,
    TransportFailed,
    TimedOut,
    UnexpectedExit,
    NotificationLimit,
    TerminationFailed,
    CleanupFailed,
    Cancelled,
    LoginPortBusy,
    Protocol(ProtocolError),
}

impl fmt::Display for SessionError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(match self {
            Self::UnsupportedPlatform => {
                "The isolated provider probe is unavailable on this platform."
            }
            Self::InvalidExecutable => "Approve a regular absolute provider executable.",
            Self::InvalidManagedDirectory => {
                "Use a private managed directory for the provider probe."
            }
            Self::CredentialStoreUnavailable => {
                "The selected protected credential store is unavailable."
            }
            Self::UnsupportedVersion => {
                "The provider executable version does not match the tested version."
            }
            Self::StartFailed => "The isolated provider process could not start.",
            Self::TransportFailed => "The provider transport failed.",
            Self::TimedOut => "The provider operation exceeded its time limit.",
            Self::UnexpectedExit => "The provider exited before its response completed.",
            Self::NotificationLimit => "The provider exceeded the notification limit.",
            Self::TerminationFailed => "The owned provider process could not be reaped.",
            Self::CleanupFailed => "The temporary provider home could not be removed.",
            Self::Cancelled => "The provider check was cancelled.",
            Self::LoginPortBusy => {
                "Local sign-in port 1455 is busy. Close the other sign-in and retry."
            }
            Self::Protocol(_) => "The provider response failed the protocol check.",
        })
    }
}

impl std::error::Error for SessionError {}

impl From<ProtocolError> for SessionError {
    fn from(error: ProtocolError) -> Self {
        Self::Protocol(error)
    }
}

pub struct ProviderProbe {
    pub server: ServerInfo,
    pub account: AccountSnapshot,
    pub version: &'static str,
    /// The owned child is terminated and reaped before this result returns.
    pub process_id: u32,
}

/// A validated full capability response with its own local observation anchors.
pub struct Observed<T> {
    pub value: T,
    pub observed_at: std::time::SystemTime,
    pub observed_monotonic: std::time::Instant,
}

/// One account-bound collection. Missing capabilities mean explicit unsupported methods only.
pub struct CollectionProbe {
    pub account_evidence: AccountSnapshot,
    pub started_at: std::time::SystemTime,
    pub completed_at: std::time::SystemTime,
    pub server: ServerInfo,
    pub quota: Option<Observed<crate::QuotaSnapshot>>,
    pub activity: Option<Observed<crate::ActivitySnapshot>>,
    pub version: &'static str,
    /// The owned child and temporary runtime are cleaned before this result returns.
    pub process_id: u32,
}

impl fmt::Debug for CollectionProbe {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("CollectionProbe")
            .field("version", &self.version)
            .field("quota_supported", &self.quota.is_some())
            .field("activity_supported", &self.activity.is_some())
            .finish_non_exhaustive()
    }
}

/// Provisional full account quota read; no account identity is published.
pub struct QuotaProbe {
    /// Descriptive continuity evidence only, retained in Rust; never a verified identity key.
    pub account_evidence: AccountSnapshot,
    /// Actual worker start and successful completion after owned cleanup.
    pub started_at: std::time::SystemTime,
    pub completed_at: std::time::SystemTime,
    /// Local full-response observation time, retained across delayed completion/publication.
    pub observed_at: std::time::SystemTime,
    /// Process-local freshness anchor captured with the validated full response.
    pub observed_monotonic: std::time::Instant,
    pub server: ServerInfo,
    pub quota: crate::QuotaSnapshot,
    pub version: &'static str,
    pub process_id: u32,
}

impl fmt::Debug for QuotaProbe {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("QuotaProbe")
            .field("version", &self.version)
            .field("quota", &self.quota)
            .finish()
    }
}

/// Provisional full account-activity read only; no account identity is published.
pub struct ActivityProbe {
    /// Descriptive continuity evidence only, retained in Rust; never a verified identity key.
    pub account_evidence: AccountSnapshot,
    /// Actual worker start and successful completion after owned cleanup.
    pub started_at: std::time::SystemTime,
    pub completed_at: std::time::SystemTime,
    /// Captured after full activity validation, before the final account check.
    pub observed_at: std::time::SystemTime,
    /// Process-local freshness anchor captured with the validated full response.
    pub observed_monotonic: std::time::Instant,
    pub server: ServerInfo,
    pub activity: crate::ActivitySnapshot,
    pub version: &'static str,
    /// The owned child is terminated and reaped before this result returns.
    pub process_id: u32,
}

impl fmt::Debug for ActivityProbe {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("ActivityProbe")
            .field("version", &self.version)
            .finish_non_exhaustive()
    }
}

/// The Rust caller must approve the executable's source. A version string alone is not provenance.
/// This blocking probe belongs on a worker thread. It performs no login or inference.
pub fn probe_account(
    approved_executable: &Path,
    private_managed_parent: &Path,
) -> Result<ProviderProbe, SessionError> {
    #[cfg(unix)]
    {
        unix::probe(approved_executable, private_managed_parent)
    }
    #[cfg(not(unix))]
    {
        let _ = (approved_executable, private_managed_parent);
        Err(SessionError::UnsupportedPlatform)
    }
}

#[cfg(unix)]
pub(crate) mod unix {
    use super::*;
    use crate::credential_bus::LinuxCredentialBus;
    use crate::{
        MAX_MESSAGE_BYTES, Request, initialized_notification, parse_account, parse_initialize,
    };
    use serde::Deserialize;
    use std::{
        fs,
        io::{BufRead, BufReader, Read, Write},
        os::unix::{fs::MetadataExt, process::CommandExt},
        path::PathBuf,
        process::{Child, ChildStdin, ChildStdout, Command, Stdio},
        sync::{
            Arc, Mutex,
            atomic::{AtomicBool, Ordering},
            mpsc::{self, Receiver},
        },
        thread::JoinHandle,
        time::{Duration, Instant},
    };
    use zeroize::Zeroizing;

    const READY_TIMEOUT: Duration = Duration::from_secs(15);
    const READ_TIMEOUT: Duration = Duration::from_secs(30);
    const CANCEL_TIMEOUT: Duration = Duration::from_secs(1);
    const EOF_SHUTDOWN_TIMEOUT: Duration = Duration::from_secs(1);
    const FORCED_REAP_TIMEOUT: Duration = Duration::from_secs(1);

    #[derive(Clone, Copy)]
    pub(crate) struct Timeouts {
        pub ready: Duration,
        pub read: Duration,
        pub login: Duration,
    }

    impl Default for Timeouts {
        fn default() -> Self {
            Self {
                ready: READY_TIMEOUT,
                read: READ_TIMEOUT,
                login: DEVICE_LOGIN_TIMEOUT,
            }
        }
    }
    const MAX_NOTIFICATIONS: usize = 32;
    const MAX_RESPONSE_BYTES: usize = 4 * MAX_MESSAGE_BYTES;
    const CONFIG_OVERRIDES: &[&str] = &[
        "analytics.enabled=false",
        "feedback.enabled=false",
        "otel.exporter=\"none\"",
        "otel.metrics_exporter=\"none\"",
        "check_for_update_on_startup=false",
    ];

    struct Sandbox {
        root: tempfile::TempDir,
        codex_home: PathBuf,
        environment: Vec<(&'static str, PathBuf)>,
        credentials: Option<LinuxCredentialBus>,
    }

    impl Sandbox {
        fn new(parent: &Path) -> Result<Self, SessionError> {
            Self::with_home(parent, None, None)
        }

        fn with_home(
            parent: &Path,
            managed_home: Option<&Path>,
            credentials: Option<&LinuxCredentialBus>,
        ) -> Result<Self, SessionError> {
            if !absolute_normal_path(parent) {
                return Err(SessionError::InvalidManagedDirectory);
            }
            let metadata =
                fs::symlink_metadata(parent).map_err(|_| SessionError::InvalidManagedDirectory)?;
            // geteuid reads the current process identity without pointer arguments.
            if parent.canonicalize().ok().as_deref() != Some(parent)
                || !metadata.is_dir()
                || metadata.file_type().is_symlink()
                || metadata.mode() & 0o077 != 0
                || metadata.uid() != unsafe { libc::geteuid() }
            {
                return Err(SessionError::InvalidManagedDirectory);
            }
            let root = tempfile::Builder::new()
                .prefix("openusage-provider-")
                .tempdir_in(parent)
                .map_err(|_| SessionError::InvalidManagedDirectory)?;
            let mut environment = Vec::new();
            for (name, leaf) in [
                ("HOME", "home"),
                ("CODEX_HOME", "codex"),
                ("XDG_CONFIG_HOME", "config"),
                ("XDG_DATA_HOME", "data"),
                ("XDG_CACHE_HOME", "cache"),
                ("XDG_STATE_HOME", "state"),
                ("XDG_RUNTIME_DIR", "runtime"),
                ("TMPDIR", "tmp"),
            ] {
                use std::os::unix::fs::DirBuilderExt;
                if name == "CODEX_HOME"
                    && let Some(home) = managed_home
                {
                    environment.push((name, home.to_owned()));
                    continue;
                }
                let path = root.path().join(leaf);
                fs::DirBuilder::new()
                    .mode(0o700)
                    .create(&path)
                    .map_err(|_| SessionError::InvalidManagedDirectory)?;
                environment.push((name, path));
            }
            Ok(Self {
                codex_home: managed_home
                    .map(Path::to_owned)
                    .unwrap_or_else(|| root.path().join("codex")),
                root,
                environment,
                credentials: credentials.cloned(),
            })
        }

        fn command(&self, executable: &Path) -> Result<Command, SessionError> {
            let mut command = Command::new(executable);
            command
                .env_clear()
                .env("PATH", "/usr/bin:/bin")
                .env("LANG", "C.UTF-8")
                .current_dir(self.root.path())
                .process_group(0);
            for (name, value) in &self.environment {
                command.env(name, value);
            }
            if let Some(bus) = &self.credentials {
                bus.recheck()?;
                command.env("DBUS_SESSION_BUS_ADDRESS", bus.address());
            }
            Ok(command)
        }
    }

    type Line = Result<Zeroizing<Vec<u8>>, SessionError>;

    /// Watches the process that contacts the provider.
    pub(crate) trait LaunchGate: Send + Sync {
        /// False refuses the launch.
        fn allow(&self) -> bool;
        fn launched(&self);
    }

    #[derive(Default)]
    pub(crate) struct ProcessControl {
        child: Mutex<Option<Child>>,
        cancelled: AtomicBool,
        pub(crate) launch_gate: std::sync::OnceLock<Box<dyn LaunchGate>>,
    }

    impl ProcessControl {
        pub(crate) fn request_cancel(&self) {
            self.cancelled.store(true, Ordering::Release);
        }

        pub(crate) fn check_cancelled(&self) -> Result<(), SessionError> {
            if self.cancelled.load(Ordering::Acquire) {
                Err(SessionError::Cancelled)
            } else {
                Ok(())
            }
        }

        pub(crate) fn has_child(&self) -> bool {
            self.child
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner())
                .is_some()
        }

        fn exit_observed(&self) -> Result<bool, SessionError> {
            let owned = self
                .child
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            let Some(child) = owned.as_ref() else {
                return Ok(true);
            };
            Self::child_exit_observed(child)
        }

        fn child_exit_observed(child: &Child) -> Result<bool, SessionError> {
            let mut status: libc::siginfo_t = unsafe { std::mem::zeroed() };
            // WNOWAIT observes exit without releasing the PID. The existing group
            // kill must still run before wait reaps this child, even after clean EOF.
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
            Err(SessionError::TerminationFailed)
        }

        pub(crate) fn stop_child(&self) -> Result<(), SessionError> {
            let mut owned = self
                .child
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            let Some(child) = owned.as_mut() else {
                return Ok(());
            };
            // The live Child reserves its PID until wait completes.
            let group_killed = unsafe { libc::killpg(child.id() as libc::pid_t, libc::SIGKILL) };
            let group_failed = group_killed != 0
                && std::io::Error::last_os_error().raw_os_error() != Some(libc::ESRCH);
            let _ = child.kill();
            let deadline = Instant::now() + FORCED_REAP_TIMEOUT;
            while !Self::child_exit_observed(child)? {
                if Instant::now() >= deadline {
                    return Err(SessionError::TerminationFailed);
                }
                std::thread::sleep(Duration::from_millis(5));
            }
            // Exit was observed without reaping under this same ownership lock.
            // wait now consumes a known terminal status rather than awaiting exit.
            loop {
                match child.wait() {
                    Ok(_) => break,
                    Err(error)
                        if error.kind() == std::io::ErrorKind::Interrupted
                            && Instant::now() < deadline =>
                    {
                        continue;
                    }
                    Err(_) => return Err(SessionError::TerminationFailed),
                }
            }
            owned.take();
            if group_failed {
                Err(SessionError::TerminationFailed)
            } else {
                Ok(())
            }
        }
    }

    pub(crate) fn absolute_normal_path(path: &Path) -> bool {
        path.is_absolute()
            && !path.components().any(|part| {
                matches!(
                    part,
                    std::path::Component::ParentDir | std::path::Component::CurDir
                )
            })
    }

    struct OwnedProcess {
        control: Arc<ProcessControl>,
        input: Option<ChildStdin>,
        lines: Option<Receiver<Line>>,
        reader: Option<JoinHandle<()>>,
        reader_stop: Arc<AtomicBool>,
    }

    impl OwnedProcess {
        #[cfg(test)]
        fn start(mut command: Command) -> Result<Self, SessionError> {
            Self::start_controlled(&mut command, Arc::default())
        }

        /// Starts the app-server. The version check before it does not contact the provider.
        fn start_provider(
            command: &mut Command,
            control: Arc<ProcessControl>,
        ) -> Result<Self, SessionError> {
            let owner = Arc::clone(&control);
            Self::start_gated(command, control, owner.launch_gate.get().map(Box::as_ref))
        }

        fn start_controlled(
            command: &mut Command,
            control: Arc<ProcessControl>,
        ) -> Result<Self, SessionError> {
            Self::start_gated(command, control, None)
        }

        fn start_gated(
            command: &mut Command,
            control: Arc<ProcessControl>,
            gate: Option<&dyn LaunchGate>,
        ) -> Result<Self, SessionError> {
            control.check_cancelled()?;
            if gate.is_some_and(|gate| !gate.allow()) {
                return Err(SessionError::Cancelled);
            }
            let mut child = command
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .spawn()
                .map_err(|_| SessionError::StartFailed)?;
            if let Some(gate) = gate {
                gate.launched();
            }
            let input = child.stdin.take();
            let output = child.stdout.take();
            *control
                .child
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(child);
            let mut process = Self {
                control,
                input,
                lines: None,
                reader: None,
                reader_stop: Arc::default(),
            };
            process.control.check_cancelled()?;
            let output = output.ok_or(SessionError::TransportFailed)?;
            use std::os::fd::AsRawFd;
            // The pipe descriptor stays alive through both fcntl calls.
            let flags = unsafe { libc::fcntl(output.as_raw_fd(), libc::F_GETFL) };
            if flags < 0
                || unsafe {
                    libc::fcntl(output.as_raw_fd(), libc::F_SETFL, flags | libc::O_NONBLOCK)
                } < 0
            {
                return Err(SessionError::TransportFailed);
            }
            let (sender, receiver) = mpsc::sync_channel(1);
            process.lines = Some(receiver);
            let reader_stop = Arc::clone(&process.reader_stop);
            process.reader = Some(
                std::thread::Builder::new()
                    .name("openusage-provider-stdio".into())
                    .spawn(move || {
                        let mut reader = BufReader::new(output);
                        loop {
                            let line = read_live_line(&mut reader, &reader_stop);
                            let finished = line.is_err();
                            if sender.send(line).is_err() || finished {
                                break;
                            }
                        }
                    })
                    .map_err(|_| SessionError::StartFailed)?,
            );
            Ok(process)
        }

        fn send(&mut self, bytes: &[u8]) -> Result<(), SessionError> {
            self.control.check_cancelled()?;
            self.send_during_cleanup(bytes)
        }

        fn send_during_cleanup(&mut self, bytes: &[u8]) -> Result<(), SessionError> {
            // Only fixed requests and the bounded provider login ID reach this writer.
            self.input
                .as_mut()
                .ok_or(SessionError::TransportFailed)?
                .write_all(bytes)
                .map_err(|_| SessionError::TransportFailed)
        }

        fn line(&self, deadline: Instant) -> Line {
            self.line_with_cancel(deadline, true)
        }

        fn line_with_cancel(&self, deadline: Instant, cancellable: bool) -> Line {
            loop {
                if cancellable {
                    self.control.check_cancelled()?;
                }
                let remaining = deadline
                    .checked_duration_since(Instant::now())
                    .ok_or(SessionError::TimedOut)?;
                let result = self
                    .lines
                    .as_ref()
                    .ok_or(SessionError::TransportFailed)?
                    .recv_timeout(remaining.min(Duration::from_millis(100)));
                match result {
                    Ok(result) => {
                        if cancellable {
                            self.control.check_cancelled()?;
                        }
                        return result;
                    }
                    Err(mpsc::RecvTimeoutError::Timeout) => continue,
                    Err(mpsc::RecvTimeoutError::Disconnected) => {
                        return Err(SessionError::UnexpectedExit);
                    }
                }
            }
        }

        fn response(&self, id: u32, timeout: Duration) -> Line {
            self.response_routed(id, Instant::now() + timeout, true, |_| Ok(()))
        }

        fn response_routed(
            &self,
            id: u32,
            deadline: Instant,
            cancellable: bool,
            mut notification: impl FnMut(Zeroizing<Vec<u8>>) -> Result<(), SessionError>,
        ) -> Line {
            let mut received = 0;
            for _ in 0..=MAX_NOTIFICATIONS {
                let bytes = self.line_with_cancel(deadline, cancellable)?;
                received += bytes.len();
                if received > MAX_RESPONSE_BYTES {
                    return Err(SessionError::NotificationLimit);
                }
                #[derive(Deserialize)]
                struct Route {
                    #[serde(default, deserialize_with = "present_id")]
                    id: Option<u32>,
                    method: Option<String>,
                }
                fn present_id<'de, D: serde::Deserializer<'de>>(
                    deserializer: D,
                ) -> Result<Option<u32>, D::Error> {
                    u32::deserialize(deserializer).map(Some)
                }
                let route: Route =
                    serde_json::from_slice(&bytes).map_err(|_| ProtocolError::InvalidMessage)?;
                match (route.id, route.method.as_deref()) {
                    (Some(received), None) if received == id => return Ok(bytes),
                    (Some(_), _) => return Err(ProtocolError::MismatchedRequest.into()),
                    (None, Some(method)) => {
                        crate::validate_text(method, 128)?;
                        notification(bytes)?;
                    }
                    _ => return Err(ProtocolError::InvalidMessage.into()),
                }
            }
            Err(SessionError::NotificationLimit)
        }

        fn stop(&mut self) -> Result<(), SessionError> {
            // Stdio EOF lets the official provider return normally and drop its
            // temporary helper guards. A signal would skip those destructors.
            self.input.take();
            let deadline = Instant::now() + EOF_SHUTDOWN_TIMEOUT;
            while self.control.check_cancelled().is_ok() && Instant::now() < deadline {
                // Keep the reader live while the provider flushes shutdown output.
                // Values remain zeroizing buffers and are never logged or retained.
                let mut drained = false;
                for _ in 0..MAX_NOTIFICATIONS {
                    if self
                        .lines
                        .as_ref()
                        .is_none_or(|lines| lines.try_recv().is_err())
                    {
                        break;
                    }
                    drained = true;
                }
                match self.control.exit_observed() {
                    Ok(true) | Err(_) => break,
                    Ok(false) if drained => std::thread::yield_now(),
                    Ok(false) => std::thread::sleep(Duration::from_millis(5)),
                }
            }
            self.reader_stop.store(true, Ordering::Release);
            self.lines.take();
            let stopped = self.control.stop_child();
            let joined = self
                .reader
                .take()
                .map(|reader| reader.join().map_err(|_| SessionError::TerminationFailed))
                .unwrap_or(Ok(()));
            stopped.and(joined)
        }

        fn id(&self) -> Result<u32, SessionError> {
            self.control
                .child
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner())
                .as_ref()
                .map(Child::id)
                .ok_or(SessionError::UnexpectedExit)
        }
    }

    impl Drop for OwnedProcess {
        fn drop(&mut self) {
            let _ = self.stop();
        }
    }

    #[cfg(test)]
    fn read_line(reader: &mut impl BufRead) -> Line {
        let mut bytes = Zeroizing::new(Vec::new());
        reader
            .take((MAX_MESSAGE_BYTES + 1) as u64)
            .read_until(b'\n', &mut bytes)
            .map_err(|_| SessionError::TransportFailed)?;
        if bytes.len() > MAX_MESSAGE_BYTES {
            return Err(ProtocolError::OversizedMessage.into());
        }
        if bytes.is_empty() {
            return Err(SessionError::UnexpectedExit);
        }
        if bytes.last() != Some(&b'\n') {
            return Err(ProtocolError::InvalidMessage.into());
        }
        Ok(bytes)
    }

    fn read_live_line(reader: &mut BufReader<ChildStdout>, stop: &AtomicBool) -> Line {
        use std::os::fd::AsRawFd;
        let mut bytes = Zeroizing::new(Vec::new());
        loop {
            if stop.load(Ordering::Acquire) {
                return Err(SessionError::Cancelled);
            }
            let remaining = MAX_MESSAGE_BYTES + 1 - bytes.len();
            let read = reader
                .by_ref()
                .take(remaining as u64)
                .read_until(b'\n', &mut bytes);
            if bytes.len() > MAX_MESSAGE_BYTES {
                return Err(ProtocolError::OversizedMessage.into());
            }
            if bytes.last() == Some(&b'\n') {
                return Ok(bytes);
            }
            match read {
                Ok(_) => {
                    return Err(if bytes.is_empty() {
                        SessionError::UnexpectedExit
                    } else {
                        ProtocolError::InvalidMessage.into()
                    });
                }
                Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
                Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                    let mut descriptor = libc::pollfd {
                        fd: reader.get_ref().as_raw_fd(),
                        events: libc::POLLIN,
                        revents: 0,
                    };
                    // poll borrows one valid descriptor and permits periodic stop checks.
                    if unsafe { libc::poll(&mut descriptor, 1, 100) } < 0
                        && std::io::Error::last_os_error().kind() != std::io::ErrorKind::Interrupted
                    {
                        return Err(SessionError::TransportFailed);
                    }
                }
                Err(_) => return Err(SessionError::TransportFailed),
            }
        }
    }

    pub(super) fn probe(executable: &Path, parent: &Path) -> Result<ProviderProbe, SessionError> {
        if !absolute_normal_path(executable) {
            return Err(SessionError::InvalidExecutable);
        }
        if !absolute_normal_path(parent) {
            return Err(SessionError::InvalidManagedDirectory);
        }
        let metadata =
            fs::symlink_metadata(executable).map_err(|_| SessionError::InvalidExecutable)?;
        if executable.canonicalize().ok().as_deref() != Some(executable)
            || !metadata.is_file()
            || metadata.file_type().is_symlink()
            || metadata.mode() & 0o111 == 0
            || metadata.mode() & 0o022 != 0
        {
            return Err(SessionError::InvalidExecutable);
        }
        let sandbox = Sandbox::new(parent)?;
        let result = probe_in_sandbox(executable, &sandbox);
        sandbox
            .root
            .close()
            .map_err(|_| SessionError::CleanupFailed)?;
        result
    }

    fn probe_in_sandbox(
        executable: &Path,
        sandbox: &Sandbox,
    ) -> Result<ProviderProbe, SessionError> {
        run_session(
            executable,
            sandbox,
            Arc::default(),
            Timeouts::default(),
            || Ok(()),
        )
    }

    pub(crate) fn check_managed(
        executable: &Path,
        home: &Path,
        credentials: Option<&LinuxCredentialBus>,
        control: Arc<ProcessControl>,
        timeouts: Timeouts,
        before_start: impl Fn() -> Result<(), SessionError>,
    ) -> Result<ProviderProbe, SessionError> {
        control.check_cancelled()?;
        let sandbox = Sandbox::with_home(home, Some(home), credentials)?;
        let result = run_session(executable, &sandbox, control, timeouts, before_start);
        sandbox
            .root
            .close()
            .map_err(|_| SessionError::CleanupFailed)?;
        result
    }

    pub(crate) fn logout_managed(
        executable: &Path,
        home: &Path,
        credentials: Option<&LinuxCredentialBus>,
        control: Arc<ProcessControl>,
        timeouts: Timeouts,
        before_start: impl Fn() -> Result<(), SessionError>,
    ) -> Result<ProviderProbe, SessionError> {
        control.check_cancelled()?;
        let sandbox = Sandbox::with_home(home, Some(home), credentials)?;
        let result = run_logout(executable, &sandbox, control, timeouts, before_start);
        sandbox
            .root
            .close()
            .map_err(|_| SessionError::CleanupFailed)?;
        result
    }

    pub(crate) fn quota_managed(
        executable: &Path,
        home: &Path,
        credentials: Option<&LinuxCredentialBus>,
        control: Arc<ProcessControl>,
        timeouts: Timeouts,
        before_start: impl Fn() -> Result<(), SessionError>,
    ) -> Result<QuotaProbe, SessionError> {
        control.check_cancelled()?;
        let sandbox = Sandbox::with_home(home, Some(home), credentials)?;
        let result = run_quota(executable, &sandbox, control, timeouts, before_start);
        sandbox
            .root
            .close()
            .map_err(|_| SessionError::CleanupFailed)?;
        result.map(|mut probe| {
            probe.completed_at = std::time::SystemTime::now();
            probe
        })
    }

    pub(crate) fn activity_managed(
        executable: &Path,
        home: &Path,
        credentials: Option<&LinuxCredentialBus>,
        control: Arc<ProcessControl>,
        timeouts: Timeouts,
        before_start: impl Fn() -> Result<(), SessionError>,
    ) -> Result<ActivityProbe, SessionError> {
        control.check_cancelled()?;
        let sandbox = Sandbox::with_home(home, Some(home), credentials)?;
        let result = run_activity(executable, &sandbox, control, timeouts, before_start);
        sandbox
            .root
            .close()
            .map_err(|_| SessionError::CleanupFailed)?;
        result.map(|mut probe| {
            probe.completed_at = std::time::SystemTime::now();
            probe
        })
    }

    pub(crate) fn collection_managed(
        executable: &Path,
        home: &Path,
        credentials: Option<&LinuxCredentialBus>,
        control: Arc<ProcessControl>,
        timeouts: Timeouts,
        before_start: impl Fn() -> Result<(), SessionError>,
    ) -> Result<CollectionProbe, SessionError> {
        control.check_cancelled()?;
        let sandbox = Sandbox::with_home(home, Some(home), credentials)?;
        let result = run_collection(executable, &sandbox, control, timeouts, before_start);
        sandbox
            .root
            .close()
            .map_err(|_| SessionError::CleanupFailed)?;
        result.map(|mut probe| {
            probe.completed_at = std::time::SystemTime::now();
            probe
        })
    }

    pub(crate) fn login_managed(
        executable: &Path,
        home: &Path,
        credentials: Option<&LinuxCredentialBus>,
        control: Arc<ProcessControl>,
        timeouts: Timeouts,
        before_start: impl Fn() -> Result<(), SessionError>,
        prompt: impl FnOnce(crate::DeviceLoginPrompt) -> Result<(), SessionError>,
    ) -> Result<ProviderProbe, SessionError> {
        control.check_cancelled()?;
        let sandbox = Sandbox::with_home(home, Some(home), credentials)?;
        let result = run_login_flow(
            executable,
            &sandbox,
            control,
            timeouts,
            crate::LoginFlow::DeviceCode,
            before_start,
            prompt,
        );
        sandbox
            .root
            .close()
            .map_err(|_| SessionError::CleanupFailed)?;
        result
    }

    /// Serializes Codex browser logins on loopback port 1455 (OU-ACCT-005).
    /// Fails closed with `LoginPortBusy` if another process already holds port 1455.
    pub(crate) fn login_browser_managed(
        executable: &Path,
        home: &Path,
        credentials: Option<&LinuxCredentialBus>,
        control: Arc<ProcessControl>,
        timeouts: Timeouts,
        before_start: impl Fn() -> Result<(), SessionError>,
        prompt: impl FnOnce(crate::DeviceLoginPrompt) -> Result<(), SessionError>,
    ) -> Result<ProviderProbe, SessionError> {
        static PORT_1455_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
        let _port_guard = PORT_1455_LOCK
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        control.check_cancelled()?;
        match std::net::TcpListener::bind(("127.0.0.1", 1455)) {
            Ok(probe) => drop(probe),
            Err(error) if error.kind() == std::io::ErrorKind::AddrInUse => {
                return Err(SessionError::LoginPortBusy);
            }
            Err(_) => return Err(SessionError::LoginPortBusy),
        }
        let sandbox = Sandbox::with_home(home, Some(home), credentials)?;
        let result = run_login_flow(
            executable,
            &sandbox,
            control,
            timeouts,
            crate::LoginFlow::Browser,
            before_start,
            prompt,
        );
        sandbox
            .root
            .close()
            .map_err(|_| SessionError::CleanupFailed)?;
        result
    }

    fn run_session(
        executable: &Path,
        sandbox: &Sandbox,
        control: Arc<ProcessControl>,
        timeouts: Timeouts,
        before_start: impl Fn() -> Result<(), SessionError>,
    ) -> Result<ProviderProbe, SessionError> {
        let (mut process, server) =
            start_initialized(executable, sandbox, control, timeouts, before_start)?;
        let process_id = process.id()?;
        let result = (|| {
            process.send(&Request::account_read(2).to_line()?)?;
            let account = parse_account(&process.response(2, timeouts.read)?, 2)?;
            Ok(ProviderProbe {
                server,
                account,
                version: TESTED_PROVIDER_VERSION,
                process_id,
            })
        })();
        process.stop()?;
        result
    }

    fn run_logout(
        executable: &Path,
        sandbox: &Sandbox,
        control: Arc<ProcessControl>,
        timeouts: Timeouts,
        before_start: impl Fn() -> Result<(), SessionError>,
    ) -> Result<ProviderProbe, SessionError> {
        let (mut process, server) =
            start_initialized(executable, sandbox, control, timeouts, before_start)?;
        let process_id = process.id()?;
        let result = (|| {
            // The pinned provider may attempt bounded server revocation before local
            // cleanup. No OpenUsage code reads or deletes provider credentials.
            let deadline = Instant::now() + timeouts.read;
            process.send(&Request::logout(3, true)?.to_line()?)?;
            let reply = process.response_routed(3, deadline, true, |bytes| {
                logout_notification(&bytes, false)
            })?;
            crate::parse_logout(&reply, 3)?;
            process.send(&Request::account_read(4).to_line()?)?;
            let reply = process
                .response_routed(4, deadline, true, |bytes| logout_notification(&bytes, true))?;
            let account = parse_account(&reply, 4)?;
            if account.authentication != crate::AccountAuth::AuthenticationRequired {
                return Err(ProtocolError::AccountChanged.into());
            }
            Ok(ProviderProbe {
                server,
                account,
                version: TESTED_PROVIDER_VERSION,
                process_id,
            })
        })();
        process.stop()?;
        result
    }

    fn logout_notification(bytes: &[u8], acknowledged: bool) -> Result<(), SessionError> {
        #[derive(Deserialize)]
        struct Route {
            method: String,
        }
        let route: Route =
            serde_json::from_slice(bytes).map_err(|_| ProtocolError::InvalidMessage)?;
        if route.method != "account/updated" {
            return Ok(());
        }
        #[derive(Deserialize)]
        #[serde(deny_unknown_fields)]
        struct Notice {
            method: String,
            params: Params,
            #[serde(rename = "emittedAtMs")]
            _emitted_at_ms: Option<i64>,
        }
        #[derive(Deserialize)]
        #[serde(deny_unknown_fields, rename_all = "camelCase")]
        struct Params {
            auth_mode: Option<String>,
            plan_type: Option<String>,
        }
        let notice: Notice =
            serde_json::from_slice(bytes).map_err(|_| ProtocolError::InvalidMessage)?;
        if notice.method != "account/updated" {
            return Err(ProtocolError::InvalidMessage.into());
        }
        if let Some(mode) = &notice.params.auth_mode {
            crate::validate_text(mode, 64)?;
        }
        if let Some(plan) = &notice.params.plan_type {
            crate::validate_text(plan, 64)?;
        }
        if acknowledged && (notice.params.auth_mode.is_some() || notice.params.plan_type.is_some())
        {
            return Err(ProtocolError::AccountChanged.into());
        }
        Ok(())
    }

    fn run_quota(
        executable: &Path,
        sandbox: &Sandbox,
        control: Arc<ProcessControl>,
        timeouts: Timeouts,
        before_start: impl Fn() -> Result<(), SessionError>,
    ) -> Result<QuotaProbe, SessionError> {
        let started_at = std::time::SystemTime::now();
        let (mut process, server) =
            start_initialized(executable, sandbox, control, timeouts, before_start)?;
        let process_id = process.id()?;
        let result = (|| {
            let before = initial_account(&mut process, timeouts.read)?;
            if before.authentication == crate::AccountAuth::AuthenticationRequired
                && before.requires_openai_auth
            {
                return Err(ProtocolError::AuthenticationRequired.into());
            }
            if before.authentication != crate::AccountAuth::Chatgpt || !before.requires_openai_auth
            {
                return Err(ProtocolError::UnsupportedAuthentication.into());
            }
            if before.identity != crate::IdentityConfidence::Provisional {
                return Err(ProtocolError::AccountIdentityUnavailable.into());
            }
            process.send(&Request::rate_limits_read(3).to_line()?)?;
            let quota = crate::parse_quota(
                &process.response_routed(
                    3,
                    Instant::now() + timeouts.read,
                    true,
                    account_bound_notification,
                )?,
                3,
            )?;
            let observed_at = std::time::SystemTime::now();
            let observed_monotonic = Instant::now();
            process.send(&Request::account_read(4).to_line()?)?;
            let after = parse_account(
                &process.response_routed(
                    4,
                    Instant::now() + timeouts.read,
                    true,
                    account_bound_notification,
                )?,
                4,
            )?;
            if !same_account_description(&before, &after) {
                return Err(ProtocolError::AccountChanged.into());
            }
            Ok(QuotaProbe {
                account_evidence: before,
                started_at,
                completed_at: std::time::SystemTime::now(),
                observed_at,
                observed_monotonic,
                server,
                quota,
                version: TESTED_PROVIDER_VERSION,
                process_id,
            })
        })();
        process.stop()?;
        result
    }

    fn run_activity(
        executable: &Path,
        sandbox: &Sandbox,
        control: Arc<ProcessControl>,
        timeouts: Timeouts,
        before_start: impl Fn() -> Result<(), SessionError>,
    ) -> Result<ActivityProbe, SessionError> {
        let started_at = std::time::SystemTime::now();
        let (mut process, server) =
            start_initialized(executable, sandbox, control, timeouts, before_start)?;
        let process_id = process.id()?;
        let result = (|| {
            let before = initial_account(&mut process, timeouts.read)?;
            if before.authentication == crate::AccountAuth::AuthenticationRequired
                && before.requires_openai_auth
            {
                return Err(ProtocolError::AuthenticationRequired.into());
            }
            if before.authentication != crate::AccountAuth::Chatgpt || !before.requires_openai_auth
            {
                return Err(ProtocolError::UnsupportedAuthentication.into());
            }
            if before.identity != crate::IdentityConfidence::Provisional {
                return Err(ProtocolError::AccountIdentityUnavailable.into());
            }
            process.send(&Request::account_usage_read(3).to_line()?)?;
            let activity = crate::parse_account_usage(
                &process.response_routed(
                    3,
                    Instant::now() + timeouts.read,
                    true,
                    account_bound_notification,
                )?,
                3,
            )?;
            let observed_at = std::time::SystemTime::now();
            let observed_monotonic = Instant::now();
            process.send(&Request::account_read(4).to_line()?)?;
            let after = parse_account(
                &process.response_routed(
                    4,
                    Instant::now() + timeouts.read,
                    true,
                    account_bound_notification,
                )?,
                4,
            )?;
            if !same_account_description(&before, &after) {
                return Err(ProtocolError::AccountChanged.into());
            }
            Ok(ActivityProbe {
                account_evidence: before,
                started_at,
                completed_at: std::time::SystemTime::now(),
                observed_at,
                observed_monotonic,
                server,
                activity,
                version: TESTED_PROVIDER_VERSION,
                process_id,
            })
        })();
        process.stop()?;
        result
    }

    fn observed_capability<T>(
        value: Result<T, ProtocolError>,
    ) -> Result<Option<Observed<T>>, SessionError> {
        match value {
            Ok(value) => Ok(Some(Observed {
                value,
                observed_at: std::time::SystemTime::now(),
                observed_monotonic: Instant::now(),
            })),
            Err(ProtocolError::UnsupportedMethod) => Ok(None),
            Err(error) => Err(error.into()),
        }
    }

    fn run_collection(
        executable: &Path,
        sandbox: &Sandbox,
        control: Arc<ProcessControl>,
        timeouts: Timeouts,
        before_start: impl Fn() -> Result<(), SessionError>,
    ) -> Result<CollectionProbe, SessionError> {
        let started_at = std::time::SystemTime::now();
        let (mut process, server) =
            start_initialized(executable, sandbox, control, timeouts, before_start)?;
        let process_id = process.id()?;
        let result = (|| {
            let before = initial_account(&mut process, timeouts.read)?;
            if before.authentication == crate::AccountAuth::AuthenticationRequired
                && before.requires_openai_auth
            {
                return Err(ProtocolError::AuthenticationRequired.into());
            }
            if before.authentication != crate::AccountAuth::Chatgpt || !before.requires_openai_auth
            {
                return Err(ProtocolError::UnsupportedAuthentication.into());
            }
            if before.identity != crate::IdentityConfidence::Provisional {
                return Err(ProtocolError::AccountIdentityUnavailable.into());
            }
            process.send(&Request::rate_limits_read(3).to_line()?)?;
            let quota = observed_capability(crate::parse_quota(
                &process.response_routed(
                    3,
                    Instant::now() + timeouts.read,
                    true,
                    account_bound_notification,
                )?,
                3,
            ))?;
            process.send(&Request::account_usage_read(4).to_line()?)?;
            let activity = observed_capability(crate::parse_account_usage(
                &process.response_routed(
                    4,
                    Instant::now() + timeouts.read,
                    true,
                    account_bound_notification,
                )?,
                4,
            ))?;
            process.send(&Request::account_read(5).to_line()?)?;
            let after = parse_account(
                &process.response_routed(
                    5,
                    Instant::now() + timeouts.read,
                    true,
                    account_bound_notification,
                )?,
                5,
            )?;
            if !same_account_description(&before, &after) {
                return Err(ProtocolError::AccountChanged.into());
            }
            Ok(CollectionProbe {
                account_evidence: before,
                started_at,
                completed_at: std::time::SystemTime::now(),
                server,
                quota,
                activity,
                version: TESTED_PROVIDER_VERSION,
                process_id,
            })
        })();
        process.stop()?;
        result
    }

    // Descriptive equality detects changes; it never establishes a stable identity key.
    fn same_account_description(before: &AccountSnapshot, after: &AccountSnapshot) -> bool {
        before.authentication == after.authentication
            && before.identity == after.identity
            && before.requires_openai_auth == after.requires_openai_auth
            && before.email == after.email
            && before.plan == after.plan
    }

    fn initial_account(
        process: &mut OwnedProcess,
        timeout: Duration,
    ) -> Result<AccountSnapshot, SessionError> {
        #[derive(Deserialize)]
        #[serde(deny_unknown_fields)]
        struct StartupNotice {
            method: String,
            params: StartupState,
            #[serde(default, rename = "emittedAtMs")]
            _emitted_at_ms: Option<u64>,
        }
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase", deny_unknown_fields)]
        struct StartupState {
            auth_mode: Option<String>,
            plan_type: Option<String>,
        }
        fn observe(
            bytes: Zeroizing<Vec<u8>>,
            startup: &mut Option<StartupNotice>,
        ) -> Result<(), SessionError> {
            #[derive(Deserialize)]
            struct Method {
                method: String,
                id: Option<u32>,
            }
            let route: Method =
                serde_json::from_slice(&bytes).map_err(|_| ProtocolError::InvalidMessage)?;
            if route.id.is_some() {
                return Err(ProtocolError::MismatchedRequest.into());
            }
            if route.method == "account/updated" {
                if startup.is_some() {
                    return Err(ProtocolError::AccountChanged.into());
                }
                *startup = Some(
                    serde_json::from_slice(&bytes).map_err(|_| ProtocolError::InvalidMessage)?,
                );
                Ok(())
            } else {
                account_bound_notification(bytes)
            }
        }
        let mut startup: Option<StartupNotice> = None;
        let deadline = Instant::now() + timeout;
        process.send(&Request::account_read(2).to_line()?)?;
        let bytes =
            process.response_routed(2, deadline, true, |bytes| observe(bytes, &mut startup))?;
        let mut account = parse_account(&bytes, 2)?;
        let routing = crate::has_workspace_routing(&bytes, 2)?;
        if routing && startup.is_none() {
            // The connection snapshot and first response can arrive in either
            // order. Finish startup before requesting either measurement.
            let mut received = 0;
            for _ in 0..MAX_NOTIFICATIONS {
                let bytes = process.line_with_cancel(deadline, true)?;
                received += bytes.len();
                if received > MAX_RESPONSE_BYTES {
                    return Err(SessionError::NotificationLimit);
                }
                observe(bytes, &mut startup)?;
                if startup.is_some() {
                    break;
                }
            }
            if startup.is_none() {
                return Err(SessionError::NotificationLimit);
            }
            process.send(&Request::account_read(6).to_line()?)?;
            let fresh = process.response_routed(
                6,
                Instant::now() + timeout,
                true,
                account_bound_notification,
            )?;
            let current = parse_account(&fresh, 6)?;
            if !same_account_description(&account, &current)
                || !crate::has_workspace_routing(&fresh, 6)?
            {
                return Err(ProtocolError::AccountChanged.into());
            }
            account = current;
        }
        if let Some(notice) = startup {
            // A matching routing snapshot precedes the measurement baseline.
            // Later notices invalidate the whole read, even when fields match.
            if notice.method != "account/updated"
                || !routing
                || notice.params.auth_mode.as_deref() != Some("chatgpt")
                || account.authentication != crate::AccountAuth::Chatgpt
                || !account.requires_openai_auth
                || notice.params.plan_type != account.plan
            {
                return Err(ProtocolError::AccountChanged.into());
            }
        }
        Ok(account)
    }

    fn account_bound_notification(bytes: Zeroizing<Vec<u8>>) -> Result<(), SessionError> {
        #[derive(Deserialize)]
        struct Notice {
            method: String,
        }
        let notice: Notice =
            serde_json::from_slice(&bytes).map_err(|_| ProtocolError::InvalidMessage)?;
        if notice.method == "account/updated" {
            return Err(ProtocolError::AccountChanged.into());
        }
        // Sparse provider events never replace a full account-bound diagnostic response.
        Ok(())
    }

    fn start_initialized(
        executable: &Path,
        sandbox: &Sandbox,
        control: Arc<ProcessControl>,
        timeouts: Timeouts,
        before_start: impl Fn() -> Result<(), SessionError>,
    ) -> Result<(OwnedProcess, ServerInfo), SessionError> {
        control.check_cancelled()?;
        before_start()?;
        let mut version = sandbox.command(executable)?;
        version.arg("--version");
        let mut version = OwnedProcess::start_controlled(&mut version, Arc::clone(&control))?;
        let version_result = version.line(Instant::now() + timeouts.ready);
        version.stop()?;
        // Its Drop shares ProcessControl. Finish it before that control owns the app-server child.
        drop(version);
        if version_result?.as_slice() != b"codex-cli 0.163.0\n" {
            return Err(SessionError::UnsupportedVersion);
        }
        control.check_cancelled()?;
        before_start()?;
        let mut command = sandbox.command(executable)?;
        command.args(["app-server", "--listen", "stdio://"]);
        if sandbox.credentials.is_some() {
            command.args([
                "-c",
                "cli_auth_credentials_store=\"keyring\"",
                "-c",
                "features.secret_auth_storage=false",
            ]);
        } else {
            command.args(["-c", "cli_auth_credentials_store=\"file\""]);
        }
        for setting in CONFIG_OVERRIDES {
            command.args(["-c", setting]);
        }
        let mut process = OwnedProcess::start_provider(&mut command, control)?;
        process.send(&Request::initialize(1).to_line()?)?;
        let server = parse_initialize(
            &process.response(1, timeouts.ready)?,
            1,
            &sandbox.codex_home,
        )?;
        process.send(initialized_notification())?;
        Ok((process, server))
    }

    #[derive(Default)]
    struct LoginNotifications {
        frames: std::collections::VecDeque<Zeroizing<Vec<u8>>>,
        count: usize,
        bytes: usize,
    }

    impl LoginNotifications {
        fn retain(&mut self, bytes: Zeroizing<Vec<u8>>) -> Result<(), SessionError> {
            self.count += 1;
            self.bytes += bytes.len();
            if self.count > MAX_NOTIFICATIONS || self.bytes > MAX_RESPONSE_BYTES {
                return Err(SessionError::NotificationLimit);
            }
            #[derive(Deserialize)]
            struct Notice {
                method: String,
            }
            let notice: Notice =
                serde_json::from_slice(&bytes).map_err(|_| ProtocolError::InvalidMessage)?;
            crate::validate_text(&notice.method, 128)?;
            if notice.method == "account/login/completed" {
                self.frames.push_back(bytes);
            }
            Ok(())
        }
    }

    fn run_login_flow(
        executable: &Path,
        sandbox: &Sandbox,
        control: Arc<ProcessControl>,
        timeouts: Timeouts,
        flow: crate::LoginFlow,
        before_start: impl Fn() -> Result<(), SessionError>,
        prompt: impl FnOnce(crate::DeviceLoginPrompt) -> Result<(), SessionError>,
    ) -> Result<ProviderProbe, SessionError> {
        use crate::{LoginFlow, LoginState, parse_login_start};
        let (mut process, server) =
            start_initialized(executable, sandbox, control, timeouts, before_start)?;
        let process_id = process.id()?;
        let mut attempt = None;
        let result = (|| {
            let mut notifications = LoginNotifications::default();
            process.send(&Request::login_start(3, flow).to_line()?)?;
            let response =
                process.response_routed(3, Instant::now() + timeouts.read, true, |bytes| {
                    notifications.retain(bytes)
                })?;
            let challenge = parse_login_start(&response, 3, flow)?;
            let (pending, metadata) = match flow {
                LoginFlow::DeviceCode => challenge.into_device()?,
                LoginFlow::Browser => challenge.into_browser()?,
            };
            attempt = Some(pending);
            prompt(metadata)?;
            let deadline = Instant::now() + timeouts.login;
            let login = attempt.as_mut().ok_or(ProtocolError::InvalidMessage)?;
            loop {
                process.control.check_cancelled()?;
                if Instant::now() >= deadline {
                    return Err(SessionError::TimedOut);
                }
                if let Some(bytes) = notifications.frames.pop_front() {
                    match login.apply_completion(&bytes)? {
                        LoginState::NeedsAccountRead => break,
                        _ => return Err(ProtocolError::ProviderFailure.into()),
                    }
                }
                let bytes = process.line(deadline)?;
                // Notifications must not impersonate replies or server requests.
                #[derive(Deserialize)]
                struct Route {
                    #[serde(default, deserialize_with = "has_id")]
                    id: bool,
                }
                fn has_id<'de, D: serde::Deserializer<'de>>(
                    deserializer: D,
                ) -> Result<bool, D::Error> {
                    serde::de::IgnoredAny::deserialize(deserializer).map(|_| true)
                }
                let route: Route =
                    serde_json::from_slice(&bytes).map_err(|_| ProtocolError::InvalidMessage)?;
                if route.id {
                    return Err(ProtocolError::MismatchedRequest.into());
                }
                notifications.retain(bytes)?;
            }
            process.send(&Request::account_read(4).to_line()?)?;
            let account = parse_account(&process.response(4, timeouts.read)?, 4)?;
            if account.authentication != crate::AccountAuth::Chatgpt {
                return Err(ProtocolError::UnsupportedAuthentication.into());
            }
            Ok(ProviderProbe {
                server,
                account,
                version: TESTED_PROVIDER_VERSION,
                process_id,
            })
        })();
        if result.is_err()
            && let Some(login) = &attempt
            && login.state() == LoginState::Pending
        {
            // Cancellation ends the attempt; it does not prove that provider credentials were removed.
            // Ignore provider text and always stop/reap the owned process after this bounded request.
            if let Ok(request) = login
                .cancel_request(5)
                .and_then(|request| request.to_line())
                && process.send_during_cleanup(&request).is_ok()
            {
                let _ =
                    process.response_routed(5, Instant::now() + CANCEL_TIMEOUT, false, |_| Ok(()));
            }
        }
        process.stop()?;
        result
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use std::io::Cursor;

        #[test]
        fn synthetic_reader_rejects_oversized_and_unterminated_frames() {
            assert_eq!(
                read_line(&mut Cursor::new(vec![b'x'; MAX_MESSAGE_BYTES + 1])),
                Err(ProtocolError::OversizedMessage.into())
            );
            assert_eq!(
                read_line(&mut Cursor::new(b"{\"id\":1}")),
                Err(ProtocolError::InvalidMessage.into())
            );
        }

        #[test]
        fn synthetic_routes_reject_mismatched_ids_notification_floods_and_expired_deadlines() {
            let (sender, receiver) = mpsc::channel();
            sender
                .send(Ok(Zeroizing::new(b"{\"id\":9,\"result\":{}}\n".to_vec())))
                .unwrap();
            let mut process = OwnedProcess {
                control: Arc::default(),
                input: None,
                lines: Some(receiver),
                reader: None,
                reader_stop: Arc::default(),
            };
            assert_eq!(
                process.response(1, READY_TIMEOUT),
                Err(ProtocolError::MismatchedRequest.into())
            );
            assert_eq!(
                process.line(Instant::now() - Duration::from_secs(1)),
                Err(SessionError::TimedOut)
            );
            let (sender, receiver) = mpsc::channel();
            for _ in 0..=MAX_NOTIFICATIONS {
                sender
                    .send(Ok(Zeroizing::new(
                        b"{\"method\":\"account/updated\",\"params\":{}}\n".to_vec(),
                    )))
                    .unwrap();
            }
            process.lines = Some(receiver);
            assert_eq!(
                process.response(1, READY_TIMEOUT),
                Err(SessionError::NotificationLimit)
            );
        }

        #[test]
        fn synthetic_unrelated_notification_does_not_replace_the_pending_response() {
            let (sender, receiver) = mpsc::channel();
            sender
                .send(Ok(Zeroizing::new(
                    b"{\"method\":\"remoteControl/status/changed\",\"params\":{},\"emittedAtMs\":0}\n".to_vec(),
                )))
                .unwrap();
            let response =
                b"{\"id\":2,\"result\":{\"account\":null,\"requiresOpenaiAuth\":true}}\n";
            sender.send(Ok(Zeroizing::new(response.to_vec()))).unwrap();
            let process = OwnedProcess {
                control: Arc::default(),
                input: None,
                lines: Some(receiver),
                reader: None,
                reader_stop: Arc::default(),
            };
            assert_eq!(
                process.response(2, READY_TIMEOUT).unwrap().as_slice(),
                response
            );
        }

        #[test]
        fn stdio_eof_allows_cleanup_and_drains_shutdown_output_before_reaping() {
            let temporary = tempfile::tempdir().unwrap();
            let marker = temporary.path().join("clean-exit");
            let mut command = Command::new("/usr/bin/python3");
            command
                .args([
                    "-c",
                    r#"import pathlib,sys
print('ready', flush=True)
sys.stdin.read()
for _ in range(256):
    print('shutdown output'*200, flush=True)
pathlib.Path(sys.argv[1]).write_text('clean')
"#,
                ])
                .arg(&marker)
                .env_clear()
                .process_group(0);
            let mut process = OwnedProcess::start(command).unwrap();
            let id = process.id().unwrap() as libc::pid_t;
            assert_eq!(
                process
                    .line(Instant::now() + Duration::from_secs(5))
                    .unwrap()
                    .as_slice(),
                b"ready\n"
            );
            process.stop().unwrap();
            assert_eq!(fs::read_to_string(marker).unwrap(), "clean");
            assert_eq!(unsafe { libc::kill(id, 0) }, -1);
            assert!(!process.control.has_child());
        }

        #[test]
        fn stdio_eof_hang_is_bounded_and_cancellation_skips_the_grace_period() {
            for cancelled in [false, true] {
                let mut command = Command::new("/bin/sleep");
                command.arg("60").env_clear().process_group(0);
                let mut process = OwnedProcess::start(command).unwrap();
                let id = process.id().unwrap() as libc::pid_t;
                if cancelled {
                    process.control.request_cancel();
                }
                let started = Instant::now();
                process.stop().unwrap();
                assert!(started.elapsed() < Duration::from_secs(3));
                if cancelled {
                    assert!(started.elapsed() < EOF_SHUTDOWN_TIMEOUT);
                }
                assert_eq!(unsafe { libc::kill(id, 0) }, -1);
                assert_eq!(unsafe { libc::killpg(id, 0) }, -1);
                assert!(!process.control.has_child());
            }
        }

        #[test]
        fn synthetic_child_timeout_terminates_and_reaps_the_owned_process_group() {
            let mut command = Command::new("/bin/sleep");
            command.arg("60").env_clear().process_group(0);
            let process = OwnedProcess::start(command).unwrap();
            let id = process.id().unwrap() as libc::pid_t;
            assert_eq!(
                process.line(Instant::now() + Duration::from_millis(20)),
                Err(SessionError::TimedOut)
            );
            drop(process);
            // kill with signal0 only checks process/group existence and sends no signal.
            assert_eq!(unsafe { libc::kill(id, 0) }, -1);
            assert_eq!(
                std::io::Error::last_os_error().raw_os_error(),
                Some(libc::ESRCH)
            );
            assert_eq!(unsafe { libc::killpg(id, 0) }, -1);
            assert_eq!(
                std::io::Error::last_os_error().raw_os_error(),
                Some(libc::ESRCH)
            );
        }

        #[test]
        fn synthetic_cleanup_fault_is_reported_after_reaping_the_child() {
            use std::os::unix::fs::PermissionsExt;

            let temporary = tempfile::tempdir().unwrap();
            let parent = temporary.path().join("managed");
            fs::create_dir(&parent).unwrap();
            fs::set_permissions(&parent, fs::Permissions::from_mode(0o700)).unwrap();
            let parent = parent.canonicalize().unwrap();
            let executable = temporary.path().join("synthetic-provider");
            crate::test_executable::write(&executable, r##"#!/bin/sh
if [ "$1" = "--version" ]; then
    printf 'codex-cli 0.163.0\n'
    exit 0
fi
IFS= read -r request
printf '{"id":1,"result":{"userAgent":"synthetic cleanup fixture","codexHome":"%s","platformFamily":"unix","platformOs":"linux"}}\n' "$CODEX_HOME"
IFS= read -r notification
IFS= read -r request
printf '%s' "$$" > "$CODEX_HOME/synthetic-child-pid"
owned_root=${CODEX_HOME%/codex}
mv "$owned_root" "$owned_root-moved"
printf '{"id":2,"result":{"account":null,"requiresOpenaiAuth":true}}\n'
exec /bin/sleep 60
"##).unwrap();
            fs::set_permissions(&executable, fs::Permissions::from_mode(0o700)).unwrap();
            let executable = executable.canonicalize().unwrap();
            assert_eq!(
                probe(&executable, &parent).err(),
                Some(SessionError::CleanupFailed)
            );
            let entries: Vec<_> = fs::read_dir(&parent).unwrap().collect();
            assert_eq!(entries.len(), 1);
            let moved_home = entries[0].as_ref().unwrap().path().join("codex");
            let pid: libc::pid_t = fs::read_to_string(moved_home.join("synthetic-child-pid"))
                .unwrap()
                .parse()
                .unwrap();
            // Signal0 checks only this fixture's recorded child identity.
            assert_eq!(unsafe { libc::kill(pid, 0) }, -1);
            assert_eq!(
                std::io::Error::last_os_error().raw_os_error(),
                Some(libc::ESRCH)
            );
        }

        #[test]
        fn browser_login_reports_busy_port_1455_without_spawning_codex() {
            use std::os::unix::fs::PermissionsExt;
            // F10 / OU-ACCT-005: hold loopback port 1455 with a stub listener (or use an already
            // occupied host listener) and verify login_browser_managed fails closed with LoginPortBusy.
            let _listener = std::net::TcpListener::bind(("127.0.0.1", 1455)).ok();
            let dir = tempfile::tempdir().unwrap();
            let home = dir.path().join("codex-home");
            fs::create_dir_all(&home).unwrap();
            fs::set_permissions(&home, fs::Permissions::from_mode(0o700)).unwrap();
            let sentinel = dir.path().join("codex-was-spawned");
            let script = dir.path().join("stub-codex.sh");
            fs::write(
                &script,
                format!("#!/bin/sh\ntouch {}\n", sentinel.display()),
            )
            .unwrap();
            fs::set_permissions(&script, fs::Permissions::from_mode(0o700)).unwrap();
            let err = login_browser_managed(
                &script,
                &home,
                None,
                Arc::new(ProcessControl::default()),
                Timeouts::default(),
                || Ok(()),
                |_| Ok(()),
            )
            .err()
            .expect("expected LoginPortBusy");
            assert_eq!(err, SessionError::LoginPortBusy);
            assert!(!sentinel.exists());
        }
    }
}
