//! Detection checks only whether known folders exist. It opens no log (OU-LOG-001).
//! For the process home, it honors catalog folder variables and root modes (OU-LOG-021).

use crate::tools::{MarkerKind, Root, RootMode, Tool, enabled_tools};
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Detected {
    pub tool: &'static str,
    /// The resolved folder. Links to one folder give one entry per tool (OU-DUP-008).
    pub folder: String,
}

pub fn detect(home: &Path) -> Vec<Detected> {
    detect_tools(home, enabled_tools())
}

/// Detect the disabled Pi candidate only for qualification.
#[cfg(feature = "pi-qualification")]
pub fn detect_pi_candidate(home: &Path) -> Vec<Detected> {
    detect_tools(home, crate::tools::tool("pi").into_iter())
}

fn honor_env_overrides(home: &Path) -> bool {
    // Never inherit operator variables for native-test synthetic homes or
    // explicit third-party homes.
    if !home.is_absolute() || std::env::var_os("OPENUSAGE_NATIVE_LOG_HOME").is_some() {
        return false;
    }
    let key = if cfg!(windows) { "USERPROFILE" } else { "HOME" };
    std::env::var_os(key).is_some_and(|env_home| {
        let env_home = Path::new(&env_home);
        env_home.is_absolute() && env_home == home
    })
}

fn override_folders(tool: &Tool) -> Option<Vec<PathBuf>> {
    let variable = tool.folder_variable.as_deref()?;
    let raw = std::env::var_os(variable)?;
    if raw.is_empty() {
        return None;
    }
    match tool.root_mode {
        RootMode::Single => {
            if raw.to_str().is_some_and(|text| text.trim().is_empty()) {
                None
            } else {
                Some(vec![PathBuf::from(raw)])
            }
        }
        RootMode::CommaList => {
            let Some(text) = raw.to_str() else {
                // Non-UTF-8 overrides are kept as a single candidate without splitting.
                return Some(vec![PathBuf::from(raw)]);
            };
            let entries: Vec<PathBuf> = text
                .split(',')
                .map(str::trim)
                .filter(|entry| !entry.is_empty())
                .map(PathBuf::from)
                .collect();
            (!entries.is_empty()).then_some(entries)
        }
    }
}

pub(crate) fn scan_home() -> Option<PathBuf> {
    let key = if cfg!(windows) { "USERPROFILE" } else { "HOME" };
    std::env::var_os("OPENUSAGE_NATIVE_LOG_HOME")
        .or_else(|| std::env::var_os(key))
        .map(PathBuf::from)
        .filter(|home| home.is_absolute())
}

pub(crate) fn has_matching_override(tool: &Tool, folder: &Path, marker: Option<&str>) -> bool {
    if !scan_home().is_some_and(|home| honor_env_overrides(&home)) {
        return false;
    }
    override_folders(tool).into_iter().flatten().any(|path| {
        path.is_absolute()
            && marker.is_none_or(|name| path.ends_with(name))
            && path.canonicalize().is_ok_and(|resolved| resolved == folder)
    })
}

fn marker_exists(marker: &Path, root: &Root) -> bool {
    match root.kind {
        MarkerKind::Directory => marker.is_dir(),
        MarkerKind::File => marker.is_file(),
    }
}

fn push_resolved(
    seen: &mut BTreeSet<String>,
    detected: &mut Vec<Detected>,
    tool: &'static str,
    folder: &Path,
) {
    let Some(resolved) = std::fs::canonicalize(folder)
        .ok()
        .and_then(|path| path.to_str().map(str::to_owned))
    else {
        return;
    };
    if seen.insert(resolved.clone()) {
        detected.push(Detected {
            tool,
            folder: resolved,
        });
    }
}

fn detect_tools(home: &Path, tools: impl Iterator<Item = &'static Tool>) -> Vec<Detected> {
    let use_env = honor_env_overrides(home);
    let mut detected = Vec::new();
    for tool in tools {
        let mut seen = BTreeSet::new();
        let overrides = if use_env {
            override_folders(tool)
        } else {
            None
        };
        let overrides = overrides.or_else(|| {
            if use_env && tool.folder_variable.as_deref() == Some("OPENCODE_DATA_DIR") {
                let data = PathBuf::from(std::env::var_os("XDG_DATA_HOME")?);
                return data.is_absolute().then(|| vec![data.join(&tool.id)]);
            }
            None
        });
        if let Some(folders) = overrides {
            for folder in folders {
                if folder.is_absolute()
                    && tool
                        .roots
                        .iter()
                        .any(|root| marker_exists(&tool.override_marker(&folder, root), root))
                {
                    push_resolved(&mut seen, &mut detected, tool.id.as_str(), &folder);
                }
            }
            continue;
        }
        if let Some(defaults) = tool.default_session_roots() {
            for path in defaults {
                let folder = home.join(path);
                if tool.session_marker(&folder, Some(path)).is_file() {
                    push_resolved(&mut seen, &mut detected, tool.id.as_str(), &folder);
                }
            }
            continue;
        }
        for root in &tool.roots {
            let folder = home.join(&root.path);
            if marker_exists(&tool.override_marker(&folder, root), root) {
                push_resolved(&mut seen, &mut detected, tool.id.as_str(), &folder);
            }
        }
    }
    detected
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::fs::symlink;

    #[cfg(feature = "pi-qualification")]
    #[test]
    // Production follows the catalog's switch for Pi. Either way, detection
    // checks only the folder and opens no record.
    fn pi_detection_follows_the_catalog_without_parsing_records() {
        let home = tempfile::tempdir().unwrap();
        let sessions = home.path().join(".pi/agent/sessions");
        std::fs::create_dir_all(&sessions).unwrap();
        std::fs::write(sessions.join("broken.jsonl"), b"\xff\xfe").unwrap();
        let production = detect(home.path());
        if crate::tools::tool("pi").unwrap().enabled {
            assert_eq!(production, detect_pi_candidate(home.path()));
        } else {
            assert!(production.is_empty());
        }
        assert_eq!(
            detect_pi_candidate(home.path()),
            [Detected {
                tool: "pi",
                folder: std::fs::canonicalize(&sessions)
                    .unwrap()
                    .to_str()
                    .unwrap()
                    .into(),
            }]
        );
    }

    #[test]
    fn detection_checks_known_folders_and_resolves_links() {
        let home = tempfile::tempdir().unwrap();
        let path = home.path();
        assert!(detect(path).is_empty());
        std::fs::create_dir_all(path.join(".claude/projects")).unwrap();
        std::fs::create_dir_all(path.join(".config")).unwrap();
        // A link to the same folder is one folder (OU-DUP-008).
        symlink(path.join(".claude"), path.join(".config/claude")).unwrap();
        // A Codex home without sessions has no logs to offer.
        std::fs::create_dir(path.join(".codex")).unwrap();
        let claude = std::fs::canonicalize(path.join(".claude")).unwrap();
        assert_eq!(
            detect(path),
            [Detected {
                tool: "claude",
                folder: claude.to_str().unwrap().into()
            }]
        );
        std::fs::write(path.join(".codex/sessions"), "not a folder").unwrap();
        assert_eq!(detect(path).len(), 1);
        std::fs::remove_file(path.join(".codex/sessions")).unwrap();
        std::fs::create_dir(path.join(".codex/sessions")).unwrap();
        assert_eq!(
            detect(path).iter().map(|d| d.tool).collect::<Vec<_>>(),
            ["claude", "codex"]
        );
    }

    #[test]
    fn every_catalog_tool_is_detected_from_its_first_known_folder() {
        for tool in crate::tools::enabled_tools() {
            let home = tempfile::tempdir().unwrap();
            let root = &tool.roots[0];
            let folder = home.path().join(&root.path);
            let marker = if root.marker == "." {
                folder
            } else {
                folder.join(&root.marker)
            };
            match root.kind {
                MarkerKind::Directory => std::fs::create_dir_all(&marker).unwrap(),
                MarkerKind::File => {
                    std::fs::create_dir_all(marker.parent().unwrap()).unwrap();
                    std::fs::write(&marker, b"").unwrap();
                }
            }
            let found = detect(home.path());
            assert_eq!(found.len(), 1, "{}", tool.id);
            assert_eq!(found[0].tool, tool.id);
        }
        assert_eq!(crate::tools::enabled_tools().count(), 18);
    }
}
