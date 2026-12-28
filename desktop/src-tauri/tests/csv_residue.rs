//! OU-SEC-018, OU-UI-011, AT-31. Linux desktop CSV publication after a short write.
#![cfg(target_os = "linux")]

use openusage_desktop::{
    WorkspaceService,
    local_usage_export::export_local_usage,
    readings_export::{self, ExportFormat},
    restore,
    service::Memory,
    workspace::{CommandError, StorageState, Workspace},
};
use openusage_locallogs::{AgentPeriod, TokenDetails, UsagePeriod};
use openusage_storage::{ActivityReading, ActivitySummaryValues};
use openusage_storage::{
    ActivitySourceKind, GroupedLocalScan, LogConsent, ProfileBinding, ProfileBindingInput,
    ProfileConnectionState, ProfileIdentityEvidence, QuotaLimit, QuotaReading, QuotaWindow,
    Storage,
};
use serde_json::json;
use std::{
    collections::BTreeMap, ffi::OsString, fs, os::unix::fs::PermissionsExt, path::Path,
    process::Command,
};
use std::{env, time::SystemTime};
mod evidence {
    use openusage_storage as storage;
    include!("../../../tests/support/reading_evidence.rs");
}

const KEY: [u8; 32] = [108; 32];
const PROFILE: &str = "6c000000-0000-4000-8000-000000000001";
const LOCAL: &str = "usage.csv";

fn seed(home: &Path, local: bool) {
    let mut db = Storage::create(&home.join("openusage.db"), &KEY).unwrap();
    let observed = "2026-12-19T02:58:00.000Z";
    if local {
        let src = db
            .set_log_source(
                "codex",
                "/srv/synthetic/codex",
                LogConsent::Granted,
                observed,
            )
            .unwrap()
            .id;
        db.save_grouped_local_scan(&GroupedLocalScan {
            tool: "codex",
            source_ids: &[src],
            time_zone: Some("UTC"),
            scanner_version: "20.0.48",
            observed_at_utc: observed,
            periods: &[AgentPeriod {
                period: UsagePeriod::Day("2026-12-19".into()),
                total_tokens: 400,
                details: TokenDetails::default(),
                estimated_value_micros: None,
                models: vec![],
            }],
            sessions: Some(&[]),
        })
        .unwrap();
        return;
    }
    let uuid = |n: u32| format!("6c000000-0000-4000-8000-{n:012}");
    let binding = ProfileBinding {
        profile_id: uuid(1),
        home_reference: uuid(2),
        binding_id: uuid(3),
    };
    db.create_profile(&binding.profile_id, "Synthetic", &binding.home_reference)
        .unwrap();
    db.record_profile_connection(
        &binding.profile_id,
        &binding.home_reference,
        ProfileConnectionState::Connected,
    )
    .unwrap();
    let identity = ProfileIdentityEvidence {
        email: "csv@example.invalid".into(),
        plan: Some("Pro".into()),
    };
    let association = ProfileBindingInput {
        profile_id: binding.profile_id.clone(),
        expected_home_reference: binding.home_reference.clone(),
        expected_previous_binding_id: None,
        new_binding_id: binding.binding_id.clone(),
        evidence: identity.clone(),
        observed_at_utc: observed.into(),
    };
    db.accept_quota(
        evidence::quota(QuotaReading {
            run_id: uuid(4),
            binding: binding.clone(),
            identity_evidence: identity.clone(),
            provider_version: "0.163.0".into(),
            source_kind: ActivitySourceKind::TestFixture,
            started_at_utc: observed.into(),
            observed_at_utc: observed.into(),
            completed_at_utc: observed.into(),
            limits: vec![QuotaLimit {
                limit_id: "codex".into(),
                limit_name: None,
                primary: Some(QuotaWindow {
                    used_percent: 35,
                    window_duration_mins: Some(300),
                    resets_at_unix: Some(1797656400),
                }),
                secondary: None,
                reached_type: None,
                monthly_credit_limit: None,
                spend_control_reached: None,
            }],
            available_reset_credits: None,
            reset_credit_details: None,
            evidence: None,
        }),
        Some(association),
    )
    .unwrap();
    db.accept_activity(evidence::activity(ActivityReading {
        run_id: uuid(5),
        binding,
        identity_evidence: identity,
        provider_version: "0.163.0".into(),
        source_kind: ActivitySourceKind::TestFixture,
        started_at_utc: observed.into(),
        observed_at_utc: observed.into(),
        completed_at_utc: observed.into(),
        summary: ActivitySummaryValues {
            lifetime_tokens: Some("9007199254740993".into()),
            ..Default::default()
        },
        daily_usage: None,
        evidence: None,
    }))
    .unwrap();
}

fn constrain(limit: u64, ignore: bool) {
    let cap = libc::rlimit {
        rlim_cur: limit,
        rlim_max: limit,
    };
    // Only the isolated child changes signal state, after opening its workspace.
    unsafe {
        let mut set = std::mem::zeroed();
        assert_eq!(libc::sigemptyset(&mut set), 0);
        assert_eq!(libc::sigaddset(&mut set, libc::SIGXFSZ), 0);
        assert_eq!(
            libc::pthread_sigmask(libc::SIG_UNBLOCK, &set, std::ptr::null_mut()),
            0
        );
        assert_ne!(
            libc::signal(
                libc::SIGXFSZ,
                if ignore { libc::SIG_IGN } else { libc::SIG_DFL }
            ),
            libc::SIG_ERR
        );
        assert_eq!(libc::setrlimit(libc::RLIMIT_FSIZE, &cap), 0);
    }
}

fn save(route: &str, phase: &str, limit: u64, ignore: bool) -> Result<(), CommandError> {
    let home = env::current_dir().unwrap();
    let out = home.join("out");
    let svc = WorkspaceService::start(Memory::default(), false);
    let mut ws = Workspace::with_services(home, svc.1.clone(), svc.2.clone()).unwrap();
    assert_eq!(
        ws.bootstrap_with_key(|| Ok(Some(zeroize::Zeroizing::new(KEY))))
            .storage,
        StorageState::Ready
    );
    let snapshot = match route {
        "latest" => ws.readings_export(&[PROFILE.into()], false),
        "quota" => ws.quota_history_export(PROFILE, false),
        "activity" => ws.activity_history_export(PROFILE, false),
        "local" | "overwrite" => {
            *svc.0.lock().unwrap() = Some(ws);
            let body = json!({"confirmed":true,"format":"csv","fileName":LOCAL,
                "overwrite":route=="overwrite" && phase!="refuse"});
            if limit > 0 {
                constrain(limit, ignore);
            }
            let saved = export_local_usage(Some(&body), &svc, &out)?;
            let receipt = serde_json::to_value(saved).unwrap();
            assert_eq!(receipt["fileName"], LOCAL);
            assert_eq!(receipt["rowCount"], 7);
            return Ok(());
        }
        _ => unreachable!(),
    }
    .unwrap();
    assert!(!snapshot.rows.is_empty());
    let when = restore::timestamp(SystemTime::now()).unwrap();
    if limit > 0 {
        constrain(limit, ignore);
    }
    let receipt = readings_export::create(&out, snapshot, ExportFormat::Csv, false, when)?;
    assert!(out.join(receipt.file_name).is_file());
    Ok(())
}

fn files(out: &Path) -> BTreeMap<OsString, Vec<u8>> {
    fs::read_dir(out)
        .unwrap()
        .map(|entry| {
            let entry = entry.unwrap();
            assert!(entry.file_type().unwrap().is_file());
            (entry.file_name(), fs::read(entry.path()).unwrap())
        })
        .collect()
}

fn exercise(name: &str, route: &str, ignore: bool) {
    if let Ok(phase) = env::var("OU_CSV_CHILD") {
        let limit = env::var("OU_CSV_LIMIT").unwrap().parse().unwrap();
        let result = save(route, &phase, limit, ignore);
        match phase.as_str() {
            "limited" => assert_eq!(result, Err(CommandError::ExportUnavailable)),
            "refuse" => assert_eq!(result, Err(CommandError::ExportFileExists)),
            "baseline" | "retry" => result.unwrap(),
            _ => unreachable!(),
        }
        println!("completed {phase}");
        return;
    }
    let temp = tempfile::tempdir().unwrap();
    let home = temp.path();
    fs::set_permissions(home, fs::Permissions::from_mode(0o700)).unwrap();
    let out = home.join("out");
    fs::create_dir(&out).unwrap();
    fs::set_permissions(&out, fs::Permissions::from_mode(0o700)).unwrap();
    let local = matches!(route, "local" | "overwrite");
    seed(home, local);
    let run = |phase: &str, limit: usize| {
        let result = Command::new("/usr/bin/timeout")
            .args(["-k", "2", "30"])
            .arg(env::current_exe().unwrap())
            .args(["--exact", name, "--nocapture", "--test-threads=1"])
            .current_dir(home)
            .env_clear()
            .env("HOME", home)
            .env("TMPDIR", home)
            .env("OU_CSV_CHILD", phase)
            .env("OU_CSV_LIMIT", limit.to_string())
            .output()
            .unwrap();
        let stdout = String::from_utf8_lossy(&result.stdout);
        eprintln!(
            "{phase} {} {stdout} {}",
            result.status,
            String::from_utf8_lossy(&result.stderr)
        );
        result.status.success() && stdout.contains(&format!("completed {phase}"))
    };
    assert!(run("baseline", 0));
    let mut baseline = files(&out);
    assert_eq!(baseline.len(), 1);
    let (file, bytes) = baseline.pop_first().unwrap();
    assert_eq!(Path::new(&file).extension().unwrap(), "csv");
    if local {
        assert_eq!(file, LOCAL);
    }
    let csv = std::str::from_utf8(&bytes).unwrap();
    assert!(csv.lines().count() > 1 && !csv.contains("csv@example.invalid"));
    assert_eq!(
        fs::metadata(out.join(&file)).unwrap().permissions().mode() & 0o777,
        0o600
    );
    if route == "local" {
        fs::remove_file(out.join(&file)).unwrap();
    }
    if route == "overwrite" {
        fs::write(out.join(&file), b"existing destination").unwrap();
        let before = files(&out);
        assert!(run("refuse", 0));
        assert_eq!(files(&out), before);
    }
    let before = files(&out);
    let limit = bytes.len() / 2;
    let handled = run("limited", limit);
    let after = files(&out);
    for (path, data) in &after {
        if !before.contains_key(path) {
            eprintln!(
                "extra {path:?} bytes={} exact_prefix={}",
                data.len(),
                data == &bytes[..limit]
            );
        }
    }
    let retried = run("retry", 0);
    let mut final_files = files(&out);
    let mut expected = before.clone();
    if local {
        expected.insert(LOCAL.into(), bytes);
    } else {
        let added: Vec<_> = final_files
            .keys()
            .filter(|p| {
                !before.contains_key(*p) && Path::new(p).extension().is_some_and(|ext| ext == "csv")
            })
            .cloned()
            .collect();
        assert_eq!(added.len(), 1);
        expected.insert(added[0].clone(), bytes);
    }
    let exact = expected
        .iter()
        .all(|(p, b)| final_files.remove(p).as_ref() == Some(b));
    let protected = if local {
        after.get(&file) == before.get(&file)
    } else {
        after.get(&file) == before.get(&file)
            && !after
                .keys()
                .any(|p| p != &file && Path::new(p).extension().is_some_and(|e| e == "csv"))
    };
    let clean = after == before;
    eprintln!(
        "handled={handled} protected={protected} clean={clean} retried={retried} exact={exact} leftovers={:?}",
        final_files.keys()
    );
    assert!(handled && protected && clean && retried && exact && final_files.is_empty());
}

macro_rules! cases {
    ($route:literal,$default:ident,$ignored:ident) => {
        #[test]
        fn $default() {
            exercise(stringify!($default), $route, false)
        }
        #[test]
        fn $ignored() {
            exercise(stringify!($ignored), $route, true)
        }
    };
}
cases!("latest", latest_default, latest_ignored);
cases!("quota", quota_default, quota_ignored);
cases!("activity", activity_default, activity_ignored);
cases!("local", local_default, local_ignored);
cases!("overwrite", overwrite_default, overwrite_ignored);
