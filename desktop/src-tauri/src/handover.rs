//! The change between the two programs of the one OpenUsage process (SC-063). `openusage-desktop`
//! runs while a window is open and `openusage-background` runs while none is. The process replaces
//! its program with `execve`, so its ID, its exit code, the lock and the socket stay the same, and
//! the memory of the web view goes back to the system.
use crate::{
    instance::{Instance, Request, claim},
    local_logs::Schedule,
    service::Memory,
    tray::{Action, Rendered},
};
use serde::{Deserialize, Serialize};
use std::{
    fs::File,
    io::{self, Read, Seek, Write},
    os::{
        fd::{AsRawFd, FromRawFd, RawFd},
        unix::process::CommandExt,
    },
    path::{Path, PathBuf},
};

pub const WINDOW_PROGRAM: &str = "openusage-desktop";
pub const BACKGROUND_PROGRAM: &str = "openusage-background";
pub(crate) const IDENTIFIER: &str = "app.openusage.desktop";
/// The descriptors of the lock, the socket and the state, in this order.
const ARGUMENT: &str = "--handover=";

/// What the next program needs to go on where this one ends.
#[derive(Default, Deserialize, Serialize)]
pub struct State {
    /// The window that the person asked for.
    pub open: Option<Action>,
    pub login: bool,
    pub memory: Memory,
    pub tray: Option<Rendered>,
}

/// How this program starts.
pub struct Start {
    pub instance: Instance,
    pub request: Request,
    pub state: State,
    /// The process ran another program before this one.
    pub continued: bool,
}

fn folder(variable: &str, home: &str) -> PathBuf {
    std::env::var_os(variable)
        .map(PathBuf::from)
        .filter(|path| path.is_absolute())
        .or_else(|| Some(std::env::home_dir()?.join(home)))
        .unwrap_or_default()
        .join(IDENTIFIER)
}

pub fn data_folder() -> PathBuf {
    folder("XDG_DATA_HOME", ".local/share")
}

pub fn config_folder() -> PathBuf {
    folder("XDG_CONFIG_HOME", ".config")
}

/// None when the process that runs already took the request, so this one has nothing more to do.
pub fn start() -> Option<Start> {
    let mut continued = std::env::args().skip(1).find_map(|argument| {
        let list = argument.strip_prefix(ARGUMENT)?;
        let numbers: Vec<Option<RawFd>> = list.split(',').map(|fd| fd.parse().ok()).collect();
        <[Option<RawFd>; 3]>::try_from(numbers).ok()
    });
    if let Some([lock, socket, state]) = continued.take() {
        let state = state.and_then(read).unwrap_or_default();
        return Some(Start {
            instance: Instance::inherited(&data_folder(), [lock, socket]),
            request: match state.open {
                Some(Action::Panel) => Request::Panel,
                Some(Action::Dashboard) => Request::Dashboard,
                _ => Request::Background,
            },
            state,
            continued: true,
        });
    }
    let request = Request::from_args(std::env::args().skip(1));
    let instance = match claim(&data_folder(), request) {
        Ok(instance) => instance?,
        Err(error) if error.kind() == io::ErrorKind::TimedOut => {
            eprintln!("OpenUsage already runs but does not answer.");
            std::process::exit(1);
        }
        Err(_) => Instance::unlocked(),
    };
    let login = request == Request::Background;
    let mut state = State {
        login,
        ..State::default()
    };
    state.memory.scans = login.then(Schedule::after_login);
    Some(Start {
        instance,
        request,
        state,
        continued: false,
    })
}

fn read(fd: RawFd) -> Option<State> {
    // SAFETY: the last program left this descriptor open for this one.
    let mut file = unsafe { File::from_raw_fd(fd) };
    let mut text = Vec::new();
    file.read_to_end(&mut text).ok()?;
    serde_json::from_slice(&text).ok()
}

/// A file without a name in memory. The state can hold account IDs, so it never goes to the disk.
fn write(state: &State) -> io::Result<File> {
    // SAFETY: the name is a constant C string and the new descriptor has no other owner.
    let mut file = unsafe {
        let fd = libc::memfd_create(c"openusage-state".as_ptr(), libc::MFD_CLOEXEC);
        if fd < 0 {
            return Err(io::Error::last_os_error());
        }
        File::from_raw_fd(fd)
    };
    file.write_all(&serde_json::to_vec(state)?)?;
    file.rewind()?;
    Ok(file)
}

/// The program beside this one.
pub fn program(name: &str) -> Option<PathBuf> {
    let path = std::env::current_exe().ok()?.with_file_name(name);
    path.is_file().then_some(path)
}

/// Replaces the program of this process. It returns only when that fails. The caller has ended
/// the workers and closed the storage.
pub fn replace(program: &Path, instance: &Instance, state: &State) -> io::Error {
    let file = match write(state) {
        Ok(file) => file,
        Err(error) => return error,
    };
    let [lock, socket] = instance.descriptors();
    let kept = [lock, socket, Some(file.as_raw_fd())];
    // GTK and the web view open some descriptors that would stay open in the next program.
    if let Ok(open) = std::fs::read_dir("/proc/self/fd") {
        let open: Vec<RawFd> = open
            .flatten()
            .filter_map(|entry| entry.file_name().to_str()?.parse().ok())
            .collect();
        for fd in open.into_iter().filter(|fd| *fd > 2) {
            let flags = if kept.contains(&Some(fd)) {
                0
            } else {
                libc::FD_CLOEXEC
            };
            // SAFETY: this changes only a flag of a descriptor. A closed one gives an error.
            unsafe { libc::fcntl(fd, libc::F_SETFD, flags) };
        }
    }
    let list = kept.map(|fd| fd.map_or_else(|| "-".into(), |fd| fd.to_string()));
    std::process::Command::new(program)
        .arg(format!("{ARGUMENT}{}", list.join(",")))
        .exec()
}

/// Ends the process at once, without the exit handlers of the C libraries. One of them frees the
/// tables of OpenSSL, and a request that still runs on another thread then crashes (OU-UI-022).
/// The caller has closed the storage.
pub fn end(code: i32) -> ! {
    let _ = io::stdout().flush();
    // SAFETY: _exit accepts any code and does not return.
    unsafe { libc::_exit(code) }
}

/// Process IDs of the direct children of this process, finished or not.
fn direct_children() -> Vec<i32> {
    let Ok(tasks) = std::fs::read_dir("/proc/self/task") else {
        return Vec::new();
    };
    tasks
        .flatten()
        .filter_map(|task| std::fs::read_to_string(task.path().join("children")).ok())
        .flat_map(|children| {
            children
                .split_whitespace()
                .filter_map(|raw| raw.parse().ok())
                .collect::<Vec<_>>()
        })
        .collect()
}

/// Collects every child that `execve` handed over from the previous process image. Only a parent
/// can collect a finished child and the code that watched these ended with that image, so each
/// close to the tray would leave more dead processes until Quit (OU-NFR-017).
/// Call this before anything else starts a child.
pub fn collect_inherited_children() {
    for pid in direct_children() {
        std::thread::spawn(move || {
            // SAFETY: waitpid accepts a null status pointer. `pid` stays our child until collected.
            while unsafe { libc::waitpid(pid, std::ptr::null_mut(), 0) } == -1
                && std::io::Error::last_os_error().kind() == std::io::ErrorKind::Interrupted
            {
            }
        });
    }
}

/// Terminates direct `WebKit*` helper children before `execve` so inherited IPC sockets without
/// `O_CLOEXEC` do not keep `WebKitNetworkProcess` idling while closed to the tray (OU-NFR-017).
/// The next image collects them in `collect_inherited_children`.
pub fn terminate_owned_webkit_children() {
    let my_pid = std::process::id();
    for pid in direct_children() {
        if pid <= 1 || pid as u32 == my_pid {
            continue;
        }
        let Ok(comm) = std::fs::read_to_string(format!("/proc/{pid}/comm")) else {
            continue;
        };
        if !comm.trim_start().starts_with("WebKit") {
            continue;
        }
        // Confirm direct parent is still this process before signaling.
        let Ok(stat) = std::fs::read_to_string(format!("/proc/{pid}/stat")) else {
            continue;
        };
        let Some(after) = stat.rfind(')') else {
            continue;
        };
        let ppid = stat[after + 2..]
            .split_whitespace()
            .nth(1)
            .and_then(|s| s.parse::<u32>().ok());
        if ppid == Some(my_pid) {
            unsafe {
                libc::kill(pid, libc::SIGTERM);
            }
        }
    }
}
