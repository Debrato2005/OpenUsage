//! Removes OpenUsage desktop and CLI integrations while keeping local history (OU-DIST-012).
use crate::{CliError, Env};
use openusage_storage::agent_activity::{ActivityStore, needs_restore, restore_settings};
use serde_json::{Map, Value};
use std::fs::{self, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

const LAUNCHER_ENTRY: &str = "app.openusage.desktop.desktop";
const LAUNCHER_MARKER: &str = "X-OpenUsage-Launcher=1";
const AUTOSTART_MARKER: &str = "X-OpenUsage-Autostart=1";
const HOOK_BACKUP_FILE: &str = ".openusage-claude-hook-backup.json";
const HOOK_RAW_BACKUP_FILE: &str = ".openusage-settings.raw.backup";
const APP_DIR: &str = "app.openusage.desktop";
const INSTANCE_LOCK: &str = "instance.lock";
const INSTANCE_SOCKET: &str = "control.sock";
const MAX_DESKTOP_ENTRY_BYTES: usize = 64 * 1024;
const MAX_SETTINGS_BYTES: usize = 1024 * 1024;
const HELP: &str = "Remove OpenUsage integrations without deleting local usage data.

Usage: openusage uninstall --integrations [--json]

Removes OpenUsage's launcher entry, autostart entry, and Claude Code statusLine and activity hooks
(restoring the previous settings byte for byte where recorded and unchanged, or preserving later edits).
";

fn valid_profile(id: &str) -> bool {
    id == "default" || (id.len() == 36 && id.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-'))
}

fn is_openusage_cli_token(token: &str) -> bool {
    let inner = token
        .strip_prefix('"')
        .and_then(|s| s.strip_suffix('"'))
        .unwrap_or(token);
    token == "\"$cli\"" || inner == "openusage" || inner.ends_with("/openusage")
}

fn is_openusage_hook(command: &str) -> bool {
    let needle = " capture claude --profile ";
    command.match_indices(needle).any(|(start, _)| {
        let before = &command[..start];
        let token_start = before.rfind([' ', '\'', ';']).map_or(0, |i| i + 1);
        if !is_openusage_cli_token(&before[token_start..]) {
            return false;
        }
        let rest = &command[start + needle.len()..];
        let end = rest.find([' ', '\'', ';']).unwrap_or(rest.len());
        valid_profile(&rest[..end])
    })
}

fn is_safe_chain_executable(command: &str) -> bool {
    if command.is_empty()
        || command.contains('\0')
        || command.starts_with('-')
        || command.starts_with('~')
        || command.starts_with('#')
    {
        return false;
    }
    !command.bytes().any(|b| {
        b.is_ascii_whitespace()
            || matches!(
                b,
                b'|' | b'&'
                    | b';'
                    | b'<'
                    | b'>'
                    | b'$'
                    | b'`'
                    | b'"'
                    | b'\''
                    | b'\\'
                    | b'('
                    | b')'
                    | b'*'
                    | b'?'
                    | b'['
                    | b']'
            )
    })
}

fn extract_chained_command(command: &str) -> Option<String> {
    let needle = " --chain ";
    let start = command.find(needle)? + needle.len();
    let rest = &command[start..];
    let end = rest.find([' ', '\'', ';']).unwrap_or(rest.len());
    let target = &rest[..end];
    is_safe_chain_executable(target).then(|| target.to_owned())
}

fn read_regular_capped(path: &Path, max_bytes: usize) -> Result<Vec<u8>, ()> {
    let before = fs::symlink_metadata(path).map_err(|_| ())?;
    if !before.is_file() || before.file_type().is_symlink() || before.len() > max_bytes as u64 {
        return Err(());
    }
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    {
        use std::os::unix::fs::OpenOptionsExt;
        // O_NOFOLLOW | O_NONBLOCK on Linux x86_64.
        options.custom_flags(0o400000 | 0o4000);
    }
    let mut file = options.open(path).map_err(|_| ())?;
    let after = file.metadata().map_err(|_| ())?;
    if !after.is_file() || after.len() > max_bytes as u64 {
        return Err(());
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if after.dev() != before.dev() || after.ino() != before.ino() {
            return Err(());
        }
    }
    let mut out = Vec::new();
    std::io::Read::by_ref(&mut file)
        .take((max_bytes + 1) as u64)
        .read_to_end(&mut out)
        .map_err(|_| ())?;
    if out.len() > max_bytes {
        return Err(());
    }
    Ok(out)
}

fn read_optional_regular_capped(path: &Path, max_bytes: usize) -> Result<Option<Vec<u8>>, ()> {
    match fs::symlink_metadata(path) {
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(_) => Err(()),
        Ok(_) => read_regular_capped(path, max_bytes).map(Some),
    }
}

fn write_atomic_private(path: &Path, bytes: &[u8]) -> Result<(), ()> {
    let parent = path.parent().ok_or(())?;
    let mut temp = tempfile::NamedTempFile::new_in(parent).map_err(|_| ())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = temp
            .as_file()
            .set_permissions(fs::Permissions::from_mode(0o600));
    }
    temp.write_all(bytes)
        .and_then(|()| temp.as_file().sync_all())
        .map_err(|_| ())?;
    temp.persist(path).map_err(|_| ())?;
    #[cfg(unix)]
    if let Ok(dir) = fs::File::open(parent) {
        let _ = dir.sync_all();
    }
    Ok(())
}

fn remove_regular_file(path: &Path) {
    if let Ok(meta) = fs::symlink_metadata(path)
        && meta.is_file()
        && !meta.file_type().is_symlink()
    {
        let _ = fs::remove_file(path);
    }
}

fn plan_hook_restore(
    current_root: &Map<String, Value>,
    current_cmd: &str,
    raw_backup: Option<&[u8]>,
    hook_backup: Option<&[u8]>,
) -> Result<Vec<u8>, ()> {
    let orig_obj = match raw_backup {
        None => None,
        Some(bytes) => match serde_json::from_slice::<Value>(bytes) {
            Ok(Value::Object(map)) => Some(map),
            _ => return Err(()),
        },
    };
    let hook_backup_val = match hook_backup {
        None => None,
        Some(bytes) => match serde_json::from_slice::<Value>(bytes) {
            Ok(v @ Value::Object(_)) => Some(v),
            _ => return Err(()),
        },
    };
    let raw_status = orig_obj.as_ref().and_then(|obj| obj.get("statusLine"));
    let previous_status_line = match (raw_status, hook_backup_val) {
        (Some(raw_val), Some(backup_val)) => {
            if raw_val != &backup_val {
                return Err(());
            }
            Some(raw_val.clone())
        }
        (Some(raw_val), None) => Some(raw_val.clone()),
        (None, Some(backup_val)) => {
            if orig_obj.is_some() {
                return Err(());
            }
            Some(backup_val)
        }
        (None, None) => {
            if orig_obj.is_none() && current_cmd.contains(" --chain ") {
                let target = extract_chained_command(current_cmd).ok_or(())?;
                let mut recovered = Map::new();
                recovered.insert("type".into(), Value::String("command".into()));
                recovered.insert("command".into(), Value::String(target));
                Some(Value::Object(recovered))
            } else {
                None
            }
        }
    };
    let curr_status_only_hook = current_root
        .get("statusLine")
        .and_then(Value::as_object)
        .is_some_and(|obj| {
            obj.len() == 2
                && obj.get("type").and_then(Value::as_str) == Some("command")
                && obj.get("command").and_then(Value::as_str) == Some(current_cmd)
        });
    if let (Some(raw_bytes), Some(orig)) = (raw_backup, orig_obj.as_ref())
        && curr_status_only_hook
    {
        let mut orig_other = orig.clone();
        orig_other.remove("statusLine");
        let mut curr_other = current_root.clone();
        curr_other.remove("statusLine");
        if orig_other == curr_other {
            return Ok(raw_bytes.to_vec());
        }
    }
    let mut restored = current_root.clone();
    let mut extra_status_keys = Map::new();
    if let Some(Value::Object(curr_status)) = current_root.get("statusLine") {
        for (k, v) in curr_status {
            if k != "type" && k != "command" {
                extra_status_keys.insert(k.clone(), v.clone());
            }
        }
    }
    match previous_status_line {
        Some(Value::Object(mut prev_obj)) => {
            for (k, v) in extra_status_keys {
                prev_obj.insert(k, v);
            }
            restored.insert("statusLine".into(), Value::Object(prev_obj));
        }
        Some(other) => {
            restored.insert("statusLine".into(), other);
        }
        None => {
            if extra_status_keys.is_empty() {
                restored.remove("statusLine");
            } else {
                restored.insert("statusLine".into(), Value::Object(extra_status_keys));
            }
        }
    }
    serde_json::to_vec_pretty(&Value::Object(restored)).map_err(|_| ())
}

fn remove_if_marked(path: &Path, marker: &str) -> bool {
    let Ok(Some(bytes)) = read_optional_regular_capped(path, MAX_DESKTOP_ENTRY_BYTES) else {
        return false;
    };
    let Ok(text) = std::str::from_utf8(&bytes) else {
        return false;
    };
    if !text.lines().any(|line| line == marker) {
        return false;
    }
    fs::remove_file(path).is_ok()
}

#[cfg(unix)]
fn remove_stale_instance_socket(data_dir: &Path) -> Option<PathBuf> {
    use std::os::unix::fs::FileTypeExt;
    let app_dir = data_dir.join(APP_DIR);
    let socket = app_dir.join(INSTANCE_SOCKET);
    let meta = fs::symlink_metadata(&socket).ok()?;
    if meta.file_type().is_symlink() || !meta.file_type().is_socket() {
        return None;
    }
    let lock_path = app_dir.join(INSTANCE_LOCK);
    let _lock = match fs::symlink_metadata(&lock_path) {
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => None,
        Err(_) => return None,
        Ok(lock_meta) => {
            if lock_meta.file_type().is_symlink() || !lock_meta.is_file() {
                return None;
            }
            let mut options = OpenOptions::new();
            options.write(true);
            #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
            {
                use std::os::unix::fs::OpenOptionsExt;
                // O_NOFOLLOW | O_NONBLOCK on Linux x86_64.
                options.custom_flags(0o400000 | 0o4000);
            }
            #[cfg(all(target_os = "linux", target_arch = "aarch64"))]
            {
                use std::os::unix::fs::OpenOptionsExt;
                // O_NOFOLLOW | O_NONBLOCK on Linux aarch64.
                options.custom_flags(0o100000 | 0o4000);
            }
            let file = options.open(&lock_path).ok()?;
            match file.try_lock() {
                Ok(()) => Some(file),
                Err(_) => return None,
            }
        }
    };
    let current = fs::symlink_metadata(&socket).ok()?;
    if current.file_type().is_symlink() || !current.file_type().is_socket() {
        return None;
    }
    fs::remove_file(&socket).ok()?;
    Some(socket)
}

fn undo_claude_hook(home: &Path) -> Result<bool, ()> {
    let settings_path = home.join("settings.json");
    let raw_backup_path = home.join(HOOK_RAW_BACKUP_FILE);
    let backup_path = home.join(HOOK_BACKUP_FILE);
    let Ok(bytes) = read_optional_regular_capped(&settings_path, MAX_SETTINGS_BYTES) else {
        return Ok(false);
    };
    let Some(bytes) = bytes else {
        return Ok(false);
    };
    let Ok(Value::Object(root)) = serde_json::from_slice::<Value>(&bytes) else {
        return Ok(false);
    };
    let Some(current_cmd) = root
        .get("statusLine")
        .and_then(|s| s.get("command"))
        .and_then(Value::as_str)
    else {
        return Ok(false);
    };
    if !is_openusage_hook(current_cmd) {
        return Ok(false);
    }
    let raw_backup = read_optional_regular_capped(&raw_backup_path, MAX_SETTINGS_BYTES)?;
    let hook_backup = read_optional_regular_capped(&backup_path, MAX_SETTINGS_BYTES)?;
    let restored = plan_hook_restore(
        &root,
        current_cmd,
        raw_backup.as_deref(),
        hook_backup.as_deref(),
    )?;
    write_atomic_private(&settings_path, &restored)?;
    remove_regular_file(&raw_backup_path);
    remove_regular_file(&backup_path);
    Ok(true)
}

fn claude_homes(env: &Env) -> Vec<PathBuf> {
    let mut homes = Vec::new();
    let mut push_unique = |path: PathBuf| {
        if !homes.contains(&path) {
            homes.push(path);
        }
    };
    if let Ok(explicit) = std::env::var("CLAUDE_CONFIG_DIR") {
        for part in explicit.split(',').filter(|p| !p.is_empty()) {
            let path = PathBuf::from(part);
            if path.is_absolute() {
                push_unique(path);
            }
        }
    }
    if let Some(home) = &env.home {
        push_unique(home.join(".claude"));
    }
    if let Some(workspace) = &env.workspace {
        let profiles = workspace.join("profiles");
        if let Ok(entries) = fs::read_dir(profiles) {
            for entry in entries.flatten() {
                if entry
                    .file_type()
                    .is_ok_and(|t| t.is_dir() && !t.is_symlink())
                {
                    push_unique(entry.path());
                }
            }
        }
    }
    homes
}

pub fn command(args: &[String], env: &Env) -> Result<String, CliError> {
    if args.iter().any(|a| a == "--help" || a == "-h") {
        return Ok(HELP.to_string());
    }
    let integrations = args.iter().any(|a| a == "--integrations");
    let json = args.iter().any(|a| a == "--json");
    if !integrations || args.iter().any(|a| a != "--integrations" && a != "--json") {
        return Err(CliError::usage(
            "Usage: openusage uninstall --integrations [--json]",
        ));
    }
    let data_dir = std::env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(|| env.home.as_ref().map(|h| h.join(".local/share")));
    let config_dir = std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(|| env.home.as_ref().map(|h| h.join(".config")));
    remove_with_dirs(env, data_dir.as_deref(), config_dir.as_deref(), json)
}

fn remove_with_dirs(
    env: &Env,
    data_dir: Option<&Path>,
    config_dir: Option<&Path>,
    json: bool,
) -> Result<String, CliError> {
    let mut removed = Vec::<String>::new();
    let mut failed = false;
    if let Some(dir) = data_dir {
        let launcher = dir.join("applications").join(LAUNCHER_ENTRY);
        if remove_if_marked(&launcher, LAUNCHER_MARKER) {
            removed.push(launcher.to_string_lossy().into_owned());
        }
        #[cfg(unix)]
        if let Some(socket) = remove_stale_instance_socket(dir) {
            removed.push(socket.to_string_lossy().into_owned());
        }
    }
    if let Some(dir) = config_dir {
        let autostart = dir.join("autostart").join(LAUNCHER_ENTRY);
        if remove_if_marked(&autostart, AUTOSTART_MARKER) {
            removed.push(autostart.to_string_lossy().into_owned());
        }
    }
    let activity = env.workspace.as_deref().map(ActivityStore::new);
    let mut homes = claude_homes(env);
    homes.extend(activity.as_ref().and_then(ActivityStore::tool_folder));
    for home in homes {
        let status_line = undo_claude_hook(&home);
        let events = if needs_restore(&home) {
            restore_settings(&home)
        } else {
            Ok(false)
        };
        failed |= status_line.is_err() || events.is_err();
        if status_line == Ok(true) || events == Ok(true) {
            let settings = home.join("settings.json").to_string_lossy().into_owned();
            if !removed.contains(&settings) {
                removed.push(settings);
            }
        }
    }
    if !failed && let Some(activity) = activity {
        activity.forget();
    }
    if failed {
        return Err(CliError::scan(
            "Could not safely restore Claude settings; existing settings and backups were kept.",
        ));
    }
    if json {
        return Ok(format!(
            "{}\n",
            serde_json::json!({ "removed": removed, "dataPreserved": true })
        ));
    }
    if removed.is_empty() {
        Ok("No OpenUsage integrations found. Saved data was kept.\n".into())
    } else {
        Ok(format!(
            "Removed {} integration(s). Saved data was kept.\n",
            removed.len()
        ))
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    #[test]
    fn uninstall_removes_marked_entries_and_restores_settings_byte_for_byte() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path().join("home");
        let apps = home.join(".local/share/applications");
        let auto = home.join(".config/autostart");
        let claude = home.join(".claude");
        fs::create_dir_all(&apps).unwrap();
        fs::create_dir_all(&auto).unwrap();
        fs::create_dir_all(&claude).unwrap();
        let launcher = apps.join(LAUNCHER_ENTRY);
        fs::write(&launcher, format!("[Desktop Entry]\n{LAUNCHER_MARKER}\n")).unwrap();
        let autostart = auto.join(LAUNCHER_ENTRY);
        fs::write(&autostart, format!("[Desktop Entry]\n{AUTOSTART_MARKER}\n")).unwrap();
        let original = b"{\"theme\":  \"dark\",\"statusLine\":{\"type\":\"command\",\"command\":\"/bin/echo\"}}\n";
        fs::write(claude.join(HOOK_RAW_BACKUP_FILE), original).unwrap();
        fs::write(
            claude.join("settings.json"),
            br#"{"theme":"dark","statusLine":{"type":"command","command":"openusage capture claude --profile default --chain /bin/echo"}}"#,
        )
        .unwrap();
        let env = Env {
            workspace: Some(dir.path().join("ws")),
            home: Some(home.clone()),
            ..Env::for_tests()
        };
        let out = remove_with_dirs(
            &env,
            Some(&home.join(".local/share")),
            Some(&home.join(".config")),
            true,
        )
        .unwrap();
        assert!(out.contains("\"dataPreserved\":true"));
        assert!(!launcher.exists());
        assert!(!autostart.exists());
        assert_eq!(fs::read(claude.join("settings.json")).unwrap(), original);
        assert!(!claude.join(HOOK_RAW_BACKUP_FILE).exists());
    }
}
