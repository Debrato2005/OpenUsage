use super::*;
use openusage_desktop::local_usage::projects::{load_project, load_projects};

fn grant(db: &mut Storage, tool: &str) {
    db.grant_projects(tool, Some(SavedNames::Keep), &|_| None, NOW)
        .unwrap();
}

fn grouped(
    db: &mut Storage,
    id: &str,
    zone: &str,
    days: &[AgentPeriod],
    sessions: &[AgentSession],
) -> String {
    grant(db, "pi");
    let pid = "b".repeat(64);
    let scan = ProjectScan {
        grant_id: db.project_consents().unwrap()["pi"].clone(),
        names: vec![ProjectName {
            id: pid.clone(),
            alias: "Birch".into(),
        }],
        sessions: sessions
            .iter()
            .map(|s| (s.session_key.clone(), Some(pid.clone())))
            .collect(),
        days: None,
    };
    save(db, "pi", id, Some(zone), days, sessions, Some(&scan));
    pid
}

fn lookup(db: &Storage) -> SavedProjects {
    db.saved_projects(("2025-01-30", DAY), (FIRST, END))
        .unwrap()
}

fn one_grant_snapshot(queries: &[sql::Query]) {
    let mut active = false;
    let mut snapshots = 0;
    let mut checked = false;
    for q in queries {
        match sql_tokens(&q.sql).first().copied() {
            Some("begin") => {
                snapshots += 1;
                active = true;
            }
            Some("commit" | "end" | "rollback") => active = false,
            _ => {
                if references_table(&q.sql, "project_consents") {
                    assert!(active, "grant read outside the lookup transaction");
                    checked = true;
                }
                if ["projects", "project_sessions", "project_days"]
                    .iter()
                    .any(|t| references_table(&q.sql, t))
                {
                    assert!(active, "mapping read outside the lookup transaction");
                }
            }
        }
    }
    assert!(checked && !active);
    assert_eq!(snapshots, 1);
}

fn work(root: &Path, retained: bool) {
    let mut db = create(root);
    let pi = retained.then(|| source(&mut db, root, "pi"));
    let id = source(&mut db, root, "claude");
    let check = connection(root);
    let mut baseline = None;
    let costs = [0, 500, 5000].map(|n| {
        let mut sessions: Vec<_> = (1..=n)
            .map(|i| AgentSession {
                first_activity_utc: Some(END.into()),
                ..session(i, Some(END))
            })
            .collect();
        save(
            &mut db,
            "claude",
            &id,
            Some("UTC"),
            &[period(Some(DAY), 41)],
            &sessions,
            None,
        );
        let sql = "SELECT count(*) FROM local_usage_records
                       WHERE kind='session' AND tool='claude'";
        let count: i64 = check.query_row(sql, [], |r| r.get(0)).unwrap();
        assert_eq!(count, i64::try_from(n).unwrap());
        if let Some(pi) = &pi {
            sessions.push(AgentSession {
                first_activity_utc: Some(FIRST.into()),
                ..session(0, Some("2025-01-31T12:00:00.000Z"))
            });
            grouped(&mut db, pi, "UTC", &[period(Some(DAY), 1)], &sessions);
            assert_eq!(lookup(&db).sessions.len(), 1);
            db.revoke_projects("pi").unwrap();
            assert!(db.saved_project_tools().unwrap().contains("pi"));
            let sql = "SELECT count(*) FROM project_sessions WHERE tool='pi'";
            let mappings: i64 = check.query_row(sql, [], |r| r.get(0)).unwrap();
            assert_eq!(mappings, count + 1);
        }
        assert!(db.project_consents().unwrap().is_empty());
        let (saved, queries) = sql::measure(|| lookup(&db));
        assert_eq!(saved, SavedProjects::default());
        one_grant_snapshot(&queries);
        let view = report(&service(root), day(DAY));
        assert_eq!(view["projects"], json!([]));
        let claude = view["tools"]
            .as_array()
            .unwrap()
            .iter()
            .find(|t| t["tool"] == "claude")
            .unwrap();
        assert_eq!(claude["totalTokens"], "41");
        assert_eq!(claude.get("inputTokens"), Some(&Value::Null));
        assert_eq!(view, *baseline.get_or_insert_with(|| view.clone()));
        let steps: i64 = queries.iter().map(|q| i64::from(q.steps)).sum();
        assert!(steps > 0);
        steps
    });
    // Allow fixed setup and index-depth changes, less than one VM step per extra row at scale.
    assert!(
        costs[1..].iter().all(|&n| n <= costs[0] + 1000),
        "VM steps for 0/500/5000 unrelated sessions: {costs:?}"
    );
}

#[test]
fn never_enabled() {
    private(|root| work(root, false));
}
#[test]
fn revoked_with_names() {
    private(|root| work(root, true));
}

const ZONE: &str = "America/New_York";
const PRIOR: &str = "2025-03-08";
const TODAY: &str = "2025-03-09";
const START: &str = "2025-03-09T05:00:00.000Z";
const STOP: &str = "2025-03-10T04:00:00.000Z";
const BEFORE: &str = "2025-03-09T04:59:59.999Z";
const LAST: &str = "2025-03-10T03:59:59.999Z";

fn by_day(db: &mut Storage, id: &str) -> String {
    grant(db, "claude");
    let pid = "a".repeat(64);
    let rows = [(PRIOR, 10), (TODAY, 25)].map(|(date, n)| LocalUsageRow {
        local_date: date.into(),
        tool: "claude".into(),
        model: "cedar".into(),
        input_tokens: n,
        output_tokens: 0,
        cache_read_tokens: 0,
        cache_write_tokens: 0,
        total_tokens: n,
        estimated_value_usd_micros: None,
    });
    let scan = ProjectScan {
        grant_id: db.project_consents().unwrap()["claude"].clone(),
        names: vec![ProjectName {
            id: pid.clone(),
            alias: "Ash".into(),
        }],
        sessions: vec![("across".into(), Some(pid.clone()))],
        days: Some(
            rows.iter()
                .map(|r| ProjectDay {
                    project_id: pid.clone(),
                    local_date: r.local_date.clone(),
                    model: r.model.clone(),
                    input_tokens: r.total_tokens,
                    output_tokens: 0,
                    cache_read_tokens: 0,
                    cache_write_tokens: 0,
                    total_tokens: r.total_tokens,
                    estimated_value_usd_micros: None,
                })
                .collect(),
        ),
    };
    db.save_complete_local_scan_with_projects(
        &LocalUsageScan {
            log_source_ids: &[id.into()],
            scanner_version: "20.0.48",
            time_zone: ZONE,
            since: None,
            scanned_at_utc: NOW,
            rows: &rows,
        },
        &LocalSessionScan {
            log_source_id: id,
            scanner_version: "20.0.48",
            scanned_at_utc: NOW,
            sessions: &[LocalUsageSession {
                tool: "claude".into(),
                session_key: "across".into(),
                project_name: None,
                start_utc: Some(BEFORE.into()),
                end_utc: LAST.into(),
                input_tokens: 35,
                output_tokens: 0,
                cache_read_tokens: 0,
                cache_write_tokens: 0,
                reasoning_tokens: None,
                total_tokens: 35,
                estimated_value_usd_micros: None,
            }],
        },
        None,
        &Default::default(),
        &[],
        Some(("claude", &scan)),
    )
    .unwrap();
    pid
}

fn range(scope: &str) -> Value {
    json!({"since":TODAY,"until":TODAY,"scope":scope})
}
fn table(svc: &WorkspaceService, scope: &str) -> Value {
    to_value(load_projects(Some(&range(scope)), svc).unwrap()).unwrap()["projects"].clone()
}
fn detail(svc: &WorkspaceService, id: &str) -> Value {
    to_value(load_project(Some(&json!({"range":range("combined"),"id":id})), svc).unwrap()).unwrap()
}
fn without_names(mut view: Value) -> Value {
    view["projects"] = json!([]);
    for session in view["sessions"].as_array_mut().unwrap() {
        session["project"] = Value::Null;
    }
    view
}

#[test]
fn dates_consent_and_links() {
    private(|root| {
        let mut db = create(root);
        let legacy_id = source(&mut db, root, "claude");
        let pi = source(&mut db, root, "pi");
        let ash = by_day(&mut db, &legacy_id);
        let sessions = [
            (Some(START), Some(LAST)),
            (Some(BEFORE), Some(START)),
            (None, Some(LAST)),
            (Some(STOP), Some(STOP)),
            (None, None),
        ]
        .into_iter()
        .enumerate()
        .map(|(i, (first, last))| AgentSession {
            first_activity_utc: first.map(str::to_owned),
            ..session(i as u64, last)
        })
        .collect::<Vec<_>>();
        let birch = grouped(
            &mut db,
            &pi,
            ZONE,
            &[
                period(Some(PRIOR), 2),
                period(Some(TODAY), 6),
                period(Some("2025-03-10"), 4),
            ],
            &sessions,
        );
        let svc = service(root);
        let (saved, queries) =
            sql::measure(|| db.saved_projects((TODAY, TODAY), (START, STOP)).unwrap());
        one_grant_snapshot(&queries);
        assert_eq!(saved.days.len(), 1);
        assert_eq!(saved.days[0].day.total_tokens, 25);
        let mut keys: Vec<_> = saved
            .sessions
            .iter()
            .map(|s| s.session_key.as_str())
            .collect();
        keys.sort();
        assert_eq!(
            keys,
            ["across", "key-00000", "key-00001", "key-00002", "key-00004"]
        );
        let legacy_scope = format!("legacy:{legacy_id}");
        let legacy_rows = table(&svc, &legacy_scope);
        assert_eq!(legacy_rows[0]["tokens"], "25");
        assert_eq!(legacy_rows[0]["changeTokens"], "15");
        assert_eq!(legacy_rows[0]["changePercent"], "150.0");
        let grouped_rows = table(&svc, "grouped:pi");
        assert_eq!(grouped_rows[1]["alias"], "Unknown project");
        assert_eq!(grouped_rows[1]["tokens"], "5");
        assert_eq!(grouped_rows[0]["tokens"], "1");
        assert_eq!(grouped_rows[0]["changeTokens"], Value::Null);
        let pi_detail = detail(&svc, &birch);
        assert_eq!(
            pi_detail["models"],
            json!([{"name":"alpha","tokens":"1"},{"name":"beta","tokens":"0"}])
        );
        assert_eq!(pi_detail["sessions"].as_array().unwrap().len(), 2);
        assert_eq!(pi_detail["sessions"][1]["tokens"], Value::Null);
        assert_eq!(pi_detail["sessions"][0]["tokens"], "1");
        let original = report(&svc, day(TODAY));
        let hourly = json!({"period":"hour","since":TODAY,"until":TODAY});
        let hours = report(&svc, hourly.clone());
        assert_eq!(hours["startUtc"], START);
        assert_eq!(hours["endUtc"], STOP);
        assert_eq!(hours["projects"], original["projects"]);
        assert_eq!(original["projects"].as_array().unwrap().len(), 2);
        let separate = table(&svc, "combined");
        db.link_projects(&ash, &birch).unwrap();
        let linked = detail(&svc, &ash);
        assert_eq!(linked["row"]["tokens"], "26");
        assert_eq!(linked["linked"][0]["alias"], "Birch");
        assert_eq!(
            linked["days"],
            json!([{"startDate":TODAY,"endDate":TODAY,"tokens":"26"}])
        );
        db.unlink_project(&birch).unwrap();
        assert_eq!(table(&svc, "combined"), separate);
        db.link_projects(&birch, &ash).unwrap();
        assert_eq!(table(&svc, "combined")[0]["alias"], "Birch");
        db.revoke_projects("pi").unwrap();
        let mixed = table(&svc, "combined");
        assert_eq!(mixed[0]["alias"], "Ash");
        assert_eq!(mixed[0]["tokens"], "25");
        assert_eq!(mixed[1]["tokens"], "6");
        assert!(!detail(&svc, &ash).to_string().contains("Birch"));
        db.revoke_projects("claude").unwrap();
        assert_eq!(
            db.saved_projects((TODAY, TODAY), (START, STOP)).unwrap(),
            SavedProjects::default()
        );
        assert_eq!(report(&svc, day(TODAY)), without_names(original.clone()));
        assert_eq!(report(&svc, hourly), without_names(hours));
        let unknown = table(&svc, "combined");
        assert_eq!(unknown.as_array().unwrap().len(), 1);
        assert_eq!(unknown[0]["tokens"], "31");
        assert_eq!(
            unknown[0].get("estimatedValueUsdMicros"),
            Some(&Value::Null)
        );
        assert_eq!(unknown[0].get("sessions"), Some(&Value::Null));
        assert_eq!(unknown[0]["sharePercent"], "100.0");
        assert!(matches!(
            load_project(Some(&json!({"id":ash,"range":range("combined")})), &svc),
            Err(CommandError::InvalidArguments)
        ));
        grant(&mut db, "claude");
        assert_eq!(table(&svc, "combined"), mixed);
        grant(&mut db, "pi");
        assert_eq!(detail(&svc, &birch)["row"]["tokens"], "26");
        db.revoke_projects("pi").unwrap();
        db.delete_project_names("pi").unwrap();
        grant(&mut db, "pi");
        assert_eq!(table(&svc, "combined"), mixed);
        assert_eq!(
            without_names(report(&svc, day(TODAY))),
            without_names(original)
        );
    });
}

#[test]
fn workspace_switch_and_failed_grant_read() {
    private(|root| {
        let mut db = create(root);
        let id = source(&mut db, root, "claude");
        let ash = by_day(&mut db, &id);
        let svc = service(root);
        let visible = report(&svc, day(TODAY));
        assert_eq!(visible["projects"][0]["project"], "Ash");
        let other = root.join("second");
        std::fs::create_dir(&other).unwrap();
        std::fs::set_permissions(&other, std::fs::Permissions::from_mode(0o700)).unwrap();
        let mut off = create(&other);
        let other_id = source(&mut off, &other, "claude");
        legacy(&mut off, &other_id, TODAY, 25);
        let second = service(&other);
        let switch = || std::mem::swap(&mut *svc.0.lock().unwrap(), &mut *second.0.lock().unwrap());
        switch();
        assert_eq!(report(&svc, day(TODAY))["projects"], json!([]));
        assert_eq!(table(&svc, "combined")[0]["tokens"], "25");
        switch();
        assert_eq!(report(&svc, day(TODAY)), visible);
        db.revoke_projects("claude").unwrap();
        assert_eq!(report(&svc, day(TODAY))["projects"], json!([]));
        connection(root)
            .execute_batch("ALTER TABLE project_consents RENAME TO unavailable_grants")
            .unwrap();
        assert!(db.saved_projects((TODAY, TODAY), (START, STOP)).is_err());
        assert!(matches!(
            load_local_usage(Some(&day(TODAY)), &svc),
            Err(CommandError::StorageUnavailable)
        ));
        assert!(matches!(
            load_projects(Some(&range("combined")), &svc),
            Err(CommandError::StorageUnavailable)
        ));
        assert!(matches!(
            load_project(Some(&json!({"range":range("combined"),"id":ash})), &svc),
            Err(CommandError::StorageUnavailable)
        ));
    });
}

#[test]
fn shared_image_excludes_project_reads() {
    private(|root| {
        let mut db = create(root);
        db.set_time_zone("UTC").unwrap();
        let id = source(&mut db, root, "pi");
        let svc = service(root);
        let today = report(&svc, json!({"days":7,"period":"day"}))["endDate"]
            .as_str()
            .unwrap()
            .to_owned();
        let at = format!("{today}T00:00:00.000Z");
        grouped(
            &mut db,
            &id,
            "UTC",
            &[period(Some(&today), 1)],
            &[AgentSession {
                first_activity_utc: Some(at.clone()),
                ..session(0, Some(&at))
            }],
        );
        let (view, local) = sql::measure(|| report(&svc, day(&today)));
        assert_eq!(view["projects"][0]["project"], "Birch");
        let project_read = |q: &sql::Query| {
            [
                "project_consents",
                "projects",
                "project_sessions",
                "project_days",
            ]
            .iter()
            .any(|table| references_table(&q.sql, table))
        };
        assert!(local.iter().any(project_read));
        let args = json!({"kind":"wrapped","layout":"portrait","branding":true,"range":"7d"});
        let (image, queries) =
            sql::measure(|| openusage_desktop::share::load_share_image(Some(&args), &svc).unwrap());
        assert!(!queries.is_empty());
        assert!(!queries.iter().any(project_read));
        assert!(!to_value(image).unwrap().to_string().contains("Birch"));
    });
}
