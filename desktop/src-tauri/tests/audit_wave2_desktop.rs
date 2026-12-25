#![cfg(all(target_os = "linux", feature = "native-test"))]

#[path = "../../../tests/support/audit_wave2.rs"]
mod fixture;
use fixture::*;
use openusage_desktop::{
    WorkspaceService,
    service::Memory,
    surfaces::{PANEL, Surface},
    tray::TrayService,
    workspace::{StorageState, Workspace},
};
use serde_json::{Value, to_value};
use std::{env, fs, os::unix::fs::DirBuilderExt, path::PathBuf, process::Command};

fn isolated(name: &str, case: &str, check: impl FnOnce(WorkspaceService, PathBuf)) {
    if let Some(child) = env::var_os("OU_WAVE2_CASE") {
        assert_eq!(child, case);
        let home = PathBuf::from(env::var_os("HOME").unwrap());
        let dir = seed(&home, case);
        let service = WorkspaceService::start(Memory::default(), false);
        let mut workspace =
            Workspace::with_services(dir, service.1.clone(), service.2.clone()).unwrap();
        assert_eq!(
            workspace
                .bootstrap_with_key(|| panic!("unexpected vault access"))
                .storage,
            StorageState::Ready
        );
        *service.0.lock().unwrap() = Some(workspace);
        check(service.clone(), home.join("config/app.openusage.desktop"));
        assert!(service.quit());
        return;
    }
    let root = tempfile::tempdir().unwrap();
    let home = root.path().join("home");
    fs::DirBuilder::new().mode(0o700).create(&home).unwrap();
    let output = Command::new(env::current_exe().unwrap())
        .env_clear()
        .current_dir(&home)
        .env("HOME", &home)
        .env("XDG_DATA_HOME", home.join("data"))
        .env("XDG_CONFIG_HOME", home.join("config"))
        .env("TZ", "UTC")
        .env("OPENUSAGE_NATIVE_FIXTURE_ROOT", root.path())
        .env("OPENUSAGE_NATIVE_CLOCK", NOW)
        .env("OPENUSAGE_NATIVE_SEED", "1")
        .env("OU_WAVE2_CASE", case)
        .env("DBUS_SESSION_BUS_ADDRESS", "unix:path=/nonexistent")
        .args(["--exact", name, "--nocapture"])
        .output()
        .unwrap();
    let stdout = String::from_utf8_lossy(&output.stdout);
    assert!(
        output.status.success() && stdout.contains("1 passed"),
        "{stdout}{}",
        String::from_utf8_lossy(&output.stderr)
    );
}

fn states(tray: &TrayService) -> [Value; 2] {
    [
        to_value(tray.state(None)).unwrap(),
        to_value(tray.surfaces_state()).unwrap(),
    ]
}

macro_rules! marks {
    ($($name:ident => $expected:expr),*) => {$(
        #[test]
        fn $name() {
            isolated(stringify!($name),stringify!($name),|service,dir|{
                let tray = TrayService::start(service,dir,None,None,false);
                for state in states(&tray) {
                    let limit = &state["summary"]["limits"][0];
                    assert_eq!(limit["profileId"],ID,"{state}");
                    assert_eq!(limit["remainingPercent"],15);
                    let pace = &limit["pace"];
                    let expected_pace = if stringify!($name) == "fresh" {"idle"} else {"not_available"};
                    assert_eq!((&limit["mark"],&pace["state"]),(&serde_json::json!($expected),&serde_json::json!(expected_pace)),"{limit}");
                    if expected_pace == "not_available" {
                        assert!(pace["evenPaceBp"].is_null() && pace["projectedUsedBp"].is_null(),"{limit}");
                    }
                }
            });
        }
    )*};
}
marks!(fresh => Value::Null, offline => "stale", auth => "stale", unauthorized => "stale",
    unsupported => "stale", error => "stale", due => "reset_passed", moved => "reset_passed");

#[test]
fn reset_panel() {
    isolated("reset_panel", "fresh", |service, dir| {
        let start = || TrayService::start(service.clone(), dir.clone(), None, None, false);
        let tray = start();
        let mut panel = Surface::new(PANEL);
        panel.metrics.show_tools = false;
        tray.save_surface(panel, false).unwrap();
        let tools = |tray: &TrayService| {
            let [icon, surfaces] = states(tray);
            (
                icon["preferences"]["tools"].as_bool().unwrap(),
                surfaces["surfaces"][0]["metrics"]["showTools"]
                    .as_bool()
                    .unwrap(),
            )
        };
        assert_eq!(tools(&tray), (false, false));
        tray.reset_surface(PANEL).unwrap();
        assert_eq!([tools(&tray), tools(&start())], [(true, true); 2]);
    });
}

#[test]
fn presentation_read_failure() {
    isolated("presentation_read_failure", "fresh", |service, dir| {
        let path = dir.join("surfaces.v1.json");
        let visible = || {
            let tray = TrayService::start(service.clone(), dir.clone(), None, None, false);
            let [icon, surfaces] = states(&tray);
            assert_eq!(surfaces["summary"]["limits"][0]["remainingPercent"], 15);
            (
                icon.to_string().contains(LABEL),
                surfaces.to_string().contains(LABEL),
                surfaces["presentationMode"].as_bool().unwrap(),
            )
        };
        let failures =
            presentation_cases(&path, visible, (true, true, false), (false, false, true));
        assert!(failures.is_empty(), "{failures:?}");
    });
}
