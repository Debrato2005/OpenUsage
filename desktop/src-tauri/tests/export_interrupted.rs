#![cfg(all(target_os = "linux", target_arch = "x86_64"))]
#[path = "../../../tests/support/interrupted/runner.rs"]
mod runner;
use openusage_desktop::{
    WorkspaceService,
    local_usage_export::export_local_usage,
    readings_export::{self, ExportFormat},
    restore,
    service::Memory,
    workspace::{CommandError, StorageState, Workspace},
};
use runner::seed;
use seed::KEY;
use serde_json::json;
use std::{env, time::SystemTime};

const PROFILE: &str = "6c000000-0000-4000-8000-000000000001";

fn run(route: &str, fmt: &str) -> Result<(), CommandError> {
    let home = env::current_dir().unwrap();
    let out = home.join("out");
    let local = route == "local";

    let svc = WorkspaceService::start(Memory::default(), false);
    let mut ws = Workspace::with_services(home, svc.1.clone(), svc.2.clone()).unwrap();
    assert_eq!(
        ws.bootstrap_with_key(|| Ok(Some(zeroize::Zeroizing::new(KEY))))
            .storage,
        StorageState::Ready
    );
    if route == "application" {
        let when = restore::timestamp(SystemTime::now()).unwrap();
        println!(
            "RECEIPT {}",
            serde_json::to_string(&openusage_desktop::application_export::create(
                &out, &mut ws, when, false
            )?)
            .unwrap()
        );
        return Ok(());
    }
    if local {
        *svc.0.lock().unwrap() = Some(ws);
        let body = json!({
            "confirmed": true,
            "format": fmt,
            "fileName": format!("usage.{fmt}"),
            "overwrite": env::var("CONSENT").unwrap() == "yes"
        });
        println!(
            "RECEIPT {}",
            serde_json::to_string(&export_local_usage(Some(&body), &svc, &out)?).unwrap()
        );
    } else {
        let data = match route {
            "latest" => ws.readings_export(
                &(0..12)
                    .map(|index| format!("6c000000-0000-4000-8000-{:012}", index * 10 + 1))
                    .collect::<Vec<_>>(),
                false,
            ),
            "quota" => ws.quota_history_export(PROFILE, false),
            "activity" => ws.activity_history_export(PROFILE, false),
            _ => panic!(),
        }
        .unwrap();
        assert!(!data.rows.is_empty());
        let when = restore::timestamp(SystemTime::now()).unwrap();
        println!(
            "RECEIPT {}",
            serde_json::to_string(&readings_export::create(
                &out,
                data,
                if fmt == "csv" {
                    ExportFormat::Csv
                } else {
                    ExportFormat::Json
                },
                false,
                when
            )?)
            .unwrap()
        );
    }
    Ok(())
}

#[test]
fn desktop_child() {
    let Ok(route) = env::var("OU_ENOSPC_CHILD") else {
        return;
    };
    if let Err(error) = run(&route, &env::var("FORMAT").unwrap()) {
        println!("FAILURE {}", serde_json::to_string(&error).unwrap());
        std::process::exit(1);
    }
}

#[test]
fn export_interrupted() {
    let root = seed::private_home();
    seed::seed(root.path(), true);
    runner::matrix(root.path(), &env::current_exe().unwrap(), "desktop");
}
