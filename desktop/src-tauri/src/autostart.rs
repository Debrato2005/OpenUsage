//! Start at login (OU-MON-017). Off by default. Linux uses an XDG autostart entry that starts
//! OpenUsage in the tray. The entry is written and removed only by this module.
#[cfg(target_os = "linux")]
use openusage_desktop::instance::BACKGROUND;
use openusage_desktop::workspace::CommandError;
use tauri::AppHandle;

#[cfg(target_os = "linux")]
const ENTRY: &str = "app.openusage.desktop.desktop";
#[cfg(target_os = "linux")]
const MARKER: &str = "X-OpenUsage-Autostart=1";
#[cfg(target_os = "linux")]
const LAUNCHER_MARKER: &str = "X-OpenUsage-Launcher=1";

/// Ensures an app-launcher `.desktop` entry exists on first launch after npm install (OU-DIST-011).
/// Never overwrites an entry written by the user or a distro package.
pub(crate) fn ensure_launcher_entry(app: &AppHandle) {
    #[cfg(target_os = "linux")]
    {
        use std::io::Write;
        use tauri::Manager;
        let Ok(data_dir) = app.path().data_dir() else {
            return;
        };
        let path = data_dir.join("applications").join(ENTRY);
        if let Ok(existing) = std::fs::read_to_string(&path)
            && !existing.lines().any(|line| line == LAUNCHER_MARKER)
        {
            return;
        }
        let Ok(program) = exec_line() else {
            return;
        };
        let exec = program.trim_end_matches(&format!(" {BACKGROUND}"));
        let text = format!(
            "[Desktop Entry]\nType=Application\nName=OpenUsage\nComment=AI coding tool usage and limits\nExec={exec}\nTerminal=false\nCategories=Development;Utility;\n{LAUNCHER_MARKER}\n"
        );
        let Some(parent) = path.parent() else {
            return;
        };
        if std::fs::create_dir_all(parent).is_err() {
            return;
        }
        if std::fs::read_to_string(&path).ok().as_deref() == Some(text.as_str()) {
            return;
        }
        let temporary = parent.join(format!(".{ENTRY}.launcher.tmp"));
        let _ = std::fs::remove_file(&temporary);
        let mut options = std::fs::OpenOptions::new();
        {
            use std::os::unix::fs::OpenOptionsExt;
            options
                .write(true)
                .create_new(true)
                .mode(0o644)
                .custom_flags(libc::O_NOFOLLOW);
        }
        if let Ok(mut file) = options.open(&temporary)
            && file.write_all(text.as_bytes()).is_ok()
            && file.sync_all().is_ok()
        {
            let _ = std::fs::rename(&temporary, &path);
        }
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = app;
    }
}

#[cfg(target_os = "linux")]
fn entry(app: &AppHandle) -> Option<std::path::PathBuf> {
    use tauri::Manager;
    Some(app.path().config_dir().ok()?.join("autostart").join(ENTRY))
}

/// The Exec value: quoted as the Desktop Entry specification requires.
#[cfg(target_os = "linux")]
fn exec_line() -> Result<String, CommandError> {
    // An AppImage must start through its image, not the temporary mount it runs from.
    let program = std::env::var_os("APPIMAGE")
        .map(std::path::PathBuf::from)
        .or_else(|| std::env::current_exe().ok())
        .ok_or(CommandError::StorageUnavailable)?;
    let program = program.to_str().ok_or(CommandError::InvalidArguments)?;
    if program.chars().any(char::is_control) {
        return Err(CommandError::InvalidArguments);
    }
    let mut quoted = String::from('"');
    for c in program.chars() {
        if matches!(c, '"' | '`' | '$' | '\\') {
            quoted.push('\\');
        }
        quoted.push(c);
    }
    // A literal percent sign is doubled in Exec.
    Ok(format!("{}\" {BACKGROUND}", quoted.replace('%', "%%")))
}

/// None where login items are not supported by this build.
pub(crate) fn enabled(app: &AppHandle) -> Option<bool> {
    #[cfg(target_os = "linux")]
    {
        let path = entry(app)?;
        Some(
            std::fs::read_to_string(path).is_ok_and(|text| text.lines().any(|line| line == MARKER)),
        )
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = app;
        None
    }
}

pub(crate) fn set(app: &AppHandle, on: bool) -> Result<(), CommandError> {
    #[cfg(target_os = "linux")]
    {
        use std::io::Write;
        let failed = |_| CommandError::StorageUnavailable;
        let path = entry(app).ok_or(CommandError::StorageUnavailable)?;
        if !on {
            // Never delete an entry that another program or the person wrote.
            return match std::fs::read_to_string(&path) {
                Ok(text) if text.lines().any(|line| line == MARKER) => {
                    std::fs::remove_file(&path).map_err(failed)
                }
                Ok(_) => Err(CommandError::InvalidArguments),
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
                Err(_) => Err(CommandError::StorageUnavailable),
            };
        }
        let text = format!(
            "[Desktop Entry]\nType=Application\nName=OpenUsage\nExec={}\nTerminal=false\nX-GNOME-Autostart-enabled=true\n{MARKER}\n",
            exec_line()?
        );
        let parent = path.parent().ok_or(CommandError::StorageUnavailable)?;
        std::fs::create_dir_all(parent).map_err(failed)?;
        let temporary = parent.join(format!(".{ENTRY}.tmp"));
        let _ = std::fs::remove_file(&temporary);
        let mut options = std::fs::OpenOptions::new();
        {
            use std::os::unix::fs::OpenOptionsExt;
            options
                .write(true)
                .create_new(true)
                .mode(0o600)
                .custom_flags(libc::O_NOFOLLOW);
        }
        let mut file = options.open(&temporary).map_err(failed)?;
        file.write_all(text.as_bytes())
            .and_then(|_| file.sync_all())
            .map_err(failed)?;
        std::fs::rename(&temporary, &path).map_err(failed)
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (app, on);
        Err(CommandError::InvalidArguments)
    }
}
