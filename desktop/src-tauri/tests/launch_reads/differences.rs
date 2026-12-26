use super::*;
use rusqlite::{Connection, params};

const A: &str = "10000000-0000-4000-8000-000000000001";
const B: &str = "10000000-0000-4000-8000-000000000002";
const BEFORE: &str = "2025-01-29";
const START: &str = "2025-01-30";
const AFTER: &str = "2025-02-01";

fn row(source: &str, date: &str, model: &str, scan: &str, new: u64) -> LocalUsageDifference {
    LocalUsageDifference {
        log_source_id: source.into(),
        local_date: date.into(),
        model: model.into(),
        saved_total_tokens: 10000,
        new_total_tokens: new,
        scan_at_utc: scan.into(),
    }
}

fn expected() -> Vec<LocalUsageDifference> {
    vec![
        row(B, START, "zeta", NOW, 4),
        row(A, DAY, "alpha", END, 9),
        row(A, DAY, "alpha", END, 2),
        row(A, DAY, "alpha", NOW, 1),
        row(B, DAY, "alpha", END, 0),
        row(A, DAY, "beta", END, 3),
    ]
}

fn seed(root: &Path, db: &Connection) {
    for (id, tool) in [(A, "claude"), (B, "codex")] {
        db.execute(
            "INSERT INTO log_sources(id,tool,folder,consent,time_zone,last_scan_at_utc,
                created_at_utc,updated_at_utc)
            VALUES(?1,?2,?3,'granted','UTC',?4,?4,?4)",
            params![id, tool, root.join(tool).to_str().unwrap(), NOW],
        )
        .unwrap();
    }
    for (i, d) in expected().iter().enumerate().rev() {
        db.execute(
            "INSERT INTO local_usage_differences
            (id,log_source_id,local_date,model,saved_total_tokens,new_total_tokens,scan_at_utc)
            VALUES(printf('20000000-0000-4000-8000-%012d',?1),?2,?3,?4,'10000',?5,?6)",
            params![
                i as i64,
                d.log_source_id,
                d.local_date,
                d.model,
                d.new_total_tokens.to_string(),
                d.scan_at_utc
            ],
        )
        .unwrap();
    }
}

fn parents(db: &Connection) {
    db.execute(
        "WITH keys(source,date,model) AS (
        SELECT log_source_id,local_date,model FROM local_usage_differences
        UNION SELECT ?1,?2,'alpha' UNION SELECT ?1,?3,'alpha')
        INSERT INTO local_usage_days(id,log_source_id,tool,model,local_date,input_tokens,output_tokens,
            cache_write_tokens,cache_read_tokens,total_tokens,estimated_value_usd_micros,scanner_version,
            coverage,created_at_utc,updated_at_utc)
        SELECT printf('30000000-0000-4000-8000-%012d',row_number() OVER ()),source,tool,model,date,
            '10000','0','0','0','10000',NULL,'20.0.48','logs_gone',?4,?4
        FROM keys JOIN log_sources ON id=source",
        params![A,BEFORE,AFTER,NOW],
    ).unwrap();
}

fn populate(root: &Path, legacy: Option<u32>) -> Connection {
    if legacy.is_none() {
        drop(create(root));
    }
    let db = connection(root);
    if let Some(version_limit) = legacy {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../crates/openusage-storage/src");
        for version in 1..=version_limit {
            let file = if version == 1 {
                "schema.sql".into()
            } else {
                format!("schema_v{version}.sql")
            };
            db.execute_batch(&std::fs::read_to_string(dir.join(file)).unwrap())
                .unwrap();
        }
        db.pragma_update(None, "user_version", version_limit)
            .unwrap();
    }
    if legacy == Some(32) {
        // A shipped v32 database cannot acquire indexes from edits to historical migrations.
        let drops: String = db
            .query_row(
                "SELECT coalesce(group_concat(printf('DROP INDEX \"%w\";',name),''),'')
             FROM sqlite_schema WHERE type='index' AND tbl_name='local_usage_differences'
             AND sql IS NOT NULL",
                [],
                |r| r.get(0),
            )
            .unwrap();
        db.execute_batch(&drops).unwrap();
    }
    db.execute_batch("BEGIN; PRAGMA defer_foreign_keys=ON")
        .unwrap();
    seed(root, &db);
    parents(&db);
    if legacy != Some(10) {
        assert_eq!(db.execute(
            "DELETE FROM local_usage_days WHERE log_source_id=?1 AND local_date=?2 AND model='beta'",
            [A, DAY],
        ).unwrap(), 1);
        db.execute(
            "INSERT INTO usage_observations(id,source_kind,tool,model,local_date,scope,
                total_tokens,anomaly,recorded_at_utc)
             VALUES('scan:'||?1||':50000000-0000-4000-8000-000000000001','scan','claude',
                'beta',?2,'day','10000','missing_input',?3)",
            [A, DAY, NOW],
        )
        .unwrap();
    }
    db.execute_batch("COMMIT").unwrap();
    db
}

fn add_outside(db: &Connection, start: usize, end: usize) {
    assert_eq!(
        db.execute(
            "WITH RECURSIVE seq(i) AS (VALUES(?1) UNION ALL SELECT i+1 FROM seq WHERE i+1<?2)
        INSERT INTO local_usage_differences
            (id,log_source_id,local_date,model,saved_total_tokens,new_total_tokens,scan_at_utc)
        SELECT printf('40000000-0000-4000-8000-%012d',i),?3,
            CASE i%2 WHEN 0 THEN ?4 ELSE ?5 END,'alpha','10000',cast(i AS TEXT),?6 FROM seq",
            params![start as i64, end as i64, A, BEFORE, AFTER, NOW]
        )
        .unwrap(),
        end - start
    );
}

fn open(root: &Path) -> Storage {
    Storage::open(&root.join("openusage.db"), &KEY).unwrap()
}

fn steps(db: &Storage, outside: usize) -> i64 {
    let (rows, queries) = sql::measure(|| db.local_usage_differences(START, DAY).unwrap());
    assert_eq!(rows, expected());
    let total = queries.iter().map(|q| i64::from(q.steps)).sum::<i64>();
    assert!(total > 0);
    assert_eq!(
        db.local_usage_differences(BEFORE, AFTER).unwrap().len(),
        outside + rows.len()
    );
    total
}

#[test]
fn fixed_range_work() {
    private(|root| {
        let conn = populate(root, None);
        let db = open(root);
        let base = steps(&db, 0);
        add_outside(&conn, 0, 500);
        let medium = steps(&db, 500);
        add_outside(&conn, 500, 5000);
        let large = steps(&db, 5000);
        assert!(
            medium <= base + 1000 && large <= base + 1000,
            "VM steps at 0/500/5000: {base}/{medium}/{large}"
        );
    })
}

#[test]
fn migration_reopen_and_restore() {
    private(|root| upgrade(root, 10))
}

#[test]
fn shipped_v32_reopen_and_restore() {
    private(|root| upgrade(root, 32))
}

fn upgrade(root: &Path, version: u32) {
    let conn = populate(root, Some(version));
    add_outside(&conn, 0, 5000);
    drop(conn);
    let db = open(root);
    let upgraded = steps(&db, 5000);
    let all = db.local_usage_differences(BEFORE, AFTER).unwrap();
    let outside =
        (0..5000).map(|i| row(A, if i % 2 == 0 { BEFORE } else { AFTER }, "alpha", NOW, i));
    let mut full = expected();
    full.extend(outside);
    full.sort_by(|a, b| a.local_date.cmp(&b.local_date));
    assert_eq!(all, full);
    drop(db);
    let mut db = open(root);
    let reopened = steps(&db, 5000);
    assert_eq!(db.local_usage_differences(BEFORE, AFTER).unwrap(), all);
    let snapshot = db.backup_snapshot().unwrap();
    drop(db);
    let target = tempfile::Builder::new()
        .permissions(std::fs::Permissions::from_mode(0o700))
        .tempdir_in(root)
        .unwrap();
    let mut db = create(target.path());
    let revision = db.restore_state().unwrap().revision;
    db.replace_records_from_backup(&snapshot.bytes, snapshot.schema_version, &revision, &[])
        .unwrap();
    let restored = steps(&db, 5000);
    assert_eq!(db.local_usage_differences(BEFORE, AFTER).unwrap(), all);
    let conn = connection(target.path());
    assert_eq!(
        conn.execute(
            "DELETE FROM local_usage_differences WHERE local_date NOT BETWEEN ?1 AND ?2",
            [START, DAY]
        )
        .unwrap(),
        5000
    );
    let base = steps(&db, 0);
    assert!(
        [upgraded, reopened, restored]
            .iter()
            .all(|&n| n <= base + 1000),
        "VM steps empty history/upgrade/reopen/restore: {base}/{upgraded}/{reopened}/{restored}"
    );
}

#[test]
fn boundaries_order_and_callers() {
    private(|root| {
        let conn = populate(root, None);
        add_outside(&conn, 0, 2);
        let mut db = open(root);
        let svc = service(root);
        check_callers(&db, &svc);
        let source = db
            .set_log_source(
                "claude",
                root.join("claude").to_str().unwrap(),
                LogConsent::Withdrawn,
                NOW,
            )
            .unwrap();
        assert_eq!(source.id, A);
        assert_eq!(source.consent, LogConsent::Withdrawn);
        check_callers(&db, &svc);
    })
}

fn check_callers(db: &Storage, svc: &WorkspaceService) {
    let rows = expected();
    assert_eq!(db.local_usage_differences(START, DAY).unwrap(), rows);
    assert_eq!(db.local_usage_differences(DAY, DAY).unwrap(), rows[1..]);
    assert!(
        db.local_usage_differences("2025-02-02", "2025-02-03")
            .unwrap()
            .is_empty()
    );
    let read = db.local_usage_read(START, DAY).unwrap();
    assert_eq!(read.legacy.len(), 2);
    for id in [A, B] {
        let source = read.legacy.iter().find(|s| s.source.id == id).unwrap();
        assert_eq!(
            source.differences,
            rows.iter()
                .filter(|r| r.log_source_id == id)
                .cloned()
                .collect::<Vec<_>>()
        );
    }
    let view = report(svc, day(DAY));
    let actual = view["differences"].as_array().unwrap();
    assert_eq!(actual.len(), 5);
    for d in &rows[1..] {
        let tool = if d.log_source_id == A {
            "claude"
        } else {
            "codex"
        };
        assert!(actual.contains(&json!({
            "date": DAY,
            "tool": tool,
            "model": d.model,
            "savedTotalTokens": "10000",
            "newTotalTokens": d.new_total_tokens.to_string(),
            "scanAtUtc": d.scan_at_utc
        })));
    }
}

#[test]
fn invalid_ranges_and_failed_reads() {
    private(|root| {
        let conn = populate(root, None);
        let db = open(root);
        for (from, to) in [(DAY, START), ("bad", DAY), (DAY, "2025-02-29")] {
            assert_eq!(
                db.local_usage_differences(from, to),
                Err(LocalLogError::InvalidInput)
            );
        }
        let svc = service(root);
        assert_eq!(conn.execute(
            "UPDATE local_usage_differences SET new_total_tokens=saved_total_tokens WHERE model='beta'",
            [],
        ).unwrap(),1);
        assert_eq!(
            db.local_usage_differences(START, DAY),
            Err(LocalLogError::ReadFailed)
        );
        conn.execute("DROP TABLE local_usage_differences", [])
            .unwrap();
        assert_eq!(
            db.local_usage_differences(START, DAY),
            Err(LocalLogError::ReadFailed)
        );
        assert!(matches!(
            db.local_usage_read(START, DAY),
            Err(LocalLogError::ReadFailed)
        ));
        assert!(matches!(
            load_local_usage(Some(&day(DAY)), &svc),
            Err(CommandError::StorageUnavailable)
        ));
    })
}
