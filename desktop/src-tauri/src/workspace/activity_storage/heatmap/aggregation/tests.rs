use super::*;
fn input(id: u8, rows: &[(&str, &str)], identity: Option<&str>, proof: bool) -> Input {
    let mut activity = super::super::tests::saved(rows);
    let saved = &mut activity.source;
    saved.profile_id = format!("00000000-0000-4000-8000-{id:012}");
    saved.verified_identity_key = identity.map(String::from);
    if identity.is_some() {
        saved.identity_confidence = "verified";
    }
    Input {
        label: format!("Fixture {id}"),
        activity,
        verified_semantics: proof
            .then(|| ("synthetic tokens".into(), "synthetic UTC dates".into())),
    }
}
fn run(inputs: Vec<Input>, view: &str, mode: &str) -> ActivityDashboard {
    aggregate(
        inputs,
        Vec::new(),
        view,
        mode,
        ordinal("2026-10-19").unwrap(),
        ordinal("2026-10-21").unwrap(),
    )
    .unwrap()
}
#[test]
fn exact_profile_sums_keep_missing_zero_and_one_denominator_for_shares() {
    for mode in ["daily", "weekly", "cumulative"] {
        let result = run(
            vec![
                input(
                    1,
                    &[("2026-10-19", "9007199254740993"), ("2026-10-20", "0")],
                    None,
                    false,
                ),
                input(2, &[("2026-10-19", "7")], None, false),
            ],
            "profile_sum",
            mode,
        );
        assert_eq!(result.total_tokens.as_deref(), Some("9007199254741000"));
        assert_eq!(result.known_contributions, 3);
        assert_eq!(result.expected_contributions, 6);
        assert!(!result.scope_verified);
        assert_eq!(
            result
                .members
                .iter()
                .map(|m| m.share_basis_points.unwrap())
                .sum::<u16>(),
            10000
        );
        if mode == "daily" {
            assert_eq!(
                result.cells[0].cell.tokens.as_deref(),
                Some("9007199254741000")
            );
            assert_eq!(result.cells[1].cell.tokens.as_deref(), Some("0"));
            assert_eq!(result.cells[1].known_contributions, 1);
            assert_eq!(result.cells[1].expected_contributions, 2);
            assert_eq!(result.cells[2].cell.tokens, None);
        } else if mode == "cumulative" {
            assert_eq!(
                result.cells[2].cell.tokens.as_deref(),
                Some("9007199254741000")
            );
            assert_eq!(result.cells[2].known_contributions, 3);
            assert_eq!(result.cells[2].expected_contributions, 6);
        } else {
            assert_eq!(result.cells[0].known_contributions, 3);
            assert_eq!(result.cells[0].expected_contributions, 14);
        }
    }
}
#[test]
fn known_duplicates_use_newest_compatible_source_and_verified_requires_both_proofs() {
    let mut newest = input(2, &[("2026-10-19", "7")], Some("synthetic-stable-id"), true);
    newest.activity.source.observed_at_utc = "2026-10-22T00:00:00.000Z".into();
    let result = run(
        vec![
            input(
                1,
                &[("2026-10-19", "999")],
                Some("synthetic-stable-id"),
                true,
            ),
            newest,
            input(3, &[("2026-10-19", "3")], Some("synthetic-other-id"), true),
        ],
        "verified",
        "daily",
    );
    assert_eq!(result.total_tokens.as_deref(), Some("10"));
    assert!(result.scope_verified);
    assert_eq!(result.exclusions[0].reason, "duplicate_identity");
    assert_eq!(result.members[0].share_basis_points, Some(7000));
    let blocked = run(
        vec![
            input(1, &[("2026-10-19", "7")], None, false),
            input(2, &[("2026-10-19", "7")], Some("id"), false),
        ],
        "verified",
        "daily",
    );
    assert_eq!(blocked.status, "unavailable");
    assert_eq!(blocked.exclusions[0].reason, "identity_unverified");
    assert_eq!(blocked.exclusions[1].reason, "scope_unverified");
}
#[test]
fn incompatible_contracts_zero_denominators_and_invalid_selections_fail_safely() {
    let mut other = input(2, &[("2026-10-19", "100")], None, false);
    other.activity.source.provider_version = "incompatible-version".into();
    let result = run(
        vec![input(1, &[("2026-10-19", "0")], None, false), other],
        "profile_sum",
        "daily",
    );
    assert_eq!(result.total_tokens.as_deref(), Some("0"));
    assert_eq!(result.members[0].share_basis_points, None);
    assert_eq!(result.exclusions[0].reason, "incompatible_scope");
    let id = "00000000-0000-4000-8000-000000000001".to_string();
    for ids in [vec![], vec![id.clone(), id.clone()], vec![id.clone(); 11]] {
        assert!(selection(&ids, "profile_sum", "daily", "2026-10-19", "2026-10-21").is_err());
    }
    for (start, end) in [
        ("2026-02-30", "2026-03-01"),
        ("2026-10-21", "2026-10-19"),
        ("2025-01-01", "2026-01-01"),
    ] {
        assert!(
            selection(
                std::slice::from_ref(&id),
                "profile_sum",
                "daily",
                start,
                end
            )
            .is_err()
        );
    }
}
