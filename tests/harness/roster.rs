// AT-02–04, AT-137. OU-CAP-001–008, OU-ACCT-002, OU-SCALE-003.
use super::*;
use rusqlite::{auto_extension, ffi};
use std::sync::atomic::{AtomicBool, Ordering};

static INTERRUPTED: AtomicBool = AtomicBool::new(false);

unsafe extern "C" fn interrupt(
    db: *mut ffi::sqlite3,
    err: *mut *mut std::ffi::c_char,
    _: *const ffi::sqlite3_api_routines,
) -> i32 {
    // SQLite owns the handle. Abort at commit, after migration writes, without a timing race.
    unsafe {
        auto_extension::init_auto_extension(db, err, |conn| {
            conn.commit_hook(Some(|| {
                INTERRUPTED.store(true, Ordering::SeqCst);
                true
            }))?;
            Ok(())
        })
    }
}

fn source() -> PathBuf {
    PathBuf::from(std::env::var_os("ROSTER_HOME").expect("run tests/acceptance.sh slice2a"))
}

#[test]
fn interrupted_upgrade() {
    let path = source().join("ten");
    let before = raw_records(&path);
    // The trusted runner isolates this process and runs one test thread.
    unsafe { auto_extension::register_auto_extension(interrupt).unwrap() };
    let result = Storage::open(&path, &KEY);
    auto_extension::cancel_auto_extension(interrupt);
    assert!(
        INTERRUPTED.load(Ordering::SeqCst),
        "no v20 upgrade attempted"
    );
    assert!(result.is_err());
    assert_eq!(raw_records(&path), before);
    assert_eq!(
        connection(&path)
            .query_row("PRAGMA user_version", [], |r| r.get::<_, u32>(0))
            .unwrap(),
        20
    );
    Storage::open(&path, &KEY).unwrap();
}

#[test]
fn upgrade_and_restore() {
    let path = source().join("upgraded");
    fs::copy(source().join("original"), &path).unwrap();
    let before = raw_records(&path);
    let mut store = Storage::open(&path, &KEY).unwrap();
    let history = [
        "subscriptions",
        "activity_day_history",
        "quota_snapshots",
        "local_usage_days",
        "log_sources",
    ];
    let verify = |path: &std::path::Path| {
        let actual = raw_records(path);
        for table in history {
            assert!(!before[table].is_empty(), "{table}");
            assert_eq!(actual[table], before[table], "{table}");
        }
    };
    verify(&path);
    assert_eq!(store.restore_state().unwrap().summary.active_profiles, 10);
    assert!(
        store
            .list_profiles()
            .unwrap()
            .iter()
            .any(|p| p.id == id(3) && p.archived)
    );
    store
        .set_profile_archived(&id(3), false)
        .expect("reactivate eleventh");
    let mut count = 11;
    for size in [11, 14, 50, 100] {
        for n in count + 1..=size {
            store
                .create_profile(&id(n), &format!("Account {n}"), &id(100 + n))
                .unwrap();
        }
        count = size;
        store.set_profile_archived(&id(1), true).unwrap();
        verify(&path);
        store.set_profile_archived(&id(1), false).unwrap();
        drop(store);
        store = Storage::open(&path, &KEY).unwrap();
        verify(&path);
        let snapshot = store.backup_snapshot().unwrap();
        let input = validate_restore_input(&snapshot.bytes, snapshot.schema_version).unwrap();
        assert_eq!(input.summary.active_profiles, size);
        let ids = (1..=size).map(id).collect::<Vec<_>>();
        assert_eq!(input.profile_ids, ids);
        let homes = (1..=size)
            .map(|n| RestoreHomeMapping {
                profile_id: id(n),
                managed_home_reference: id(500 + n),
            })
            .collect::<Vec<_>>();
        let target = source().join(format!("restored-{size}"));
        let mut live = Storage::create(&target, &KEY).unwrap();
        let revision = live.restore_state().unwrap().revision;
        live.replace_records_from_backup(
            &snapshot.bytes,
            snapshot.schema_version,
            &revision,
            &homes,
        )
        .unwrap();
        drop(live);
        let mut restored = Storage::open(&target, &KEY).unwrap();
        assert_eq!(
            restored.restore_state().unwrap().summary.active_profiles,
            size
        );
        let mut actual = restored
            .list_profiles()
            .unwrap()
            .into_iter()
            .map(|p| p.id)
            .collect::<Vec<_>>();
        actual.sort();
        assert_eq!(actual, ids);
        verify(&target);
    }
}

#[test]
fn add_eleventh() {
    let mut fixture = Fixture::new();
    for n in 3..=11 {
        fixture
            .storage
            .create_profile(&id(n), "Synthetic", &id(100 + n))
            .unwrap_or_else(|e| panic!("add {n}: {e:?}"));
    }
}

// Build the input independently of creation and reactivation. Only this fixture
// connection suppresses triggers. The product opens an ordinary encrypted file.
fn eleven() -> Fixture {
    use rusqlite::config::DbConfig;
    let fixture = Fixture::new();
    let db = connection(&fixture.path());
    db.set_db_config(DbConfig::SQLITE_DBCONFIG_ENABLE_TRIGGER, false)
        .unwrap();
    for n in 3..=11 {
        db.execute("INSERT INTO profiles(id,name,environment,approved_home_reference,connection_state,created_at,updated_at) VALUES(?1,'Synthetic','native',?2,'authentication_required',?3,?3)",rusqlite::params![id(n),id(n+100),NOW]).unwrap();
    }
    fixture
}

#[test]
fn preview_eleven() {
    assert_eq!(
        eleven()
            .storage
            .restore_state()
            .unwrap()
            .summary
            .active_profiles,
        11
    );
}

#[test]
fn inspect_eleven() {
    let snapshot = eleven().storage.backup_snapshot().unwrap();
    assert_eq!(
        validate_backup_snapshot(&snapshot.bytes, snapshot.schema_version)
            .unwrap()
            .active_profiles,
        11
    );
}

#[test]
fn import_eleven() {
    let snapshot = eleven().storage.backup_snapshot().unwrap();
    let mut target = Fixture::new();
    let revision = target.storage.restore_state().unwrap().revision;
    let homes = (1..=11)
        .map(|n| RestoreHomeMapping {
            profile_id: id(n),
            managed_home_reference: id(n + 500),
        })
        .collect::<Vec<_>>();
    target
        .storage
        .replace_records_from_backup(&snapshot.bytes, snapshot.schema_version, &revision, &homes)
        .unwrap();
    assert_eq!(target.storage.list_profiles().unwrap().len(), 11);
}
