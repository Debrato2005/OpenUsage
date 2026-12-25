//! Desktop-only configuration for conditional read-only stdio MCP grants (`OU-PORT-002`).
//! Settings live in `<workspace>/mcp-grants.v1.json` (mode `0600`, excluded from backups and
//! application exports, wiped on restore and complete local deletion).

use crate::{Request, WorkspaceService, arguments, backup, workspace::CommandError};
use openusage_storage::mcp_grants::{
    MAX_MCP_GRANTS_BYTES, MCP_GRANTS_FILE, McpAccountGrant, McpGrants, validate_grants,
};
use serde::{Deserialize, Serialize};
use std::{
    fs::{self, OpenOptions},
    io::{self, Read, Write},
    path::Path,
};

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpSettingsView {
    pub enabled: bool,
    pub accounts: Vec<McpAccountGrant>,
    pub fields: Vec<String>,
}

impl From<McpGrants> for McpSettingsView {
    fn from(grants: McpGrants) -> Self {
        Self {
            enabled: grants.enabled,
            accounts: grants.accounts,
            fields: grants.fields,
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SaveArgs {
    enabled: bool,
    accounts: Vec<McpAccountGrant>,
    fields: Vec<String>,
    confirmed: bool,
}

#[cfg(target_os = "linux")]
fn open_read_nofollow(path: &Path) -> io::Result<fs::File> {
    use std::os::unix::fs::OpenOptionsExt;
    OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
        .open(path)
}

#[cfg(not(target_os = "linux"))]
fn open_read_nofollow(path: &Path) -> io::Result<fs::File> {
    OpenOptions::new().read(true).open(path)
}

fn read_grants(workspace_dir: &Path) -> McpGrants {
    let path = workspace_dir.join(MCP_GRANTS_FILE);
    let Ok(link_meta) = fs::symlink_metadata(&path) else {
        return McpGrants::default();
    };
    if link_meta.file_type().is_symlink()
        || !link_meta.is_file()
        || link_meta.len() > MAX_MCP_GRANTS_BYTES
    {
        return McpGrants::default();
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::{MetadataExt, PermissionsExt};
        if link_meta.permissions().mode() & 0o777 != 0o600 || link_meta.nlink() != 1 {
            return McpGrants::default();
        }
    }
    let Ok(file) = open_read_nofollow(&path) else {
        return McpGrants::default();
    };
    #[cfg(unix)]
    {
        use std::os::unix::fs::{MetadataExt, PermissionsExt};
        let Ok(file_meta) = file.metadata() else {
            return McpGrants::default();
        };
        if !file_meta.is_file()
            || file_meta.dev() != link_meta.dev()
            || file_meta.ino() != link_meta.ino()
            || file_meta.permissions().mode() & 0o777 != 0o600
            || file_meta.nlink() != 1
            || file_meta.len() > MAX_MCP_GRANTS_BYTES
        {
            return McpGrants::default();
        }
    }
    let mut bytes = Vec::new();
    if file
        .take(MAX_MCP_GRANTS_BYTES + 1)
        .read_to_end(&mut bytes)
        .is_err()
        || bytes.len() as u64 > MAX_MCP_GRANTS_BYTES
    {
        return McpGrants::default();
    }
    let Ok(grants) = serde_json::from_slice::<McpGrants>(&bytes) else {
        return McpGrants::default();
    };
    if validate_grants(&grants).is_err() {
        return McpGrants::default();
    }
    grants
}

fn write_grants_atomic(workspace_dir: &Path, grants: &McpGrants) -> Result<(), CommandError> {
    let destination = workspace_dir.join(MCP_GRANTS_FILE);
    match fs::symlink_metadata(&destination) {
        Ok(meta) if meta.file_type().is_symlink() || !meta.is_file() => {
            return Err(CommandError::StorageUnavailable);
        }
        Ok(_) => {}
        Err(error) if error.kind() == io::ErrorKind::NotFound => {}
        Err(_) => return Err(CommandError::StorageUnavailable),
    }
    let before_dir =
        fs::symlink_metadata(workspace_dir).map_err(|_| CommandError::StorageUnavailable)?;
    let encoded =
        serde_json::to_vec_pretty(grants).map_err(|_| CommandError::StorageUnavailable)?;
    if encoded.len() as u64 > MAX_MCP_GRANTS_BYTES {
        return Err(CommandError::InvalidArguments);
    }

    let mut pending = tempfile::Builder::new()
        .prefix(".mcp-grants-")
        .suffix(".tmp")
        .tempfile_in(workspace_dir)
        .map_err(|_| CommandError::StorageUnavailable)?;
    pending
        .as_file_mut()
        .write_all(&encoded)
        .and_then(|()| pending.as_file().sync_all())
        .map_err(|_| CommandError::StorageUnavailable)?;
    backup::require_private_file(pending.as_file())
        .map_err(|_| CommandError::StorageUnavailable)?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let after_dir =
            fs::symlink_metadata(workspace_dir).map_err(|_| CommandError::StorageUnavailable)?;
        if after_dir.dev() != before_dir.dev() || after_dir.ino() != before_dir.ino() {
            return Err(CommandError::StorageUnavailable);
        }
    }
    #[cfg(not(unix))]
    let _ = before_dir;

    match fs::symlink_metadata(&destination) {
        Ok(meta) if meta.file_type().is_symlink() || !meta.is_file() => {
            return Err(CommandError::StorageUnavailable);
        }
        Ok(_) => {}
        Err(error) if error.kind() == io::ErrorKind::NotFound => {}
        Err(_) => return Err(CommandError::StorageUnavailable),
    }
    pending
        .persist(&destination)
        .map_err(|_| CommandError::StorageUnavailable)?;
    backup::sync_directory(workspace_dir).map_err(|_| CommandError::StorageUnavailable)?;
    Ok(())
}

/// Removes `<workspace>/mcp-grants.v1.json` (or a symlink at that path without following it)
/// after restore so restored state never keeps or grants MCP access (OU-DATA-027).
pub(crate) fn clear_grants(workspace_dir: &Path) -> Result<(), CommandError> {
    let path = workspace_dir.join(MCP_GRANTS_FILE);
    match fs::remove_file(&path) {
        Ok(()) => backup::sync_directory(workspace_dir).map_err(|_| CommandError::RestoreFailed),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(_) => Err(CommandError::RestoreFailed),
    }
}

pub fn load_mcp_settings(
    _: Request<'_>,
    service: &WorkspaceService,
) -> Result<McpSettingsView, CommandError> {
    service.access(|workspace| Ok(read_grants(&workspace.directory_path()).into()))
}

pub fn save_mcp_settings(
    request: Request<'_>,
    service: &WorkspaceService,
) -> Result<McpSettingsView, CommandError> {
    let args: SaveArgs = arguments(&request)?;
    if !args.confirmed {
        return Err(CommandError::InvalidArguments);
    }
    let grants = McpGrants {
        version: 1,
        enabled: args.enabled,
        accounts: args.accounts,
        fields: args.fields,
    };
    validate_grants(&grants).map_err(|_| CommandError::InvalidArguments)?;
    service.access(|workspace| {
        for account in &grants.accounts {
            if !workspace.mcp_profile_active(&account.profile_id)? {
                return Err(CommandError::InvalidArguments);
            }
        }
        write_grants_atomic(&workspace.directory_path(), &grants)?;
        Ok(grants.into())
    })
}
