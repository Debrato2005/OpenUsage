//! Bundled tool definitions shared with the desktop renderer. No runtime file is read.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

#[derive(Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum MarkerKind {
    Directory,
    File,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Root {
    pub path: String,
    pub marker: String,
    pub kind: MarkerKind,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum SessionShape {
    Claude,
    Codex,
    Agent,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ProjectPolicy {
    Unavailable,
    Reported,
    Pi,
    Zcode,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum PeriodPolicy {
    Day,
    Unplaced,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum RootMode {
    CommaList,
    Single,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct AgentReportPolicy {
    pub metadata: bool,
    pub activity_times: bool,
    pub project: ProjectPolicy,
    pub model_prefix: Option<String>,
    pub null_empty_totals: bool,
    pub period: PeriodPolicy,
    /// The scanner's token buckets come from logged fields, and the gap to the total is
    /// logged thinking that its cost already prices. Then details and estimates are kept.
    #[serde(default)]
    pub measured_details: bool,
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ProviderConnection {
    Codex,
    Claude,
    Gemini,
    Antigravity,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Tool {
    #[serde(skip)]
    pub id: String,
    pub name: String,
    pub local_terms: String,
    pub provider_connection: Option<ProviderConnection>,
    pub order: u8,
    pub tint: u8,
    pub enabled: bool,
    pub folder_variable: Option<String>,
    pub root_mode: RootMode,
    pub roots: Vec<Root>,
    pub session_shape: Option<SessionShape>,
    pub hours: bool,
    pub agent_report: Option<AgentReportPolicy>,
}

impl Tool {
    pub(crate) fn default_session_roots(&self) -> Option<[&str; 3]> {
        (self.folder_variable.as_deref() == Some("GOOSE_PATH_ROOT")).then(|| {
            [
                self.roots[0].path.as_str(),
                "Library/Application Support/goose",
                ".local/share/Block/goose",
            ]
        })
    }

    pub(crate) fn session_root(&self, folder: &Path) -> Option<&str> {
        let paths = self.default_session_roots()?;
        if crate::detect::matching_override(self, folder).is_some() {
            return None;
        }
        let home = crate::detect::scan_home()?;
        paths.into_iter().find(|path| {
            home.join(path)
                .canonicalize()
                .is_ok_and(|resolved| resolved == folder)
        })
    }

    pub(crate) fn session_marker(&self, folder: &Path, default: Option<&str>) -> PathBuf {
        if let Some(path) = default {
            let db = folder.join("sessions/sessions.db");
            if db.is_file() || path != self.roots[0].path {
                return db;
            }
        }
        folder.join(&self.roots[0].marker)
    }

    pub fn scan_marker(&self, folder: &Path, root: &Root) -> PathBuf {
        if self.default_session_roots().is_some() {
            return self.session_marker(folder, self.session_root(folder));
        }
        if self.accepts_direct_marker()
            && crate::detect::matching_override(self, folder)
                .is_some_and(|path| path.ends_with(&root.marker))
        {
            return folder.to_owned();
        }
        self.override_marker(folder, root)
    }

    pub(crate) fn accepts_direct_marker(&self) -> bool {
        matches!(
            self.folder_variable.as_deref(),
            Some("ANTIGRAVITY_DATA_DIR" | "CODEBUFF_DATA_DIR")
        )
    }

    pub(crate) fn override_marker(&self, folder: &Path, root: &Root) -> PathBuf {
        if self.accepts_direct_marker() && folder.ends_with(&root.marker) {
            return folder.to_owned();
        }
        folder.join(&root.marker)
    }
}

pub fn tools() -> &'static [Tool] {
    static TOOLS: OnceLock<Vec<Tool>> = OnceLock::new();
    TOOLS.get_or_init(|| {
        let definitions: BTreeMap<String, Tool> =
            serde_json::from_str(include_str!("../sources/tools.json"))
                .expect("The bundled tool catalog must be valid.");
        let mut tools: Vec<_> = definitions
            .into_iter()
            .map(|(id, mut tool)| {
                tool.id = id;
                tool
            })
            .collect();
        tools.sort_by_key(|tool| tool.order);
        tools
    })
}

pub fn enabled_tools() -> impl Iterator<Item = &'static Tool> {
    tools().iter().filter(|tool| tool.enabled)
}

pub fn tool(id: &str) -> Option<&'static Tool> {
    tools().iter().find(|tool| tool.id == id)
}

pub fn hour_tools() -> impl Iterator<Item = &'static Tool> {
    enabled_tools().filter(|tool| tool.hours)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeSet;
    use std::path::{Component, Path};

    #[test]
    fn catalog_has_unique_order_and_complete_enabled_definitions() {
        let mut orders = BTreeSet::new();
        let mut variables = BTreeSet::new();
        let relative = |text: &str| {
            !text.is_empty()
                && Path::new(text)
                    .components()
                    .all(|component| matches!(component, Component::Normal(_)))
        };
        for tool in tools() {
            assert!(!tool.id.is_empty());
            assert!(tool.id.bytes().all(|b| b.is_ascii_lowercase()));
            assert!(orders.insert(tool.order));
            assert!(!tool.name.is_empty() && !tool.name.chars().any(char::is_control));
            assert!(tool.tint < 10);
            assert_eq!(
                tool.agent_report.is_some(),
                tool.session_shape == Some(SessionShape::Agent)
            );
            if let Some(policy) = &tool.agent_report {
                assert!(
                    policy.metadata
                        || (!policy.activity_times && policy.project == ProjectPolicy::Unavailable)
                );
                assert!(!policy.activity_times || policy.period == PeriodPolicy::Day);
            }
            if tool.enabled {
                let variable = tool.folder_variable.as_ref().unwrap();
                assert!(!variable.is_empty() && variables.insert(variable));
                assert!(
                    variable
                        .bytes()
                        .all(|b| b.is_ascii_uppercase() || b == b'_')
                );
                assert!(!tool.roots.is_empty());
                assert!(tool.session_shape.is_some());
            }
            for root in &tool.roots {
                assert!(relative(&root.path));
                assert!(
                    relative(&root.marker)
                        || (root.marker == "." && root.kind == MarkerKind::Directory)
                );
            }
        }
        assert_eq!(
            orders.into_iter().collect::<Vec<_>>(),
            (0..18).collect::<Vec<_>>()
        );
        assert_eq!(
            enabled_tools()
                .map(|tool| tool.id.as_str())
                .collect::<Vec<_>>(),
            [
                "claude",
                "codex",
                "opencode",
                "amp",
                "droid",
                "codebuff",
                "hermes",
                "pi",
                "goose",
                "kilo",
                "copilot",
                "gemini",
                "antigravity",
                "kimi",
                "qwen",
                "openclaw",
                "grok",
                "zcode"
            ]
        );
        assert_eq!(
            hour_tools()
                .map(|tool| tool.id.as_str())
                .collect::<Vec<_>>(),
            ["claude"]
        );
    }
}
