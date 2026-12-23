//! One synthetic account in a private database, filled through the production storage API.
mod evidence {
    use openusage_storage as storage;
    include!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/support/reading_evidence.rs"
    ));
}

use openusage_storage::{
    ActivitySourceKind, ProfileAuthMode, ProfileBinding, ProfileBindingInput,
    ProfileIdentityEvidence, ProfileProvider, QuotaLimit, QuotaReading, QuotaWindow,
    QuotaWindowRole, Storage,
    pace::{Bounds, PaceInput, WindowPace, window_pace},
    workbench::{Action, Query},
};

pub const MINUTE: i64 = 60_000;
pub const PROFILE: &str = "11111111-1111-4111-8111-111111111111";
// 2026-03-02T00:00:00Z. Every time below is relative to it.
const START: i64 = 1_772_409_600_000;

pub fn utc(at_ms: i64) -> String {
    format!(
        "{:.3}",
        jiff::Timestamp::from_millisecond(at_ms).expect("synthetic time")
    )
}

pub struct Account {
    pub storage: Storage,
    _directory: tempfile::TempDir,
    binding: ProfileBinding,
    evidence: ProfileIdentityEvidence,
    /// Storage reads the adapter and its source level from this version.
    version: &'static str,
    /// Length of the one window, in minutes.
    minutes: i64,
    readings: u32,
    windows: i64,
    /// Time of the last reading.
    pub now: i64,
}

impl Account {
    pub fn new(minutes: i64, provider: ProfileProvider, plan: &str) -> Self {
        let mut builder = tempfile::Builder::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            builder.permissions(std::fs::Permissions::from_mode(0o700));
        }
        let directory = builder.tempdir().unwrap();
        let mut storage =
            Storage::create(&directory.path().join("insights.db"), &[83; 32]).unwrap();
        storage
            .create_profile_for(
                PROFILE,
                "Synthetic",
                PROFILE,
                provider,
                ProfileAuthMode::DeviceCode,
            )
            .unwrap();
        let evidence = ProfileIdentityEvidence {
            email: "synthetic@example.invalid".into(),
            plan: Some(plan.into()),
        };
        storage
            .associate_profile_binding(ProfileBindingInput {
                profile_id: PROFILE.into(),
                expected_home_reference: PROFILE.into(),
                expected_previous_binding_id: None,
                new_binding_id: "22222222-2222-4222-8222-222222222222".into(),
                evidence: evidence.clone(),
                observed_at_utc: utc(START),
            })
            .unwrap();
        let binding = storage.profile_binding(PROFILE).unwrap().unwrap();
        Self {
            storage,
            _directory: directory,
            binding,
            evidence,
            version: match provider {
                ProfileProvider::Codex => "1.0.0",
                ProfileProvider::Claude => "statusLine",
                ProfileProvider::Glm => "glm-api",
                other => panic!("no synthetic adapter for {}", other.as_str()),
            },
            minutes,
            readings: 0,
            windows: 0,
            now: START,
        }
    }

    /// Adds one window: pairs of minutes from its start and used percent, oldest first.
    pub fn window(&mut self, readings: impl IntoIterator<Item = (i64, i64)>) {
        let begin = START + self.windows * self.minutes * MINUTE;
        self.windows += 1;
        for (minute, used) in readings {
            self.readings += 1;
            self.now = begin + minute * MINUTE;
            let at = utc(self.now);
            let reading = QuotaReading {
                run_id: format!("{:08x}-bbbb-4bbb-8bbb-bbbbbbbbbbbb", self.readings),
                binding: self.binding.clone(),
                identity_evidence: self.evidence.clone(),
                provider_version: self.version.into(),
                source_kind: ActivitySourceKind::TestFixture,
                started_at_utc: at.clone(),
                observed_at_utc: at.clone(),
                completed_at_utc: at,
                limits: vec![QuotaLimit {
                    limit_id: "synthetic".into(),
                    limit_name: None,
                    primary: Some(QuotaWindow {
                        used_percent: u8::try_from(used).unwrap(),
                        window_duration_mins: Some(u64::try_from(self.minutes).unwrap()),
                        resets_at_unix: Some((begin + self.minutes * MINUTE) / 1_000),
                    }),
                    secondary: None,
                    reached_type: None,
                    monthly_credit_limit: None,
                    spend_control_reached: None,
                }],
                available_reset_credits: None,
                reset_credit_details: None,
                evidence: None,
            };
            self.storage
                .accept_quota(evidence::quota(reading), None)
                .unwrap();
        }
    }

    /// A used-up window. A reset counts only when a later reading confirms it, so the first
    /// window of an account never counts as history.
    pub fn first_window(&mut self) {
        self.window([(0, 90)]);
    }

    #[allow(dead_code)]
    pub fn reset(&self) -> i64 {
        START + self.windows * self.minutes * MINUTE
    }

    #[allow(dead_code)] // Each test file uses its own part of this fixture.
    pub fn set(&mut self, action: Action) {
        let now = utc(self.now);
        self.storage
            .change_workbench(PROFILE, action, &now, true)
            .unwrap();
    }

    /// The window as the Left view receives it, `after` milliseconds after the last reading.
    #[allow(dead_code)]
    pub fn left(&mut self, after: i64) -> serde_json::Value {
        let now = self.now + after;
        let query = Query {
            profile_id: PROFILE.into(),
            from: now - 60 * MINUTE,
            to: now + 1,
            minutes: 60,
        };
        let report = self.storage.workbench(&query, &utc(now), true).unwrap();
        let mut report = serde_json::to_value(report).unwrap();
        assert_eq!(report["windows"].as_array().unwrap().len(), 1);
        report["windows"][0].take()
    }

    /// The same window as the Compare view receives it: saved points through the one pace calculation.
    #[allow(dead_code)]
    pub fn compare(&self) -> WindowPace {
        let current = self.storage.current_quota(PROFILE).unwrap().unwrap();
        let window = current.limits[0].primary.clone().unwrap();
        let end_ms = window.resets_at_unix.unwrap() * 1_000;
        let points = self
            .storage
            .window_pace_points(
                &current,
                "synthetic",
                QuotaWindowRole::Primary,
                window.window_duration_mins,
                window.resets_at_unix,
            )
            .unwrap();
        window_pace(&PaceInput {
            bounds: Bounds::Fixed {
                start_ms: end_ms - self.minutes * MINUTE,
                end_ms,
            },
            points,
            fresh: true,
            complete: true,
        })
    }
}
