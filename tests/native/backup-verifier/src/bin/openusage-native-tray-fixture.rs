//! Test-only tray journey data in a marker-owned synthetic workspace, through public storage
//! APIs: one fresh synthetic quota reading with two windows, and a subscription that renews
//! tomorrow with its renewal alert on and quiet hours off. No provider or network access.
#[path = "../evidence_fixture.rs"]
mod evidence_fixture;
use openusage_storage::{
    ActivitySourceKind, ProfileBinding, ProfileBindingInput, ProfileIdentityEvidence, QuotaLimit,
    QuotaReading, QuotaWindow, Storage, SubscriptionInput, SubscriptionInterval, workbench::Action,
};
use serde_json::{Value, json};
use std::{
    env, fs,
    io::{self, Read},
    os::unix::fs::{MetadataExt, OpenOptionsExt},
    path::{Path, PathBuf},
};
use zeroize::Zeroizing;

fn private_file(path: &Path) -> Vec<u8> {
    let mut file = fs::OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW)
        .open(path)
        .expect("Cannot open the synthetic private file.");
    let metadata = file.metadata().unwrap();
    assert!(
        metadata.is_file()
            && metadata.uid() == unsafe { libc::geteuid() }
            && metadata.mode() & 0o777 == 0o600
            && metadata.nlink() == 1
            && metadata.len() <= 4096,
        "The synthetic file must be private, owned and small."
    );
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes).unwrap();
    bytes
}

fn uuid(value: &str) -> bool {
    value.len() == 36
        && value.bytes().enumerate().all(|(index, byte)| {
            if [8, 13, 18, 23].contains(&index) {
                byte == b'-'
            } else {
                byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte)
            }
        })
}

fn main() {
    let args: Vec<_> = env::args_os().collect();
    assert_eq!(
        args.len(),
        3,
        "Supply the private fixture root and the synthetic profile UUID."
    );
    let root = PathBuf::from(&args[1]);
    // Native fixtures live in the repository's private temporary folder, or in the short root
    // that the trusted runner supplies (tests/native/private-fixture.mjs).
    let temporary = env::var_os("OPENUSAGE_NATIVE_FIXTURE_ROOT").map_or_else(
        || Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../.recovery/tmp"),
        Into::into,
    );
    let temporary = temporary.canonicalize().unwrap();
    assert!(
        root.is_absolute()
            && root.canonicalize().unwrap() == root
            && root.parent() == Some(temporary.as_path())
            && root
                .file_name()
                .unwrap()
                .to_str()
                .unwrap()
                .starts_with("n-"),
        "Only a repository-private native fixture is permitted."
    );
    let profile = args[2].to_str().unwrap();
    assert!(uuid(profile));
    let marker: Value =
        serde_json::from_slice(&private_file(&root.join("control/tray-fixture.json"))).unwrap();
    assert_eq!(
        marker,
        json!({"purpose":"openusage-native-tray-v1","profileId":profile})
    );
    let mut input = Zeroizing::new(String::new());
    io::stdin().take(4097).read_to_string(&mut input).unwrap();
    let times: Value = serde_json::from_str(&input).expect("Invalid synthetic times.");
    let text = |key: &str| {
        times[key]
            .as_str()
            .expect("Missing synthetic time.")
            .to_owned()
    };
    let unix = |key: &str| times[key].as_i64().expect("Missing synthetic reset.");

    let workspace = root.join("data/app.openusage.desktop/workspace");
    let key = Zeroizing::new(
        <[u8; 32]>::try_from(&private_file(&workspace.join("database-key.file.v1"))[..])
            .expect("Invalid synthetic key file."),
    );
    let mut storage = Storage::open(&workspace.join("openusage.db"), &key)
        .expect("Cannot open synthetic storage.");
    assert!(storage.current_quota(profile).unwrap().is_none());
    let revision = storage.restore_state().unwrap().revision;
    let home_reference = storage
        .restore_home_mappings(&revision)
        .unwrap()
        .into_iter()
        .find(|mapping| mapping.profile_id == profile)
        .expect("The synthetic profile must have a managed home.")
        .managed_home_reference;
    // The ten-account idle benchmark seeds each synthetic profile separately.
    // Keep the existing single-profile journey's UUIDs and identity intact.
    let slot = times.get("idleSlot").map_or(0, |n| n.as_u64().unwrap());
    assert!(slot <= 10);
    let id = |suffix: u8| format!("c1000000-0000-4000-8000-{slot:011}{suffix}");
    let binding = ProfileBinding {
        profile_id: profile.into(),
        home_reference: home_reference.clone(),
        binding_id: id(1),
    };
    let evidence = ProfileIdentityEvidence {
        email: if slot == 0 {
            "tray-synthetic@example.invalid".into()
        } else {
            format!("idle-{slot}@example.invalid")
        },
        plan: None,
    };
    let observed = text("observedAt");
    let reading = evidence_fixture::quota(QuotaReading {
        run_id: id(2),
        binding: binding.clone(),
        identity_evidence: evidence.clone(),
        provider_version: "0.163.0".into(),
        source_kind: ActivitySourceKind::TestFixture,
        started_at_utc: observed.clone(),
        observed_at_utc: observed.clone(),
        completed_at_utc: observed.clone(),
        limits: vec![QuotaLimit {
            limit_id: "codex".into(),
            limit_name: None,
            primary: Some(QuotaWindow {
                used_percent: 58,
                window_duration_mins: Some(300),
                resets_at_unix: Some(unix("primaryResetUnix")),
            }),
            secondary: Some(QuotaWindow {
                used_percent: 81,
                window_duration_mins: Some(10_080),
                resets_at_unix: Some(unix("secondaryResetUnix")),
            }),
            reached_type: None,
            monthly_credit_limit: None,
            spend_control_reached: None,
        }],
        available_reset_credits: None,
        reset_credit_details: None,
        evidence: None,
    });
    storage
        .accept_quota(
            reading,
            Some(ProfileBindingInput {
                profile_id: profile.into(),
                expected_home_reference: home_reference,
                expected_previous_binding_id: None,
                new_binding_id: binding.binding_id.clone(),
                evidence,
                observed_at_utc: observed.clone(),
            }),
        )
        .unwrap();
    // UTC keeps "tomorrow" the same day for this fixture and the app.
    storage.set_time_zone("UTC").unwrap();
    let mut alerts = storage.load_reset_alert_preferences().unwrap();
    alerts.quiet_enabled = false;
    storage.save_reset_alert_preferences(&alerts).unwrap();
    storage
        .create_subscription(
            profile,
            &id(3),
            &id(4),
            SubscriptionInput {
                plan: "Synthetic Plus".into(),
                tier: None,
                currency: "USD".into(),
                price: Some("20.00".into()),
                interval_unit: Some(SubscriptionInterval::Month),
                interval_count: Some(1),
                start_date: Some(text("startDate")),
                renewal_date: Some(text("renewalDate")),
                end_date: None,
                cancellation_date: None,
                auto_renew: Some(true),
            },
            &observed,
        )
        .unwrap();
    storage
        .change_workbench(profile, Action::Renewal { enabled: true }, &observed, false)
        .unwrap();
    println!(
        "{}",
        json!({"synthetic":true,"productionStorageApi":true,"profileId":profile,"windows":[{"duration":300,"left":42},{"duration":10080,"left":19}],"renewalDate":text("renewalDate")})
    );
}
