//! One owned timer waits outside the workspace lock and exits after provider cleanup.
use crate::{
    clock,
    provider::ProviderCoordinator,
    workspace::{CommandError, Workspace},
};
#[cfg(feature = "native-test")]
use std::sync::atomic::AtomicU64;
use std::sync::{
    Arc, Condvar, Mutex,
    atomic::{AtomicBool, Ordering},
};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

const WAKE_JUMP_THRESHOLD: Duration = Duration::from_secs(60);
const MAX_NOTIFICATIONS_PER_WAKE: usize = 20;
const CAPTURE_CHECK: Duration = Duration::from_secs(5);
/// The same while no window is open (SC-063).
const CLOSED_CAPTURE_CHECK: Duration = Duration::from_secs(60);

/// Finished checks of the saved alerts.
static ALERT_CHECKS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

pub fn alert_checks() -> u64 {
    ALERT_CHECKS.load(Ordering::Acquire)
}

#[cfg(feature = "native-test")]
static DISPATCH_PASSES: AtomicU64 = AtomicU64::new(0);

#[cfg(feature = "native-test")]
pub(crate) fn dispatch_passes() -> u64 {
    DISPATCH_PASSES.load(Ordering::Acquire)
}

pub struct MonitoringWorker {
    stop: Arc<(AtomicBool, Mutex<bool>, Condvar)>,
    thread: Mutex<Option<JoinHandle<()>>>,
    provider: ProviderCoordinator,
}
impl MonitoringWorker {
    pub(crate) fn start(
        workspace: Arc<Mutex<Option<Workspace>>>,
        provider: ProviderCoordinator,
    ) -> Self {
        Self::start_checking(workspace, provider, CAPTURE_CHECK)
    }

    /// For the program that runs while no window is open.
    pub(crate) fn start_closed(
        workspace: Arc<Mutex<Option<Workspace>>>,
        provider: ProviderCoordinator,
    ) -> Self {
        Self::start_checking(workspace, provider, CLOSED_CAPTURE_CHECK)
    }

    fn start_checking(
        workspace: Arc<Mutex<Option<Workspace>>>,
        provider: ProviderCoordinator,
        capture_interval: Duration,
    ) -> Self {
        let stop = Arc::new((AtomicBool::new(false), Mutex::new(false), Condvar::new()));
        let signal = stop.clone();
        let thread = std::thread::spawn(move || {
            let mut jobs: Vec<JoinHandle<()>> = Vec::new();
            let notifications = crate::notifications::NotificationSink::default();
            let mut next_notification_check = clock::now();
            let mut next_capture = clock::now();
            let mut last_pass = clock::now();
            let mut last_awake = Instant::now();
            // Keep 10 s cadence for native-test alert timing assertions; idle builds check every 60 s.
            let check_interval = if cfg!(feature = "native-test") {
                Duration::from_secs(10)
            } else {
                Duration::from_secs(60)
            };
            while !signal.0.load(Ordering::Acquire) {
                let now = clock::now();
                let awake = Instant::now();
                let asleep = now
                    .saturating_duration_since(last_pass)
                    .saturating_sub(awake.saturating_duration_since(last_awake));
                (last_pass, last_awake) = (now, awake);
                let woke = asleep > WAKE_JUMP_THRESHOLD;
                if now >= next_notification_check {
                    let limit = if woke { MAX_NOTIFICATIONS_PER_WAKE } else { 1 };
                    for _ in 0..limit {
                        let claimed = workspace.lock().ok().and_then(|mut state| {
                            state.as_mut().and_then(Workspace::claim_next_notification)
                        });
                        let Some(claimed) = claimed else {
                            break;
                        };
                        // Deliver outside the workspace mutex so a stalled OS/D-Bus service cannot stall IPC.
                        let outcome = claimed.deliver(&notifications);
                        if let Ok(mut state) = workspace.lock()
                            && let Some(ws) = state.as_mut()
                        {
                            ws.finish_claimed_notification(claimed, outcome);
                        }
                        if signal.0.load(Ordering::Acquire) {
                            break;
                        }
                    }
                    #[cfg(feature = "native-test")]
                    DISPATCH_PASSES.fetch_add(1, Ordering::Release);
                    // This reads only the local outbox. Provider polling stays unchanged.
                    next_notification_check = now + check_interval;
                    ALERT_CHECKS.fetch_add(1, Ordering::Release);
                }
                let (device_flows, job, next_due_wait) = workspace
                    .lock()
                    .ok()
                    .map(|mut state| {
                        let Some(ws) = state.as_mut() else {
                            return (Vec::new(), None, None);
                        };
                        if ws.driven_by_clock() {
                            return (Vec::new(), None, None);
                        }
                        if now >= next_capture {
                            ws.consume_captures();
                            next_capture = now + capture_interval;
                        }
                        let device_flows = ws.claim_due_device_flows(now);
                        let job = ws.next_scheduled_collection();
                        let due = job
                            .is_none()
                            .then(|| ws.next_scheduled_wait(clock::now()))
                            .flatten();
                        (device_flows, job, due)
                    })
                    .unwrap_or((Vec::new(), None, None));
                if !device_flows.is_empty() {
                    jobs.retain(|job| !job.is_finished());
                    for flow in device_flows {
                        let state = workspace.clone();
                        let completed = signal.clone();
                        jobs.push(std::thread::spawn(move || {
                            let outcome = flow.poll();
                            if let Ok(mut guard) = state.lock()
                                && let Some(ws) = guard.as_mut()
                            {
                                let _ = ws.apply_device_flow_poll(flow, outcome, clock::now());
                            }
                            crate::tray::changed();
                            *completed.1.lock().unwrap_or_else(|p| p.into_inner()) = true;
                            completed.2.notify_one();
                        }));
                    }
                }
                if let Some(job) = job {
                    jobs.retain(|job| !job.is_finished());
                    let state = workspace.clone();
                    let completed = signal.clone();
                    jobs.push(std::thread::spawn(move || {
                        job.run(&state);
                        crate::tray::changed();
                        *completed.1.lock().unwrap_or_else(|p| p.into_inner()) = true;
                        completed.2.notify_one();
                    }));
                    continue;
                }
                let notification_wait = next_notification_check
                    .saturating_duration_since(clock::now())
                    .max(Duration::from_secs(1));
                let wait = match next_due_wait {
                    Some(due) => notification_wait.min(due.max(Duration::from_millis(250))),
                    None => notification_wait,
                };
                let wait = if next_capture > now {
                    wait.min(next_capture - now)
                } else {
                    wait
                };
                let guard = signal.1.lock().unwrap_or_else(|p| p.into_inner());
                let (mut woken, _) = signal
                    .2
                    .wait_timeout_while(guard, wait, |woken| {
                        !*woken && !signal.0.load(Ordering::Acquire)
                    })
                    .unwrap_or_else(|p| p.into_inner());
                *woken = false;
            }
            for job in jobs {
                let _ = job.join();
            }
        });
        Self {
            stop,
            thread: Mutex::new(Some(thread)),
            provider,
        }
    }
    pub fn waker(&self) -> Arc<dyn Fn() + Send + Sync> {
        let stop = self.stop.clone();
        Arc::new(move || {
            *stop.1.lock().unwrap_or_else(|p| p.into_inner()) = true;
            stop.2.notify_all();
        })
    }
    pub fn wake(&self) {
        *self.stop.1.lock().unwrap_or_else(|p| p.into_inner()) = true;
        self.stop.2.notify_all();
    }
    pub(crate) fn request_stop(&self) {
        *self.stop.1.lock().unwrap_or_else(|p| p.into_inner()) = true;
        self.stop.0.store(true, Ordering::Release);
        self.stop.2.notify_all();
    }

    pub(crate) fn close(&self) -> Result<(), CommandError> {
        self.request_stop();
        // Closing the coordinator joins owned provider workers before the timer can be joined.
        // No workspace lock is held while either kind of worker is stopped.
        let cleanup = self.provider.close();
        let thread = self.thread.lock().unwrap_or_else(|p| p.into_inner()).take();
        let joined = thread.map_or(Ok(()), |thread| {
            thread
                .join()
                .map_err(|_| CommandError::ProviderCleanupFailed)
        });
        cleanup.and(joined)
    }
}
impl Drop for MonitoringWorker {
    fn drop(&mut self) {
        let _ = self.close();
    }
}
