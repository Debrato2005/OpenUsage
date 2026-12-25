//! Shared schema and validator for desktop-only read-only stdio MCP grants (`OU-PORT-002`).

use crate::backup_validation::canonical_uuid;
use serde::{Deserialize, Serialize};
use std::{collections::BTreeSet, path::Path};

pub const MCP_GRANTS_FILE: &str = "mcp-grants.v1.json";
pub const MAX_MCP_GRANTS_BYTES: u64 = 65_536;
pub const MAX_MCP_ACCOUNTS: usize = 100;
pub const MCP_GRANT_FIELDS: [&str; 5] = [
    "status",
    "quota_windows",
    "observation_times",
    "source_states",
    "budget_thresholds",
];

#[derive(Clone, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct McpAccountGrant {
    pub profile_id: String,
    pub handle: String,
    pub budget_warn_percent: Option<u8>,
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct McpGrants {
    pub version: u8,
    pub enabled: bool,
    pub accounts: Vec<McpAccountGrant>,
    pub fields: Vec<String>,
}

impl Default for McpGrants {
    fn default() -> Self {
        Self {
            version: 1,
            enabled: false,
            accounts: Vec::new(),
            fields: Vec::new(),
        }
    }
}

pub fn valid_handle(handle: &str) -> bool {
    let bytes = handle.as_bytes();
    let Some((&first, rest)) = bytes.split_first() else {
        return false;
    };
    bytes.len() <= 32
        && (first.is_ascii_lowercase() || first.is_ascii_digit())
        && rest
            .iter()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'-' || *b == b'_')
        && !canonical_uuid(handle)
}

pub fn validate_grants(grants: &McpGrants) -> Result<(), &'static str> {
    if grants.version != 1 {
        return Err("Unsupported MCP grants version.");
    }
    if grants.accounts.len() > MAX_MCP_ACCOUNTS {
        return Err("Too many MCP account grants.");
    }
    let mut profile_ids = BTreeSet::new();
    let mut handles = BTreeSet::new();
    for account in &grants.accounts {
        if !canonical_uuid(&account.profile_id) || !profile_ids.insert(&account.profile_id) {
            return Err("MCP account profileId must be a unique canonical UUID.");
        }
        if !valid_handle(&account.handle) || !handles.insert(&account.handle) {
            return Err("MCP account handle must be a unique safe slug.");
        }
        if let Some(percent) = account.budget_warn_percent
            && !(1..=100).contains(&percent)
        {
            return Err("MCP budgetWarnPercent must be between 1 and 100.");
        }
    }
    let mut seen_fields = BTreeSet::new();
    for field in &grants.fields {
        if !MCP_GRANT_FIELDS.contains(&field.as_str()) || !seen_fields.insert(field.as_str()) {
            return Err("MCP field is not permitted or duplicated.");
        }
    }
    Ok(())
}

/// Loads and validates `<workspace>/mcp-grants.v1.json` with strict symlink, permission,
/// link-count, size, and owner-UID checks. Fails closed (`None`) on non-Unix platforms where
/// file privacy and ownership cannot be verified (`OU-PORT-002`, `OU-CRYPT-008`).
#[cfg(unix)]
pub fn load_verified_grants(workspace_dir: &Path) -> Option<McpGrants> {
    use std::fs::{self, OpenOptions};
    use std::io::Read;
    use std::os::unix::fs::{MetadataExt, OpenOptionsExt, PermissionsExt};

    let euid = unsafe { libc::geteuid() };
    let path = workspace_dir.join(MCP_GRANTS_FILE);
    let link_meta = fs::symlink_metadata(&path).ok()?;
    if link_meta.file_type().is_symlink()
        || !link_meta.is_file()
        || link_meta.permissions().mode() & 0o777 != 0o600
        || link_meta.nlink() != 1
        || link_meta.uid() != euid
        || link_meta.len() > MAX_MCP_GRANTS_BYTES
    {
        return None;
    }
    let file = OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
        .open(&path)
        .ok()?;
    let file_meta = file.metadata().ok()?;
    if !file_meta.is_file()
        || file_meta.dev() != link_meta.dev()
        || file_meta.ino() != link_meta.ino()
        || file_meta.permissions().mode() & 0o777 != 0o600
        || file_meta.nlink() != 1
        || file_meta.uid() != euid
        || file_meta.len() > MAX_MCP_GRANTS_BYTES
    {
        return None;
    }
    let mut bytes = Vec::new();
    file.take(MAX_MCP_GRANTS_BYTES + 1)
        .read_to_end(&mut bytes)
        .ok()?;
    if bytes.len() as u64 > MAX_MCP_GRANTS_BYTES {
        return None;
    }
    let grants: McpGrants = serde_json::from_slice(&bytes).ok()?;
    validate_grants(&grants).ok()?;
    Some(grants)
}

#[cfg(not(unix))]
pub fn load_verified_grants(_workspace_dir: &Path) -> Option<McpGrants> {
    None
}
