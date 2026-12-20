use super::*;

fn home() -> PathBuf {
    std::env::var_os("ROSTER_HOME").unwrap().into()
}

#[test]
fn seed() {
    let mut fixture = populated();
    let path = fixture.path();
    let store = &mut fixture.storage;
    for n in 3..=11 {
        store
            .create_profile(&id(n), &format!("Account {n}"), &id(100 + n))
            .unwrap();
        if n == 3 {
            store.set_profile_archived(&id(n), true).unwrap();
        }
    }
    connection(&path)
        .execute(
            "UPDATE subscriptions SET plan='Second plan' WHERE profile_id=?1",
            [id(2)],
        )
        .unwrap();
    assert_eq!(store.restore_state().unwrap().summary.active_profiles, 10);
    drop(fixture.storage);
    fs::copy(path, home().join("ten")).unwrap();
}

#[test]
fn refuse() {
    let path = home().join("upgraded");
    let before = fs::read(&path).unwrap();
    assert!(matches!(
        Storage::open(&path, &KEY),
        Err(StorageError::UnsupportedSchema)
    ));
    assert_eq!(fs::read(path).unwrap(), before);
}
