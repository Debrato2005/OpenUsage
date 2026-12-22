//! Seeds five-hour Codex history for the limit-insights journey through the
//! production storage API in an owned native-test workspace with the app closed.
//!
//! Thirteen finished windows, then the current window up to four minutes ago.
//! Past windows drain 2 points per 5 minutes for 100 minutes, then 3 or 4.
//! The current window drains 2.5. The app's next reading lands on reading 21,
//! one minute after seeding: the journey sets the provider to the printed values.
#[path = "../evidence_fixture.rs"]
mod evidence_fixture;
use openusage_storage::{
    ActivitySourceKind, ProfileBindingInput, ProfileIdentityEvidence, QuotaLimit, QuotaReading,
    QuotaWindow, Storage,
};
use std::{env, fs, path::Path, time::SystemTime};
use zeroize::Zeroizing;

const PAST: i64 = 13;
const NEXT: i64 = 21;

fn past_left(g: i64, k: i64) -> u8 {
    let left = if k <= 20 {
        100 - 2 * k
    } else {
        60 - if g % 2 == 0 { 3 } else { 4 } * (k - 20)
    };
    left.max(0) as u8
}
fn current_left(k: i64) -> u8 {
    (100 - 5 * k / 2) as u8
}
/// RFC 3339 with milliseconds, from Unix seconds, without another dependency.
fn utc(seconds: i64) -> String {
    let days = seconds.div_euclid(86_400);
    let rest = seconds.rem_euclid(86_400);
    // Civil date from days since 1970-01-01 (Howard Hinnant's algorithm).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!(
        "{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}.000Z",
        rest / 3600,
        rest % 3600 / 60,
        rest % 60
    )
}

fn main() {
    let args: Vec<_> = env::args_os().collect();
    assert_eq!(
        args.len(),
        3,
        "Supply the owned fixture root and synthetic profile UUID."
    );
    let root = Path::new(&args[1]);
    // Native fixtures live in the repository's private temporary folder, or in the short root
    // that the trusted runner supplies (tests/native/private-fixture.mjs).
    let temporary = env::var_os("OPENUSAGE_NATIVE_FIXTURE_ROOT").map_or_else(
        || Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../.recovery/tmp"),
        Into::into,
    );
    assert!(
        root.is_absolute() && root.parent() == Some(temporary.canonicalize().unwrap().as_path())
    );
    assert!(
        root.file_name()
            .unwrap()
            .to_str()
            .unwrap()
            .starts_with("n-")
    );
    assert!(!fs::symlink_metadata(root).unwrap().file_type().is_symlink());
    let workspace = root.join("data/app.openusage.desktop/workspace");
    let envelope = Zeroizing::new(fs::read(workspace.join("database-key.file.v1")).unwrap());
    let key =
        Zeroizing::new(<[u8; 32]>::try_from(&envelope[..]).expect("Invalid synthetic key file."));
    let mut storage = Storage::open(&workspace.join("openusage.db"), &key).unwrap();
    let profile = args[2].to_str().unwrap();
    // A new account: storage refuses history older than a saved reading.
    assert!(storage.current_quota(profile).unwrap().is_none());
    assert!(storage.profile_binding(profile).unwrap().is_none());
    let now = i64::try_from(
        SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .unwrap()
            .as_secs(),
    )
    .unwrap();
    // Reading 21 of the current window falls one minute from now.
    let next_at = now + 60;
    let start = next_at - NEXT * 300;
    let reset = start + 300 * 60;
    // The identity the synthetic provider reports, so the app's own reading keeps this binding.
    let evidence = ProfileIdentityEvidence {
        email: "synthetic-collection@example.invalid".into(),
        plan: Some("plus".into()),
    };
    storage
        .associate_profile_binding(ProfileBindingInput {
            profile_id: profile.into(),
            expected_home_reference: profile.into(),
            expected_previous_binding_id: None,
            new_binding_id: "0000000a-cccc-4ccc-8ccc-cccccccccccc".into(),
            evidence: evidence.clone(),
            observed_at_utc: utc(start - PAST * 18_000),
        })
        .unwrap();
    let binding = storage.profile_binding(profile).unwrap().unwrap();
    let mut count = 0u32;
    let mut add = |at: i64, window_reset: i64, left: u8| {
        let limits = vec![QuotaLimit {
            limit_id: "codex".into(),
            limit_name: None,
            primary: Some(QuotaWindow {
                used_percent: 100 - left,
                window_duration_mins: Some(300),
                resets_at_unix: Some(window_reset),
            }),
            secondary: None,
            reached_type: None,
            monthly_credit_limit: None,
            spend_control_reached: None,
        }];
        count += 1;
        storage
            .accept_quota(
                evidence_fixture::quota(QuotaReading {
                    run_id: format!("{count:08x}-bbbb-4bbb-8bbb-bbbbbbbbbbbb"),
                    binding: binding.clone(),
                    identity_evidence: evidence.clone(),
                    // What the synthetic provider reports, so the app's reading has the same provenance.
                    provider_version: "0.163.0".into(),
                    source_kind: ActivitySourceKind::TestFixture,
                    started_at_utc: utc(at),
                    observed_at_utc: utc(at),
                    completed_at_utc: utc(at),
                    limits,
                    available_reset_credits: None,
                    reset_credit_details: None,
                    evidence: None,
                }),
                None,
            )
            .unwrap();
    };
    for g in 0..PAST {
        let begin = start - (PAST - g) * 18_000;
        for k in 0..60 {
            add(begin + k * 300, begin + 18_000, past_left(g, k));
        }
    }
    for k in 0..NEXT {
        add(start + k * 300, reset, current_left(k));
    }
    println!(
        "{{\"readingsAdded\":{count},\"resetsAt\":{reset},\"nextUsedPercent\":{},\"nextAt\":{next_at},\"productionStorageApi\":true}}",
        100 - current_left(NEXT)
    );
}
