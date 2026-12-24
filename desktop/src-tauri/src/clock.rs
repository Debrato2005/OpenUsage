//! The clock for every limit on provider reads. It keeps counting while the computer sleeps, so a
//! stored time stays right after a wake and nothing has to move it (OU-PROC-013, OU-MON-013).
use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};

/// A time that the next program of this process can read. An `Instant` has no saved form.
#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
pub struct Moment(i64);

impl Moment {
    /// `now` comes from the clock that gave `at`.
    pub(crate) fn save(at: Instant, now: Instant) -> Self {
        let ahead = at.saturating_duration_since(now).as_millis() as i64;
        let behind = now.saturating_duration_since(at).as_millis() as i64;
        Self(boot_millis() + ahead - behind)
    }

    /// The time on the clock that gives `now`.
    pub(crate) fn restore(self, now: Instant) -> Instant {
        let ahead = self.0 - boot_millis();
        let distance = Duration::from_millis(ahead.unsigned_abs());
        let at = if ahead < 0 {
            now.checked_sub(distance)
        } else {
            now.checked_add(distance)
        };
        at.unwrap_or(now)
    }
}

fn boot_millis() -> i64 {
    since_boot().unwrap_or_default().as_millis() as i64
}

#[cfg(not(any(target_os = "linux", target_os = "macos")))]
fn since_boot() -> Option<Duration> {
    None
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
fn since_boot() -> Option<Duration> {
    #[cfg(target_os = "linux")]
    const COUNTS_SLEEP: libc::clockid_t = libc::CLOCK_BOOTTIME;
    #[cfg(target_os = "macos")]
    const COUNTS_SLEEP: libc::clockid_t = libc::CLOCK_MONOTONIC;

    let mut time = libc::timespec {
        tv_sec: 0,
        tv_nsec: 0,
    };
    // SAFETY: time is writable for the entire call and the OS retains no pointer.
    if unsafe { libc::clock_gettime(COUNTS_SLEEP, &mut time) } != 0 {
        return None;
    }
    Some(Duration::new(
        time.tv_sec.try_into().ok()?,
        time.tv_nsec.try_into().ok()?,
    ))
}

/// `Instant` stops during sleep on Linux and macOS. It keeps counting on Windows.
#[cfg(not(any(target_os = "linux", target_os = "macos")))]
pub(crate) fn now() -> Instant {
    Instant::now()
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
pub(crate) fn now() -> Instant {
    use std::sync::LazyLock;

    // One pair of readings joins the two clocks. The closest of several pairs keeps a pause of
    // this thread between the readings out of every later time.
    static JOINED: LazyLock<Option<(Instant, Duration)>> = LazyLock::new(|| {
        (0..8)
            .filter_map(|_| {
                let before = Instant::now();
                let boot = since_boot()?;
                let after = Instant::now();
                Some((after - before, (after, boot)))
            })
            .min()
            .map(|(_, pair)| pair)
    });

    JOINED
        .and_then(|(at, boot)| at.checked_add(since_boot()?.checked_sub(boot)?))
        .unwrap_or_else(Instant::now)
}
