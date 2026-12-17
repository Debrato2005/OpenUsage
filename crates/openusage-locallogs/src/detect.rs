//! Detection checks only whether known folders exist. It opens no log (OU-LOG-001).

use crate::tools::{MarkerKind, Tool, enabled_tools};
use std::collections::BTreeSet;
use std::path::Path;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Detected {
    pub tool: &'static str,
    /// The resolved folder. Links to one folder give one entry (OU-DUP-008).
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

fn detect_tools(home: &Path, tools: impl Iterator<Item = &'static Tool>) -> Vec<Detected> {
    let mut seen = BTreeSet::new();
    let mut detected = Vec::new();
    for tool in tools {
        for root in &tool.roots {
            let folder = home.join(&root.path);
            let marker = folder.join(&root.marker);
            let exists = match root.kind {
                MarkerKind::Directory => marker.is_dir(),
                MarkerKind::File => marker.is_file(),
            };
            if !exists {
                continue;
            }
            let Some(resolved) = std::fs::canonicalize(&folder)
                .ok()
                .and_then(|path| path.to_str().map(str::to_owned))
            else {
                continue;
            };
            if seen.insert(resolved.clone()) {
                detected.push(Detected {
                    tool: tool.id.as_str(),
                    folder: resolved,
                });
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
