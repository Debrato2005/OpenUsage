//! Slice 4 frozen tests. SC-056 items 2 and 3, OU-INS-005 and OU-INS-006: which limits vote.
//! Synthetic readings through the production storage API. Nothing is sent. tests/native/weather-votes.mjs
//! covers the provider of a vote, the three-hour blocks and the requests.
#[path = "support/insights.rs"]
mod insights;

use insights::{Account, MINUTE, PROFILE, utc};
use openusage_storage::{
    ProfileProvider,
    workbench::{Action, WeatherVote},
};

/// Finished five-hour windows at 38% to 42% used after 100 minutes, then the current window.
fn account(provider: ProfileProvider, plan: &str, past: i64, used: i64) -> Account {
    let mut account = Account::new(300, provider, plan);
    account.first_window();
    for n in 0..past {
        let usual = 38 + n % 5;
        account.window([(0, 0), (95, usual), (100, usual), (295, 80)]);
    }
    account.window([(0, 0), (95, used), (100, used)]);
    account
}

fn votes(account: &mut Account, after: i64) -> Vec<WeatherVote> {
    let now = utc(account.now + after);
    account.storage.weather_votes(PROFILE, &now, true).unwrap()
}

fn answers(account: &mut Account) -> Vec<Option<bool>> {
    votes(account, 0).iter().map(|vote| vote.unusual).collect()
}

#[test]
fn ins005_no_vote_before_the_person_opts_in_or_after_they_leave() {
    let mut account = account(ProfileProvider::Codex, "plus", 10, 75);
    assert!(votes(&mut account, 0).is_empty());
    account.set(Action::Weather { enabled: true });
    assert_eq!(answers(&mut account), [Some(true)]);
    account.set(Action::Weather { enabled: false });
    assert!(votes(&mut account, 0).is_empty());
}

#[test]
fn ins005_fewer_than_ten_windows_is_no_vote_and_never_a_no() {
    for (past, used, expected) in [
        (0, 40, None),
        (5, 40, None),
        (9, 40, None),
        (9, 75, None),
        (10, 40, Some(false)),
        (10, 75, Some(true)),
    ] {
        let mut account = account(ProfileProvider::Codex, "plus", past, used);
        account.set(Action::Weather { enabled: true });
        assert_eq!(answers(&mut account), [expected], "{past} windows, {used}%");
    }
}

// SC-058, answer 3: the published line says "unusual drain". The personal badge stays on both sides.
#[test]
fn ins005_more_left_than_usual_shows_the_badge_and_votes_no() {
    let mut account = account(ProfileProvider::Codex, "plus", 10, 20);
    account.set(Action::Weather { enabled: true });
    assert_eq!(account.left(0)["ghost"]["unusual"], "above");
    assert_eq!(answers(&mut account), [Some(false)]);
}

#[test]
fn ins005_hiding_ghost_mode_keeps_the_vote() {
    let mut account = account(ProfileProvider::Codex, "plus", 10, 75);
    account.set(Action::Weather { enabled: true });
    account.set(Action::Ghost { enabled: false });
    assert_eq!(answers(&mut account), [Some(true)]);
}

#[test]
fn ins005_a_reading_that_is_no_longer_current_does_not_vote() {
    let mut account = account(ProfileProvider::Codex, "plus", 10, 75);
    account.set(Action::Weather { enabled: true });
    assert!(votes(&mut account, 10 * MINUTE).is_empty());
}

#[test]
fn ins006_accounts_of_every_provider_vote_for_their_plan_and_window() {
    for (provider, plan) in [
        (ProfileProvider::Codex, "plus"),
        (ProfileProvider::Claude, "max"),
        (ProfileProvider::Glm, "pro"),
    ] {
        let mut account = account(provider, plan, 10, 75);
        account.set(Action::Weather { enabled: true });
        let votes = votes(&mut account, 0);
        assert_eq!(votes.len(), 1);
        assert_eq!(votes[0].plan, plan);
        assert_eq!(votes[0].minutes, 300);
        assert_eq!(votes[0].unusual, Some(true));
    }
}
