use openusage_storage::{
    ActivitySourceKind, ProfileAuthMode, ProfileBinding, ProfileBindingInput,
    ProfileConnectionState as Connection, ProfileIdentityEvidence, ProfileProvider, QuotaLimit,
    QuotaReading, QuotaWindow, Storage,
};
use std::{
    fs,
    os::unix::fs::{DirBuilderExt, PermissionsExt},
    path::{Path, PathBuf},
};

mod evidence {
    use openusage_storage as storage;
    include!("reading_evidence.rs");
}

pub const NOW: &str = "2026-12-19T12:00:00.000Z";
pub const LABEL: &str = "private@example.invalid";
pub const ID: &str = "82000000-0000-4000-8000-000000000001";
const HOME: &str = "82000000-0000-4000-8000-000000000002";

pub fn private_file(path: &Path, bytes: &[u8]) {
    fs::write(path, bytes).unwrap();
    fs::set_permissions(path, fs::Permissions::from_mode(0o600)).unwrap();
}

pub fn seed(home: &Path, case: &str) -> PathBuf {
    let dir = home.join("data/app.openusage.desktop/workspace");
    for path in [&dir, &home.join("config/app.openusage.desktop")] {
        fs::DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(path)
            .unwrap();
    }
    private_file(&dir.join("database-key.file.v1"), &[42; 32]);
    let mut db = Storage::create(&dir.join("openusage.db"), &[42; 32]).unwrap();
    db.create_profile_for(
        ID,
        LABEL,
        HOME,
        ProfileProvider::Codex,
        ProfileAuthMode::DeviceCode,
    )
    .unwrap();
    let binding = ProfileBinding {
        profile_id: ID.into(),
        home_reference: HOME.into(),
        binding_id: "82000000-0000-4000-8000-000000000003".into(),
    };
    let identity = ProfileIdentityEvidence {
        email: LABEL.into(),
        plan: Some("Pro".into()),
    };
    let now = NOW.parse::<jiff::Timestamp>().unwrap().as_second();
    let mut save = |first: bool, observed: &str, reset| {
        let association = first.then(|| ProfileBindingInput {
            profile_id: ID.into(),
            expected_home_reference: HOME.into(),
            expected_previous_binding_id: None,
            new_binding_id: binding.binding_id.clone(),
            evidence: identity.clone(),
            observed_at_utc: observed.into(),
        });
        db.accept_quota(
            evidence::quota(QuotaReading {
                run_id: format!("82000000-0000-4000-8000-00000000001{}", u8::from(first)),
                binding: binding.clone(),
                identity_evidence: identity.clone(),
                provider_version: "0.163.0".into(),
                source_kind: ActivitySourceKind::OfficialArtifact,
                started_at_utc: observed.into(),
                observed_at_utc: observed.into(),
                completed_at_utc: observed.into(),
                limits: vec![QuotaLimit {
                    limit_id: "codex".into(),
                    limit_name: Some("Five-hour".into()),
                    primary: Some(QuotaWindow {
                        used_percent: 85,
                        window_duration_mins: Some(300),
                        resets_at_unix: Some(reset),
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
            association,
        )
        .unwrap();
    };
    if case == "moved" {
        save(true, "2026-12-19T11:53:00.000Z", now - 60);
    }
    save(
        case != "moved",
        "2026-12-19T11:58:00.000Z",
        if case == "due" { now - 60 } else { now + 5400 },
    );
    let connection = match case {
        "auth" => Connection::AuthenticationRequired,
        "unauthorized" => Connection::Unauthorized,
        "error" => Connection::Error,
        "unsupported" => Connection::Unsupported,
        "offline" => Connection::Offline,
        "due" | "moved" | "fresh" => Connection::Connected,
        _ => panic!("unknown case {case}"),
    };
    db.record_profile_connection(ID, HOME, connection).unwrap();
    if case == "moved" {
        let view = db.current_quota_view(ID).unwrap().unwrap();
        assert_eq!(
            view.reading.reset_assessments[0].pending_reset_at_unix,
            Some(now - 60)
        );
    }
    dir
}
