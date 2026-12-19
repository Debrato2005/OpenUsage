//! One OpenUsage process per user session. A second launch passes its request to the running
//! process and exits: `--panel` opens the compact panel, anything else opens the dashboard.
//! Desktop shortcuts can run `openusage-desktop --panel` (WB-02) on X11 and Wayland alike.
//! The socket lives in the private XDG runtime directory, so only this user can reach it.
#[cfg(unix)]
use std::{
    io::{Read, Write},
    os::unix::net::{UnixListener, UnixStream},
    path::PathBuf,
    time::Duration,
};

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) enum Request {
    Dashboard,
    Panel,
    Background,
    TrayResume,
}

impl Request {
    pub(crate) fn from_args(args: impl Iterator<Item = String>) -> Self {
        let mut request = Self::Dashboard;
        for arg in args {
            match arg.as_str() {
                "--panel" => request = Self::Panel,
                "--tray-resume" if request == Self::Dashboard => request = Self::TrayResume,
                crate::autostart::BACKGROUND if request == Self::Dashboard => {
                    request = Self::Background
                }
                _ => {}
            }
        }
        request
    }
    #[cfg(unix)]
    fn byte(self) -> u8 {
        match self {
            Self::Dashboard => b'd',
            Self::Panel => b'p',
            Self::Background | Self::TrayResume => b'b',
        }
    }
}

#[cfg(unix)]
fn socket() -> Option<PathBuf> {
    let runtime = PathBuf::from(std::env::var_os("XDG_RUNTIME_DIR")?);
    if !runtime.is_absolute() {
        return None;
    }
    Some(runtime.join("app.openusage.desktop").join("control.sock"))
}

/// Hands the request to a running OpenUsage. True means this process should exit now.
#[cfg(unix)]
pub(crate) fn forward(request: Request) -> bool {
    let Some(path) = socket() else { return false };
    let Ok(mut stream) = UnixStream::connect(&path) else {
        return false;
    };
    let _ = stream.set_write_timeout(Some(Duration::from_secs(2)));
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
    let mut reply = [0u8; 1];
    stream.write_all(&[request.byte()]).is_ok() && stream.read_exact(&mut reply).is_ok()
}

#[cfg(not(unix))]
pub(crate) fn forward(_: Request) -> bool {
    false
}

/// Accepts requests from later launches for the life of this process.
#[cfg(unix)]
pub(crate) fn listen(app: tauri::AppHandle) {
    use std::os::unix::fs::{MetadataExt, PermissionsExt};
    let Some(path) = socket() else { return };
    let Some(parent) = path.parent() else { return };
    if std::fs::create_dir_all(parent).is_err()
        || std::fs::set_permissions(parent, std::fs::Permissions::from_mode(0o700)).is_err()
    {
        return;
    }
    // geteuid reads the current process identity without pointer arguments.
    let owner = unsafe { libc::geteuid() };
    if std::fs::symlink_metadata(parent).map_or(true, |m| {
        !m.is_dir() || m.uid() != owner || m.mode() & 0o077 != 0
    }) {
        return;
    }
    // forward() already failed, so a socket left here belongs to a process that ended.
    let _ = std::fs::remove_file(&path);
    let Ok(listener) = UnixListener::bind(&path) else {
        return;
    };
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { continue };
            let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
            let mut request = [0u8; 1];
            if stream.read_exact(&mut request).is_err() {
                continue;
            }
            match request[0] {
                b'p' => crate::tray::open_panel(&app),
                b'd' => crate::open_dashboard(&app),
                _ => {}
            }
            let _ = stream.write_all(b"k");
        }
    });
}

#[cfg(not(unix))]
pub(crate) fn listen(_: tauri::AppHandle) {}

/// Removes the socket at shutdown. The listener thread ends with the process.
pub(crate) fn close() {
    #[cfg(unix)]
    if let Some(path) = socket() {
        let _ = std::fs::remove_file(path);
    }
}

#[cfg(test)]
mod tests {
    use super::Request;
    #[test]
    fn arguments_choose_one_request() {
        let parse = |args: &[&str]| Request::from_args(args.iter().map(|a| a.to_string()));
        assert_eq!(parse(&[]), Request::Dashboard);
        assert_eq!(parse(&["--background"]), Request::Background);
        assert_eq!(parse(&["--background", "--panel"]), Request::Panel);
        assert_eq!(parse(&["--unknown"]), Request::Dashboard);
    }
}
