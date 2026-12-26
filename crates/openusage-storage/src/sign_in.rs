//! Tells the other programs of this computer that a sign-in runs (OU-FLEET-003). The app holds an
//! OS lock on one empty file for as long as the sign-in, so the state ends with the app, also after a crash.

use std::{
    fs::{File, OpenOptions, TryLockError},
    io,
    path::Path,
    time::Duration,
};

/// The lock file in the workspace folder. It holds no data.
pub const SIGN_IN_FILE: &str = ".sign-in.lock";

/// A sign-in runs until this drops.
pub struct SignInMark(#[allow(dead_code)] File);

impl SignInMark {
    pub fn hold(directory: &Path) -> io::Result<Self> {
        let mut options = OpenOptions::new();
        options.read(true).write(true).create(true).truncate(false);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600).custom_flags(libc::O_NOFOLLOW);
        }
        let file = options.open(directory.join(SIGN_IN_FILE))?;
        // A reader holds its shared lock for an instant only.
        for _ in 0..50 {
            match file.try_lock() {
                Ok(()) => return Ok(Self(file)),
                Err(TryLockError::WouldBlock) => std::thread::sleep(Duration::from_millis(2)),
                Err(TryLockError::Error(error)) => return Err(error),
            }
        }
        Err(io::ErrorKind::WouldBlock.into())
    }
}

/// The lock is shared, so two readers never take each other for a sign-in. No file means that no
/// sign-in ever ran here. A state that cannot be read counts as a sign-in, so nothing moves under one.
pub fn sign_in_active(directory: &Path) -> bool {
    match crate::open_no_follow(&directory.join(SIGN_IN_FILE), false) {
        Ok(file) => file.try_lock_shared().is_err(),
        Err(error) => error.kind() != io::ErrorKind::NotFound,
    }
}
