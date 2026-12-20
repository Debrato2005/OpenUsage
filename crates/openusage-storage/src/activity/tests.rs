use super::*;
const KEY: [u8; 32] = [0x75; 32];
const PROFILE: &str = "10000000-0000-4000-8000-000000000001";
const OTHER: &str = "10000000-0000-4000-8000-000000000002";
const HOME: &str = "20000000-0000-4000-8000-000000000001";
const OTHER_HOME: &str = "20000000-0000-4000-8000-000000000002";
const BINDING: &str = "30000000-0000-4000-8000-000000000001";
const NEXT_BINDING: &str = "30000000-0000-4000-8000-000000000002";
const TIME: &str = "2026-10-18T12:00:00.000Z";
const LATER: &str = "2026-10-18T12:00:01.000Z";
const LAST: &str = "2026-10-18T12:00:02.000Z";
fn evidence() -> ProfileIdentityEvidence {
    ProfileIdentityEvidence {
        email: "synthetic-private@example.invalid".into(),
        plan: Some("synthetic-private-plan".into()),
    }
}
fn associate(
    storage: &mut Storage,
    profile: &str,
    home: &str,
    binding: &str,
    previous: Option<&str>,
) -> ProfileBinding {
    storage
        .associate_profile_binding(ProfileBindingInput {
            profile_id: profile.into(),
            expected_home_reference: home.into(),
            expected_previous_binding_id: previous.map(str::to_string),
            new_binding_id: binding.into(),
            evidence: evidence(),
            observed_at_utc: TIME.into(),
        })
        .unwrap()
}
fn setup() -> (tempfile::TempDir, Storage, ProfileBinding) {
    let directory = crate::tests::private_directory();
    let mut storage = Storage::create(&directory.path().join("activity.db"), &KEY).unwrap();
    storage
        .create_profile(PROFILE, "Synthetic activity", HOME)
        .unwrap();
    let binding = associate(&mut storage, PROFILE, HOME, BINDING, None);
    (directory, storage, binding)
}

#[test]
fn activity_evidence_refuses_mixed_profile_home_and_association_references() {
    let (_directory, mut storage, binding) = setup();
    storage
        .create_profile(OTHER, "Separate evidence profile", OTHER_HOME)
        .unwrap();
    let other = associate(&mut storage, OTHER, OTHER_HOME, NEXT_BINDING, None);
    let original = all_activity_records(&storage);
    assert_eq!(
        storage.profile_binding_evidence(&binding).unwrap(),
        evidence()
    );
    for (field, replacement) in [
        (0, other.profile_id.as_str()),
        (1, other.home_reference.as_str()),
        (2, other.binding_id.as_str()),
    ] {
        let mut mixed = binding.clone();
        match field {
            0 => mixed.profile_id = replacement.into(),
            1 => mixed.home_reference = replacement.into(),
            _ => mixed.binding_id = replacement.into(),
        }
        assert_eq!(
            storage.profile_binding_evidence(&mixed),
            Err(ActivityError::BindingChanged)
        );
        match field {
            0 => mixed.profile_id = "not-a-uuid".into(),
            1 => mixed.home_reference = "not-a-uuid".into(),
            _ => mixed.binding_id = "not-a-uuid".into(),
        }
        assert_eq!(
            storage.profile_binding_evidence(&mixed),
            Err(ActivityError::InvalidInput)
        );
    }
    assert_eq!(all_activity_records(&storage), original);
}
fn reading(binding: &ProfileBinding, number: u32, time: &str) -> ActivityReading {
    crate::reading_evidence::fixture_activity(ActivityReading {
        run_id: format!("40000000-0000-4000-8000-{number:012x}"),
        binding: binding.clone(),
        identity_evidence: evidence(),
        provider_version: "0.163.0".into(),
        source_kind: ActivitySourceKind::TestFixture,
        started_at_utc: TIME.into(),
        observed_at_utc: time.into(),
        completed_at_utc: time.into(),
        summary: ActivitySummaryValues {
            lifetime_tokens: Some("9007199254740993".into()),
            peak_daily_tokens: Some("9223372036854775807".into()),
            longest_running_turn_sec: None,
            current_streak_days: Some("0".into()),
            longest_streak_days: None,
        },
        daily_usage: Some(vec![
            ActivityDayValue {
                provider_date: "2024-02-29".into(),
                tokens: "9007199254740993".into(),
            },
            ActivityDayValue {
                provider_date: "2024-03-01".into(),
                tokens: "0".into(),
            },
        ]),
        evidence: None,
    })
}
fn counts(storage: &Storage) -> (i64, i64, i64, i64) {
    storage.connection.query_row("SELECT (SELECT count(*) FROM collection_runs),(SELECT count(*) FROM activity_summaries),(SELECT count(*) FROM current_activity_days),(SELECT count(*) FROM activity_day_history)",[],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?))).unwrap()
}

fn association(reading: &ActivityReading, previous: Option<&str>) -> ProfileBindingInput {
    ProfileBindingInput {
        profile_id: reading.binding.profile_id.clone(),
        expected_home_reference: reading.binding.home_reference.clone(),
        expected_previous_binding_id: previous.map(str::to_string),
        new_binding_id: reading.binding.binding_id.clone(),
        evidence: reading.identity_evidence.clone(),
        observed_at_utc: reading.observed_at_utc.clone(),
    }
}

fn all_activity_records(storage: &Storage) -> Vec<Vec<Vec<rusqlite::types::Value>>> {
    [
        ("profile_identity_events", "id"),
        ("collection_runs", "id"),
        ("activity_summaries", "id"),
        ("current_activity", "profile_id"),
        (
            "current_activity_days",
            "profile_id,provider_date,source_scope",
        ),
        ("activity_day_history", "id"),
        ("reading_evidence", "collection_run_id"),
        ("reading_evidence_legacy", "collection_run_id"),
    ]
    .into_iter()
    .map(|(table, order)| {
        let mut statement = storage
            .connection
            .prepare(&format!("SELECT * FROM {table} ORDER BY {order}"))
            .unwrap();
        let columns = statement.column_count();
        statement
            .query_map([], |row| (0..columns).map(|index| row.get(index)).collect())
            .unwrap()
            .collect::<rusqlite::Result<Vec<_>>>()
            .unwrap()
    })
    .collect()
}

#[test]
fn activity_atomic_first_association_rolls_back_every_record_then_accepts_and_reopens() {
    let directory = crate::tests::private_directory();
    let path = directory.path().join("atomic.db");
    let mut storage = Storage::create(&path, &KEY).unwrap();
    storage
        .create_profile(PROFILE, "First atomic profile", HOME)
        .unwrap();
    let binding = ProfileBinding {
        profile_id: PROFILE.into(),
        home_reference: HOME.into(),
        binding_id: BINDING.into(),
    };
    let first = reading(&binding, 1, TIME);
    let baseline = all_activity_records(&storage);
    storage.connection.execute_batch("CREATE TRIGGER fail_atomic BEFORE INSERT ON activity_day_history BEGIN SELECT RAISE(ABORT,'synthetic first acceptance failure'); END;").unwrap();
    assert_eq!(
        storage.accept_activity_with_binding(first.clone(), Some(association(&first, None))),
        Err(ActivityError::WriteFailed)
    );
    assert_eq!(all_activity_records(&storage), baseline);
    assert_eq!(storage.profile_binding(PROFILE).unwrap(), None);
    assert_eq!(storage.current_activity(PROFILE).unwrap(), None);
    storage
        .connection
        .execute_batch("DROP TRIGGER fail_atomic")
        .unwrap();
    let commit = storage
        .accept_activity_with_binding(first.clone(), Some(association(&first, None)))
        .unwrap();
    assert_eq!(commit.binding_id, BINDING);
    assert_eq!(counts(&storage), (1, 1, 2, 2));
    let accepted = all_activity_records(&storage);
    drop(storage);
    let mut reopened = Storage::open(&path, &KEY).unwrap();
    assert_eq!(all_activity_records(&reopened), accepted);
    assert_eq!(
        reopened.accept_activity_with_binding(first.clone(), Some(association(&first, None))),
        Err(ActivityError::AlreadyAccepted)
    );
    assert_eq!(all_activity_records(&reopened), accepted);
}

#[test]
fn activity_atomic_reassociation_faults_restore_all_six_tables_at_every_write_stage() {
    let (_directory, mut storage, binding) = setup();
    storage
        .accept_activity(reading(&binding, 1, LATER))
        .unwrap();
    // Model the fresh mapping after an approved archive restore. Historical home stays old.
    storage
        .connection
        .execute(
            "UPDATE profiles SET approved_home_reference=?1 WHERE id=?2",
            params![OTHER_HOME, PROFILE],
        )
        .unwrap();
    let next_binding = ProfileBinding {
        profile_id: PROFILE.into(),
        home_reference: OTHER_HOME.into(),
        binding_id: NEXT_BINDING.into(),
    };
    let mut next = reading(&next_binding, 2, LAST);
    next.identity_evidence.email = "new-synthetic@example.invalid".into();
    let baseline = all_activity_records(&storage);
    for stage in [
        "INSERT ON profile_identity_events",
        "DELETE ON current_activity_days",
        "DELETE ON current_activity",
        "INSERT ON collection_runs",
        "INSERT ON activity_summaries",
        "INSERT ON activity_day_history",
        "INSERT ON current_activity_days",
        "INSERT ON current_activity",
    ] {
        storage.connection.execute_batch(&format!("CREATE TRIGGER fail_atomic BEFORE {stage} BEGIN SELECT RAISE(ABORT,'synthetic reassociation failure'); END;")).unwrap();
        assert_eq!(
            storage.accept_activity_with_binding(
                next.clone(),
                Some(association(&next, Some(BINDING)))
            ),
            Err(ActivityError::WriteFailed),
            "Fault stage: {stage}"
        );
        assert_eq!(
            all_activity_records(&storage),
            baseline,
            "Rollback stage: {stage}"
        );
        storage
            .connection
            .execute_batch("DROP TRIGGER fail_atomic")
            .unwrap();
    }
    assert_eq!(storage.profile_binding(PROFILE).unwrap(), Some(binding));
}

#[test]
fn activity_atomic_reassociation_preserves_old_evidence_and_history_and_replaces_only_cache() {
    let (_directory, mut storage, binding) = setup();
    storage.accept_activity(reading(&binding, 1, TIME)).unwrap();
    storage
        .create_profile(OTHER, "Unchanged other profile", OTHER_HOME)
        .unwrap();
    let other = associate(
        &mut storage,
        OTHER,
        OTHER_HOME,
        "30000000-0000-4000-8000-000000000003",
        None,
    );
    storage.accept_activity(reading(&other, 3, TIME)).unwrap();
    let old = all_activity_records(&storage);
    let next_binding = ProfileBinding {
        binding_id: NEXT_BINDING.into(),
        ..binding.clone()
    };
    let mut next = reading(&next_binding, 2, LATER);
    next.identity_evidence.email = "new-synthetic@example.invalid".into();
    next.identity_evidence.plan = Some("different descriptive plan".into());
    next.daily_usage = Some(vec![ActivityDayValue {
        provider_date: "2024-03-02".into(),
        tokens: "7".into(),
    }]);
    let commit = storage
        .accept_activity_with_binding(next.clone(), Some(association(&next, Some(BINDING))))
        .unwrap();
    assert_eq!(commit.binding_id, NEXT_BINDING);
    let now = all_activity_records(&storage);
    for index in [0, 1, 2, 5] {
        for row in &old[index] {
            assert!(
                now[index].contains(row),
                "Immutable table {index} lost an old field."
            );
        }
    }
    let all_days = storage
        .activity_days(PROFILE, "2024-02-29", "2024-03-02", 10)
        .unwrap();
    assert_eq!(all_days.rows.len(), 1);
    assert_eq!(all_days.rows[0].value, next.daily_usage.unwrap()[0]);
    let prior: Option<String> = storage
        .connection
        .query_row(
            "SELECT prior_tokens FROM activity_day_history WHERE collection_run_id=?1",
            [commit.collection_run_id],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(prior, None);
    let other_profile = |records: &Vec<Vec<Vec<rusqlite::types::Value>>>| {
        records
            .iter()
            .map(|rows| {
                rows.iter()
                    .filter(|row| row.contains(&rusqlite::types::Value::Text(OTHER.into())))
                    .cloned()
                    .collect::<Vec<_>>()
            })
            .collect::<Vec<_>>()
    };
    assert_eq!(other_profile(&now), other_profile(&old));
    let evidence_rows:Vec<(String,Option<String>)>=storage.connection.prepare("SELECT identity_confidence,verified_identity_key FROM profile_identity_events WHERE profile_id=?1").unwrap().query_map([PROFILE],|r|Ok((r.get(0)?,r.get(1)?))).unwrap().collect::<rusqlite::Result<_>>().unwrap();
    assert_eq!(
        evidence_rows,
        vec![("provisional".into(), None), ("provisional".into(), None)]
    );
    assert_eq!(
        storage
            .connection
            .query_row("SELECT count(*) FROM accounts", [], |r| r.get::<_, i64>(0))
            .unwrap(),
        0
    );
}

#[test]
fn activity_atomic_header_cas_replay_and_stale_guards_leave_every_record_unchanged() {
    let (_directory, mut storage, binding) = setup();
    storage
        .accept_activity(reading(&binding, 1, LATER))
        .unwrap();
    let next_binding = ProfileBinding {
        binding_id: NEXT_BINDING.into(),
        ..binding.clone()
    };
    let next = reading(&next_binding, 2, LAST);
    let baseline = all_activity_records(&storage);
    for mismatch in 0..6 {
        let mut input = association(&next, Some(BINDING));
        match mismatch {
            0 => input.profile_id = OTHER.into(),
            1 => input.expected_home_reference = OTHER_HOME.into(),
            2 => input.new_binding_id = HOME.into(),
            3 => input.evidence.email = "mismatch@example.invalid".into(),
            4 => input.evidence.plan = None,
            _ => input.observed_at_utc = LATER.into(),
        }
        assert_eq!(
            storage.accept_activity_with_binding(next.clone(), Some(input)),
            Err(ActivityError::InvalidInput)
        );
        assert_eq!(all_activity_records(&storage), baseline);
    }
    for previous in [None, Some(NEXT_BINDING)] {
        assert_eq!(
            storage.accept_activity_with_binding(next.clone(), Some(association(&next, previous))),
            Err(ActivityError::BindingChanged)
        );
        assert_eq!(all_activity_records(&storage), baseline);
    }
    let replay = reading(&next_binding, 1, LAST);
    assert_eq!(
        storage.accept_activity_with_binding(
            replay.clone(),
            Some(association(&replay, Some(BINDING)))
        ),
        Err(ActivityError::AlreadyAccepted)
    );
    let stale = reading(&next_binding, 2, TIME);
    assert_eq!(
        storage
            .accept_activity_with_binding(stale.clone(), Some(association(&stale, Some(BINDING)))),
        Err(ActivityError::StaleObservation)
    );
    assert_eq!(all_activity_records(&storage), baseline);
    let cross_profile = ProfileBinding {
        profile_id: OTHER.into(),
        home_reference: OTHER_HOME.into(),
        binding_id: NEXT_BINDING.into(),
    };
    storage
        .create_profile(OTHER, "Separate profile", OTHER_HOME)
        .unwrap();
    let other_reading = reading(&cross_profile, 2, LAST);
    assert_eq!(
        storage.accept_activity_with_binding(
            other_reading.clone(),
            Some(association(&other_reading, Some(BINDING)))
        ),
        Err(ActivityError::BindingChanged)
    );
    assert_eq!(all_activity_records(&storage), baseline);
    let wrong_home = ProfileBinding {
        home_reference: HOME.into(),
        ..cross_profile
    };
    let wrong_home_reading = reading(&wrong_home, 2, LAST);
    assert_eq!(
        storage.accept_activity_with_binding(
            wrong_home_reading.clone(),
            Some(association(&wrong_home_reading, None))
        ),
        Err(ActivityError::ProfileUnavailable)
    );
    assert_eq!(all_activity_records(&storage), baseline);
}

#[test]
fn activity_exact_replacements_keep_history_and_survive_encrypted_wal_reopen() {
    let (directory, mut storage, binding) = setup();
    storage
        .connection
        .pragma_update(None, "wal_autocheckpoint", 0)
        .unwrap();
    storage.accept_activity(reading(&binding, 1, TIME)).unwrap();
    let mut second = reading(&binding, 2, LATER);
    second.daily_usage.as_mut().unwrap()[0].tokens = "7".into();
    second.daily_usage.as_mut().unwrap().remove(1);
    storage.accept_activity(second).unwrap();
    assert_eq!(counts(&storage), (2, 2, 2, 3));
    let page = storage
        .activity_days(PROFILE, "2024-02-29", "2024-03-01", 1)
        .unwrap();
    assert!(page.truncated);
    assert_eq!(page.rows[0].value.tokens, "7");
    let prior:(String,String)=storage.connection.query_row("SELECT prior_tokens,accepted_tokens FROM activity_day_history WHERE collection_run_id='40000000-0000-4000-8000-000000000002'",[],|r|Ok((r.get(0)?,r.get(1)?))).unwrap();
    assert_eq!(prior, ("9007199254740993".into(), "7".into()));
    let current = storage.current_activity(PROFILE).unwrap().unwrap();
    assert_eq!(
        current.summary.peak_daily_tokens.as_deref(),
        Some("9223372036854775807")
    );
    assert_eq!(current.summary.current_streak_days.as_deref(), Some("0"));
    let path = directory.path().join("activity.db");
    assert!(
        std::fs::metadata(path.with_extension("db-wal"))
            .unwrap()
            .len()
            > 0
    );
    for path in [&path, &path.with_extension("db-wal")] {
        let bytes = std::fs::read(path).unwrap();
        assert!(
            !bytes
                .windows(evidence().email.len())
                .any(|w| w == evidence().email.as_bytes())
        );
        assert!(!bytes.windows(16).any(|w| w == b"9007199254740993"));
    }
    let unkeyed = Connection::open(&path).unwrap();
    assert!(
        unkeyed
            .query_row("SELECT count(*) FROM activity_summaries", [], |r| r
                .get::<_, i64>(0))
            .is_err()
    );
    drop(unkeyed);
    drop(storage);
    let reopened = Storage::open(&path, &KEY).unwrap();
    assert_eq!(reopened.current_activity(PROFILE).unwrap(), Some(current));
    assert_eq!(counts(&reopened), (2, 2, 2, 3));
    assert_eq!(
        reopened
            .connection
            .pragma_query_value(None, "journal_mode", |r| r.get::<_, String>(0))
            .unwrap(),
        "wal"
    );
}

#[test]
fn activity_null_empty_and_partial_days_never_erase_prior_current_dates() {
    let (_directory, mut storage, binding) = setup();
    storage.accept_activity(reading(&binding, 1, TIME)).unwrap();
    let mut absent = reading(&binding, 2, LATER);
    absent.summary = ActivitySummaryValues::default();
    absent.daily_usage = None;
    storage.accept_activity(absent).unwrap();
    let current = storage.current_activity(PROFILE).unwrap().unwrap();
    assert_eq!(current.summary, ActivitySummaryValues::default());
    assert_eq!(current.daily_state, ActivityDailyState::Unavailable);
    assert_eq!(counts(&storage), (2, 2, 2, 2));
    let mut empty = reading(&binding, 3, LAST);
    empty.daily_usage = Some(vec![]);
    storage.accept_activity(empty).unwrap();
    assert_eq!(
        storage
            .current_activity(PROFILE)
            .unwrap()
            .unwrap()
            .daily_state,
        ActivityDailyState::Empty
    );
    assert_eq!(counts(&storage), (3, 3, 2, 2));
    assert_eq!(
        storage
            .activity_days(PROFILE, "2024-02-29", "2024-03-01", 10)
            .unwrap()
            .rows
            .len(),
        2
    );
}

#[test]
fn profile_binding_replay_clock_archive_and_transaction_faults_preserve_records() {
    let (_directory, mut storage, binding) = setup();
    let initial = reading(&binding, 1, LATER);
    storage.accept_activity(initial.clone()).unwrap();
    let saved = storage.current_activity(PROFILE).unwrap();
    let baseline = counts(&storage);
    assert_eq!(
        storage.accept_activity(initial),
        Err(ActivityError::AlreadyAccepted)
    );
    assert_eq!(
        storage.accept_activity(reading(&binding, 2, TIME)),
        Err(ActivityError::StaleObservation)
    );
    let mut changed = reading(&binding, 2, LAST);
    changed.identity_evidence.email = "other@example.invalid".into();
    assert_eq!(
        storage.accept_activity(changed),
        Err(ActivityError::IdentityChanged)
    );
    let mut wrong = reading(&binding, 2, LAST);
    wrong.binding.home_reference = OTHER_HOME.into();
    assert_eq!(
        storage.accept_activity(wrong),
        Err(ActivityError::ProfileUnavailable)
    );
    storage.set_profile_archived(PROFILE, true).unwrap();
    assert_eq!(
        storage.accept_activity(reading(&binding, 2, LAST)),
        Err(ActivityError::ProfileUnavailable)
    );
    storage.set_profile_archived(PROFILE, false).unwrap();
    storage.connection.execute_batch("CREATE TRIGGER fail_activity_commit BEFORE UPDATE ON current_activity BEGIN SELECT RAISE(ABORT,'synthetic failure after history'); END;").unwrap();
    assert_eq!(
        storage.accept_activity(reading(&binding, 2, LAST)),
        Err(ActivityError::WriteFailed)
    );
    storage
        .connection
        .execute_batch("DROP TRIGGER fail_activity_commit")
        .unwrap();
    assert_eq!(counts(&storage), baseline);
    assert_eq!(storage.current_activity(PROFILE).unwrap(), saved);
    let next = associate(&mut storage, PROFILE, HOME, NEXT_BINDING, Some(BINDING));
    assert!(storage.current_activity(PROFILE).unwrap().is_none());
    assert_eq!(counts(&storage), (1, 1, 0, 2));
    assert_eq!(
        storage.accept_activity(reading(&binding, 2, LAST)),
        Err(ActivityError::BindingChanged)
    );
    storage.accept_activity(reading(&next, 2, LAST)).unwrap();
    let old:(String,String)=storage.connection.query_row("SELECT r.binding_id,e.returned_email FROM collection_runs r JOIN profile_identity_events e ON e.id=r.binding_id WHERE r.id='40000000-0000-4000-8000-000000000001'",[],|r|Ok((r.get(0)?,r.get(1)?))).unwrap();
    assert_eq!(old, (BINDING.into(), evidence().email));
    assert_eq!(counts(&storage), (2, 2, 2, 4));
}

#[test]
fn activity_other_profile_commit_does_not_invalidate_selected_profile_binding() {
    let (directory, mut storage, first) = setup();
    storage
        .create_profile(OTHER, "Other profile", OTHER_HOME)
        .unwrap();
    let second = associate(&mut storage, OTHER, OTHER_HOME, NEXT_BINDING, None);
    let before = storage.restore_state().unwrap().revision;
    let pending_first = reading(&first, 1, TIME);
    let mut external = Storage::open(&directory.path().join("activity.db"), &KEY).unwrap();
    external.accept_activity(reading(&second, 2, TIME)).unwrap();
    assert_ne!(storage.restore_state().unwrap().revision, before);
    storage.accept_activity(pending_first).unwrap();
    assert!(storage.current_activity(PROFILE).unwrap().is_some());
    assert!(storage.current_activity(OTHER).unwrap().is_some());
    let rejected = storage.associate_profile_binding(ProfileBindingInput {
        profile_id: PROFILE.into(),
        expected_home_reference: HOME.into(),
        expected_previous_binding_id: None,
        new_binding_id: "30000000-0000-4000-8000-000000000003".into(),
        evidence: evidence(),
        observed_at_utc: LAST.into(),
    });
    assert_eq!(rejected, Err(ActivityError::BindingChanged));
    assert_eq!(counts(&storage), (2, 2, 4, 4));
}

#[test]
fn activity_invalid_dates_exact_counts_and_resource_bounds_are_rejected_without_writes() {
    let (_directory, mut storage, binding) = setup();
    for value in [
        "-1",
        "1.5",
        "9007199254740993.0",
        "9223372036854775808",
        "01",
        "",
    ] {
        let mut r = reading(&binding, 1, TIME);
        r.summary.lifetime_tokens = Some(value.into());
        assert_eq!(storage.accept_activity(r), Err(ActivityError::InvalidInput));
    }
    for value in ["2023-02-29", "2024-13-01", "0000-01-01", "2024-2-29"] {
        let mut r = reading(&binding, 1, TIME);
        r.daily_usage.as_mut().unwrap()[0].provider_date = value.into();
        assert_eq!(storage.accept_activity(r), Err(ActivityError::InvalidInput));
    }
    let mut duplicate = reading(&binding, 1, TIME);
    duplicate.daily_usage.as_mut().unwrap()[1].provider_date = "2024-02-29".into();
    assert_eq!(
        storage.accept_activity(duplicate),
        Err(ActivityError::InvalidInput)
    );
    let mut malformed = reading(&binding, 1, TIME);
    malformed.completed_at_utc = "2026-10-18T12:00:00Z".into();
    assert_eq!(
        storage.accept_activity(malformed),
        Err(ActivityError::InvalidInput)
    );
    assert_eq!(counts(&storage), (0, 0, 0, 0));
    let mut bounded = reading(&binding, 1, TIME);
    bounded.daily_usage = Some(
        (1..=4096)
            .map(|n| ActivityDayValue {
                provider_date: format!("{:04}-01-01", n),
                tokens: n.to_string(),
            })
            .collect(),
    );
    storage.accept_activity(bounded).unwrap();
    assert_eq!(counts(&storage), (1, 1, 4096, 4096));
    let mut oversized = reading(&binding, 2, LATER);
    oversized.daily_usage = Some(
        (1..=4097)
            .map(|n| ActivityDayValue {
                provider_date: format!("{:04}-01-01", n),
                tokens: n.to_string(),
            })
            .collect(),
    );
    assert_eq!(
        storage.accept_activity(oversized),
        Err(ActivityError::InvalidInput)
    );
    assert_eq!(counts(&storage), (1, 1, 4096, 4096));
    assert!(
        !format!("{:?}", storage.current_activity(PROFILE).unwrap()).contains("9007199254740993")
    );
    assert!(!format!("{:?}", evidence()).contains("synthetic-private"));
}

#[test]
fn activity_v1_upgrade_and_failed_migration_preserve_encrypted_previous_state() {
    let directory = crate::tests::private_directory();
    let path = directory.path().join("legacy.db");
    let mut connection = Connection::open(&path).unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600)).unwrap();
    }
    connection
        .pragma_update(None, "key", format!("x'{}'", "75".repeat(32)))
        .unwrap();
    connection
        .execute_batch(include_str!("../schema.sql"))
        .unwrap();
    connection.pragma_update(None, "user_version", 1).unwrap();
    connection
        .execute("UPDATE settings SET theme='dark'", [])
        .unwrap();
    let failing = [
        include_str!("../schema.sql"),
        include_str!("../schema_v2.sql"),
        "UPDATE settings SET theme='light'; SELECT missing_column FROM settings;",
    ];
    assert_eq!(
        crate::migrate(&mut connection, &failing),
        Err(crate::StorageError::MigrationFailed)
    );
    assert_eq!(
        connection
            .pragma_query_value(None, "user_version", |r| r.get::<_, u32>(0))
            .unwrap(),
        1
    );
    assert_eq!(
        connection
            .query_row("SELECT theme FROM settings", [], |r| r.get::<_, String>(0))
            .unwrap(),
        "dark"
    );
    assert_eq!(
        connection
            .query_row(
                "SELECT count(*) FROM sqlite_schema WHERE name='activity_summaries'",
                [],
                |r| r.get::<_, i64>(0)
            )
            .unwrap(),
        0
    );
    drop(connection);
    let mut upgraded = Storage::open(&path, &KEY).unwrap();
    assert_eq!(
        upgraded.metadata().unwrap().schema_version,
        crate::CURRENT_SCHEMA_VERSION
    );
    assert_eq!(upgraded.metadata().unwrap().theme, crate::Theme::Dark);
    upgraded.create_profile(PROFILE, "Upgraded", HOME).unwrap();
    let binding = associate(&mut upgraded, PROFILE, HOME, BINDING, None);
    upgraded
        .accept_activity(reading(&binding, 1, TIME))
        .unwrap();
    drop(upgraded);
    assert_eq!(
        Storage::open(&path, &KEY)
            .unwrap()
            .current_activity(PROFILE)
            .unwrap()
            .unwrap()
            .summary
            .lifetime_tokens
            .as_deref(),
        Some("9007199254740993")
    );
}
