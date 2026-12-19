//! Removes OpenUsage desktop and CLI integrations while keeping local history (OU-DIST-012).
use crate::{CliError, Env};
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};

const LAUNCHER_ENTRY: &str = "app.openusage.desktop.desktop";
const LAUNCHER_MARKER: &str = "X-OpenUsage-Launcher=1";
const AUTOSTART_MARKER: &str = "X-OpenUsage-Autostart=1";
const HOOK_BACKUP_FILE: &str = ".openusage-claude-hook-backup.json";
const HOOK_RAW_BACKUP_FILE: &str = ".openusage-settings.raw.backup";
const HELP: &str = "Remove OpenUsage integrations without deleting local usage data.

Usage: openusage uninstall --integrations [--json]

Removes OpenUsage's launcher entry, autostart entry, and Claude Code statusLine hook
(restoring the previous settings byte for byte where recorded).
";

fn remove_if_marked(path: &Path, marker: &str) -> bool {
    let Ok(meta) = fs::symlink_metadata(path) else {
        return false;
    };
    if meta.file_type().is_symlink() || !meta.is_file() {
        return false;
    }
    let Ok(text) = fs::read_to_string(path) else {
        return false;
    };
    if !text.lines().any(|line| line == marker) {
        return false;
    }
    fs::remove_file(path).is_ok()
}

fn undo_claude_hook(home: &Path) -> bool {
    let settings_path = home.join("settings.json");
    let raw_backup = home.join(HOOK_RAW_BACKUP_FILE);
    let backup = home.join(HOOK_BACKUP_FILE);
    let Ok(meta) = fs::symlink_metadata(&settings_path) else {
        return false;
    };
    if meta.file_type().is_symlink() || !meta.is_file() {
        return false;
    }
    let Ok(bytes) = fs::read(&settings_path) else {
        return false;
    };
    let Ok(Value::Object(mut root)) = serde_json::from_slice::<Value>(&bytes) else {
        return false;
    };
    let is_ours = root
        .get("statusLine")
        .and_then(|s| s.get("command"))
        .and_then(Value::as_str)
        .is_some_and(|cmd| cmd.contains(" capture claude"));
    if !is_ours {
        return false;
    }
    let restored = if raw_backup.is_file() && !fs::symlink_metadata(&raw_backup).is_ok_and(|m| m.file_type().is_symlink()) {
        fs::read(&raw_backup).ok()
    } else {
        None
    };
    if let Some(original_bytes) = restored {
        let _ = fs::write(&settings_path, original_bytes);
    } else {
        let previous = if backup.is_file() {
            fs::read(&backup)
                .ok()
                .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
        } else {
            None
        };
        if let Some(prev) = previous {
            root.insert("statusLine".into(), prev);
        } else {
            root.remove("statusLine");
        }
        if let Ok(encoded) = serde_json::to_vec_pretty(&Value::Object(root)) {
            let _ = fs::write(&settings_path, encoded);
        }
    }
    let _ = fs::remove_file(&raw_backup);
    let _ = fs::remove_file(&backup);
    true
}

fn claude_homes(env: &Env) -> Vec<PathBuf> {
    let mut homes = Vec::new();
    if let Ok(explicit) = std::env::var("CLAUDE_CONFIG_DIR") {
        for part in explicit.split(',').filter(|p| !p.is_empty()) {
            homes.push(PathBuf::from(part));
        }
    }
    if let Some(home) = &env.home {
        homes.push(home.join(".claude"));
    }
    if let Some(workspace) = &env.workspace {
        let profiles = workspace.join("profiles");
        if let Ok(entries) = fs::read_dir(profiles) {
            for entry in entries.flatten() {
                let p = entry.path();
                if p.is_dir() {
                    homes.push(p);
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
    if let Some(dir) = data_dir {
        let launcher = dir.join("applications").join(LAUNCHER_ENTRY);
        if remove_if_marked(&launcher, LAUNCHER_MARKER) {
            removed.push(launcher.to_string_lossy().into_owned());
        }
    }
    if let Some(dir) = config_dir {
        let autostart = dir.join("autostart").join(LAUNCHER_ENTRY);
        if remove_if_marked(&autostart, AUTOSTART_MARKER) {
            removed.push(autostart.to_string_lossy().into_owned());
        }
    }
    for home in claude_homes(env) {
        if undo_claude_hook(&home) {
            removed.push(home.join("settings.json").to_string_lossy().into_owned());
        }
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
            br#"{"statusLine":{"type":"command","command":"openusage capture claude --profile default --chain /bin/echo"}}"#,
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
