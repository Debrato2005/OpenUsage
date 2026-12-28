use openusage_import::{BackupError, Entry, Manifest, encoded_size, encrypt, prepare_restore};
use openusage_storage::{
    CURRENT_SCHEMA_VERSION, RestoreHomeMapping, Storage, validate_backup_snapshot,
    validate_checkpoint_restore_input, validate_native_restore_snapshot, validate_restore_input,
};
use rusqlite::{Connection, types::ValueRef};
use std::{
    fs,
    io::{BufWriter, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    time::Instant,
};
use zeroize::Zeroizing;

const KEY: [u8; 32] = [0x51; 32];
const PASSWORD: &[u8] = b"at53 synthetic password";
const SENTINEL: &str = "AT53-synthetic-private-grant";
const VERSION: u32 = 32;
const TOTAL: usize = 2_100_000;
fn id(n: usize) -> String {
    format!("{n:08x}-0000-4000-8000-000000000000")
}
fn run(n: usize) -> String {
    id(n + 100)
}
struct Private(PathBuf);
impl Drop for Private {
    fn drop(&mut self) {
        if let Err(error) = fs::remove_dir_all(&self.0) {
            if std::thread::panicking() {
                eprintln!("AT-53 cleanup failed: {error}");
            } else {
                panic!("AT-53 cleanup failed: {error}");
            }
        }
    }
}
fn database(path: &Path) -> Connection {
    let db = Connection::open(path).unwrap();
    db.pragma_update(None, "key", format!("x'{}'", "51".repeat(32)))
        .unwrap();
    db.execute_batch("PRAGMA foreign_keys=ON; PRAGMA temp_store=MEMORY;")
        .unwrap();
    assert_eq!(
        db.query_row("PRAGMA user_version", [], |r| r.get::<_, u32>(0))
            .unwrap(),
        VERSION
    );
    db
}
fn seed(path: &Path, total: usize, width: usize) {
    let count = total.div_ceil(width);
    let (profile, home, binding, last) = (id(1), id(2), id(3), run(count));
    Storage::create(path, &KEY)
        .unwrap()
        .create_profile(&profile, "Synthetic quota", &home)
        .unwrap();
    let db = database(path);
    db.execute_batch(&format!("BEGIN;
 UPDATE profiles SET connection_state='connected';
 UPDATE settings SET monitoring='active';
 INSERT INTO project_consents VALUES('codex','{}','2026-01-01T00:00:00.000Z');
 INSERT INTO profile_identity_events VALUES('{binding}','{profile}','{home}',NULL,'quota@example.invalid',NULL,'provisional',NULL,'2026-01-01T00:00:00.000Z');
 INSERT INTO profile_bindings VALUES('{profile}','{binding}','2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z');
 CREATE TEMP TABLE packets AS WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n<{count})
 SELECT n,printf('%08x-0000-4000-8000-000000000000',100+n) AS rid,
 strftime('%Y-%m-%dT%H:%M:%fZ',1767225600+n,'unixepoch') AS t FROM seq;
 INSERT INTO collection_runs SELECT rid,'{profile}','{binding}',t,t,t,'account/rateLimits/read','0.163.0','test_fixture',
 'account_quota_with_unknown_application_scope',NULL,'percent','unknown','provisional',NULL,'accepted' FROM packets;
 INSERT INTO reading_evidence_legacy SELECT rid FROM packets;
 INSERT INTO quota_snapshots SELECT rid,'{profile}','{binding}',CAST(n AS TEXT),'returned',
 CASE WHEN n>1 THEN printf('%08x-0000-4000-8000-000000000000',99+n) END FROM packets ORDER BY n;
 INSERT INTO credit_snapshots SELECT rid,'{profile}','{binding}',0,'{SENTINEL}','available',1767225600,NULL FROM packets;
 INSERT INTO quota_limits WITH RECURSIVE slots(i) AS (VALUES(0) UNION ALL SELECT i+1 FROM slots WHERE i+1<{width})
 SELECT rid,'{profile}','{binding}',printf('limit-%02d',i),CASE WHEN i%2=0 THEN 'Synthetic' END,NULL,'0000.01',i%2,
 (n+i)%101,300+i,'2027-01-01T00:00:00.000Z',NULL,NULL,NULL FROM packets CROSS JOIN slots WHERE (n-1)*{width}+i<{total};
 INSERT INTO quota_reset_assessments SELECT collection_run_id,profile_id,binding_id,limit_id,'primary','not_confirmed',primary_resets_at_utc,NULL FROM quota_limits;
 INSERT INTO current_quota_readings SELECT '{profile}','{binding}',rid,t,t FROM packets WHERE rid='{last}';
 INSERT INTO current_quota SELECT l.profile_id,limit_id,'primary',l.binding_id,l.collection_run_id,primary_used_percent,primary_duration_mins,primary_resets_at_utc,t,t
 FROM quota_limits l JOIN packets ON rid=l.collection_run_id WHERE rid='{last}';
 COMMIT;",id(5))).unwrap();
}

fn signatures(db: &Connection, total: usize, width: usize) -> Vec<(usize, Vec<u8>)> {
    let n = total.div_ceil(width);
    let mut result = vec![];
    for (table, order, count) in [
        ("profile_identity_events", "id", 1),
        ("profile_bindings", "profile_id", 1),
        ("collection_runs", "id", n),
        ("reading_evidence", "collection_run_id", 0),
        ("reading_evidence_legacy", "collection_run_id", n),
        ("quota_snapshots", "id", n),
        ("quota_limits", "collection_run_id,limit_id", total),
        ("credit_snapshots", "collection_run_id,ordinal", n),
        (
            "quota_reset_assessments",
            "collection_run_id,limit_id,window_role",
            total,
        ),
        ("current_quota_readings", "profile_id", 1),
        (
            "current_quota",
            "profile_id,limit_id,window_role",
            (total - 1) % width + 1,
        ),
    ] {
        let mut hash = Command::new("sha256sum")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let mut out = BufWriter::new(hash.stdin.take().unwrap());
        let mut stmt = db
            .prepare(&format!("SELECT * FROM {table} ORDER BY {order}"))
            .unwrap();
        let mut rows = stmt.query([]).unwrap();
        let mut seen = 0;
        while let Some(row) = rows.next().unwrap() {
            seen += 1;
            for col in 0..row.as_ref().column_count() {
                match row.get_ref(col).unwrap() {
                    ValueRef::Null => out.write_all(b"N").unwrap(),
                    ValueRef::Integer(v) => {
                        out.write_all(b"I").unwrap();
                        out.write_all(&v.to_le_bytes()).unwrap();
                    }
                    ValueRef::Text(v) => {
                        out.write_all(b"T").unwrap();
                        out.write_all(&(v.len() as u64).to_le_bytes()).unwrap();
                        out.write_all(v).unwrap();
                    }
                    other => panic!("unexpected type in {table}: {:?}", other.data_type()),
                }
            }
        }
        out.flush().unwrap();
        drop(out);
        let digest = hash.wait_with_output().unwrap();
        assert!(digest.status.success());
        assert_eq!(seen, count, "{table}");
        result.push((seen, digest.stdout));
    }
    result
}
fn history(
    storage: &mut Storage,
    total: usize,
    width: usize,
) -> Vec<openusage_storage::StoredQuota> {
    let n = total.div_ceil(width);
    let mut samples = vec![];
    for start in [n, n / 2, 13] {
        let before = (start < n).then(|| run(start + 1));
        let page = storage.quota_history(&id(1), before.as_deref()).unwrap();
        assert_eq!(page.profile_id, id(1));
        assert_eq!(page.entries.len(), start.min(20));
        assert_eq!(
            page.next_before_run_id,
            (start > 20).then(|| run(start - 19))
        );
        for (j, entry) in page.entries.into_iter().enumerate() {
            let k = start - j;
            let q = entry.reading;
            assert_eq!(q.commit.collection_run_id, run(k));
            assert_eq!(q.binding.home_reference, id(2));
            assert_eq!(q.limits.len(), width.min(total - (k - 1) * width));
            for (i, l) in q.limits.iter().enumerate() {
                assert_eq!(l.limit_id, format!("limit-{i:02}"));
                assert_eq!(
                    l.primary.as_ref().unwrap().used_percent,
                    ((k + i) % 101) as u8
                );
            }
            samples.push(q);
        }
    }
    samples
}
fn timed<T>(name: &str, f: impl FnOnce() -> T) -> T {
    let start = Instant::now();
    let value = f();
    eprintln!("{name} {:?}", start.elapsed());
    value
}
fn encrypted(bytes: &[u8]) -> Vec<u8> {
    let size = bytes.len() as u64;
    let manifest = Manifest {
        schema_version: VERSION,
        entries: vec![Entry {
            name: "records.sqlite".into(),
            size,
        }],
    };
    let budget = encoded_size(&manifest).unwrap();
    let mut archive = Vec::with_capacity(budget as usize);
    assert_eq!(
        encrypt(
            &manifest,
            &mut &bytes[..],
            &mut archive,
            PASSWORD,
            budget - 1
        ),
        Err(BackupError::InsufficientSpace)
    );
    assert!(archive.is_empty());
    timed("encrypt", || {
        encrypt(&manifest, &mut &bytes[..], &mut archive, PASSWORD, budget)
    })
    .unwrap();
    assert_eq!(archive.len() as u64, budget);
    assert_eq!(&archive[..8], b"OUARCH01");
    assert_eq!(&archive[8..12], VERSION.to_le_bytes());
    assert_eq!(&archive[12..16], 1u32.to_le_bytes());
    assert_eq!(&archive[16..24], size.to_le_bytes());
    let payload = size + 10 + "records.sqlite".len() as u64;
    assert_eq!(budget, 60 + payload + 29 * payload.div_ceil(1048576 - 29));
    for needle in [b"SQLite format 3\0".as_slice(), SENTINEL.as_bytes()] {
        assert!(bytes.windows(needle.len()).any(|v| v == needle));
        assert!(!archive.windows(needle.len()).any(|v| v == needle));
    }
    archive
}
fn exercise(total: usize, width: usize) {
    assert_eq!(CURRENT_SCHEMA_VERSION, VERSION);
    let path = std::env::temp_dir().join(format!("at53-{}", std::process::id()));
    let mut dir = fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        dir.mode(0o700);
    }
    dir.create(&path).unwrap();
    let root = Private(path);
    let src = root.0.join("source.db");
    timed("seed", || seed(&src, total, width));
    let expected = signatures(&database(&src), total, width);
    let mut source = Storage::open(&src, &KEY).unwrap();
    assert_eq!(source.project_consents().unwrap().len(), 1);
    let pages = history(&mut source, total, width);
    let snapshot = timed("export", || source.backup_snapshot_for_file(false)).unwrap();
    assert_eq!(snapshot.schema_version, VERSION);
    let size = snapshot.bytes.len() as u64;
    eprintln!(
        "limits={total} width={width} bytes={size} projected={}",
        (size * TOTAL as u64).div_ceil(total as u64)
    );
    assert!(size <= 5 << 30);
    let archive = encrypted(&snapshot.bytes);
    drop(snapshot);
    let mut second = vec![];
    let tiny = Manifest {
        schema_version: VERSION,
        entries: vec![Entry {
            name: "records.sqlite".into(),
            size: 1,
        }],
    };
    encrypt(
        &tiny,
        &mut &[0u8][..],
        &mut second,
        PASSWORD,
        encoded_size(&tiny).unwrap(),
    )
    .unwrap();
    for range in [28..44, 44..60] {
        assert_ne!(archive[range.clone()], [0; 16]);
        assert_ne!(archive[range.clone()], second[range]);
    }
    let budget = archive.len() as u64 + size;
    assert!(matches!(
        prepare_restore(&mut &archive[..], PASSWORD, &root.0, budget - 1),
        Err(BackupError::InsufficientSpace)
    ));
    let mut verified = timed("prepare_restore", || {
        prepare_restore(&mut &archive[..], PASSWORD, &root.0, budget)
    })
    .unwrap();
    drop(archive);
    let other = source.backup_snapshot().unwrap();
    assert_eq!(other.schema_version, VERSION);
    let bytes = timed("copy_payload", || {
        assert_eq!(verified.manifest().schema_version, VERSION);
        assert_eq!(
            verified.manifest().entries,
            [Entry {
                name: "records.sqlite".into(),
                size
            }]
        );
        let mut bytes = Zeroizing::new(Vec::with_capacity(size as usize));
        assert_eq!(verified.copy_payload(&mut *bytes).unwrap(), size);
        bytes
    });
    drop(verified);
    assert_eq!(bytes[60..64], VERSION.to_be_bytes());
    assert!(bytes[..] == other.bytes[..], "snapshot exports differ");
    drop(other);
    let preview = timed("validate_restore_input", || {
        validate_restore_input(&bytes, VERSION)
    })
    .unwrap();
    assert_eq!(preview.profile_ids, [id(1)]);
    assert_eq!(
        validate_backup_snapshot(&bytes, VERSION).unwrap(),
        preview.summary
    );
    assert_eq!(
        validate_native_restore_snapshot(&bytes, VERSION).unwrap(),
        preview.summary
    );
    for archive_input in [Some(bytes), None] {
        let target = root.0.join("restored.db");
        let mut live = Storage::create(&target, &KEY).unwrap();
        live.grant_projects("codex", None, &|_| None, "2026-01-01T00:00:00.000Z")
            .unwrap();
        assert_eq!(live.project_consents().unwrap().len(), 1);
        let revision = live.restore_state().unwrap().revision;
        let home = if archive_input.is_some() {
            id(4)
        } else {
            id(2)
        };
        let homes = [RestoreHomeMapping {
            profile_id: id(1),
            managed_home_reference: home.clone(),
        }];
        let summary = if let Some(bytes) = archive_input {
            timed("replace_records_from_backup", || {
                live.replace_records_from_backup(&bytes, VERSION, &revision, &homes)
            })
        } else {
            let file = root.0.join("checkpoint.db");
            let meta = timed("create_encrypted_checkpoint", || {
                source.create_encrypted_checkpoint(&file)
            })
            .unwrap();
            assert_eq!(meta.schema_version, VERSION);
            let verified = timed("verify_encrypted_checkpoint", || {
                source.verify_encrypted_checkpoint(&file)
            })
            .unwrap();
            assert_eq!(verified.schema_version, VERSION);
            assert_eq!(verified.file_bytes, meta.file_bytes);
            assert_eq!(verified.summary, preview.summary);
            let copy = timed("read_encrypted_checkpoint", || {
                source.read_encrypted_checkpoint(&file)
            })
            .unwrap();
            assert_eq!(copy.schema_version, VERSION);
            let input = timed("validate_checkpoint_restore_input", || {
                validate_checkpoint_restore_input(&copy.bytes, VERSION)
            })
            .unwrap();
            assert_eq!(input.homes, homes);
            timed("replace_records_from_checkpoint", || {
                live.replace_records_from_checkpoint(&copy.bytes, VERSION, &revision, &homes)
            })
        }
        .unwrap();
        assert_eq!(summary, preview.summary);
        drop(live);
        let mut reopened = Storage::open(&target, &KEY).unwrap();
        assert!(reopened.project_consents().unwrap().is_empty());
        assert_eq!(history(&mut reopened, total, width), pages);
        let db = database(&target);
        let approved: String = db
            .query_row(
                "SELECT approved_home_reference FROM profiles,settings WHERE profiles.id=?1
             AND connection_state='authentication_required' AND monitoring='stopped'",
                [id(1)],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(approved, home);
        assert_eq!(signatures(&db, total, width), expected);
        drop(db);
        drop(reopened);
        fs::remove_file(target).unwrap();
    }
    assert_eq!(signatures(&database(&src), total, width), expected);
    assert_eq!(source.project_consents().unwrap().len(), 1);
}

fn require_full_capacity() {
    // Rounded up from the linked 64-limit pilot. Check the actual scratch volume.
    let estimate = 1_400_000_000_u64;
    let memory = fs::read_to_string("/proc/meminfo").unwrap();
    let available = memory
        .lines()
        .find_map(|line| line.strip_prefix("MemAvailable:"))
        .unwrap()
        .split_whitespace()
        .next()
        .unwrap()
        .parse::<u64>()
        .unwrap()
        * 1024;
    let space = Command::new("df")
        .args(["-B1", "--output=avail"])
        .arg(std::env::temp_dir())
        .output()
        .unwrap();
    assert!(space.status.success());
    let disk = std::str::from_utf8(&space.stdout)
        .unwrap()
        .lines()
        .last()
        .unwrap()
        .trim()
        .parse::<u64>()
        .unwrap();
    assert!(
        available >= 4 * estimate + (1 << 30),
        "insufficient RAM for AT-53"
    );
    assert!(
        disk >= 3 * estimate + (2 << 30),
        "insufficient scratch space for AT-53"
    );
}

#[test]
fn quota_archive_round_trip() {
    match std::env::var("OU_AT53_SCALE").as_deref() {
        Ok("full") => {
            require_full_capacity();
            exercise(TOTAL, 64)
        }
        Ok("snapshots-pilot") => exercise(21_000, 1),
        Ok("limits-pilot") | Err(std::env::VarError::NotPresent) => exercise(329 * 64, 64),
        _ => panic!("unknown OU_AT53_SCALE"),
    }
}
