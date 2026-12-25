//! Shared schema and validator for desktop-only read-only stdio MCP grants (`OU-PORT-002`).

use crate::backup_validation::canonical_uuid;
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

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
    (1..=64).contains(&handle.len())
        && !canonical_uuid(handle)
        && handle
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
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
