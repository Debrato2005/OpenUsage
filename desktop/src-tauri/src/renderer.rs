mod egl;

use openusage_desktop::handover::RENDERER_KEY;
use std::{
    fs::{self, File, OpenOptions},
    os::unix::fs::{FileTypeExt, MetadataExt, OpenOptionsExt},
    path::Path,
    process::Command,
    time::{Duration, Instant},
};

pub const PROBE: &str = "--probe-wayland-dmabuf";

pub fn needs_fallback() -> bool {
    if std::env::var_os("WAYLAND_DISPLAY").is_none() || std::env::var_os(RENDERER_KEY).is_some() {
        return false;
    }
    // Keep driver crashes and initialization stalls out of the desktop process.
    let start = Instant::now();
    let Ok(mut child) = Command::new("/proc/self/exe").arg(PROBE).spawn() else {
        return true;
    };
    let fallback = loop {
        match child.try_wait() {
            Ok(Some(status)) => break !status.success(),
            Ok(None) if start.elapsed() < Duration::from_millis(1950) => {
                std::thread::sleep(Duration::from_millis(5));
            }
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                break true;
            }
        }
    };
    if std::env::var_os("G_MESSAGES_DEBUG").is_some() {
        eprintln!(
            "Wayland DMA-BUF fallback={fallback} elapsed={:?}",
            start.elapsed()
        );
    }
    fallback
}

struct Devices<'a> {
    root: &'a Path,
    synthetic: bool,
}

impl Devices<'_> {
    fn vendor(&self, name: &str) -> Option<u16> {
        let text = fs::read_to_string(
            self.root
                .join("sys/class/drm")
                .join(name)
                .join("device/vendor"),
        )
        .ok()?;
        let id = text.trim().strip_prefix("0x")?;
        let value = u16::from_str_radix(id, 16).ok()?;
        (id.len() == 4 && value != 0 && value != u16::MAX).then_some(value)
    }

    fn open(&self, name: &str) -> Option<File> {
        let suffix = name.strip_prefix("renderD")?;
        if suffix.is_empty() || !suffix.bytes().all(|c| c.is_ascii_digit()) {
            return None;
        }
        let path = self.root.join("dev/dri").join(name);
        let kind = path.symlink_metadata().ok()?.file_type();
        let valid = if self.synthetic {
            kind.is_file()
        } else {
            kind.is_char_device()
        };
        if !valid {
            return None;
        }
        let file = OpenOptions::new()
            .read(true)
            .write(true)
            .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
            .open(path)
            .ok()?;
        if !self.synthetic {
            let dev = file.metadata().ok()?.rdev();
            let expected =
                fs::read_to_string(self.root.join("sys/class/drm").join(name).join("dev")).ok()?;
            if expected.trim() != format!("{}:{}", libc::major(dev), libc::minor(dev)) {
                return None;
            }
        }
        Some(file)
    }

    fn without_observation(&self) -> bool {
        !self.root.join("dev/nvidia0").exists()
            && !self.root.join("sys/module/nvidia").exists()
            && !fs::read_dir(self.root.join("sys/class/drm")).is_ok_and(|entries| {
                entries
                    .flatten()
                    .any(|entry| self.vendor(&entry.file_name().to_string_lossy()) == Some(0x10de))
            })
            && fs::read_dir(self.root.join("dev/dri")).is_ok_and(|entries| {
                entries
                    .flatten()
                    .any(|entry| self.open(&entry.file_name().to_string_lossy()).is_some())
            })
    }

    fn check(&self, name: &str, import: impl FnOnce(File) -> bool) -> bool {
        let ok = self
            .open(name)
            .is_some_and(|file| self.vendor(name).is_some() && import(file));
        if std::env::var_os("G_MESSAGES_DEBUG").is_some() {
            eprintln!("Wayland DMA-BUF node={name} imported={ok}");
        }
        ok
    }

    #[cfg(feature = "native-test")]
    fn simulated(&self) -> bool {
        let text = match fs::read_to_string(self.root.join("dmabuf-probe")) {
            Ok(text) => text,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                return self.without_observation();
            }
            Err(_) => return false,
        };
        let mut lines = text.lines();
        let mut fields = lines.next().unwrap_or_default().split_ascii_whitespace();
        match (fields.next(), fields.next(), fields.next(), lines.next()) {
            (Some(name), Some(result), None, None) => self.check(name, |_| result == "ok"),
            _ => false,
        }
    }
}

pub fn probe() -> bool {
    #[cfg(feature = "native-test")]
    if let Some(root) = std::env::var_os("OPENUSAGE_NATIVE_GPU_ROOT") {
        let root = Path::new(&root);
        return root.is_absolute()
            && Devices {
                root,
                synthetic: true,
            }
            .simulated();
    }
    egl::probe(&Devices {
        root: Path::new("/"),
        synthetic: false,
    })
}
