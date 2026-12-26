#![cfg(unix)]
#[path = "launch_reads/sql.rs"]
mod sql;
use openusage_desktop::{
    WorkspaceService,
    local_usage::load_local_usage,
    workspace::{CommandError, Workspace},
};
use openusage_locallogs::{AgentPeriod, AgentSession, ModelDetail, UsagePeriod};
use openusage_storage::*;
use serde_json::{Value, json, to_value};
use std::{os::unix::fs::PermissionsExt, path::Path, process::Command};

const NOW: &str = "2026-11-16T00:00:00.000Z";
const KEY: [u8; 32] = [59; 32];
const DAY: &str = "2025-01-31";
const FIRST: &str = "2025-01-30T00:00:00.000Z";
const END: &str = "2025-02-01T00:00:00.000Z";

fn private(case: fn(&Path)) {
    let name = std::thread::current().name().unwrap().to_owned();
    if std::env::var("OU_READ_CASE").as_deref() == Ok(&name) {
        assert_eq!(
            std::env::var_os("OPENUSAGE_NATIVE_LOG_HOME"),
            std::env::var_os("HOME")
        );
        sql::start();
        case(Path::new(&std::env::var_os("HOME").unwrap()));
        return;
    }
    let home = tempfile::Builder::new()
        .permissions(std::fs::Permissions::from_mode(0o700))
        .tempdir()
        .unwrap();
    let result = Command::new(std::env::current_exe().unwrap())
        .env_clear()
        .current_dir(home.path())
        .env("HOME", home.path())
        .env("OPENUSAGE_NATIVE_LOG_HOME", home.path())
        .env("OU_READ_CASE", &name)
        .args(["--exact", &name, "--nocapture"])
        .output()
        .unwrap();
    assert!(
        result.status.success(),
        "{} {}",
        String::from_utf8_lossy(&result.stdout),
        String::from_utf8_lossy(&result.stderr)
    );
}

fn create(root: &Path) -> Storage {
    Storage::create(&root.join("openusage.db"), &KEY).unwrap()
}
fn connection(root: &Path) -> rusqlite::Connection {
    let db = rusqlite::Connection::open(root.join("openusage.db")).unwrap();
    let hex = KEY.iter().map(|b| format!("{b:02x}")).collect::<String>();
    db.pragma_update(None, "key", format!("x'{hex}'")).unwrap();
    db
}
fn source(db: &mut Storage, root: &Path, tool: &str) -> String {
    let dir = root.join(tool);
    std::fs::create_dir_all(&dir).unwrap();
    db.set_log_source(tool, dir.to_str().unwrap(), LogConsent::Granted, NOW)
        .unwrap()
        .id
}
fn models(n: u64) -> Vec<ModelDetail> {
    [("alpha", Some(n)), ("beta", Some(0))]
        .map(|(name, total_tokens)| ModelDetail {
            model: name.into(),
            total_tokens,
            details: Default::default(),
            estimated_value_micros: None,
        })
        .to_vec()
}
fn session(i: u64, last: Option<&str>) -> AgentSession {
    AgentSession {
        session_key: format!("key-{i:05}"),
        project: None,
        first_activity_utc: None,
        last_activity_utc: last.map(str::to_owned),
        total_tokens: i + 1,
        details: Default::default(),
        estimated_value_micros: None,
        models: models(i + 1),
    }
}
fn period(date: Option<&str>, n: u64) -> AgentPeriod {
    AgentPeriod {
        period: date.map_or(UsagePeriod::Unplaced, |d| UsagePeriod::Day(d.into())),
        total_tokens: n,
        details: Default::default(),
        estimated_value_micros: None,
        models: models(n),
    }
}
fn save(
    db: &mut Storage,
    tool: &str,
    id: &str,
    zone: Option<&str>,
    days: &[AgentPeriod],
    sessions: &[AgentSession],
    projects: Option<&ProjectScan>,
) {
    db.save_grouped_local_scan_with_projects(
        &GroupedLocalScan {
            tool,
            source_ids: &[id.into()],
            time_zone: zone,
            scanner_version: "20.0.48",
            observed_at_utc: NOW,
            periods: days,
            sessions: Some(sessions),
        },
        projects,
    )
    .unwrap();
}
fn selection(db: &mut Storage, id: &str, n: u64) -> i64 {
    let days = [
        period(Some("2025-01-01"), 1),
        period(Some("2025-01-30"), 30),
        period(Some(DAY), 31),
        period(None, 77),
    ];
    let mut sessions: Vec<_> = (0..10)
        .map(|i| {
            session(
                i,
                Some(if i < 5 {
                    FIRST
                } else {
                    "2025-01-31T23:59:59.999Z"
                }),
            )
        })
        .collect();
    sessions.extend([session(10, None), session(11, None)]);
    sessions.extend((12..12 + n).map(|i| {
        session(
            i,
            Some(if i % 2 == 0 {
                END
            } else {
                "2025-01-29T23:59:59.999Z"
            }),
        )
    }));
    save(db, "pi", id, Some("UTC"), &days, &sessions, None);
    let (read, queries) = sql::measure(|| db.local_usage_read("2025-01-30", DAY).unwrap());
    let g = &read.grouped[0];
    assert_eq!(
        g.dated.iter().map(|p| &p.period).collect::<Vec<_>>(),
        days[1..3].iter().collect::<Vec<_>>()
    );
    assert_eq!(g.unplaced.as_ref().unwrap().period, days[3]);
    assert_eq!(
        g.dated_sessions
            .iter()
            .map(|r| &r.session)
            .collect::<Vec<_>>(),
        sessions[5..10]
            .iter()
            .chain(&sessions[..5])
            .collect::<Vec<_>>()
    );
    assert_eq!(
        g.unplaced_sessions
            .iter()
            .map(|r| &r.session)
            .collect::<Vec<_>>(),
        sessions[10..12].iter().collect::<Vec<_>>()
    );
    let costs: Vec<_> = queries
        .iter()
        .filter(|q| q.sql.contains("local_usage_record"))
        .map(|q| q.steps)
        .collect();
    eprintln!("{n} irrelevant sessions, record/model VM steps {costs:?}");
    assert!(!costs.is_empty());
    queries.iter().map(|q| i64::from(q.steps)).sum()
}
#[test]
fn bounded_window() {
    private(|root| {
        let mut db = create(root);
        let id = source(&mut db, root, "pi");
        let plans = connection(root);
        for predicate in [
            "kind IN ('day','unplaced')",
            "kind='session' AND last_activity_utc >= '2025-01-30'",
            "kind='session' AND last_activity_utc IS NULL",
        ] {
            let sql = format!(
                "EXPLAIN QUERY PLAN SELECT id FROM local_usage_records WHERE tool='pi' AND {predicate}"
            );
            let plan: String = plans.query_row(&sql, [], |r| r.get(3)).unwrap();
            eprintln!("{predicate}: {plan}");
        }
        let small = selection(&mut db, &id, 100);
        let large = selection(&mut db, &id, 10000);
        assert!(
            large <= 2 * small,
            "fixed output VM steps {small} -> {large}"
        );
    })
}
#[test]
fn no_window() {
    private(|root| {
        let mut db = create(root);
        let id = source(&mut db, root, "opencode");
        let sessions = [session(1, Some(END)), session(2, None)];
        save(
            &mut db,
            "opencode",
            &id,
            Some("UTC"),
            &[period(None, 3)],
            &sessions,
            None,
        );
        // Current tools all pin a zone. Exercise the schema's older unplaced scope.
        assert_eq!(connection(root).execute("UPDATE local_usage_scopes SET period_kind='unplaced',time_zone=NULL WHERE tool='opencode'",[]).unwrap(),1);
        let read = db.local_usage_read(DAY, DAY).unwrap();
        let g = &read.grouped[0];
        assert!(g.window.is_none() && g.dated_sessions.is_empty());
        assert_eq!(
            g.unplaced_sessions
                .iter()
                .map(|s| s.session.clone())
                .collect::<Vec<_>>(),
            sessions
        );
    })
}
#[test]
fn project_models() {
    private(|root| {
        let mut db = create(root);
        let id = source(&mut db, root, "claude");
        db.grant_projects("claude", None, &|_| None, NOW).unwrap();
        let sessions: Vec<_> = (0..48)
            .map(|i| AgentSession {
                first_activity_utc: Some(FIRST.into()),
                ..session(i, Some("2025-01-31T12:00:00.000Z"))
            })
            .collect();
        let pid = "a".repeat(64);
        let projects = ProjectScan {
            grant_id: db.project_consents().unwrap()["claude"].clone(),
            names: vec![ProjectName {
                id: pid.clone(),
                alias: "Private project".into(),
            }],
            sessions: sessions
                .iter()
                .map(|s| (s.session_key.clone(), Some(pid.clone())))
                .collect(),
            days: None,
        };
        save(
            &mut db,
            "claude",
            &id,
            Some("UTC"),
            &[period(Some(DAY), 1176)],
            &sessions,
            Some(&projects),
        );
        let read = |db: &Storage| {
            db.saved_projects(("2025-01-30", DAY), (FIRST, END))
                .unwrap()
        };
        let (saved, queries) = sql::measure(|| read(&db));
        assert_eq!(saved.sessions.len(), sessions.len());
        for (a, b) in saved.sessions.iter().zip(&sessions) {
            assert_eq!(a.session_key, b.session_key);
            assert_eq!(
                a.models,
                [
                    ("alpha".into(), Some(b.total_tokens)),
                    ("beta".into(), Some(0))
                ]
            );
        }
        let svc = service(root);
        let view = || {
            report(
                &svc,
                json!({"period":"day","since":"2025-01-30","until":DAY}),
            )
        };
        assert_eq!(view()["projects"][0]["project"], "Private project");
        db.rename_project(&pid, "Changed").unwrap();
        assert_eq!(view()["projects"][0]["project"], "Changed");
        assert_eq!(read(&db).projects[0].alias, "Changed");
        db.revoke_projects("claude").unwrap();
        assert!(read(&db).sessions.is_empty() && read(&db).projects.is_empty());
        let hidden = view();
        assert_eq!(hidden["projects"], json!([]));
        assert_eq!(hidden["sessions"].as_array().unwrap().len(), 48);
        assert!(
            hidden["sessions"]
                .as_array()
                .unwrap()
                .iter()
                .all(|s| s.get("project") == Some(&Value::Null))
        );
        assert!(!hidden.to_string().contains("Changed"));
        let count = queries
            .iter()
            .filter(|q| q.sql.contains("local_usage_record_models"))
            .count();
        assert!(!queries.is_empty());
        assert!(count <= 2, "{count} model reads for 48 sessions");
    })
}

fn service(root: &Path) -> WorkspaceService {
    let mut memory = openusage_desktop::service::Memory::default();
    memory.scans = Some(openusage_desktop::local_logs::Schedule::after_login());
    let service = WorkspaceService::start(memory, false);
    let mut ws =
        Workspace::with_services(root.into(), service.1.clone(), service.2.clone()).unwrap();
    let state = ws.bootstrap_with_key(|| Ok(Some(zeroize::Zeroizing::new(KEY))));
    assert_eq!(
        state.storage,
        openusage_desktop::workspace::StorageState::Ready
    );
    *service.0.lock().unwrap() = Some(ws);
    service
}
fn legacy(db: &mut Storage, id: &str, day: &str, n: u64) {
    db.save_local_usage_scan(&LocalUsageScan {
        log_source_ids: &[id.into()],
        scanner_version: "20.0.48",
        time_zone: "UTC",
        since: None,
        scanned_at_utc: NOW,
        rows: &[LocalUsageRow {
            local_date: day.into(),
            tool: "claude".into(),
            model: "synthetic-unknown".into(),
            input_tokens: n,
            output_tokens: 0,
            cache_write_tokens: 0,
            cache_read_tokens: 0,
            total_tokens: n,
            estimated_value_usd_micros: None,
        }],
    })
    .unwrap();
}
fn report(service: &WorkspaceService, args: Value) -> Value {
    to_value(load_local_usage(Some(&args), service).unwrap()).unwrap()
}
fn day(date: &str) -> Value {
    json!({"since":date,"until":date,"period":"day"})
}

#[test]
fn one_snapshot() {
    private(|root| {
        let mut db = create(root);
        let id = source(&mut db, root, "claude");
        legacy(&mut db, &id, DAY, 51);
        legacy(&mut db, &id, DAY, 17);
        let svc = service(root);
        let (v, queries) = sql::measure(|| report(&svc, day(DAY)));
        assert_eq!(v, report(&svc, day(DAY)));
        assert_eq!(v["tools"][0]["totalTokens"], "51");
        assert_eq!(v["models"][0]["model"], "synthetic-unknown");
        assert_eq!(
            v["models"][0].get("estimatedValueUsdMicros"),
            Some(&Value::Null)
        );
        assert_eq!(v["scopes"][1]["id"], format!("legacy:{id}"));
        assert_eq!(
            v["differences"],
            json!([{"date":DAY,"tool":"claude","model":"synthetic-unknown","savedTotalTokens":"51","newTotalTokens":"17","scanAtUtc":NOW}])
        );
        let counts = ["local_usage_days", "local_usage_differences", "log_sources"].map(|table| {
            queries
                .iter()
                .filter(|q| {
                    q.sql.contains(&format!("from {table}"))
                        && !q.sql.starts_with("select local_date from local_usage_days")
                })
                .count()
        });
        assert!(!queries.is_empty());
        assert!(
            counts.iter().all(|n| *n <= 1),
            "day, difference, source queries {counts:?}"
        );
    })
}

#[test]
fn dated_and_hourly() {
    private(|root| {
        let mut db = create(root);
        let svc = service(root);
        let empty = report(&svc, day(DAY));
        assert_eq!(empty["tools"], json!([]));
        let id = source(&mut db, root, "claude");
        legacy(&mut db, &id, DAY, 51);
        let hours = [
            ("2025-01-24T23:00:00.000Z", 3),
            ("2025-01-25T00:00:00.000Z", 4),
            ("2025-01-31T23:00:00.000Z", 51),
            (END, 7),
        ]
        .map(|(t, n)| LocalUsageHour {
            tool: "claude".into(),
            hour_start_utc: t.into(),
            input_tokens: n,
            output_tokens: 0,
            cache_write_tokens: 0,
            cache_read_tokens: 0,
            total_tokens: n,
        });
        db.save_local_hours(&LocalHourScan {
            log_source_id: &id,
            scanner_version: "20.0.48",
            scanned_at_utc: NOW,
            hours: &hours,
        })
        .unwrap();
        let week = json!({"since":"2025-01-25","until":DAY,"period":"hour"});
        let v = report(&svc, week);
        assert_eq!(
            v["hours"],
            json!([{"startUtc":hours[1].hour_start_utc,"tool":"claude","totalTokens":"4"},{"startUtc":hours[2].hour_start_utc,"tool":"claude","totalTokens":"51"}])
        );
        assert_eq!(v["buckets"], report(&svc, day(DAY))["buckets"]);
        assert_eq!(
            v["buckets"],
            json!([{"tool":"claude","startDate":DAY,"totalTokens":"51"}])
        );
        assert_eq!(report(&svc, day("2025-01-30"))["buckets"], json!([]));
        assert!(matches!(
            load_local_usage(
                Some(&json!({"since":"2025-01-24","until":DAY,"period":"hour"})),
                &svc
            ),
            Err(CommandError::InvalidArguments)
        ));
        let other = source(&mut db, root, "pi");
        let mut missing = period(Some(DAY), 27);
        for m in &mut missing.models {
            m.total_tokens = None;
        }
        save(
            &mut db,
            "pi",
            &other,
            Some("Asia/Kolkata"),
            &[missing],
            &[],
            None,
        );
        assert_eq!(report(&svc, day(DAY))["available"], false);
        let mut args = day(DAY);
        args["scope"] = json!("grouped:pi");
        let separate = report(&svc, args);
        assert_eq!(separate["startUtc"], "2025-01-30T18:30:00.000Z");
        assert_eq!(separate["tools"][0]["totalTokens"], "27");
        assert_eq!(separate["models"].as_array().unwrap().len(), 2);
        assert_eq!(separate["models"][1].get("totalTokens"), Some(&Value::Null));
        *svc.0.lock().unwrap() = None;
        assert!(matches!(
            load_local_usage(Some(&day(DAY)), &svc),
            Err(CommandError::WorkspaceLocked)
        ));
    })
}

#[test]
fn replacement_and_restore() {
    private(|root| {
        let mut db = create(root);
        let id = source(&mut db, root, "pi");
        let write = |db: &mut Storage, name: &str| {
            let mut p = period(Some(DAY), 91);
            p.models[0].model = name.into();
            save(db, "pi", &id, Some("UTC"), &[p], &[], None);
        };
        write(&mut db, "alpha");
        let snapshot = db.backup_snapshot().unwrap();
        let svc = service(root);
        let before = report(&svc, day(DAY));
        assert_eq!(before, report(&svc, day(DAY)));
        write(&mut db, "another");
        let changed = report(&svc, day(DAY));
        assert_eq!(changed["tools"], before["tools"]);
        assert_ne!(changed["models"], before["models"]);
        let revision = db.restore_state().unwrap().revision;
        db.replace_records_from_backup(&snapshot.bytes, snapshot.schema_version, &revision, &[])
            .unwrap();
        assert_eq!(report(&svc, day(DAY)), before);
    })
}

#[test]
fn stale_portrait() {
    private(|root| {
        use openusage_desktop::share::{load_share_image, save_share_image};
        let mut db = create(root);
        db.set_time_zone("UTC").unwrap();
        let id = source(&mut db, root, "claude");
        let svc = service(root);
        let today = report(&svc, json!({"days":7,"period":"day"}))["endDate"]
            .as_str()
            .unwrap()
            .to_owned();
        legacy(&mut db, &id, &today, 41);
        let mut args = json!({"kind":"wrapped","layout":"portrait","branding":true,"range":"7d"});
        let preview = to_value(load_share_image(Some(&args), &svc).unwrap()).unwrap();
        assert_eq!(
            preview,
            to_value(load_share_image(Some(&args), &svc).unwrap()).unwrap()
        );
        assert!(preview["previewFingerprint"].is_string());
        assert!(!preview.to_string().contains(root.to_str().unwrap()));
        legacy(&mut db, &id, &today, 9001);
        args["previewFingerprint"] = preview["previewFingerprint"].clone();
        args["format"] = json!("svg");
        let dest = root.join("output");
        assert!(matches!(
            save_share_image(Some(&args), &svc, &dest),
            Err(CommandError::StaleSharePreview)
        ));
        assert!(!dest.exists());
        let fresh = json!({"kind":"wrapped","layout":"portrait","branding":true,"range":"7d"});
        let updated = to_value(load_share_image(Some(&fresh), &svc).unwrap()).unwrap();
        assert_ne!(updated["previewFingerprint"], preview["previewFingerprint"]);
    })
}

mod evidence {
    use openusage_storage as storage;
    include!("../../../tests/support/reading_evidence.rs");
}
const PROFILE: &str = "11111111-1111-4111-8111-111111111111";
const BINDING: &str = "22222222-2222-4222-8222-222222222222";
fn account(db: &mut Storage) {
    db.create_profile(PROFILE, "synthetic@example.invalid", PROFILE)
        .unwrap();
    let identity = ProfileIdentityEvidence {
        email: "synthetic@example.invalid".into(),
        plan: None,
    };
    db.associate_profile_binding(ProfileBindingInput {
        profile_id: PROFILE.into(),
        expected_home_reference: PROFILE.into(),
        expected_previous_binding_id: None,
        new_binding_id: BINDING.into(),
        evidence: identity.clone(),
        observed_at_utc: NOW.into(),
    })
    .unwrap();
    let binding = db.profile_binding(PROFILE).unwrap().unwrap();
    db.accept_activity(evidence::activity(ActivityReading {
        run_id: "33333333-3333-4333-8333-333333333333".into(),
        binding: binding.clone(),
        identity_evidence: identity.clone(),
        provider_version: "0.163.0".into(),
        source_kind: ActivitySourceKind::TestFixture,
        started_at_utc: NOW.into(),
        observed_at_utc: NOW.into(),
        completed_at_utc: NOW.into(),
        summary: ActivitySummaryValues {
            lifetime_tokens: Some("9007199254740993".into()),
            ..Default::default()
        },
        daily_usage: None,
        evidence: None,
    }))
    .unwrap();
    db.accept_quota(
        evidence::quota(QuotaReading {
            run_id: "44444444-4444-4444-8444-444444444444".into(),
            binding,
            identity_evidence: identity,
            provider_version: "0.163.0".into(),
            source_kind: ActivitySourceKind::TestFixture,
            started_at_utc: NOW.into(),
            observed_at_utc: NOW.into(),
            completed_at_utc: NOW.into(),
            limits: vec![QuotaLimit {
                limit_id: "synthetic-window".into(),
                limit_name: None,
                primary: Some(QuotaWindow {
                    used_percent: 95,
                    window_duration_mins: Some(300),
                    resets_at_unix: None,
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
        None,
    )
    .unwrap();
}
#[test]
fn point_profiles() {
    private(|root| {
        let mut db = create(root);
        account(&mut db);
        let svc = service(root);
        let read = || {
            svc.access(|ws| {
                let missing = "55555555-5555-4555-8555-555555555555";
                assert!(matches!(
                    ws.load_profile_activity(missing),
                    Err(CommandError::ProfileNotFound)
                ));
                assert!(matches!(
                    ws.load_profile_quota(missing),
                    Err(CommandError::ProfileNotFound)
                ));
                let mut results = [
                    sql::measure(|| {
                        to_value(ws.load_profile_activity(PROFILE).unwrap().unwrap()).unwrap()
                    }),
                    sql::measure(|| {
                        to_value(ws.load_profile_quota(PROFILE).unwrap().unwrap()).unwrap()
                    }),
                ];
                let pace = &mut results[1].0["limits"][0]["primary"]["pace"];
                assert!(
                    pace.as_object_mut()
                        .unwrap()
                        .remove("evaluatedAtMs")
                        .unwrap()
                        .is_number()
                );
                for (v, _) in &results {
                    assert_eq!(v["bindingId"], BINDING);
                    assert_eq!(v["profileId"], PROFILE);
                    assert_eq!(v["freshness"], "unknown");
                }
                Ok(results.map(|(v, q)| (v, q.iter().map(|x| i64::from(x.steps)).sum::<i64>())))
            })
            .unwrap()
        };
        let before = read();
        for i in 0..128 {
            let id = format!("{i:08x}-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
            db.create_profile(&id, &format!("Synthetic {i}"), &id)
                .unwrap();
        }
        let after = read();
        let costs = [0, 1].map(|i| {
            assert_eq!(before[i].0, after[i].0);
            (before[i].1, after[i].1)
        });
        assert!(
            costs.iter().all(|&(a, b)| a > 0 && b <= a * 2),
            "activity/quota VM steps {costs:?}"
        );
    })
}

#[test]
fn startup_mode() {
    private(|root| {
        use openusage_desktop::tray::TrayService;
        // Rust prefers an inherent method. The fallback exercises today's full
        // surface read until the additive TrayService::presentation_mode exists.
        #[allow(dead_code)]
        trait Baseline {
            fn presentation_mode(&self) -> bool;
        }
        impl Baseline for TrayService {
            fn presentation_mode(&self) -> bool {
                to_value(self.surfaces_state()).unwrap()["presentationMode"]
                    .as_bool()
                    .unwrap()
            }
        }
        let mut db = create(root);
        account(&mut db);
        let svc = service(root);
        let start = || TrayService::start(svc.clone(), root.into(), None, None, false);
        let tray = start();
        tray.set_presentation_mode(true).unwrap();
        let reopened = start();
        let full = to_value(reopened.surfaces_state()).unwrap();
        assert_eq!(full["presentationMode"], true);
        assert!(!full["summary"]["limits"].as_array().unwrap().is_empty());
        assert!(!full.to_string().contains("synthetic@example.invalid"));
        let (enabled, queries) = sql::measure(|| reopened.presentation_mode());
        assert!(enabled);
        reopened.set_presentation_mode(false).unwrap();
        assert!(!start().presentation_mode());
        assert!(
            to_value(start().surfaces_state())
                .unwrap()
                .to_string()
                .contains("synthetic@example.invalid")
        );
        std::fs::write(root.join("surfaces.v1.json"), b"{").unwrap();
        assert!(start().presentation_mode());
        assert!(
            queries.is_empty(),
            "saved mode ran {} database statements",
            queries.len()
        );
        assert!(
            include_str!("../src/main.rs").contains("surface_commands::load_presentation_mode")
        );
    })
}

#[test]
fn listener_catchup() {
    private(|root| {
        use openusage_desktop::local_logs::{load_local_logs, on_scanned};
        let mut db = create(root);
        let svc = service(root);
        let load = || to_value(load_local_logs(Some(&json!({})), &svc).unwrap()).unwrap();
        let initial = load();
        assert_eq!(initial["tools"], json!([]));
        assert_eq!(report(&svc, day(DAY))["tools"], json!([]));
        // A completed write between the initial view and listener registration
        // cannot rely on delivery of the earlier event.
        std::fs::create_dir_all(root.join(".claude/projects")).unwrap();
        let id = db
            .set_log_source(
                "claude",
                root.join(".claude").to_str().unwrap(),
                LogConsent::Granted,
                NOW,
            )
            .unwrap()
            .id;
        legacy(&mut db, &id, DAY, 41);
        on_scanned(|_| {});
        let caught = load();
        assert_eq!(caught["tools"][0]["tool"], "claude");
        assert_eq!(caught["tools"][0]["granted"], true);
        assert_eq!(report(&svc, day(DAY))["tools"][0]["totalTokens"], "41");
        assert_eq!(caught, load());
        std::fs::create_dir_all(root.join(".codex/sessions")).unwrap();
        let next = load();
        assert!(
            next["tools"]
                .as_array()
                .unwrap()
                .iter()
                .any(|t| t["tool"] == "codex" && t["detected"] == true && t["granted"] == true)
        );
    })
}

#[cfg(all(target_os = "linux", target_env = "gnu"))]
#[path = "launch_reads/detection.rs"]
mod detection;

#[test]
fn exact_dates_across_spring_forward() {
    private(|root| {
        let mut db = create(root);
        let id = source(&mut db, root, "pi");
        let days: Vec<_> = (1..=10)
            .map(|d| period(Some(&format!("2025-03-{d:02}")), 1_000_000_000_000_000 - d))
            .collect();
        save(
            &mut db,
            "pi",
            &id,
            Some("America/New_York"),
            &days,
            &[],
            None,
        );
        let svc = service(root);
        let all = report(
            &svc,
            json!({"period":"day","since":"2025-03-01","until":"2025-03-10"}),
        );
        assert_eq!(all["tools"][0]["totalTokens"], "9999999999999945");
        assert_eq!(all["buckets"].as_array().unwrap().len(), 10);
        for d in 1..=10 {
            let date = format!("2025-03-{d:02}");
            let single = report(&svc, day(&date));
            let expected = json!({"startDate":date,"tool":"pi","totalTokens":(1_000_000_000_000_000u64-d as u64).to_string()});
            assert_eq!(single["buckets"], json!([expected]));
            assert_eq!(all["buckets"][d - 1], expected);
        }
        let week = report(
            &svc,
            json!({"period":"hour","since":"2025-03-04","until":"2025-03-10"}),
        );
        assert_eq!(week["startUtc"], "2025-03-04T05:00:00.000Z");
        assert_eq!(week["endUtc"], "2025-03-11T04:00:00.000Z");
        assert_eq!(week["hours"], json!([]));
    })
}
