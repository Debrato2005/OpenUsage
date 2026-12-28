use openusage_locallogs::{AgentPeriod, TokenDetails, UsagePeriod};
use openusage_storage::{ActivityReading, ActivitySummaryValues};
use openusage_storage::{
    ActivitySourceKind, GroupedLocalScan, LogConsent, ProfileBinding, ProfileBindingInput,
    ProfileConnectionState, ProfileIdentityEvidence, QuotaLimit, QuotaReading, QuotaWindow,
    Storage,
};
use std::path::Path;
mod evidence {
    use openusage_storage as storage;
    include!("../reading_evidence.rs");
}

pub const KEY: [u8; 32] = [108; 32];

pub fn seed(home: &Path, large: bool) {
    let mut db = Storage::create(&home.join("openusage.db"), &KEY).unwrap();
    let observed = "2026-12-19T02:58:00.000Z";
    {
        let src = db
            .set_log_source(
                "codex",
                "/srv/synthetic/codex",
                LogConsent::Granted,
                observed,
            )
            .unwrap()
            .id;
        db.save_grouped_local_scan(&GroupedLocalScan {
            tool: "codex",
            source_ids: &[src],
            time_zone: Some("UTC"),
            scanner_version: "20.0.48",
            observed_at_utc: observed,
            periods: &(0..if large { 56 } else { 1 })
                .map(|day| AgentPeriod {
                    period: UsagePeriod::Day(format!(
                        "2026-{:02}-{:02}",
                        12 - day / 28,
                        28 - day % 28
                    )),
                    total_tokens: 400,
                    details: TokenDetails::default(),
                    estimated_value_micros: None,
                    models: vec![],
                })
                .collect::<Vec<_>>(),
            sessions: Some(&[]),
        })
        .unwrap();
    }
    for index in 0..if large { 12u32 } else { 1 } {
        let uuid = |n: u32| format!("6c000000-0000-4000-8000-{:012}", index * 10 + n);
        let binding = ProfileBinding {
            profile_id: uuid(1),
            home_reference: uuid(2),
            binding_id: uuid(3),
        };
        db.create_profile(
            &binding.profile_id,
            &format!("Synthetic {index}"),
            &binding.home_reference,
        )
        .unwrap();
        db.record_profile_connection(
            &binding.profile_id,
            &binding.home_reference,
            ProfileConnectionState::Connected,
        )
        .unwrap();
        let identity = ProfileIdentityEvidence {
            email: format!("csv{index}@example.invalid"),
            plan: Some("Pro".into()),
        };
        let association = ProfileBindingInput {
            profile_id: binding.profile_id.clone(),
            expected_home_reference: binding.home_reference.clone(),
            expected_previous_binding_id: None,
            new_binding_id: binding.binding_id.clone(),
            evidence: identity.clone(),
            observed_at_utc: observed.into(),
        };
        db.accept_quota(
            evidence::quota(QuotaReading {
                run_id: uuid(4),
                binding: binding.clone(),
                identity_evidence: identity.clone(),
                provider_version: "0.163.0".into(),
                source_kind: ActivitySourceKind::TestFixture,
                started_at_utc: observed.into(),
                observed_at_utc: observed.into(),
                completed_at_utc: observed.into(),
                limits: vec![QuotaLimit {
                    limit_id: "codex".into(),
                    limit_name: None,
                    primary: Some(QuotaWindow {
                        used_percent: 35,
                        window_duration_mins: Some(300),
                        resets_at_unix: Some(1797656400),
                    }),
                    secondary: None,
                    reached_type: None,
                    monthly_credit_limit: None,
                    spend_control_reached: None,
                }],
                available_reset_credits: None,
                reset_credit_details: None,
                evidence: None,
            }),
            Some(association),
        )
        .unwrap();
        db.accept_activity(evidence::activity(ActivityReading {
            run_id: uuid(5),
            binding,
            identity_evidence: identity,
            provider_version: "0.163.0".into(),
            source_kind: ActivitySourceKind::TestFixture,
            started_at_utc: observed.into(),
            observed_at_utc: observed.into(),
            completed_at_utc: observed.into(),
            summary: ActivitySummaryValues {
                lifetime_tokens: Some("9007199254740993".into()),
                ..Default::default()
            },
            daily_usage: None,
            evidence: None,
        }))
        .unwrap();
    }
}
pub fn matrix(home: &Path, binary: &Path, mode: &str) {
    let script = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/support/enospc/matrix.py");
    assert!(
        std::process::Command::new("python3")
            .args(["-I", "-B"])
            .arg(script)
            .arg(binary)
            .arg(mode)
            .current_dir(home)
            .status()
            .unwrap()
            .success()
    );
}

pub fn private_home() -> tempfile::TempDir {
    use std::os::unix::fs::PermissionsExt;
    tempfile::Builder::new()
        .permissions(std::fs::Permissions::from_mode(0o700))
        .tempdir()
        .unwrap()
}
