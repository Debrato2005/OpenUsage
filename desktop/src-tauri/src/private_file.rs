//! Small private settings files beside `tray.v1.json`. A link, another owner, an open mode or a
//! file over the limit is refused.
use crate::workspace::{CommandError, prepare_directory};
use std::{
    fs::{self, OpenOptions},
    io::{Read, Write},
    path::Path,
};

pub(crate) fn read(directory: &Path, name: &str, limit: u64) -> Option<String> {
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        // A pipe in place of the file must not block the open.
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    let path = directory.join(name);
    if !fs::symlink_metadata(&path).ok()?.is_file() {
        return None;
    }
    let file = options.open(path).ok()?;
    let metadata = file.metadata().ok()?;
    if !metadata.is_file() || metadata.len() > limit {
        return None;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        // geteuid reads the current process identity without pointer arguments.
        if metadata.uid() != unsafe { libc::geteuid() } || metadata.mode() & 0o077 != 0 {
            return None;
        }
    }
    let mut text = String::new();
    file.take(limit).read_to_string(&mut text).ok()?;
    Some(text)
}

/// Replaces the whole file at once.
pub(crate) fn write(
    directory: &Path,
    name: &str,
    limit: u64,
    value: &impl serde::Serialize,
) -> Result<(), CommandError> {
    let failed = |_| CommandError::StorageUnavailable;
    let text = serde_json::to_vec_pretty(value).map_err(|_| CommandError::StorageUnavailable)?;
    if text.len() as u64 > limit {
        return Err(CommandError::InvalidArguments);
    }
    prepare_directory(directory)?;
    let temporary = directory.join(format!("{name}.tmp"));
    let _ = fs::remove_file(&temporary);
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600).custom_flags(libc::O_NOFOLLOW);
    }
    let mut file = options.open(&temporary).map_err(failed)?;
    file.write_all(&text)
        .and_then(|_| file.sync_all())
        .map_err(failed)?;
    fs::rename(&temporary, directory.join(name)).map_err(failed)
}
