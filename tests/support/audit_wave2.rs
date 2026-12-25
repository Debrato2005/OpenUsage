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
    let mut save = |index: u8, observed: &str, reset| {
        let association = (index == 0).then(|| ProfileBindingInput {
            profile_id: ID.into(),
            expected_home_reference: HOME.into(),
            expected_previous_binding_id: None,
            new_binding_id: binding.binding_id.clone(),
            evidence: identity.clone(),
            observed_at_utc: observed.into(),
        });
        db.accept_quota(
            evidence::quota(QuotaReading {
                run_id: format!("83000000-0000-4000-8000-0000000000{index:02}"),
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
    // Keep usage constant across the moved deadline. Seven later samples cover
    // the full 30-minute pace period without proving a reset.
    if case == "moved" {
        save(0, "2026-12-19T11:23:00.000Z", now - 60);
    }
    for i in 0..=6 {
        let observed = format!("2026-12-19T11:{:02}:00.000Z", 28 + 5 * i);
        save(
            i + u8::from(case == "moved"),
            &observed,
            if case == "due" { now - 60 } else { now + 5400 },
        );
    }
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

pub fn presentation_cases<T: PartialEq + std::fmt::Debug>(
    path: &Path,
    read: impl Fn() -> T,
    exposed: T,
    hidden: T,
) -> Vec<&'static str> {
    const OFF: &[u8] = br#"{"presentationMode":false,"surfaces":[]}"#;
    assert_eq!(read(), exposed, "missing");
    private_file(path, OFF);
    assert_eq!(read(), exposed, "explicitly off");
    private_file(path, br#"{"presentationMode":true,"surfaces":[]}"#);
    assert_eq!(read(), hidden, "explicitly on");
    let mut failures = vec![];
    let mut check = |name| {
        if read() != hidden {
            failures.push(name)
        }
    };
    for (name, bytes) in [
        ("truncated", b"{".as_slice()),
        ("missing fields", b"{}"),
        ("invalid UTF-8", b"\xff"),
        (
            "invalid surface",
            br#"{"presentationMode":false,"surfaces":[{"id":"../evil"}]}"#,
        ),
    ] {
        private_file(path, bytes);
        check(name);
    }
    let mut oversized = OFF.to_vec();
    oversized.resize(65537, b' ');
    private_file(path, &oversized);
    check("oversized");
    private_file(path, OFF);
    fs::set_permissions(path, fs::Permissions::from_mode(0o644)).unwrap();
    check("permissions");
    private_file(path, OFF);
    let target = path.with_extension("target");
    fs::rename(path, &target).unwrap();
    std::os::unix::fs::symlink(&target, path).unwrap();
    check("symlink");
    fs::remove_file(path).unwrap();
    fs::remove_file(target).unwrap();
    fs::create_dir(path).unwrap();
    check("non-file");
    fs::remove_dir(path).unwrap();
    failures
}
