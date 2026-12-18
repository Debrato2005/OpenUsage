use crate::private_sync::{
    DeviceSnapshotKey, PrivateSnapshot, SnapshotActivity, SnapshotError, SnapshotInput,
    SnapshotLocalUsage, SnapshotProfile,
};
use crate::{
    ActivityCommit, ActivityDailyState, ActivitySourceKind, ActivitySummaryValues, LocalUsageRow,
    LocalUsageScan, LogConsent, ProfileBinding, ProfileConnectionState, ProfileEnvironment,
    ProfileSummary, QuotaCommit, QuotaLimit, QuotaWindow, Storage, StoredActivity, StoredQuota,
    SubscriptionInput, SubscriptionInterval,
};
use serde_json::Value;
use uuid::Uuid;

const NOW: &str = "2026-11-26T02:00:00.000Z";
const ROOT: [u8; 32] = [7; 32];

fn id(tail: u8) -> Uuid {
    Uuid::from_u128(0x12345678_1234_4abc_9def_000000000000 + u128::from(tail))
}

fn empty_input() -> SnapshotInput<'static> {
    SnapshotInput {
        captured_at_utc: NOW,
        time_zone: "Asia/Kolkata",
        profiles: &[],
        local_usage: None,
        leagues: None,
    }
}

#[test]
fn projection_preserves_exact_values_and_excludes_local_identifiers() {
    let profile = ProfileSummary {
        id: id(4).to_string(),
        label: "private-label@example.invalid".into(),
        environment: ProfileEnvironment::Native,
        connection_state: ProfileConnectionState::Offline,
        archived: false,
        provider: crate::ProfileProvider::Codex,
        auth_mode: crate::ProfileAuthMode::DeviceCode,
    };
    let binding = ProfileBinding {
        profile_id: profile.id.clone(),
        home_reference: "/private/provider-home".into(),
        binding_id: id(5).to_string(),
    };
    let quota = StoredQuota {
        binding: binding.clone(),
        commit: QuotaCommit {
            profile_id: profile.id.clone(),
            binding_id: binding.binding_id.clone(),
            collection_run_id: id(6).to_string(),
            observed_at_utc: NOW.into(),
        },
        provider_version: "1.2.3".into(),
        source_kind: ActivitySourceKind::TestFixture,
        limits: vec![QuotaLimit {
            limit_id: "private-provider-identifier".into(),
            limit_name: Some("private user text".into()),
            primary: Some(QuotaWindow {
                used_percent: 0,
                window_duration_mins: Some(300),
                resets_at_unix: None,
            }),
            secondary: None,
            reached_type: None,
            monthly_credit_limit: None,
            spend_control_reached: None,
        }],
        available_reset_credits: None,
        reset_credit_details: None,
        reset_assessments: vec![],
    };
    let activity = StoredActivity {
        binding,
        commit: ActivityCommit {
            profile_id: profile.id.clone(),
            binding_id: id(5).to_string(),
            collection_run_id: id(7).to_string(),
            snapshot_id: id(8).to_string(),
            observed_at_utc: "2026-11-26T01:00:00.000Z".into(),
        },
        source_kind: ActivitySourceKind::TestFixture,
        provider_version: "1.2.3".into(),
        summary: ActivitySummaryValues {
            lifetime_tokens: Some("9007199254740993".into()),
            ..Default::default()
        },
        daily_state: ActivityDailyState::Unavailable,
    };
    let profiles = [SnapshotProfile {
        account_id: id(9),
        profile: &profile,
        alias: None,
        quota: Some((&quota, None)),
        activity: Some(SnapshotActivity {
            reading: &activity,
            audit: None,
            days: &[],
            truncated: false,
        }),
        subscriptions: &[],
    }];
    let snapshot = PrivateSnapshot::project(
        id(1),
        u64::MAX,
        SnapshotInput {
            profiles: &profiles,
            ..empty_input()
        },
    )
    .unwrap();
    let json: Value = serde_json::from_slice(snapshot.plaintext()).unwrap();
    assert_eq!(json["revision"], "18446744073709551615");
    assert_eq!(json["timeZone"], "Asia/Kolkata");
    let account = &json["profiles"][0];
    assert_eq!(account["accountId"], id(9).to_string());
    assert_eq!(account["connectionState"], "offline");
    assert!(account["alias"].is_null());
    assert_eq!(account["quota"]["observedAtUtc"], NOW);
    assert_eq!(account["quota"]["limits"][0]["primary"]["usedPercent"], 0);
    assert!(account["quota"]["limits"][0]["secondary"].is_null());
    assert_eq!(
        account["activity"]["observedAtUtc"],
        "2026-11-26T01:00:00.000Z"
    );
    assert_eq!(account["activity"]["lifetimeTokens"], "9007199254740993");
    assert_eq!(account["activity"]["dailyState"], "unavailable");
    assert!(account["activity"]["peakDailyTokens"].is_null());
    let plaintext = std::str::from_utf8(snapshot.plaintext()).unwrap();
    for secret in [
        profile.id.as_str(),
        &profile.label,
        "/private/provider-home",
        "private-provider-identifier",
        "private user text",
        &id(5).to_string(),
        &id(6).to_string(),
    ] {
        assert!(
            !plaintext.contains(secret),
            "private field escaped the projection"
        );
    }
}

#[test]
fn snapshot_requires_valid_capture_scope_and_binding_to_the_device() {
    assert!(matches!(
        PrivateSnapshot::project(id(1), 0, empty_input()),
        Err(SnapshotError::InvalidInput)
    ));
    assert!(matches!(
        PrivateSnapshot::project(
            id(1),
            1,
            SnapshotInput {
                time_zone: "unlisted",
                ..empty_input()
            }
        ),
        Err(SnapshotError::InvalidInput)
    ));
    let snapshot = PrivateSnapshot::project(id(9), 1, empty_input()).unwrap();
    assert!(matches!(
        DeviceSnapshotKey::new(id(1), 1, &ROOT)
            .unwrap()
            .seal(&snapshot),
        Err(SnapshotError::InvalidInput)
    ));
}

#[test]
fn desktop_packet_authenticates_epoch_revision_and_device() {
    let snapshot = PrivateSnapshot::project(id(1), u64::MAX, empty_input()).unwrap();
    let sender = DeviceSnapshotKey::new(id(1), 5, &ROOT).unwrap();
    let packet = sender.seal(&snapshot).unwrap();
    let second = sender.seal(&snapshot).unwrap();
    assert_eq!(&packet[..5], b"OUSN\x01");
    assert_eq!(&packet[5..13], &5_u64.to_be_bytes());
    assert_eq!(&packet[13..21], &u64::MAX.to_be_bytes());
    assert_eq!(packet[21], 1);
    assert_eq!(packet.len(), 4096 + 22 + 12 + 16);
    assert_ne!(&packet[22..34], &second[22..34]);
    assert_ne!(packet, second);
    assert_eq!(
        sender.open_test_packet(&packet).unwrap().as_slice(),
        snapshot.plaintext()
    );
    for receiver in [
        DeviceSnapshotKey::new(id(9), 5, &ROOT).unwrap(),
        DeviceSnapshotKey::new(id(1), 6, &ROOT).unwrap(),
        DeviceSnapshotKey::new(id(1), 5, &[11; 32]).unwrap(),
    ] {
        assert!(receiver.open_test_packet(&packet).is_err());
    }
    for index in [0, 12, 20, 21, 22, 34, packet.len() - 1] {
        let mut changed = packet.clone();
        changed[index] ^= 1;
        assert!(
            sender.open_test_packet(&changed).is_err(),
            "altered byte {index}"
        );
    }
    assert!(DeviceSnapshotKey::new(id(1), 0, &ROOT).is_err());
}

#[test]
fn saved_usage_and_subscription_projection_keeps_units_and_scope() {
    let directory = crate::tests::private_directory();
    let mut storage = Storage::create(&directory.path().join("workspace.db"), &[15; 32]).unwrap();
    let profile = storage
        .create_profile(&id(4).to_string(), "Private profile", &id(5).to_string())
        .unwrap();
    let subscription = storage
        .create_subscription(
            &profile.id,
            &id(6).to_string(),
            &id(7).to_string(),
            SubscriptionInput {
                plan: "Private subscription plan".into(),
                tier: None,
                currency: "USD".into(),
                price: Some("0.00".into()),
                interval_unit: Some(SubscriptionInterval::Month),
                interval_count: Some(1),
                start_date: Some("2026-11-01".into()),
                renewal_date: None,
                end_date: None,
                cancellation_date: None,
                auto_renew: Some(false),
            },
            NOW,
        )
        .unwrap();
    let folder = directory.path().join("private-log-folder");
    let source = storage
        .set_log_source("codex", folder.to_str().unwrap(), LogConsent::Granted, NOW)
        .unwrap();
    let row = LocalUsageRow {
        local_date: "2026-11-26".into(),
        tool: "codex".into(),
        model: "gpt-5".into(),
        input_tokens: 8,
        output_tokens: 4,
        cache_write_tokens: 0,
        cache_read_tokens: 0,
        total_tokens: 12,
        estimated_value_usd_micros: None,
    };
    let scan = LocalUsageScan {
        log_source_ids: std::slice::from_ref(&source.id),
        scanner_version: "20.0.48",
        time_zone: "Asia/Kolkata",
        since: None,
        scanned_at_utc: NOW,
        rows: std::slice::from_ref(&row),
    };
    storage.save_local_usage_scan(&scan).unwrap();
    let read = storage
        .local_usage_read("2026-11-26", "2026-11-26")
        .unwrap();
    let aliases = [(id(10), source.id.as_str())];
    let profiles = [SnapshotProfile {
        account_id: id(9),
        profile: &profile,
        alias: Some("Work account"),
        quota: None,
        activity: None,
        subscriptions: std::slice::from_ref(&subscription),
    }];
    let snapshot = PrivateSnapshot::project(
        id(1),
        1,
        SnapshotInput {
            profiles: &profiles,
            local_usage: Some(SnapshotLocalUsage {
                read: &read,
                grouped_tools: &[],
                legacy_sources: &aliases,
            }),
            ..empty_input()
        },
    )
    .unwrap();
    let json: Value = serde_json::from_slice(snapshot.plaintext()).unwrap();
    let source = &json["localUsage"]["legacy"][0];
    assert_eq!(source["sourceId"], id(10).to_string());
    assert_eq!(source["timeZone"], "Asia/Kolkata");
    assert_eq!(source["days"][0]["totalTokens"], "12");
    assert_eq!(source["days"][0]["cacheReadTokens"], "0");
    assert!(source["days"][0]["estimatedValueMicros"].is_null());
    assert_eq!(json["profiles"][0]["alias"], "Work account");
    let terms = &json["profiles"][0]["subscriptions"][0];
    assert_eq!(terms["amountMinor"], "0");
    assert_eq!(terms["currencyScale"], 2);
    assert_eq!(terms["intervalCount"], "1");
    assert!(terms["renewalDate"].is_null());
    let plaintext = std::str::from_utf8(snapshot.plaintext()).unwrap();
    for secret in [
        "private-log-folder",
        "Private profile",
        "Private subscription plan",
        &subscription.id,
        aliases[0].1,
    ] {
        assert!(
            !plaintext.contains(secret),
            "private field escaped the projection"
        );
    }
}
