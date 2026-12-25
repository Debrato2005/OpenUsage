//! One OpenUsage process per user. A second launch passes its request to the running process and
//! exits: `--panel` opens the compact panel, `--widget` opens a floating widget, `--background`
//! opens nothing and anything else opens the dashboard. Desktop shortcuts can run `openusage-desktop --panel` (WB-02) on X11 and Wayland
//! alike.
//!
//! The lock and the socket live in the data folder that both programs use, so a launch finds the
//! running process without a runtime folder. The kernel frees the lock when its process ends, also
//! after a crash. The process keeps both while it changes its program, and a launch at that moment
//! waits in the socket (OU-UI-034).

use crate::surfaces::{DEFAULT_WIDGET, valid_widget};

#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Request {
    Dashboard,
    Panel,
    /// The floating widget with this ID, which is always valid.
    Widget(String),
    Background,
}

/// A start at login. It opens no window.
pub const BACKGROUND: &str = "--background";

impl Request {
    pub fn from_args(args: impl Iterator<Item = String>) -> Self {
        let mut request = Self::Dashboard;
        let mut instance = None;
        let mut args = args.peekable();
        while let Some(arg) = args.next() {
            match arg.as_str() {
                "--panel" => request = Self::Panel,
                "--widget" => request = Self::Widget(DEFAULT_WIDGET.into()),
                "--instance" => instance = args.next_if(|id| valid_widget(id)),
                BACKGROUND if request == Self::Dashboard => request = Self::Background,
                _ => {}
            }
        }
        match (request, instance) {
            (Self::Widget(_), Some(id)) => Self::Widget(id),
            (request, _) => request,
        }
    }
}

#[cfg(target_os = "linux")]
pub use linux::{Instance, claim};

#[cfg(target_os = "linux")]
mod linux {
    use super::{Request, valid_widget};
    use std::{
        fs::{DirBuilder, File, OpenOptions},
        io::{self, Read, Write},
        os::{
            fd::{AsRawFd, FromRawFd, OwnedFd, RawFd},
            unix::{
                fs::{DirBuilderExt, MetadataExt, OpenOptionsExt},
                net::{UnixListener, UnixStream},
            },
        },
        path::{Path, PathBuf},
        sync::{
            Arc,
            atomic::{AtomicBool, Ordering},
        },
        time::{Duration, Instant},
    };

    const LOCK: &str = "instance.lock";
    const SOCKET: &str = "control.sock";
    /// Longer than a change of the program and than a slow end after Quit.
    const PATIENCE: Duration = Duration::from_secs(30);
    const RETRY: Duration = Duration::from_millis(50);
    const TAKEN: &[u8] = b"k";

    /// Proof that this process is the only OpenUsage of this user.
    pub struct Instance {
        lock: Option<File>,
        listener: Option<UnixListener>,
        socket: PathBuf,
        refusing: Arc<AtomicBool>,
    }

    /// The socket through an open folder, because a socket address holds only 108 bytes.
    fn address(directory: &File) -> PathBuf {
        PathBuf::from(format!("/proc/self/fd/{}", directory.as_raw_fd())).join(SOCKET)
    }

    fn private_folder(path: &Path) -> io::Result<File> {
        DirBuilder::new().recursive(true).mode(0o700).create(path)?;
        let folder = OpenOptions::new()
            .read(true)
            .custom_flags(libc::O_DIRECTORY | libc::O_NOFOLLOW)
            .open(path)?;
        // geteuid reads the current process identity without pointer arguments.
        if folder.metadata()?.uid() != unsafe { libc::geteuid() } {
            return Err(io::ErrorKind::PermissionDenied.into());
        }
        Ok(folder)
    }

    fn lock(path: &Path) -> io::Result<Option<File>> {
        let file = OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(false)
            .mode(0o600)
            .custom_flags(libc::O_NOFOLLOW)
            .open(path)?;
        match file.try_lock() {
            Ok(()) => Ok(Some(file)),
            Err(std::fs::TryLockError::WouldBlock) => Ok(None),
            Err(std::fs::TryLockError::Error(error)) => Err(error),
        }
    }

    /// One letter. A widget adds the length of its ID and the ID.
    fn encode(request: &Request) -> Vec<u8> {
        match request {
            Request::Dashboard => b"d".into(),
            Request::Panel => b"p".into(),
            Request::Background => b"b".into(),
            Request::Widget(id) => [b"w", &[id.len() as u8], id.as_bytes()].concat(),
        }
    }

    fn decode(stream: &mut impl Read) -> Option<Request> {
        let mut byte = [0u8; 1];
        stream.read_exact(&mut byte).ok()?;
        Some(match byte[0] {
            b'p' => Request::Panel,
            b'd' => Request::Dashboard,
            b'w' => {
                stream.read_exact(&mut byte).ok()?;
                let mut id = vec![0u8; byte[0].into()];
                stream.read_exact(&mut id).ok()?;
                Request::Widget(String::from_utf8(id).ok().filter(|id| valid_widget(id))?)
            }
            _ => Request::Background,
        })
    }

    fn forward(folder: &File, request: &Request, wait: Duration) -> io::Result<()> {
        let mut stream = UnixStream::connect(address(folder))?;
        stream.set_write_timeout(Some(wait))?;
        stream.set_read_timeout(Some(wait))?;
        stream.write_all(&encode(request))?;
        stream.read_exact(&mut [0])
    }

    /// Takes the place of the one process, or passes the request to it. None means that it took
    /// the request, so this process has nothing more to do.
    pub fn claim(directory: &Path, request: Request) -> io::Result<Option<Instance>> {
        let deadline = Instant::now() + PATIENCE;
        let folder = private_folder(directory)?;
        loop {
            if let Some(lock) = lock(&directory.join(LOCK))? {
                // The lock is ours, so a socket left here belongs to a process that ended.
                let _ = std::fs::remove_file(address(&folder));
                return Ok(Some(Instance {
                    lock: Some(lock),
                    listener: UnixListener::bind(address(&folder)).ok(),
                    socket: directory.join(SOCKET),
                    refusing: Arc::default(),
                }));
            }
            let left = deadline.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return Err(io::ErrorKind::TimedOut.into());
            }
            if forward(&folder, &request, left).is_ok() {
                return Ok(None);
            }
            std::thread::sleep(RETRY.min(left));
        }
    }

    impl Instance {
        /// For a folder that cannot hold the lock. The storage reports that problem to the person.
        pub fn unlocked() -> Self {
            Self {
                lock: None,
                listener: None,
                socket: PathBuf::new(),
                refusing: Arc::default(),
            }
        }

        /// Gives each request of a later launch to `take` for the life of this program. A launch
        /// whose request `take` does not accept tries again.
        pub fn serve(&self, take: impl Fn(Request) -> bool + Send + 'static) {
            let Some(listener) = self
                .listener
                .as_ref()
                .and_then(|listener| listener.try_clone().ok())
            else {
                return;
            };
            let refusing = self.refusing.clone();
            std::thread::spawn(move || {
                for stream in listener.incoming() {
                    let Ok(mut stream) = stream else { continue };
                    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
                    let Some(request) = decode(&mut stream) else {
                        continue;
                    };
                    if refusing.load(Ordering::Acquire) {
                        continue;
                    }
                    if take(request) {
                        let _ = stream.write_all(TAKEN);
                    }
                }
            });
        }

        /// A launch from now on waits for the end of this process and then starts its own.
        pub fn refuse(&self) {
            self.refusing.store(true, Ordering::Release);
            if self.listener.is_some() {
                let _ = std::fs::remove_file(&self.socket);
            }
        }

        /// The descriptors of the lock and the socket. They stay open in the next program.
        pub(crate) fn descriptors(&self) -> [Option<RawFd>; 2] {
            [
                self.lock.as_ref().map(AsRawFd::as_raw_fd),
                self.listener.as_ref().map(AsRawFd::as_raw_fd),
            ]
        }

        /// Takes over the descriptors that the last program of this process left open.
        pub(crate) fn inherited(directory: &Path, descriptors: [Option<RawFd>; 2]) -> Self {
            // SAFETY: the last program left these descriptors open for this one, and nothing else
            // in this new program knows them. A child of this program must not keep them.
            let own = |fd: RawFd| unsafe {
                libc::fcntl(fd, libc::F_SETFD, libc::FD_CLOEXEC);
                OwnedFd::from_raw_fd(fd)
            };
            let [lock, listener] = descriptors;
            Self {
                lock: lock.map(|fd| own(fd).into()),
                listener: listener.map(|fd| own(fd).into()),
                socket: directory.join(SOCKET),
                refusing: Arc::default(),
            }
        }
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
