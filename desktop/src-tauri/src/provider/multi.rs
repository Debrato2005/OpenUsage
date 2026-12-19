//! Multi-provider CLI runners for Claude Code, Antigravity, and Gemini CLI (SC-042).
//!
//! Credentials stay strictly inside each tool's isolated profile home (and OS keyring where the
//! vendor tool uses one). OpenUsage never reads tokens, never stores emails as verified identity,
//! never overrides `HOME` for Claude Code or Gemini CLI, and never polls Antigravity in the
//! background or calls private Google endpoints.

use crate::workspace::CommandError;
use openusage_storage::{ProfileProvider, QuotaLimit, QuotaWindow};
use serde::Serialize;
use serde_json::{Map, Value};
use std::{
    collections::HashMap,
    fs::{self, OpenOptions},
    io::{Read, Write},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{Arc, Mutex},
    thread,
    time::{Duration, Instant},
};

const MAX_JSON_BYTES: usize = 1024 * 1024;
const MAX_CAPTURE_BYTES: usize = 64 * 1024;
const HOOK_BACKUP_FILE: &str = ".openusage-claude-hook-backup.json";
const HOOK_RAW_BACKUP_FILE: &str = ".openusage-settings.raw.backup";
const CLI_TIMEOUT: Duration = Duration::from_secs(30);
const STATUS_TIMEOUT: Duration = Duration::from_secs(15);

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProviderCliStatus {
    pub profile_id: String,
    pub provider: &'static str,
    pub installed: bool,
    pub executable_path: Option<String>,
    pub cli_version: Option<String>,
    pub hook_installed: bool,
    pub hook_chained: bool,
    pub hook_blocked_reason: Option<String>,
    pub quota_supported: bool,
    pub sign_in_mode: &'static str,
    pub sign_in_command: String,
    pub last_capture_at_utc: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProviderCliLoginResult {
    pub profile_id: String,
    pub provider: &'static str,
    pub started: bool,
    pub launched_in_terminal: bool,
    pub auth_url: Option<String>,
    pub message: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProviderCliCodeResult {
    pub profile_id: String,
    pub accepted: bool,
    pub message: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ClaudeHookResult {
    pub profile_id: String,
    pub hook_installed: bool,
    pub hook_chained: bool,
    pub hook_blocked_reason: Option<String>,
}

#[derive(Clone, Debug)]
pub(crate) struct ParsedQuota {
    pub limits: Vec<QuotaLimit>,
    pub provider_version: String,
    pub observed_at_utc: String,
    pub redacted_payload: Vec<u8>,
    pub format_tag: &'static str,
}

struct ActiveCliLogin {
    child: Child,
    stdin: Option<std::process::ChildStdin>,
}

#[derive(Clone, Default)]
pub(crate) struct CliLoginRegistry(Arc<Mutex<HashMap<String, ActiveCliLogin>>>);

impl CliLoginRegistry {
    pub fn cancel(&self, profile_id: &str) -> bool {
        let mut map = self.0.lock().unwrap_or_else(|p| p.into_inner());
        let Some(mut entry) = map.remove(profile_id) else {
            return false;
        };
        drop(entry.stdin.take());
        let _ = entry.child.kill();
        let _ = entry.child.wait();
        true
    }

    pub fn submit_code(&self, profile_id: &str, code: &str) -> Result<bool, CommandError> {
        let trimmed = code.trim();
        if trimmed.is_empty()
            || trimmed.len() > 2048
            || trimmed.bytes().any(|b| b < 0x20 || b == 0x7f)
        {
            return Err(CommandError::InvalidArguments);
        }
        let mut map = self.0.lock().unwrap_or_else(|p| p.into_inner());
        let Some(entry) = map.get_mut(profile_id) else {
            return Ok(false);
        };
        let Some(stdin) = entry.stdin.as_mut() else {
            return Ok(false);
        };
        writeln!(stdin, "{trimmed}")
            .and_then(|()| stdin.flush())
            .map_err(|_| CommandError::ProviderLoginFailed)?;
        Ok(true)
    }

    fn replace(&self, profile_id: String, child: Child, stdin: Option<std::process::ChildStdin>) {
        self.cancel(&profile_id);
        let mut map = self.0.lock().unwrap_or_else(|p| p.into_inner());
        map.insert(profile_id, ActiveCliLogin { child, stdin });
    }

    pub fn close_all(&self) {
        let mut map = self.0.lock().unwrap_or_else(|p| p.into_inner());
        for (_, mut entry) in map.drain() {
            drop(entry.stdin.take());
            let _ = entry.child.kill();
            let _ = entry.child.wait();
        }
    }
}

pub(crate) fn shell_quote(value: &str) -> String {
    let mut out = String::with_capacity(value.len() + 2);
    out.push('\'');
    for ch in value.chars() {
        if ch == '\'' {
            out.push_str("'\\''");
        } else {
            out.push(ch);
        }
    }
    out.push('\'');
    out
}

pub(crate) fn sign_in_command(provider: ProfileProvider, home: &Path) -> String {
    let quoted = shell_quote(&home.to_string_lossy());
    match provider {
        ProfileProvider::Codex => format!("CODEX_HOME={quoted} codex"),
        ProfileProvider::Claude => format!("CLAUDE_CONFIG_DIR={quoted} claude auth login"),
        // agy 1.6.1 ignores ANTIGRAVITY_DATA_DIR for auth and isolates by HOME; pass both.
        ProfileProvider::Antigravity => {
            format!("HOME={quoted} ANTIGRAVITY_DATA_DIR={quoted} agy login")
        }
        ProfileProvider::Gemini => format!("GEMINI_CLI_HOME={quoted} gemini"),
    }
}

fn is_executable_file(path: &Path) -> bool {
    let Ok(meta) = fs::metadata(path) else {
        return false;
    };
    if !meta.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        meta.permissions().mode() & 0o111 != 0
    }
    #[cfg(not(unix))]
    {
        true
    }
}

pub(crate) fn find_cli(name: &str) -> Option<PathBuf> {
    if !matches!(name, "claude" | "agy" | "gemini" | "openusage") {
        return None;
    }
    if name == "openusage"
        && let Ok(current) = std::env::current_exe()
        && let Some(dir) = current.parent()
    {
        let sibling = dir.join("openusage");
        if is_executable_file(&sibling) {
            return Some(sibling);
        }
    }
    if let Some(path_env) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_env) {
            let candidate = dir.join(name);
            if is_executable_file(&candidate) {
                return Some(candidate);
            }
        }
    }
    if let Some(home) = std::env::var_os("HOME").map(PathBuf::from) {
        for rel in [".local/bin", ".opencode/bin", ".bun/bin"] {
            let candidate = home.join(rel).join(name);
            if is_executable_file(&candidate) {
                return Some(candidate);
            }
        }
        // Gemini CLI is often installed under an nvm Node version not on GUI PATH.
        let nvm_versions = home.join(".nvm/versions/node");
        if let Ok(entries) = fs::read_dir(&nvm_versions) {
            let mut candidates: Vec<PathBuf> = entries
                .flatten()
                .map(|e| e.path().join("bin").join(name))
                .filter(|p| is_executable_file(p))
                .collect();
            candidates.sort();
            if let Some(latest) = candidates.pop() {
                return Some(latest);
            }
        }
    }
    None
}

fn find_terminal() -> Option<(PathBuf, &'static [&'static str])> {
    let candidates: &[(&str, &[&str])] = &[
        ("kitty", &["--"]),
        ("alacritty", &["-e"]),
        ("foot", &[]),
        ("wezterm", &["start", "--"]),
        ("gnome-terminal", &["--"]),
        ("konsole", &["-e"]),
        ("xfce4-terminal", &["-x"]),
        ("xterm", &["-e"]),
    ];
    let path_env = std::env::var_os("PATH")?;
    for (bin, prefix) in candidates {
        for dir in std::env::split_paths(&path_env) {
            let candidate = dir.join(bin);
            if is_executable_file(&candidate) {
                return Some((candidate, prefix));
            }
        }
    }
    None
}

fn run_capped(
    mut cmd: Command,
    timeout: Duration,
    max_bytes: usize,
) -> Result<(bool, Vec<u8>), CommandError> {
    let mut child = cmd
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| CommandError::ProviderUnavailable)?;
    let mut stdout = child.stdout.take().ok_or(CommandError::ProviderUnavailable)?;
    let reader = thread::spawn(move || -> Vec<u8> {
        let mut out = Vec::new();
        let mut buf = [0u8; 4096];
        loop {
            match stdout.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    let take = n.min(max_bytes.saturating_sub(out.len()));
                    out.extend_from_slice(&buf[..take]);
                    if out.len() >= max_bytes {
                        break;
                    }
                }
            }
        }
        out
    });
    let deadline = Instant::now() + timeout;
    let success = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status.success(),
            Ok(None) => {
                if Instant::now() >= deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    let _ = reader.join();
                    return Err(CommandError::ProviderQuotaTimedOut);
                }
                thread::sleep(Duration::from_millis(50));
            }
            Err(_) => {
                let _ = child.kill();
                let _ = child.wait();
                let _ = reader.join();
                return Err(CommandError::ProviderUnavailable);
            }
        }
    };
    let bytes = reader.join().unwrap_or_default();
    Ok((success, bytes))
}

fn read_regular_capped(path: &Path, max_bytes: usize) -> Result<Vec<u8>, CommandError> {
    let meta = fs::symlink_metadata(path).map_err(|_| CommandError::ProviderUnavailable)?;
    if !meta.is_file() || meta.file_type().is_symlink() || meta.len() > max_bytes as u64 {
        return Err(CommandError::ProviderUnavailable);
    }
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    let mut file = options
        .open(path)
        .map_err(|_| CommandError::ProviderUnavailable)?;
    let mut out = Vec::new();
    std::io::Read::by_ref(&mut file)
        .take((max_bytes + 1) as u64)
        .read_to_end(&mut out)
        .map_err(|_| CommandError::ProviderUnavailable)?;
    if out.len() > max_bytes {
        return Err(CommandError::ProviderUnavailable);
    }
    Ok(out)
}

fn read_optional_regular_capped(path: &Path, max_bytes: usize) -> Result<Option<Vec<u8>>, CommandError> {
    match fs::symlink_metadata(path) {
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(_) => Err(CommandError::ProviderUnavailable),
        Ok(_) => read_regular_capped(path, max_bytes).map(Some),
    }
}

fn ensure_writable_regular_or_missing(path: &Path) -> Result<(), CommandError> {
    match fs::symlink_metadata(path) {
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(_) => Err(CommandError::ProviderUnavailable),
        Ok(meta) if meta.is_file() && !meta.file_type().is_symlink() => Ok(()),
        Ok(_) => Err(CommandError::ProviderUnavailable),
    }
}

fn remove_regular_file(path: &Path) {
    if let Ok(meta) = fs::symlink_metadata(path)
        && meta.is_file()
        && !meta.file_type().is_symlink()
    {
        let _ = fs::remove_file(path);
    }
}

fn write_atomic_private(path: &Path, bytes: &[u8]) -> Result<(), CommandError> {
    let parent = path.parent().ok_or(CommandError::ProviderUnavailable)?;
    let mut temp =
        tempfile::NamedTempFile::new_in(parent).map_err(|_| CommandError::ProviderUnavailable)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = temp
            .as_file()
            .set_permissions(fs::Permissions::from_mode(0o600));
    }
    temp.write_all(bytes)
        .and_then(|()| temp.as_file().sync_all())
        .map_err(|_| CommandError::ProviderUnavailable)?;
    temp.persist(path)
        .map_err(|_| CommandError::ProviderUnavailable)?;
    #[cfg(unix)]
    if let Ok(dir) = fs::File::open(parent) {
        let _ = dir.sync_all();
    }
    Ok(())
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
    if command.bytes().any(|b| {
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
    }) {
        return false;
    }
    true
}

fn extract_chained_command(command: &str) -> Option<String> {
    let needle = " --chain ";
    let start = command.find(needle)? + needle.len();
    let rest = &command[start..];
    let end = rest
        .find(|c| matches!(c, ' ' | '\'' | ';'))
        .unwrap_or(rest.len());
    let target = &rest[..end];
    is_safe_chain_executable(target).then(|| target.to_owned())
}

/// The normal Claude Code config directory (`$CLAUDE_CONFIG_DIR` or `~/.claude`).
/// Under `native-test`, only honors explicit `OPENUSAGE_NATIVE_CLAUDE_DIR` so tests never touch real homes.
pub(crate) fn default_claude_config_dir() -> Option<PathBuf> {
    #[cfg(any(test, feature = "native-test"))]
    {
        return std::env::var_os("OPENUSAGE_NATIVE_CLAUDE_DIR")
            .map(PathBuf::from)
            .filter(|p| p.is_absolute());
    }
    #[cfg(not(any(test, feature = "native-test")))]
    {
        if let Ok(explicit) = std::env::var("CLAUDE_CONFIG_DIR")
            && !explicit.contains(',')
        {
            let path = PathBuf::from(explicit);
            if path.is_absolute() {
                return Some(path);
            }
        }
        let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })?;
        let path = PathBuf::from(home);
        path.is_absolute().then(|| path.join(".claude"))
    }
}

fn valid_profile_token(id: &str) -> bool {
    id == "default" || (id.len() == 36 && id.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-'))
}

fn is_openusage_cli_token(token: &str) -> bool {
    let inner = token
        .strip_prefix('"')
        .and_then(|s| s.strip_suffix('"'))
        .unwrap_or(token);
    token == "\"$cli\"" || inner == "openusage" || inner.ends_with("/openusage")
}

fn is_openusage_hook_match(command: &str, profile_id: Option<&str>) -> bool {
    let needle = " capture claude --profile ";
    command.match_indices(needle).any(|(start, _)| {
        let before = &command[..start];
        let token_start = before
            .rfind(|c: char| matches!(c, ' ' | '\'' | ';'))
            .map_or(0, |i| i + 1);
        if !is_openusage_cli_token(&before[token_start..]) {
            return false;
        }
        let rest = &command[start + needle.len()..];
        let end = rest
            .find(|c| matches!(c, ' ' | '\'' | ';'))
            .unwrap_or(rest.len());
        let found = &rest[..end];
        valid_profile_token(found) && profile_id.is_none_or(|expected| found == expected)
    })
}

fn is_openusage_hook(command: &str) -> bool {
    is_openusage_hook_match(command, None)
}

fn is_openusage_hook_for(command: &str, profile_id: &str) -> bool {
    is_openusage_hook_match(command, Some(profile_id))
}

fn plan_hook_restore(
    current_root: &Map<String, Value>,
    current_cmd: &str,
    raw_backup: Option<&[u8]>,
    hook_backup: Option<&[u8]>,
) -> Result<Vec<u8>, CommandError> {
    let orig_obj = match raw_backup {
        None => None,
        Some(bytes) => match serde_json::from_slice::<Value>(bytes) {
            Ok(Value::Object(map)) => Some(map),
            _ => return Err(CommandError::ProviderUnavailable),
        },
    };
    let hook_backup_val = match hook_backup {
        None => None,
        Some(bytes) => match serde_json::from_slice::<Value>(bytes) {
            Ok(v @ Value::Object(_)) => Some(v),
            _ => return Err(CommandError::ProviderUnavailable),
        },
    };
    let raw_status = orig_obj.as_ref().and_then(|obj| obj.get("statusLine"));
    let previous_status_line = match (raw_status, hook_backup_val) {
        (Some(raw_val), Some(backup_val)) => {
            if raw_val != &backup_val {
                return Err(CommandError::ProviderUnavailable);
            }
            Some(raw_val.clone())
        }
        (Some(raw_val), None) => Some(raw_val.clone()),
        (None, Some(backup_val)) => {
            if orig_obj.is_some() {
                return Err(CommandError::ProviderUnavailable);
            }
            Some(backup_val)
        }
        (None, None) => {
            if orig_obj.is_none() && current_cmd.contains(" --chain ") {
                let target = extract_chained_command(current_cmd)
                    .ok_or(CommandError::ProviderUnavailable)?;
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
    serde_json::to_vec_pretty(&Value::Object(restored)).map_err(|_| CommandError::ProviderUnavailable)
}

pub(crate) fn claude_hook_status_for(home: &Path, profile_id: &str) -> (bool, bool, Option<String>) {
    claude_hook_status_inner(home, Some(profile_id))
}

fn claude_hook_status_inner(home: &Path, profile_id: Option<&str>) -> (bool, bool, Option<String>) {
    let settings_path = home.join("settings.json");
    let bytes = match read_optional_regular_capped(&settings_path, MAX_JSON_BYTES) {
        Ok(Some(bytes)) => bytes,
        Ok(None) => return (false, false, None),
        Err(_) => {
            return (
                false,
                false,
                Some("settings.json could not be read safely.".into()),
            );
        }
    };
    let Ok(root) = serde_json::from_slice::<Value>(&bytes) else {
        return (false, false, Some("settings.json contains invalid JSON.".into()));
    };
    let Some(cmd) = root
        .get("statusLine")
        .and_then(|s| s.get("command"))
        .and_then(Value::as_str)
    else {
        return (false, false, None);
    };
    if is_openusage_hook(cmd) {
        if let Some(pid) = profile_id
            && !is_openusage_hook_for(cmd, pid)
        {
            return (
                false,
                false,
                Some("Another OpenUsage Claude profile already owns this statusLine hook.".into()),
            );
        }
        return (true, cmd.contains(" --chain "), None);
    }
    if !is_safe_chain_executable(cmd) {
        return (
            false,
            false,
            Some("Existing statusLine command uses shell syntax; OpenUsage will not overwrite it.".into()),
        );
    }
    (false, false, None)
}

pub(crate) fn install_claude_hook(
    home: &Path,
    profile_id: &str,
    openusage_cli: &Path,
    confirmed: bool,
) -> Result<ClaudeHookResult, CommandError> {
    if !confirmed {
        return Err(CommandError::InvalidArguments);
    }
    crate::workspace::validate_profile_id(profile_id)?;
    let cli_str = openusage_cli
        .to_str()
        .ok_or(CommandError::ProviderUnavailable)?;
    if !is_safe_chain_executable(cli_str) {
        return Ok(ClaudeHookResult {
            profile_id: profile_id.into(),
            hook_installed: false,
            hook_chained: false,
            hook_blocked_reason: Some(
                "OpenUsage CLI path contains unsupported characters for a statusLine hook.".into(),
            ),
        });
    }
    let settings_path = home.join("settings.json");
    let backup_path = home.join(HOOK_BACKUP_FILE);
    let raw_backup_path = home.join(HOOK_RAW_BACKUP_FILE);
    let mut original_raw: Option<Vec<u8>> = None;
    let mut root: Map<String, Value> = match fs::symlink_metadata(&settings_path) {
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Map::new(),
        Err(_) => return Err(CommandError::ProviderUnavailable),
        Ok(_) => {
            let bytes = read_regular_capped(&settings_path, MAX_JSON_BYTES)?;
            original_raw = Some(bytes.clone());
            match serde_json::from_slice::<Value>(&bytes) {
                Ok(Value::Object(map)) => map,
                _ => {
                    return Ok(ClaudeHookResult {
                        profile_id: profile_id.into(),
                        hook_installed: false,
                        hook_chained: false,
                        hook_blocked_reason: Some("settings.json is not a JSON object.".into()),
                    });
                }
            }
        }
    };
    if let Some(existing) = root.get("statusLine")
        && let Some(cmd) = existing.get("command").and_then(Value::as_str)
    {
        if is_openusage_hook(cmd) {
            if !is_openusage_hook_for(cmd, profile_id) {
                return Ok(ClaudeHookResult {
                    profile_id: profile_id.into(),
                    hook_installed: false,
                    hook_chained: false,
                    hook_blocked_reason: Some(
                        "Another OpenUsage Claude profile already owns this statusLine hook.".into(),
                    ),
                });
            }
            return Ok(ClaudeHookResult {
                profile_id: profile_id.into(),
                hook_installed: true,
                hook_chained: cmd.contains(" --chain "),
                hook_blocked_reason: None,
            });
        }
        if !is_safe_chain_executable(cmd) {
            return Ok(ClaudeHookResult {
                profile_id: profile_id.into(),
                hook_installed: false,
                hook_chained: false,
                hook_blocked_reason: Some(
                    "Existing statusLine command uses shell syntax; OpenUsage will not overwrite it.".into(),
                ),
            });
        }
        ensure_writable_regular_or_missing(&backup_path)?;
        ensure_writable_regular_or_missing(&raw_backup_path)?;
        // Save the original statusLine and raw settings bytes so Undo restores byte-for-byte (AT-119).
        let saved = serde_json::to_vec_pretty(existing).map_err(|_| CommandError::ProviderUnavailable)?;
        write_atomic_private(&backup_path, &saved)?;
        if let Some(raw) = &original_raw {
            write_atomic_private(&raw_backup_path, raw)?;
        }
        // Check that the CLI is a non-empty executable regular file before exec so a missing or
        // unusable CLI falls back cleanly, while post-exec exits (including 126/127) are never
        // replayed (OU-SRC-016).
        let chained_cmd = format!(
            "sh -c 'cli=$(command -v {cli_str} 2>/dev/null) || cli=\"\"; if [ -n \"$cli\" ] && [ -f \"$cli\" ] && [ -x \"$cli\" ] && [ -s \"$cli\" ]; then exec \"$cli\" capture claude --profile {profile_id} --chain {cmd}; fi; exec {cmd}'"
        );
        let mut hook = Map::new();
        hook.insert("type".into(), Value::String("command".into()));
        hook.insert("command".into(), Value::String(chained_cmd));
        root.insert("statusLine".into(), Value::Object(hook));
        let encoded =
            serde_json::to_vec_pretty(&Value::Object(root)).map_err(|_| CommandError::ProviderUnavailable)?;
        write_atomic_private(&settings_path, &encoded)?;
        return Ok(ClaudeHookResult {
            profile_id: profile_id.into(),
            hook_installed: true,
            hook_chained: true,
            hook_blocked_reason: None,
        });
    }
    ensure_writable_regular_or_missing(&backup_path)?;
    ensure_writable_regular_or_missing(&raw_backup_path)?;
    if let Some(raw) = &original_raw {
        write_atomic_private(&raw_backup_path, raw)?;
    } else {
        remove_regular_file(&raw_backup_path);
    }
    remove_regular_file(&backup_path);
    let command = format!(
        "sh -c 'cli=$(command -v {cli_str} 2>/dev/null) || cli=\"\"; if [ -n \"$cli\" ] && [ -f \"$cli\" ] && [ -x \"$cli\" ] && [ -s \"$cli\" ]; then exec \"$cli\" capture claude --profile {profile_id}; fi'"
    );
    let mut hook = Map::new();
    hook.insert("type".into(), Value::String("command".into()));
    hook.insert("command".into(), Value::String(command));
    root.insert("statusLine".into(), Value::Object(hook));
    let encoded =
        serde_json::to_vec_pretty(&Value::Object(root)).map_err(|_| CommandError::ProviderUnavailable)?;
    write_atomic_private(&settings_path, &encoded)?;
    Ok(ClaudeHookResult {
        profile_id: profile_id.into(),
        hook_installed: true,
        hook_chained: false,
        hook_blocked_reason: None,
    })
}

pub(crate) fn uninstall_claude_hook(
    home: &Path,
    workspace_dir: &Path,
    profile_id: &str,
) -> Result<ClaudeHookResult, CommandError> {
    crate::workspace::validate_profile_id(profile_id)?;
    let settings_path = home.join("settings.json");
    let backup_path = home.join(HOOK_BACKUP_FILE);
    let raw_backup_path = home.join(HOOK_RAW_BACKUP_FILE);
    if let Some(bytes) = read_optional_regular_capped(&settings_path, MAX_JSON_BYTES)?
        && let Ok(Value::Object(root)) = serde_json::from_slice::<Value>(&bytes)
        && let Some(cmd) = root
            .get("statusLine")
            .and_then(|s| s.get("command"))
            .and_then(Value::as_str)
        && is_openusage_hook_for(cmd, profile_id)
    {
        let raw_backup = read_optional_regular_capped(&raw_backup_path, MAX_JSON_BYTES)?;
        let hook_backup = read_optional_regular_capped(&backup_path, MAX_JSON_BYTES)?;
        let restored = plan_hook_restore(
            &root,
            cmd,
            raw_backup.as_deref(),
            hook_backup.as_deref(),
        )?;
        write_atomic_private(&settings_path, &restored)?;
        remove_regular_file(&backup_path);
        remove_regular_file(&raw_backup_path);
    }
    let capture = workspace_dir
        .join("captured")
        .join(format!("claude-{profile_id}.json"));
    remove_regular_file(&capture);
    Ok(ClaudeHookResult {
        profile_id: profile_id.into(),
        hook_installed: false,
        hook_chained: false,
        hook_blocked_reason: None,
    })
}

pub(crate) fn load_status(
    profile_id: &str,
    provider: ProfileProvider,
    home: &Path,
    workspace_dir: &Path,
) -> ProviderCliStatus {
    let bin_name = match provider {
        ProfileProvider::Codex => "codex",
        ProfileProvider::Claude => "claude",
        ProfileProvider::Antigravity => "agy",
        ProfileProvider::Gemini => "gemini",
    };
    let exe = find_cli(bin_name);
    let (hook_installed, hook_chained, hook_blocked_reason) = if provider == ProfileProvider::Claude
    {
        let isolated = claude_hook_status_for(home, profile_id);
        if isolated.0 {
            isolated
        } else if let Some(default_dir) = default_claude_config_dir() {
            let normal = claude_hook_status_for(&default_dir, profile_id);
            if normal.0 || normal.2.is_some() {
                normal
            } else {
                isolated
            }
        } else {
            isolated
        }
    } else {
        (false, false, None)
    };
    let last_capture_at_utc = if provider == ProfileProvider::Claude {
        let capture = workspace_dir
            .join("captured")
            .join(format!("claude-{profile_id}.json"));
        read_regular_capped(&capture, MAX_CAPTURE_BYTES)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
            .and_then(|v| v.get("observedAtUtc").and_then(Value::as_str).map(str::to_owned))
    } else {
        None
    };
    ProviderCliStatus {
        profile_id: profile_id.into(),
        provider: provider.as_str(),
        installed: exe.is_some(),
        executable_path: exe.as_ref().map(|p| p.to_string_lossy().into_owned()),
        cli_version: None,
        hook_installed,
        hook_chained,
        hook_blocked_reason,
        quota_supported: provider != ProfileProvider::Gemini,
        sign_in_mode: match provider {
            ProfileProvider::Codex => "codex",
            ProfileProvider::Claude | ProfileProvider::Antigravity => "command",
            ProfileProvider::Gemini => "interactive_terminal",
        },
        sign_in_command: sign_in_command(provider, home),
        last_capture_at_utc,
    }
}

/// Checks Claude Code auth status strictly for `loggedIn` and optional `planTier`.
/// Email, orgId, orgName, and tokens are explicitly discarded (AGENTS.md).
pub(crate) fn check_claude_logged_in(home: &Path) -> Option<(bool, Option<String>)> {
    let exe = find_cli("claude")?;
    let mut cmd = Command::new(exe);
    cmd.arg("auth").arg("status").env("CLAUDE_CONFIG_DIR", home);
    // Do NOT override HOME for Claude Code — it breaks OS keychain access.
    let (_, bytes) = run_capped(cmd, STATUS_TIMEOUT, MAX_CAPTURE_BYTES).ok()?;
    let value: Value = serde_json::from_slice(&bytes).ok()?;
    let logged_in = value.get("loggedIn").and_then(Value::as_bool)?;
    let plan = value
        .get("planTier")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty() && s.len() <= 32 && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_'))
        .map(str::to_owned);
    Some((logged_in, plan))
}

pub(crate) fn start_cli_login(
    registry: &CliLoginRegistry,
    profile_id: &str,
    provider: ProfileProvider,
    home: &Path,
    no_browser: bool,
) -> Result<ProviderCliLoginResult, CommandError> {
    match provider {
        ProfileProvider::Codex => Err(CommandError::InvalidArguments),
        ProfileProvider::Claude => {
            let exe = find_cli("claude").ok_or(CommandError::ProviderUnavailable)?;
            let mut cmd = Command::new(exe);
            // Never override HOME for Claude Code.
            cmd.arg("auth")
                .arg("login")
                .env("CLAUDE_CONFIG_DIR", home)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null());
            let child = cmd.spawn().map_err(|_| CommandError::ProviderLoginFailed)?;
            registry.replace(profile_id.into(), child, None);
            Ok(ProviderCliLoginResult {
                profile_id: profile_id.into(),
                provider: provider.as_str(),
                started: true,
                launched_in_terminal: false,
                auth_url: None,
                message: "Finish Claude Code sign-in in your browser, then click Refresh.".into(),
            })
        }
        ProfileProvider::Antigravity => {
            let exe = find_cli("agy").ok_or(CommandError::ProviderUnavailable)?;
            let mut cmd = Command::new(exe);
            // agy 1.6.1 isolates auth via HOME; also set ANTIGRAVITY_DATA_DIR for future compatibility.
            cmd.arg("login");
            if no_browser {
                cmd.arg("--no-browser");
            }
            cmd.env("HOME", home)
                .env("ANTIGRAVITY_DATA_DIR", home)
                .stdin(if no_browser { Stdio::piped() } else { Stdio::null() })
                .stdout(if no_browser { Stdio::piped() } else { Stdio::null() })
                .stderr(Stdio::null());
            let mut child = cmd.spawn().map_err(|_| CommandError::ProviderLoginFailed)?;
            let stdin = child.stdin.take();
            let auth_url = if no_browser {
                child.stdout.take().and_then(|mut stdout| {
                    let mut buf = [0u8; 4096];
                    let n = stdout.read(&mut buf).ok()?;
                    let text = String::from_utf8_lossy(&buf[..n]);
                    text.split_whitespace()
                        .find(|tok| tok.starts_with("https://"))
                        .map(|u| u.trim_end_matches([',', '.', ')']).to_owned())
                })
            } else {
                None
            };
            registry.replace(profile_id.into(), child, stdin);
            Ok(ProviderCliLoginResult {
                profile_id: profile_id.into(),
                provider: provider.as_str(),
                started: true,
                launched_in_terminal: false,
                auth_url,
                message: if no_browser {
                    "Open the sign-in link, then paste the authorization code below.".into()
                } else {
                    "Finish Antigravity sign-in in your browser, then click Refresh usage.".into()
                },
            })
        }
        ProfileProvider::Gemini => {
            let exe = find_cli("gemini").ok_or(CommandError::ProviderUnavailable)?;
            if let Some((term, prefix)) = find_terminal() {
                let mut cmd = Command::new(term);
                cmd.args(prefix)
                    .arg(&exe)
                    .env("GEMINI_CLI_HOME", home)
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null());
                // Never override HOME for Gemini CLI.
                let child = cmd.spawn().map_err(|_| CommandError::ProviderLoginFailed)?;
                registry.replace(profile_id.into(), child, None);
                Ok(ProviderCliLoginResult {
                    profile_id: profile_id.into(),
                    provider: provider.as_str(),
                    started: true,
                    launched_in_terminal: true,
                    auth_url: None,
                    message: "Complete Gemini CLI sign-in in the terminal window.".into(),
                })
            } else {
                Ok(ProviderCliLoginResult {
                    profile_id: profile_id.into(),
                    provider: provider.as_str(),
                    started: false,
                    launched_in_terminal: false,
                    auth_url: None,
                    message: "No terminal emulator found. Run the sign-in command shown below.".into(),
                })
            }
        }
    }
}

pub(crate) fn read_claude_capture(workspace_dir: &Path, profile_id: &str) -> Result<Option<ParsedQuota>, CommandError> {
    crate::workspace::validate_profile_id(profile_id)?;
    let path = workspace_dir
        .join("captured")
        .join(format!("claude-{profile_id}.json"));
    if !path.exists() {
        return Ok(None);
    }
    let bytes = read_regular_capped(&path, MAX_CAPTURE_BYTES)?;
    parse_claude_capture_json(&bytes).map(Some)
}

pub(crate) fn parse_claude_capture_json(bytes: &[u8]) -> Result<ParsedQuota, CommandError> {
    let value: Value = serde_json::from_slice(bytes).map_err(|_| CommandError::ProviderQuotaFailed)?;
    if value.get("provider").and_then(Value::as_str) != Some("claude")
        || value.get("sourceMethod").and_then(Value::as_str) != Some("claude/statusLine/rate_limits")
    {
        return Err(CommandError::ProviderQuotaFailed);
    }
    let observed_at_utc = value
        .get("observedAtUtc")
        .and_then(Value::as_str)
        .filter(|s| s.len() <= 32 && s.ends_with('Z') && s.parse::<jiff::Timestamp>().is_ok())
        .ok_or(CommandError::ProviderQuotaFailed)?
        .to_owned();
    let limits_obj = value
        .get("rateLimits")
        .and_then(Value::as_object)
        .ok_or(CommandError::ProviderQuotaFailed)?;
    let parse_win = |key: &str, mins: u64| -> Option<QuotaWindow> {
        let obj = limits_obj.get(key)?.as_object()?;
        let pct = obj.get("usedPercent")?.as_f64()?;
        if !pct.is_finite() || !(0.0..=100.0).contains(&pct) {
            return None;
        }
        let resets_at_unix = obj
            .get("resetsAtUnix")
            .and_then(Value::as_i64)
            .filter(|&t| t > 0);
        Some(QuotaWindow {
            used_percent: pct.round().clamp(0.0, 100.0) as u8,
            window_duration_mins: Some(mins),
            resets_at_unix,
        })
    };
    let primary = parse_win("fiveHour", 300);
    let secondary = parse_win("sevenDay", 10_080);
    let limits = if primary.is_some() || secondary.is_some() {
        vec![QuotaLimit {
            limit_id: "claude".into(),
            limit_name: Some("Claude Code".into()),
            primary,
            secondary,
            reached_type: None,
            monthly_credit_limit: None,
            spend_control_reached: Some(false),
        }]
    } else {
        Vec::new()
    };
    let redacted_payload = serde_json::to_vec(&serde_json::json!({
        "provider": "claude",
        "observedAtUtc": observed_at_utc,
        "fiveHour": limits.first().and_then(|l| l.primary.as_ref()).map(|w| serde_json::json!({ "used": w.used_percent, "resetsAtUnix": w.resets_at_unix })),
        "sevenDay": limits.first().and_then(|l| l.secondary.as_ref()).map(|w| serde_json::json!({ "used": w.used_percent, "resetsAtUnix": w.resets_at_unix })),
    })).map_err(|_| CommandError::ProviderQuotaFailed)?;
    Ok(ParsedQuota {
        limits,
        provider_version: "statusLine".into(),
        observed_at_utc,
        redacted_payload,
        format_tag: "claude/statusLine/rate_limits/v1",
    })
}

/// Runs `agy -p /usage --output-format json` manually on explicit user action only.
/// Never polls in the background and never calls private Google endpoints.
pub(crate) fn fetch_antigravity_usage(home: &Path, now_utc: String) -> Result<ParsedQuota, CommandError> {
    let exe = find_cli("agy").ok_or(CommandError::ProviderUnavailable)?;
    let mut cmd = Command::new(exe);
    cmd.args(["-p", "/usage", "--output-format", "json"])
        .env("HOME", home)
        .env("ANTIGRAVITY_DATA_DIR", home);
    let (ok, bytes) = run_capped(cmd, CLI_TIMEOUT, MAX_JSON_BYTES)?;
    if !ok {
        return Err(CommandError::ProviderAuthenticationRequired);
    }
    parse_agy_usage_json(&bytes, now_utc)
}

fn slugify(value: &str) -> String {
    let mut out = String::new();
    let mut dash = false;
    for b in value.bytes() {
        if b.is_ascii_alphanumeric() {
            out.push(b.to_ascii_lowercase() as char);
            dash = false;
        } else if !dash && !out.is_empty() {
            out.push('-');
            dash = true;
        }
    }
    out.trim_matches('-').chars().take(48).collect()
}

pub(crate) fn parse_agy_usage_json(bytes: &[u8], observed_at_utc: String) -> Result<ParsedQuota, CommandError> {
    let value: Value = serde_json::from_slice(bytes).map_err(|_| CommandError::ProviderQuotaFailed)?;
    if value.get("status").and_then(Value::as_str) != Some("SUCCESS") {
        return Err(CommandError::ProviderAuthenticationRequired);
    }
    let command = value
        .get("command")
        .and_then(Value::as_object)
        .ok_or(CommandError::ProviderQuotaFailed)?;
    if command.get("name").and_then(Value::as_str) != Some("usage") {
        return Err(CommandError::ProviderQuotaFailed);
    }
    let groups = command
        .get("data")
        .and_then(|d| d.get("groups"))
        .and_then(Value::as_array)
        .ok_or(CommandError::ProviderQuotaFailed)?;

    let mut limits = Vec::new();
    for group in groups {
        let group_name = group
            .get("name")
            .and_then(Value::as_str)
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("Antigravity");
        let group_slug = slugify(group_name);
        let group_slug = if group_slug.is_empty() {
            "pool".to_string()
        } else {
            group_slug
        };
        let Some(buckets) = group.get("buckets").and_then(Value::as_array) else {
            continue;
        };
        let mut primary: Option<QuotaWindow> = None;
        let mut secondary: Option<QuotaWindow> = None;
        let mut extras: Vec<(String, String, QuotaWindow)> = Vec::new();
        for bucket in buckets {
            let Some(frac) = bucket.get("remaining_fraction").and_then(Value::as_f64) else {
                continue;
            };
            if !frac.is_finite() || !(0.0..=1.0).contains(&frac) {
                continue;
            }
            let used_percent = ((1.0 - frac) * 100.0).round().clamp(0.0, 100.0) as u8;
            let window_duration_mins = match bucket.get("window").and_then(Value::as_str) {
                Some("5h") => Some(300),
                Some("weekly") => Some(10_080),
                _ => None,
            };
            let resets_at_unix = bucket
                .get("reset_time")
                .and_then(Value::as_str)
                .and_then(|s| s.parse::<jiff::Timestamp>().ok())
                .map(|t| t.as_second());
            let win = QuotaWindow {
                used_percent,
                window_duration_mins,
                resets_at_unix,
            };
            if window_duration_mins == Some(300) && primary.is_none() {
                primary = Some(win);
            } else if window_duration_mins == Some(10_080) && secondary.is_none() {
                secondary = Some(win);
            } else if primary.is_none() {
                primary = Some(win);
            } else if secondary.is_none() {
                secondary = Some(win);
            } else {
                let bid = bucket.get("id").and_then(Value::as_str).unwrap_or("bucket");
                let bname = bucket.get("name").and_then(Value::as_str).unwrap_or(bid);
                extras.push((slugify(bid), bname.to_owned(), win));
            }
        }
        if primary.is_some() || secondary.is_some() {
            limits.push(QuotaLimit {
                limit_id: format!("antigravity:{group_slug}"),
                limit_name: Some(group_name.to_owned()),
                primary,
                secondary,
                reached_type: None,
                monthly_credit_limit: None,
                spend_control_reached: Some(false),
            });
        }
        for (bslug, bname, win) in extras {
            limits.push(QuotaLimit {
                limit_id: format!("antigravity:{group_slug}:{bslug}"),
                limit_name: Some(format!("{group_name} · {bname}")),
                primary: Some(win),
                secondary: None,
                reached_type: None,
                monthly_credit_limit: None,
                spend_control_reached: Some(false),
            });
        }
    }
    let redacted_payload = serde_json::to_vec(&serde_json::json!({
        "provider": "antigravity",
        "observedAtUtc": observed_at_utc,
        "limitCount": limits.len(),
    }))
    .map_err(|_| CommandError::ProviderQuotaFailed)?;
    Ok(ParsedQuota {
        limits,
        provider_version: "agy-cli".into(),
        observed_at_utc,
        redacted_payload,
        format_tag: "agy/usage/json/v1",
    })
}

#[cfg(test)]
#[path = "tests/status_line.rs"]
mod status_line;

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::{PermissionsExt, symlink};

    #[test]
    fn parses_real_agy_1_6_1_usage_json_shape() {
        let sample = br#"{
            "conversation_id": "",
            "status": "SUCCESS",
            "duration_seconds": 0,
            "num_turns": 0,
            "command": {
                "name": "usage",
                "data": {
                    "groups": [{
                        "name": "Gemini Models",
                        "buckets": [
                            {"id": "gemini-weekly", "name": "Weekly Limit Remaining", "window": "weekly", "remaining_fraction": 0.8255555555555555, "reset_time": "2026-12-26T00:00:00Z"},
                            {"id": "gemini-5h", "name": "Five Hour Limit Remaining", "window": "5h", "remaining_fraction": 0.3044444444444444, "reset_time": "2026-12-19T05:00:00Z"}
                        ]
                    }]
                }
            }
        }"#;
        let parsed = parse_agy_usage_json(sample, "2026-12-19T01:45:00.000Z".into()).unwrap();
        assert_eq!(parsed.limits.len(), 1);
        let limit = &parsed.limits[0];
        assert_eq!(limit.limit_id, "antigravity:gemini-models");
        assert_eq!(limit.limit_name.as_deref(), Some("Gemini Models"));
        let p = limit.primary.as_ref().unwrap();
        let s = limit.secondary.as_ref().unwrap();
        assert_eq!(p.window_duration_mins, Some(300));
        assert_eq!(p.used_percent, 70);
        assert_eq!(s.window_duration_mins, Some(10_080));
        assert_eq!(s.used_percent, 17);
        assert!(parse_agy_usage_json(br#"{"status":"ERROR"}"#, "2026-12-19T01:45:00.000Z".into()).is_err());
    }

    #[test]
    fn claude_hook_install_chains_existing_executable_and_undoes_cleanly() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path().join("claude-home");
        let ws = dir.path().join("workspace");
        fs::create_dir_all(&home).unwrap();
        fs::set_permissions(&home, fs::Permissions::from_mode(0o700)).unwrap();
        fs::create_dir_all(ws.join("captured")).unwrap();
        let pid = "11111111-1111-4111-8111-111111111111";
        let cli = Path::new("/usr/bin/openusage");
        fs::write(
            home.join("settings.json"),
            br#"{"theme":"dark","statusLine":{"type":"command","command":"/usr/local/bin/my-status"}}"#,
        )
        .unwrap();
        // Refuses without explicit consent.
        assert_eq!(
            install_claude_hook(&home, pid, cli, false).unwrap_err(),
            CommandError::InvalidArguments
        );
        let res = install_claude_hook(&home, pid, cli, true).unwrap();
        assert!(res.hook_installed && res.hook_chained);
        let raw: Value = serde_json::from_slice(&fs::read(home.join("settings.json")).unwrap()).unwrap();
        assert_eq!(raw["theme"], "dark");
        assert!(raw["statusLine"]["command"].as_str().unwrap().contains("--chain /usr/local/bin/my-status"));
        // Undo restores the exact original statusLine and removes capture file.
        let cap = ws.join("captured").join(format!("claude-{pid}.json"));
        fs::write(&cap, b"{}").unwrap();
        let undone = uninstall_claude_hook(&home, &ws, pid).unwrap();
        assert!(!undone.hook_installed && !undone.hook_chained);
        let after: Value = serde_json::from_slice(&fs::read(home.join("settings.json")).unwrap()).unwrap();
        assert_eq!(after["statusLine"]["command"], "/usr/local/bin/my-status");
        assert!(!cap.exists());
        assert!(!home.join(HOOK_BACKUP_FILE).exists());
    }

    #[test]
    fn claude_hook_refuses_symlink_settings_and_shell_commands() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path().join("claude-home");
        fs::create_dir_all(&home).unwrap();
        let outside = dir.path().join("outside.json");
        fs::write(&outside, b"{}").unwrap();
        symlink(&outside, home.join("settings.json")).unwrap();
        let pid = "11111111-1111-4111-8111-111111111111";
        assert!(install_claude_hook(&home, pid, Path::new("/usr/bin/openusage"), true).is_err());
        fs::remove_file(home.join("settings.json")).unwrap();
        fs::write(
            home.join("settings.json"),
            br#"{"statusLine":{"type":"command","command":"echo hi | cat"}}"#,
        )
        .unwrap();
        let blocked = install_claude_hook(&home, pid, Path::new("/usr/bin/openusage"), true).unwrap();
        assert!(!blocked.hook_installed && blocked.hook_blocked_reason.is_some());
    }

    #[test]
    fn parses_sanitized_claude_capture_json_only() {
        let raw = br#"{
            "schemaVersion": 1,
            "provider": "claude",
            "sourceMethod": "claude/statusLine/rate_limits",
            "identityVerified": false,
            "observedAtUtc": "2026-12-19T01:00:00.000Z",
            "rateLimits": {
                "fiveHour": {"usedPercent": 45.2, "resetsAtUnix": 1797652800},
                "sevenDay": {"usedPercent": 89.6, "resetsAtUnix": 1797814800}
            }
        }"#;
        let parsed = parse_claude_capture_json(raw).unwrap();
        assert_eq!(parsed.limits.len(), 1);
        assert_eq!(parsed.limits[0].limit_id, "claude");
        assert_eq!(parsed.limits[0].primary.as_ref().unwrap().used_percent, 45);
        assert_eq!(parsed.limits[0].secondary.as_ref().unwrap().used_percent, 90);
    }
}
