//! One owned timer waits outside the workspace lock and exits after provider cleanup.
use crate::{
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

// Linux BOOTTIME includes suspend, like wall time, but ignores clock corrections.
#[cfg(target_os = "linux")]
fn suspend_clock() -> Option<Duration> {
    let mut time = libc::timespec {
        tv_sec: 0,
        tv_nsec: 0,
    };
    // SAFETY: time is writable for the entire call and the OS retains no pointer.
    if unsafe { libc::clock_gettime(libc::CLOCK_BOOTTIME, &mut time) } != 0 {
        return None;
    }
    Some(Duration::new(
        time.tv_sec.try_into().ok()?,
        time.tv_nsec.try_into().ok()?,
    ))
}

#[cfg(not(target_os = "linux"))]
fn suspend_clock() -> Option<Duration> {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .ok()
}

#[cfg(feature = "native-test")]
static DISPATCH_PASSES: AtomicU64 = AtomicU64::new(0);

#[cfg(feature = "native-test")]
pub(crate) fn dispatch_passes() -> u64 {
    DISPATCH_PASSES.load(Ordering::Acquire)
}

pub(crate) struct MonitoringWorker {
    stop: Arc<(AtomicBool, Mutex<bool>, Condvar)>,
    thread: Mutex<Option<JoinHandle<()>>>,
    provider: ProviderCoordinator,
}
impl MonitoringWorker {
    pub(crate) fn start(
        workspace: Arc<Mutex<Option<Workspace>>>,
        provider: ProviderCoordinator,
    ) -> Self {
        let stop = Arc::new((AtomicBool::new(false), Mutex::new(false), Condvar::new()));
        let signal = stop.clone();
        let thread = std::thread::spawn(move || {
            let mut jobs: Vec<JoinHandle<()>> = Vec::new();
            let notifications = crate::notifications::NotificationSink::default();
            let mut next_notification_check = Instant::now();
            let mut next_capture = Instant::now();
            let mut last_clock = suspend_clock();
            let mut last_mono = Instant::now();
            // Keep 10 s cadence for native-test alert timing assertions; idle builds check every 60 s.
            let check_interval = if cfg!(feature = "native-test") {
                Duration::from_secs(10)
            } else {
                Duration::from_secs(60)
            };
            while !signal.0.load(Ordering::Acquire) {
                let now = Instant::now();
                let clock = suspend_clock();
                let elapsed = clock
                    .zip(last_clock)
                    .map_or(Duration::ZERO, |(now, last)| now.saturating_sub(last));
                let mono_elapsed = now.saturating_duration_since(last_mono);
                last_clock = clock;
                last_mono = now;
                let sleep_gap = elapsed.saturating_sub(mono_elapsed);
                let woke = sleep_gap > WAKE_JUMP_THRESHOLD;
                if woke {
                    // Advance paused monotonic deadlines once and recheck overdue alerts immediately
                    // without repeating already-submitted reminders (OU-PROC-013, OU-MON-013, OU-ALERT-014/015).
                    if let Ok(mut state) = workspace.lock()
                        && let Some(workspace) = state.as_mut()
                    {
                        workspace.request_wake_recheck(sleep_gap);
                    }
                    next_notification_check = now;
                }
                if now >= next_notification_check {
                    let limit = if woke { MAX_NOTIFICATIONS_PER_WAKE } else { 1 };
                    for _ in 0..limit {
                        let claimed = workspace
                            .lock()
                            .ok()
                            .and_then(|mut state| {
                                state
                                    .as_mut()
                                    .map(|ws| ws.dispatch_next_reset_notification(&notifications))
                            })
                            .unwrap_or(false);
                        if !claimed || signal.0.load(Ordering::Acquire) {
                            break;
                        }
                    }
                    #[cfg(feature = "native-test")]
                    DISPATCH_PASSES.fetch_add(1, Ordering::Release);
                    // This reads only the local outbox. Provider polling stays unchanged.
                    next_notification_check = now + check_interval;
                }
                let (job, next_due_wait) = workspace
                    .lock()
                    .ok()
                    .map(|mut state| {
                        let Some(ws) = state.as_mut() else {
                            return (None, None);
                        };
                        if ws.driven_by_clock() {
                            return (None, None);
                        }
                        if now >= next_capture {
                            ws.consume_captures();
                            next_capture = now + Duration::from_secs(5);
                        }
                        let job = ws.next_scheduled_collection();
                        let due = job
                            .is_none()
                            .then(|| ws.next_scheduled_wait(Instant::now()))
                            .flatten();
                        (job, due)
                    })
                    .unwrap_or((None, None));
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
                    .saturating_duration_since(Instant::now())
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
    pub(crate) fn waker(&self) -> Arc<dyn Fn() + Send + Sync> {
        let stop = self.stop.clone();
        Arc::new(move || {
            *stop.1.lock().unwrap_or_else(|p| p.into_inner()) = true;
            stop.2.notify_all();
        })
    }
    pub(crate) fn wake(&self) {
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
