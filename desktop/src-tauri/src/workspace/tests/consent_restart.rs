use super::*;
use openusage_locallogs as locallogs;
use openusage_storage::LogConsent;
use std::os::unix::fs::PermissionsExt;

const FIRST: &str = "2026-12-19T10:00:00.000Z";
const EDIT: &str = "2026-12-19T10:01:00.000Z";

// AT-112. No scanner runs between discovery and Save. Timestamps alone cannot
// distinguish this deliberate opt-out from a row written by an old Settings bug.
fn explicit_opt_out(first_granted: bool) {
    let temp = tempfile::Builder::new()
        .permissions(std::fs::Permissions::from_mode(0o700))
        .tempdir()
        .unwrap();
    let root = temp.path();
    let database = root.join("test.db");
    let vault_key = [73; 32];
    let mut workspace = Workspace::new(root.join("workspace")).unwrap();
    workspace.storage = Some(Storage::create(&database, &vault_key).unwrap());
    let folder = |name: &str| {
        let path = root.join(name);
        std::fs::create_dir(&path).unwrap();
        path.to_str().unwrap().to_owned()
    };
    let codex = folder("codex");
    let first = folder("claude-main");
    let second = folder("claude-extra");
    let saved = [("codex", codex.as_str())];
    let targets = [("claude", first.as_str())];
    workspace
        .set_local_log_consent(&saved, &["codex".into()], &[], FIRST)
        .unwrap();
    if first_granted {
        workspace
            .set_local_log_consent(&targets, &["claude".into()], &[], EDIT)
            .unwrap();
    }
    workspace
        .set_local_log_consent(&targets, &[], &["claude".into()], EDIT)
        .unwrap();
    let selected = |workspace: &mut Workspace| {
        workspace
            .log_sources()
            .unwrap()
            .into_iter()
            .find(|s| s.folder == first)
            .unwrap()
            .consent
    };
    assert_eq!(selected(&mut workspace), LogConsent::Withdrawn);
    drop(workspace);

    let detected = [first.clone(), second.clone()].map(|folder| locallogs::Detected {
        tool: "claude",
        folder,
    });
    for _ in 0..2 {
        let mut reopened = Workspace::new(root.join("workspace")).unwrap();
        reopened.storage = Some(Storage::open(&database, &vault_key).unwrap());
        let plan = reopened.discovered_log_plan(&detected).unwrap();
        assert_eq!(selected(&mut reopened), LogConsent::Withdrawn);
        let folders: Vec<_> = plan
            .into_iter()
            .flat_map(|group| group.sources)
            .map(|s| s.folder)
            .collect();
        assert_eq!(folders.as_slice(), std::slice::from_ref(&codex));
    }
    // Re-enabling the tool applies to both detected folders.
    let mut reopened = Workspace::new(root.join("workspace")).unwrap();
    reopened.storage = Some(Storage::open(&database, &vault_key).unwrap());
    reopened
        .set_local_log_consent(
            &[("claude", &first), ("claude", &second)],
            &["claude".into()],
            &[],
            "2026-12-19T10:02:00.000Z",
        )
        .unwrap();
    let mut folders: Vec<_> = reopened
        .discovered_log_plan(&detected)
        .unwrap()
        .into_iter()
        .flat_map(|group| group.sources)
        .map(|s| s.folder)
        .collect();
    folders.sort();
    assert_eq!(folders, [second, first, codex]);
}

#[test]
fn at112_explicit_withdrawal_on_first_save_survives_discovery_and_restart() {
    explicit_opt_out(false);
}

#[test]
fn at112_same_timestamp_opt_out_stays_off_when_a_second_folder_appears() {
    explicit_opt_out(true);
}
