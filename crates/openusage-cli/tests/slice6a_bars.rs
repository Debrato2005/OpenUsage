//! Slice 6a. Bar and terminal surfaces, pace and scoped instances.
//! OU-PORT-001, OU-PORT-004, OU-PORT-006, OU-UI-029, OU-CLI-001, OU-CLI-002, OU-CLI-005,
//! OU-CLI-006, OU-FLEET-003, OU-DATA-024, OU-QUOTA-015, AT-147 (bar part), AT-151 (bar part),
//! SC-049, SC-058, SC-064.
//!
//! Runs the real built `openusage` CLI binary against real encrypted SQLCipher workspaces in
//! private temporary homes with `PATH=/nonexistent` (no collector, no scanner, no network).
//!
//! Run:
//!   cargo test --offline --locked -p openusage-cli --test slice6a_bars
//!   cargo test --offline --locked -p openusage-cli --features native-test --test slice6a_bars
#![cfg(target_os = "linux")]

use openusage_storage::Storage;
use serde_json::Value;
use std::{
    fs,
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
    process::{Command, Stdio},
};

const KEY: [u8; 32] = [61; 32];

fn repository() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn create_key_file_workspace(home: &Path) -> (PathBuf, Storage) {
    let workspace = home.join("data/app.openusage.desktop/workspace");
    fs::create_dir_all(&workspace).unwrap();
    fs::set_permissions(&workspace, fs::Permissions::from_mode(0o700)).unwrap();
    let config = home.join("config/app.openusage.desktop");
    fs::create_dir_all(&config).unwrap();
    fs::set_permissions(&config, fs::Permissions::from_mode(0o700)).unwrap();
    let key_file = workspace.join(openusage_keys::KEY_FILE);
    fs::write(&key_file, KEY).unwrap();
    fs::set_permissions(&key_file, fs::Permissions::from_mode(0o600)).unwrap();
    let storage = Storage::create(&workspace.join("openusage.db"), &KEY).unwrap();
    (workspace, storage)
}

fn run_cli(home: &Path, clock: Option<&str>, args: &[&str]) -> (i32, String, String) {
    let mut cmd = Command::new(env!("CARGO_BIN_EXE_openusage"));
    cmd.env_clear()
        .current_dir(home)
        .env("HOME", home)
        .env("PATH", "/nonexistent")
        .env("TZ", "UTC")
        .env("LC_ALL", "C.UTF-8")
        .env("XDG_DATA_HOME", home.join("data"))
        .env("XDG_CONFIG_HOME", home.join("config"))
        .env("XDG_CACHE_HOME", home.join("cache"))
        .stdin(Stdio::null());
    if let Some(at) = clock {
        cmd.env("OPENUSAGE_NATIVE_CLOCK", at);
    }
    let output = cmd.args(args).output().unwrap();
    (
        output.status.code().unwrap(),
        String::from_utf8(output.stdout).unwrap(),
        String::from_utf8(output.stderr).unwrap(),
    )
}

#[test]
fn documented_bar_and_terminal_integrations_and_usage_errors() {
    // OU-PORT-001, OU-PORT-004, OU-UI-029: Waybar, KDE Plasma, GNOME, tmux and status --json.
    let install = fs::read_to_string(repository().join("docs/install.md")).unwrap();
    let readme = fs::read_to_string(repository().join("crates/openusage-cli/README.md")).unwrap();
    for (name, doc) in [("docs/install.md", &install), ("cli README", &readme)] {
        for needle in [
            "Waybar",
            "Plasma",
            "GNOME",
            "tmux",
            "openusage widget --waybar",
            "openusage widget",
            "openusage statusline",
            "openusage status --json",
            "--profile",
            "--provider",
            "--limit",
            "--direction",
            "--pace-state",
            "--pace-mark",
            "--pace-projection",
        ] {
            assert!(doc.contains(needle), "{name} must document `{needle}`");
        }
    }

    // Help and invalid option handling (OU-CLI-005).
    let home = tempfile::tempdir().unwrap();
    for (cmd, expected) in [
        ("status", "Usage: openusage status"),
        ("statusline", "Usage: openusage statusline"),
        ("widget", "Usage: openusage widget"),
    ] {
        let (code, out, err) = run_cli(home.path(), None, &[cmd, "--help"]);
        assert_eq!((code, err.as_str()), (0, ""), "{cmd} --help");
        assert!(out.starts_with(expected), "{cmd} --help: {out}");
        for flag in [
            "--profile",
            "--provider",
            "--limit",
            "--direction",
            "--pace-state",
            "--pace-mark",
            "--pace-projection",
        ] {
            assert!(out.contains(flag), "{cmd} --help must mention {flag}");
        }
    }

    for invalid in [
        &["status", "--json", "--bogus"][..],
        &["status", "--json", "--profile", "not-a-uuid"][..],
        &["status", "--json", "--provider", "unknown-provider"][..],
        &["status", "--json", "--limit", "bad-limit-key"][..],
        &["status", "--json", "--direction", "sideways"][..],
        &["status", "--json", "--pace-state", "maybe"][..],
        &["status", "--json", "--pace-mark", "maybe"][..],
        &["status", "--json", "--pace-projection", "maybe"][..],
        &["statusline", "--profile"][..],
        &["statusline", "--direction", "invalid"][..],
        &["widget", "--waybar", "--pace-state", "invalid"][..],
        &["widget", "--provider", "unknown-provider"][..],
    ] {
        let (code, out, err) = run_cli(home.path(), None, invalid);
        assert_eq!(code, 2, "{invalid:?}: out={out:?} err={err:?}");
        if invalid.contains(&"--json") {
            let body: Value = serde_json::from_str(&out).unwrap();
            assert_eq!(body["schemaVersion"], 2);
            assert_eq!(body["error"]["code"], "usage");
        } else {
            assert!(
                err.contains("(usage)"),
                "{invalid:?} stderr must name usage: {err:?}"
            );
        }
    }
}

#[cfg(not(feature = "native-test"))]
mod production {
    use super::*;

    #[test]
    fn production_cli_has_no_webview_and_ignores_native_clock() {
        // OU-CLI-001: CLI has no webview or GTK dependency.
        let ldd = Command::new("/usr/bin/ldd")
            .arg(env!("CARGO_BIN_EXE_openusage"))
            .output()
            .unwrap();
        assert!(ldd.status.success(), "ldd failed");
        let libs = String::from_utf8_lossy(&ldd.stdout).to_ascii_lowercase();
        for forbidden in [
            "webkit",
            "javascriptcore",
            "libgtk",
            "appindicator",
            "ayatana",
        ] {
            assert!(
                !libs.contains(forbidden),
                "OU-CLI-001 violation: openusage links {forbidden}:\n{libs}"
            );
        }

        // Engineering workflow: production builds must ignore OPENUSAGE_NATIVE_CLOCK.
        let home = tempfile::tempdir().unwrap();
        let (_ws, storage) = create_key_file_workspace(home.path());
        drop(storage);
        let (code, out, err) = run_cli(
            home.path(),
            Some("2000-01-01T00:00:00Z"),
            &["status", "--json"],
        );
        assert_eq!((code, err.as_str()), (0, ""));
        let json: Value = serde_json::from_str(&out).unwrap();
        let observed = json["observedAtUtc"].as_str().unwrap();
        assert!(
            !observed.starts_with("2000-01-01"),
            "production build honored OPENUSAGE_NATIVE_CLOCK: {observed}"
        );
    }
}

#[cfg(feature = "native-test")]
mod fixed_clock {
    mod evidence_fixture {
        use openusage_storage as storage;
        include!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/support/reading_evidence.rs"
        ));
    }

    use super::*;
    use openusage_locallogs::{AgentPeriod, AgentSession, TokenDetails, UsagePeriod};
    use openusage_storage::{
        ActivitySourceKind, GroupedLocalScan, LocalUsageRow, LocalUsageScan, LogConsent,
        ProfileAuthMode, ProfileBinding, ProfileBindingInput, ProfileConnectionState,
        ProfileIdentityEvidence, ProfileProvider, ProjectName, ProjectScan, QuotaLimit,
        QuotaReading, QuotaWindow, QuotaWindowRole,
        pace::{Bounds, PaceInput, PaceState, window_pace},
        workbench::Window as WorkbenchWindow,
    };
    use std::collections::BTreeMap;

    const MINUTE: i64 = 60_000;
    const HOUR: i64 = 60 * MINUTE;

    fn uuid(n: u32) -> String {
        format!("60000000-0000-4000-8000-{n:012}")
    }

    fn utc(ms: i64) -> String {
        jiff::Timestamp::from_millisecond(ms)
            .unwrap()
            .strftime("%Y-%m-%dT%H:%M:%S%.3fZ")
            .to_string()
    }

    fn workspace_snapshot(workspace: &Path) -> BTreeMap<String, Vec<u8>> {
        let mut files = BTreeMap::new();
        for entry in fs::read_dir(workspace).unwrap() {
            let entry = entry.unwrap();
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.ends_with("-shm") {
                continue;
            }
            let path = entry.path();
            if path.is_file() {
                files.insert(name, fs::read(path).unwrap());
            } else {
                files.insert(name, Vec::new());
            }
        }
        files
    }

    fn add_profile(
        storage: &mut Storage,
        n: u32,
        label: &str,
        provider: ProfileProvider,
        connection: ProfileConnectionState,
    ) -> ProfileBinding {
        let profile_id = uuid(n);
        let home_ref = uuid(1000 + n);
        let binding_id = uuid(2000 + n);
        storage
            .create_profile_for(
                &profile_id,
                label,
                &home_ref,
                provider,
                ProfileAuthMode::DeviceCode,
            )
            .unwrap();
        storage
            .record_profile_connection(&profile_id, &home_ref, connection)
            .unwrap();
        ProfileBinding {
            profile_id,
            home_reference: home_ref,
            binding_id,
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn push_reading(
        storage: &mut Storage,
        binding: &ProfileBinding,
        run_seq: u32,
        email: &str,
        provider_version: &str,
        observed_ms: i64,
        limits: Vec<QuotaLimit>,
        associate: bool,
    ) {
        let observed = utc(observed_ms);
        let evidence = ProfileIdentityEvidence {
            email: email.into(),
            plan: Some("Pro".into()),
        };
        let association = associate.then(|| ProfileBindingInput {
            profile_id: binding.profile_id.clone(),
            expected_home_reference: binding.home_reference.clone(),
            expected_previous_binding_id: None,
            new_binding_id: binding.binding_id.clone(),
            evidence: evidence.clone(),
            observed_at_utc: observed.clone(),
        });
        storage
            .accept_quota(
                evidence_fixture::quota(QuotaReading {
                    run_id: uuid(10_000 + run_seq),
                    binding: binding.clone(),
                    identity_evidence: evidence,
                    provider_version: provider_version.into(),
                    source_kind: ActivitySourceKind::TestFixture,
                    started_at_utc: observed.clone(),
                    observed_at_utc: observed.clone(),
                    completed_at_utc: observed,
                    limits,
                    available_reset_credits: None,
                    reset_credit_details: None,
                    evidence: None,
                }),
                association,
            )
            .unwrap();
    }

    fn single_limit(
        limit_id: &str,
        used_percent: u8,
        duration_mins: Option<u64>,
        resets_at_unix: Option<i64>,
    ) -> Vec<QuotaLimit> {
        vec![QuotaLimit {
            limit_id: limit_id.into(),
            limit_name: Some(limit_id.into()),
            primary: Some(QuotaWindow {
                used_percent,
                window_duration_mins: duration_mins,
                resets_at_unix,
            }),
            secondary: None,
            reached_type: None,
            monthly_credit_limit: None,
            spend_control_reached: None,
        }]
    }

    fn assert_ok_json(home: &Path, clock: &str, args: &[&str]) -> Value {
        let (code, out, err) = run_cli(home, Some(clock), args);
        assert_eq!(
            (code, err.as_str()),
            (0, ""),
            "args={args:?} out={out:?} err={err:?}"
        );
        serde_json::from_str(&out).unwrap_or_else(|e| panic!("{args:?} invalid JSON ({e}): {out}"))
    }

    fn assert_ok_text(home: &Path, clock: &str, args: &[&str]) -> String {
        let (code, out, err) = run_cli(home, Some(clock), args);
        assert_eq!(
            (code, err.as_str()),
            (0, ""),
            "args={args:?} out={out:?} err={err:?}"
        );
        out
    }

    #[test]
    fn pace_matches_rust_calculation_across_all_bar_and_terminal_surfaces() {
        let home = tempfile::tempdir().unwrap();
        let (workspace, mut storage) = create_key_file_workspace(home.path());
        // Fixed 4-hour window 01:00Z..05:00Z, evaluated halfway at 03:00Z (even pace = 50%).
        let start = jiff::Timestamp::from_second(1_797_642_000)
            .unwrap()
            .as_millisecond(); // 2026-12-19T01:00:00Z
        let now = start + 2 * HOUR; // 2026-12-19T03:00:00Z
        let reset = (start + 4 * HOUR) / 1_000; // 2026-12-19T05:00:00Z
        let clock = utc(now);

        let fast = add_profile(
            &mut storage,
            1,
            "Fast Codex",
            ProfileProvider::Codex,
            ProfileConnectionState::Connected,
        );
        let steady = add_profile(
            &mut storage,
            2,
            "Steady Claude",
            ProfileProvider::Claude,
            ProfileConnectionState::Connected,
        );
        let quiet = add_profile(
            &mut storage,
            3,
            "Quiet Antigravity",
            ProfileProvider::Antigravity,
            ProfileConnectionState::Connected,
        );
        let single = add_profile(
            &mut storage,
            4,
            "Fresh OpenRouter",
            ProfileProvider::OpenRouter,
            ProfileConnectionState::Connected,
        );
        let archived = add_profile(
            &mut storage,
            5,
            "Archived Codex",
            ProfileProvider::Codex,
            ProfileConnectionState::Connected,
        );

        let mut seq = 1;
        // Fast: 48 -> 60 over 30 min = 24 pts/h, remaining 40%, projected 60 + 24*2 = 108% (Fast burn).
        for (k, used) in [48u8, 50, 52, 54, 56, 58, 60].into_iter().enumerate() {
            push_reading(
                &mut storage,
                &fast,
                seq,
                "fast@example.invalid",
                "0.163.0",
                now - (6 - k as i64) * 5 * MINUTE,
                single_limit("codex", used, Some(240), Some(reset)),
                k == 0,
            );
            seq += 1;
        }
        // Steady: 34 -> 40 over 30 min = 12 pts/h, remaining 60%, projected 40 + 12*2 = 64% (On pace).
        for (k, used) in [34u8, 35, 36, 37, 38, 39, 40].into_iter().enumerate() {
            push_reading(
                &mut storage,
                &steady,
                seq,
                "steady@example.invalid",
                "statusLine",
                now - (6 - k as i64) * 5 * MINUTE,
                single_limit("claude", used, Some(240), Some(reset)),
                k == 0,
            );
            seq += 1;
        }
        // Quiet: flat 30% over 30 min = 0 pts/h, remaining 70%, projected null (Idle).
        for k in 0..7 {
            push_reading(
                &mut storage,
                &quiet,
                seq,
                "quiet@example.invalid",
                "agy-cli",
                now - (6 - k as i64) * 5 * MINUTE,
                single_limit("antigravity", 30, Some(240), Some(reset)),
                k == 0,
            );
            seq += 1;
        }
        // Fresh OpenRouter: single reading only -> pace not_available, evenPaceBp = 5000.
        push_reading(
            &mut storage,
            &single,
            seq,
            "openrouter@example.invalid",
            "openrouter-api",
            now,
            single_limit("openrouter", 25, Some(240), Some(reset)),
            true,
        );
        seq += 1;
        // Archived: very low remaining (5% left), must stay excluded from all bar/terminal surfaces.
        push_reading(
            &mut storage,
            &archived,
            seq,
            "archived@example.invalid",
            "0.163.0",
            now,
            single_limit("codex", 95, Some(240), Some(reset)),
            true,
        );
        storage
            .set_profile_archived(&archived.profile_id, true)
            .unwrap();

        // Compute the one Rust ground truth from storage directly.
        let expected_pace = |storage: &Storage, profile_id: &str, limit_id: &str| {
            let saved = storage.current_quota(profile_id).unwrap().unwrap();
            let points = storage
                .window_pace_points(
                    &saved,
                    limit_id,
                    QuotaWindowRole::Primary,
                    Some(240),
                    Some(reset),
                )
                .unwrap();
            window_pace(&PaceInput {
                bounds: Bounds::Fixed {
                    start_ms: start,
                    end_ms: reset * 1_000,
                },
                points,
                fresh: true,
                complete: true,
            })
        };
        let fast_truth = expected_pace(&storage, &fast.profile_id, "codex");
        let steady_truth = expected_pace(&storage, &steady.profile_id, "claude");
        let quiet_truth = expected_pace(&storage, &quiet.profile_id, "antigravity");
        let single_truth = expected_pace(&storage, &single.profile_id, "openrouter");
        assert_eq!(fast_truth.state, PaceState::FastBurn);
        assert_eq!(fast_truth.even_pace_bp, Some(5000));
        assert_eq!(fast_truth.rate_bp_per_hour, Some(2400));
        assert_eq!(fast_truth.projected_used_bp, Some(10800));
        assert_eq!(steady_truth.state, PaceState::OnPace);
        assert_eq!(steady_truth.projected_used_bp, Some(6400));
        assert_eq!(quiet_truth.state, PaceState::Idle);
        assert_eq!(quiet_truth.projected_used_bp, None);
        assert_eq!(single_truth.state, PaceState::NotAvailable);
        assert_eq!(single_truth.even_pace_bp, Some(5000));
        drop(storage);

        let before = workspace_snapshot(&workspace);

        // 1. `openusage status --json` agrees with saved state, provider provenance and Rust pace.
        let status_json = assert_ok_json(home.path(), &clock, &["status", "--json"]);
        assert_eq!(status_json["schemaVersion"], 2);
        assert_eq!(status_json["observedAtUtc"], clock);
        let profiles = status_json["profiles"].as_array().unwrap();
        assert_eq!(profiles.len(), 4, "archived profile must stay excluded");
        assert!(!profiles.iter().any(|p| p["id"] == archived.profile_id));

        for (binding, provider, truth, expected_remaining, is_codex) in [
            (&fast, "codex", fast_truth, 40, true),
            (&steady, "claude", steady_truth, 60, false),
            (&quiet, "antigravity", quiet_truth, 70, false),
            (&single, "openrouter", single_truth, 75, false),
        ] {
            let p = profiles
                .iter()
                .find(|p| p["id"] == binding.profile_id)
                .unwrap();
            assert_eq!(p["provider"], provider);
            let source = p["quota"]["source"].as_str().unwrap();
            if is_codex {
                assert_eq!(source, "codex app-server 0.163.0");
            } else {
                assert!(
                    !source.contains("codex app-server"),
                    "{provider} must not claim codex app-server: {source}"
                );
                assert!(
                    source.contains(provider),
                    "{provider} source must name its provider: {source}"
                );
            }
            assert_eq!(p["quota"]["observedAtUtc"], clock);
            let w = &p["quota"]["windows"][0];
            assert_eq!(w["remainingPercent"], expected_remaining);
            assert_eq!(w["resetState"], "expected");
            assert_eq!(w["pace"]["state"], truth.state.as_str());
            assert_eq!(
                w["pace"]["evenPaceBp"],
                serde_json::json!(truth.even_pace_bp)
            );
            assert_eq!(
                w["pace"]["rateBpPerHour"],
                serde_json::json!(truth.rate_bp_per_hour)
            );
            assert_eq!(
                w["pace"]["projectedUsedBp"],
                serde_json::json!(truth.projected_used_bp)
            );
        }

        // 2. Terminal dashboard text (`openusage status`) shows pace on each measured limit.
        let terminal = assert_ok_text(home.path(), &clock, &["status"]);
        assert!(!terminal.contains("Archived Codex"));
        assert!(terminal.contains("Fast burn"), "{terminal}");
        assert!(terminal.contains("even 50%"), "{terminal}");
        assert!(terminal.contains("108% projected"), "{terminal}");
        assert!(terminal.contains("On pace"), "{terminal}");
        assert!(terminal.contains("64% projected"), "{terminal}");
        assert!(terminal.contains("Idle"), "{terminal}");

        // 3. tmux segment (`openusage statusline`) stays one line and shows pace.
        let tmux = assert_ok_text(home.path(), &clock, &["statusline"]);
        assert_eq!(
            tmux.lines().count(),
            1,
            "tmux statusline must stay one line: {tmux}"
        );
        assert!(!tmux.contains("Archived Codex"));
        assert!(tmux.contains("Fast burn"), "{tmux}");
        assert!(tmux.contains("108% projected"), "{tmux}");
        assert!(tmux.contains("On pace"), "{tmux}");
        assert!(tmux.contains("64% projected"), "{tmux}");
        assert!(tmux.contains("Idle"), "{tmux}");

        // 4. Plasma panel text / GNOME panel entry (`openusage widget`) stays one line, shows tightest
        //    active limit (Fast 40%, not Archived 5%) and supports per-account pace.
        let panel_default = assert_ok_text(home.path(), &clock, &["widget"]);
        assert_eq!(panel_default.lines().count(), 1, "{panel_default}");
        assert!(panel_default.contains("Fast Codex"), "{panel_default}");
        assert!(panel_default.contains("40%"), "{panel_default}");
        assert!(panel_default.contains("Fast burn"), "{panel_default}");
        assert!(panel_default.contains("even 50%"), "{panel_default}");
        assert!(panel_default.contains("108% projected"), "{panel_default}");

        let panel_steady = assert_ok_text(
            home.path(),
            &clock,
            &["widget", "--profile", &steady.profile_id],
        );
        assert_eq!(panel_steady.lines().count(), 1, "{panel_steady}");
        assert!(panel_steady.contains("Steady Claude"), "{panel_steady}");
        assert!(panel_steady.contains("60%"), "{panel_steady}");
        assert!(panel_steady.contains("On pace"), "{panel_steady}");
        assert!(panel_steady.contains("even 50%"), "{panel_steady}");
        assert!(panel_steady.contains("64% projected"), "{panel_steady}");

        let panel_quiet = assert_ok_text(
            home.path(),
            &clock,
            &["widget", "--profile", &quiet.profile_id],
        );
        assert_eq!(panel_quiet.lines().count(), 1, "{panel_quiet}");
        assert!(panel_quiet.contains("Quiet Antigravity"), "{panel_quiet}");
        assert!(panel_quiet.contains("70%"), "{panel_quiet}");
        assert!(panel_quiet.contains("Idle"), "{panel_quiet}");
        assert!(panel_quiet.contains("even 50%"), "{panel_quiet}");
        assert!(!panel_quiet.contains("projected"), "{panel_quiet}");

        let panel_single = assert_ok_text(
            home.path(),
            &clock,
            &["widget", "--profile", &single.profile_id],
        );
        assert_eq!(panel_single.lines().count(), 1, "{panel_single}");
        assert!(panel_single.contains("75%"), "{panel_single}");
        for absent in ["Fast burn", "On pace", "Idle", "projected"] {
            assert!(!panel_single.contains(absent), "{panel_single}");
        }

        // 5. Waybar (`openusage widget --waybar`) shows tightest limit + pace in text and tooltip.
        let waybar = assert_ok_json(home.path(), &clock, &["widget", "--waybar"]);
        assert_eq!(waybar["percentage"], 40);
        assert_eq!(waybar["class"], "low");
        let text = waybar["text"].as_str().unwrap();
        let tooltip = waybar["tooltip"].as_str().unwrap();
        assert!(
            text.contains("40%") && text.contains("Fast burn"),
            "{waybar}"
        );
        assert!(!tooltip.contains("Archived Codex"), "{tooltip}");
        assert!(
            tooltip.contains("Fast burn")
                && tooltip.contains("108% projected")
                && tooltip.contains("even 50%"),
            "{tooltip}"
        );
        assert!(
            tooltip.contains("On pace") && tooltip.contains("64% projected"),
            "{tooltip}"
        );
        assert!(tooltip.contains("Idle"), "{tooltip}");

        // Scoped Waybar instance for Quiet Antigravity.
        let waybar_quiet = assert_ok_json(
            home.path(),
            &clock,
            &["widget", "--waybar", "--profile", &quiet.profile_id],
        );
        assert_eq!(waybar_quiet["percentage"], 70);
        assert_eq!(waybar_quiet["class"], "plenty");
        assert!(waybar_quiet["text"].as_str().unwrap().contains("Idle"));
        let quiet_tip = waybar_quiet["tooltip"].as_str().unwrap();
        assert!(quiet_tip.contains("Quiet Antigravity") && quiet_tip.contains("Idle"));
        assert!(!quiet_tip.contains("Fast Codex") && !quiet_tip.contains("projected"));

        // OU-CLI-002: zero writes to the encrypted workspace or its file set.
        assert_eq!(workspace_snapshot(&workspace), before);
    }

    #[test]
    fn history_warned_pace_agrees_with_desktop_sc058() {
        let home = tempfile::tempdir().unwrap();
        let (workspace, mut storage) = create_key_file_workspace(home.path());
        let base = jiff::Timestamp::from_second(1_797_642_000)
            .unwrap()
            .as_millisecond(); // 2026-12-19T01:00:00Z
        let span = 300 * MINUTE; // 5-hour windows

        let connected = add_profile(
            &mut storage,
            10,
            "Warned Connected",
            ProfileProvider::Codex,
            ProfileConnectionState::Connected,
        );
        let errored = add_profile(
            &mut storage,
            11,
            "Warned Error",
            ProfileProvider::Codex,
            ProfileConnectionState::Error,
        );
        let offline = add_profile(
            &mut storage,
            12,
            "Warned Offline",
            ProfileProvider::Codex,
            ProfileConnectionState::Offline,
        );

        let mut seq = 100;
        let mut seed_history = |storage: &mut Storage, binding: &ProfileBinding, email: &str| {
            // Window 0: first window establishes baseline before first confirmed reset.
            push_reading(
                storage,
                binding,
                seq,
                email,
                "1.0.0",
                base,
                single_limit("codex", 90, Some(300), Some((base + span) / 1_000)),
                true,
            );
            seq += 1;

            // 10 completed windows: steady 45% at halfway (150m), then late surge running out at 240..270m.
            let run_outs = [250i64, 240, 270, 260, 245, 240, 265, 270, 255, 250];
            for (w, run_out) in run_outs.into_iter().enumerate() {
                let begin = base + (w as i64 + 1) * span;
                let reset = (begin + span) / 1_000;
                for (minute, used) in [
                    (0i64, 0u8),
                    (120, 36),
                    (125, 38),
                    (130, 39),
                    (135, 41),
                    (140, 42),
                    (145, 44),
                    (150, 45),
                    (200, 60),
                    (run_out, 100),
                ] {
                    push_reading(
                        storage,
                        binding,
                        seq,
                        email,
                        "1.0.0",
                        begin + minute * MINUTE,
                        single_limit("codex", used, Some(300), Some(reset)),
                        false,
                    );
                    seq += 1;
                }
            }

            // Current window (11): steady 45% at 150m (rate 18 pts/h, plain projection 90% = On pace).
            let begin = base + 11 * span;
            let reset = (begin + span) / 1_000;
            for (minute, used) in [
                (0i64, 0u8),
                (120, 36),
                (125, 38),
                (130, 39),
                (135, 41),
                (140, 42),
                (145, 44),
                (150, 45),
            ] {
                push_reading(
                    storage,
                    binding,
                    seq,
                    email,
                    "1.0.0",
                    begin + minute * MINUTE,
                    single_limit("codex", used, Some(300), Some(reset)),
                    false,
                );
                seq += 1;
            }
            begin + 150 * MINUTE
        };

        let now = seed_history(&mut storage, &connected, "connected@example.invalid");
        let now_errored = seed_history(&mut storage, &errored, "errored@example.invalid");
        let now_offline = seed_history(&mut storage, &offline, "offline@example.invalid");
        assert_eq!(now, now_errored);
        assert_eq!(now, now_offline);

        // Confirm storage itself marks the connected window as warned by past windows (SC-058).
        let saved_connected = storage
            .current_quota(&connected.profile_id)
            .unwrap()
            .unwrap();
        let warnings = storage
            .past_window_warnings(&saved_connected)
            .unwrap()
            .unwrap();
        assert!(
            warnings.contains(&WorkbenchWindow {
                limit_id: "codex".into(),
                role: "primary".into(),
                minutes: 300,
            }),
            "fixture must trigger SC-058 past-window warning"
        );
        drop(storage);

        let clock = utc(now);
        let before = workspace_snapshot(&workspace);

        let json = assert_ok_json(home.path(), &clock, &["status", "--json"]);
        let profiles = json["profiles"].as_array().unwrap();
        let p_conn = profiles
            .iter()
            .find(|p| p["id"] == connected.profile_id)
            .unwrap();
        let p_err = profiles
            .iter()
            .find(|p| p["id"] == errored.profile_id)
            .unwrap();
        let p_off = profiles
            .iter()
            .find(|p| p["id"] == offline.profile_id)
            .unwrap();

        // R2: window 11 follows confirmed resets, so resetState must come from reset_assessments.
        assert_eq!(p_conn["quota"]["windows"][0]["resetState"], "confirmed");
        assert_eq!(p_err["quota"]["windows"][0]["resetState"], "confirmed");
        assert_eq!(p_off["quota"]["windows"][0]["resetState"], "confirmed");

        // SC-058: connected account warns as fast_burn with measured rate and null projection.
        assert_eq!(p_conn["quota"]["windows"][0]["pace"]["state"], "fast_burn");
        assert_eq!(p_conn["quota"]["windows"][0]["pace"]["evenPaceBp"], 5000);
        assert_eq!(p_conn["quota"]["windows"][0]["pace"]["rateBpPerHour"], 1800);
        assert_eq!(
            p_conn["quota"]["windows"][0]["pace"]["projectedUsedBp"],
            Value::Null
        );

        // Non-live non-offline account keeps clock freshness without a past-window warning.
        assert_eq!(p_err["quota"]["state"], "current");
        assert_eq!(p_err["quota"]["windows"][0]["pace"]["state"], "on_pace");
        assert_eq!(
            p_err["quota"]["windows"][0]["pace"]["projectedUsedBp"],
            9000
        );

        // OU-DATA-024, OU-STATE-009: offline overrides Current -> Stale regardless of age,
        // suppressing live pace across every bar and terminal surface.
        assert_eq!(p_off["quota"]["state"], "stale");
        assert_eq!(
            p_off["quota"]["windows"][0]["pace"]["state"],
            "not_available"
        );
        assert_eq!(
            p_off["quota"]["windows"][0]["pace"]["projectedUsedBp"],
            Value::Null
        );

        // Every bar/terminal surface shows Fast burn without a contradicting 90% projection.
        for args in [
            &["status", "--profile", &connected.profile_id][..],
            &["statusline", "--profile", &connected.profile_id][..],
            &["widget", "--profile", &connected.profile_id][..],
        ] {
            let out = assert_ok_text(home.path(), &clock, args);
            assert!(out.contains("Fast burn"), "{args:?}: {out}");
            assert!(out.contains("even 50%"), "{args:?}: {out}");
            assert!(!out.contains("projected"), "{args:?}: {out}");
        }
        let waybar = assert_ok_json(
            home.path(),
            &clock,
            &["widget", "--waybar", "--profile", &connected.profile_id],
        );
        assert!(
            waybar["text"].as_str().unwrap().contains("Fast burn"),
            "{waybar}"
        );
        let tip = waybar["tooltip"].as_str().unwrap();
        assert!(
            tip.contains("Fast burn") && tip.contains("even 50%"),
            "{tip}"
        );
        assert!(!tip.contains("projected"), "{tip}");

        // R3: connection label stays visible on widget and Waybar when a saved quota exists.
        let err_widget = assert_ok_text(
            home.path(),
            &clock,
            &["widget", "--profile", &errored.profile_id],
        );
        assert_eq!(err_widget.lines().count(), 1, "{err_widget}");
        assert!(
            err_widget.contains("55%")
                && err_widget.contains("On pace")
                && err_widget.contains("90% projected")
                && err_widget.contains("Error"),
            "{err_widget}"
        );
        let err_waybar = assert_ok_json(
            home.path(),
            &clock,
            &["widget", "--waybar", "--profile", &errored.profile_id],
        );
        assert_eq!(err_waybar["percentage"], 55);
        let err_tip = err_waybar["tooltip"].as_str().unwrap();
        assert!(
            err_tip.contains("Error")
                && err_tip.contains("On pace")
                && err_tip.contains("90% projected"),
            "{err_tip}"
        );

        // OU-DATA-024: offline shows Stale + Offline with no live pace on every CLI surface.
        for args in [
            &["status", "--profile", &offline.profile_id][..],
            &["statusline", "--profile", &offline.profile_id][..],
            &["widget", "--profile", &offline.profile_id][..],
        ] {
            let out = assert_ok_text(home.path(), &clock, args);
            assert!(
                out.contains("Stale") && out.contains("Offline"),
                "{args:?}: {out}"
            );
            assert!(
                !out.contains("On pace")
                    && !out.contains("Fast burn")
                    && !out.contains("projected"),
                "{args:?}: {out}"
            );
        }
        let offline_waybar = assert_ok_json(
            home.path(),
            &clock,
            &["widget", "--waybar", "--profile", &offline.profile_id],
        );
        assert_eq!(offline_waybar["percentage"], 55);
        assert_eq!(offline_waybar["text"], "55%");
        assert_eq!(offline_waybar["class"], "marked");
        let off_tip = offline_waybar["tooltip"].as_str().unwrap();
        assert!(
            off_tip.contains("Stale") && off_tip.contains("Offline"),
            "{off_tip}"
        );
        assert!(
            !off_tip.contains("On pace")
                && !off_tip.contains("Fast burn")
                && !off_tip.contains("projected"),
            "{off_tip}"
        );

        assert_eq!(workspace_snapshot(&workspace), before);
    }

    #[test]
    fn pace_settings_and_direction_toggle_each_element_independently() {
        let home = tempfile::tempdir().unwrap();
        let (workspace, mut storage) = create_key_file_workspace(home.path());
        // 4-hour window 01:00Z..05:00Z, evaluated at 04:00Z (75% elapsed -> evenPaceBp = 7500).
        // Used climbs 73 -> 85 over 30 min = 24 pts/h -> remaining 15% (critical), projected 109%.
        let start = jiff::Timestamp::from_second(1_797_642_000)
            .unwrap()
            .as_millisecond();
        let now = start + 3 * HOUR;
        let reset = (start + 4 * HOUR) / 1_000;
        let clock = utc(now);
        let acct = add_profile(
            &mut storage,
            20,
            "Burn Account",
            ProfileProvider::Codex,
            ProfileConnectionState::Connected,
        );
        for (k, used) in [73u8, 75, 77, 79, 81, 83, 85].into_iter().enumerate() {
            push_reading(
                &mut storage,
                &acct,
                500 + k as u32,
                "burn@example.invalid",
                "0.163.0",
                now - (6 - k as i64) * 5 * MINUTE,
                single_limit("codex", used, Some(240), Some(reset)),
                k == 0,
            );
        }
        drop(storage);
        let before = workspace_snapshot(&workspace);

        // Direction remaining vs used across status, statusline, widget, and Waybar.
        // Remaining mode: 15%, even 25%, 109% projected.
        // Used mode: 85%, even 75%, 109% projected, Waybar class stays `critical` (OU-FLEET-003).
        for base_cmd in [&["status"][..], &["statusline"][..], &["widget"][..]] {
            let rem = assert_ok_text(home.path(), &clock, base_cmd);
            assert!(rem.contains("15%"), "{base_cmd:?} remaining: {rem}");
            if base_cmd == ["status"] {
                assert!(rem.contains("15% left"), "status remaining: {rem}");
            }
            assert!(rem.contains("Fast burn"), "{base_cmd:?} remaining: {rem}");
            assert!(rem.contains("even 25%"), "{base_cmd:?} remaining: {rem}");
            assert!(
                rem.contains("109% projected"),
                "{base_cmd:?} remaining: {rem}"
            );

            let mut used_args = base_cmd.to_vec();
            used_args.extend(["--direction", "used"]);
            let used = assert_ok_text(home.path(), &clock, &used_args);
            assert!(
                used.contains("85%") && !used.contains("15%"),
                "{base_cmd:?} used: {used}"
            );
            if base_cmd == ["status"] {
                assert!(
                    used.contains("85% used") && !used.contains("left"),
                    "status --direction used must say used, not left: {used}"
                );
            }
            assert!(used.contains("even 75%"), "{base_cmd:?} used: {used}");
            assert!(used.contains("109% projected"), "{base_cmd:?} used: {used}");

            // Hide pace state only.
            let mut hide_state = base_cmd.to_vec();
            hide_state.extend(["--pace-state", "hide"]);
            let out = assert_ok_text(home.path(), &clock, &hide_state);
            assert!(!out.contains("Fast burn"), "{hide_state:?}: {out}");
            assert!(out.contains("even 25%"), "{hide_state:?}: {out}");
            assert!(out.contains("109% projected"), "{hide_state:?}: {out}");

            // Hide even-pace mark only.
            let mut hide_mark = base_cmd.to_vec();
            hide_mark.extend(["--pace-mark", "hide"]);
            let out = assert_ok_text(home.path(), &clock, &hide_mark);
            assert!(out.contains("Fast burn"), "{hide_mark:?}: {out}");
            assert!(!out.contains("even "), "{hide_mark:?}: {out}");
            assert!(out.contains("109% projected"), "{hide_mark:?}: {out}");

            // Hide projection only.
            let mut hide_proj = base_cmd.to_vec();
            hide_proj.extend(["--pace-projection", "hide"]);
            let out = assert_ok_text(home.path(), &clock, &hide_proj);
            assert!(out.contains("Fast burn"), "{hide_proj:?}: {out}");
            assert!(out.contains("even 25%"), "{hide_proj:?}: {out}");
            assert!(!out.contains("projected"), "{hide_proj:?}: {out}");

            // Hide all three pace details.
            let mut hide_all = base_cmd.to_vec();
            hide_all.extend([
                "--pace-state",
                "hide",
                "--pace-mark",
                "hide",
                "--pace-projection",
                "hide",
            ]);
            let out = assert_ok_text(home.path(), &clock, &hide_all);
            assert!(out.contains("15%"), "{hide_all:?}: {out}");
            for absent in ["Fast burn", "even ", "projected"] {
                assert!(!out.contains(absent), "{hide_all:?}: {out}");
            }
        }

        // Waybar direction & pace visibility checks.
        let wb_used = assert_ok_json(
            home.path(),
            &clock,
            &["widget", "--waybar", "--direction", "used"],
        );
        assert_eq!(wb_used["percentage"], 85);
        assert_eq!(
            wb_used["class"], "critical",
            "OU-FLEET-003: low thresholds always use remaining quota (15% left), not 85% used"
        );
        assert!(wb_used["text"].as_str().unwrap().contains("85%"));
        assert!(wb_used["tooltip"].as_str().unwrap().contains("even 75%"));

        let wb_no_state = assert_ok_json(
            home.path(),
            &clock,
            &["widget", "--waybar", "--pace-state", "hide"],
        );
        assert_eq!(wb_no_state["text"], "15%");
        let tip = wb_no_state["tooltip"].as_str().unwrap();
        assert!(
            !tip.contains("Fast burn")
                && tip.contains("even 25%")
                && tip.contains("109% projected")
        );

        let wb_no_mark = assert_ok_json(
            home.path(),
            &clock,
            &["widget", "--waybar", "--pace-mark", "hide"],
        );
        let tip = wb_no_mark["tooltip"].as_str().unwrap();
        assert!(
            tip.contains("Fast burn") && !tip.contains("even ") && tip.contains("109% projected")
        );

        let wb_no_proj = assert_ok_json(
            home.path(),
            &clock,
            &["widget", "--waybar", "--pace-projection", "hide"],
        );
        let tip = wb_no_proj["tooltip"].as_str().unwrap();
        assert!(
            tip.contains("Fast burn") && tip.contains("even 25%") && !tip.contains("projected")
        );

        assert_eq!(workspace_snapshot(&workspace), before);
    }

    #[test]
    fn multiple_scoped_instances_and_tray_preferences_stay_independent() {
        let home = tempfile::tempdir().unwrap();
        let (workspace, mut storage) = create_key_file_workspace(home.path());
        let now = jiff::Timestamp::from_second(1_797_649_200)
            .unwrap()
            .as_millisecond(); // 2026-12-19T03:00:00Z
        let reset = (now + 2 * HOUR) / 1_000;
        let clock = utc(now);

        let work_a = add_profile(
            &mut storage,
            30,
            "Work A",
            ProfileProvider::Codex,
            ProfileConnectionState::Connected,
        );
        let work_b = add_profile(
            &mut storage,
            31,
            "Work B",
            ProfileProvider::Codex,
            ProfileConnectionState::Connected,
        );
        let claude_c = add_profile(
            &mut storage,
            32,
            "Claude C",
            ProfileProvider::Claude,
            ProfileConnectionState::Connected,
        );
        let copilot_d = add_profile(
            &mut storage,
            33,
            "Copilot D",
            ProfileProvider::GithubCopilot,
            ProfileConnectionState::Connected,
        );
        push_reading(
            &mut storage,
            &work_a,
            601,
            "a@example.invalid",
            "0.163.0",
            now,
            vec![QuotaLimit {
                limit_id: "codex".into(),
                limit_name: Some("Codex".into()),
                primary: Some(QuotaWindow {
                    used_percent: 30,
                    window_duration_mins: Some(300),
                    resets_at_unix: Some(reset),
                }),
                secondary: Some(QuotaWindow {
                    used_percent: 80,
                    window_duration_mins: Some(10_080),
                    resets_at_unix: Some(reset + 86_400),
                }),
                reached_type: None,
                monthly_credit_limit: None,
                spend_control_reached: None,
            }],
            true,
        );
        push_reading(
            &mut storage,
            &work_b,
            602,
            "b@example.invalid",
            "0.163.0",
            now,
            single_limit("codex", 60, Some(300), Some(reset)),
            true,
        );
        push_reading(
            &mut storage,
            &claude_c,
            603,
            "c@example.invalid",
            "statusLine",
            now,
            single_limit("claude", 15, Some(300), Some(reset)),
            true,
        );
        push_reading(
            &mut storage,
            &copilot_d,
            604,
            "d@example.invalid",
            "copilot-api",
            now,
            single_limit("github-copilot", 25, Some(300), Some(reset)),
            true,
        );

        // Add local usage for Claude, Codex and Copilot today.
        let src_claude = storage
            .set_log_source("claude", "/srv/synth/.claude", LogConsent::Granted, &clock)
            .unwrap();
        let src_codex = storage
            .set_log_source("codex", "/srv/synth/.codex", LogConsent::Granted, &clock)
            .unwrap();
        let src_copilot = storage
            .set_log_source(
                "copilot",
                "/srv/synth/.copilot",
                LogConsent::Granted,
                &clock,
            )
            .unwrap();
        storage
            .save_local_usage_scan(&LocalUsageScan {
                log_source_ids: &[src_claude.id],
                scanner_version: "20.0.48",
                time_zone: "UTC",
                since: None,
                scanned_at_utc: &clock,
                rows: &[LocalUsageRow {
                    local_date: "2026-12-19".into(),
                    tool: "claude".into(),
                    model: "claude-sonnet-4".into(),
                    input_tokens: 1_200,
                    output_tokens: 300,
                    cache_write_tokens: 0,
                    cache_read_tokens: 0,
                    total_tokens: 1_500,
                    estimated_value_usd_micros: None,
                }],
            })
            .unwrap();
        storage
            .save_local_usage_scan(&LocalUsageScan {
                log_source_ids: &[src_codex.id],
                scanner_version: "20.0.48",
                time_zone: "UTC",
                since: None,
                scanned_at_utc: &clock,
                rows: &[LocalUsageRow {
                    local_date: "2026-12-19".into(),
                    tool: "codex".into(),
                    model: "gpt-5-codex".into(),
                    input_tokens: 2_000,
                    output_tokens: 500,
                    cache_write_tokens: 0,
                    cache_read_tokens: 0,
                    total_tokens: 2_500,
                    estimated_value_usd_micros: Some(42_000),
                }],
            })
            .unwrap();
        storage
            .save_grouped_local_scan(&GroupedLocalScan {
                tool: "copilot",
                source_ids: &[src_copilot.id],
                time_zone: Some("UTC"),
                scanner_version: "20.0.48",
                observed_at_utc: &clock,
                periods: &[AgentPeriod {
                    period: UsagePeriod::Day("2026-12-19".into()),
                    total_tokens: 900,
                    details: TokenDetails::default(),
                    estimated_value_micros: None,
                    models: vec![],
                }],
                sessions: Some(&[]),
            })
            .unwrap();
        drop(storage);

        // Save desktop tray preferences: hide Work A 7d, put Claude C first, icon = Work B 5h.
        let key_a_sec = format!("{}/codex/secondary", work_a.profile_id);
        let key_b_pri = format!("{}/codex/primary", work_b.profile_id);
        let key_c_pri = format!("{}/claude/primary", claude_c.profile_id);
        let tray_path = home
            .path()
            .join("config/app.openusage.desktop/tray.v1.json");
        let tray_bytes = serde_json::to_vec_pretty(&serde_json::json!({
            "enabled": true,
            "order": [key_c_pri, key_b_pri],
            "hidden": [key_a_sec],
            "icon": key_b_pri,
            "label": true,
            "tools": true,
            "refreshSeconds": 60
        }))
        .unwrap();
        fs::write(&tray_path, &tray_bytes).unwrap();
        fs::set_permissions(&tray_path, fs::Permissions::from_mode(0o600)).unwrap();

        let before = workspace_snapshot(&workspace);

        // Unscoped widget follows tray.v1.json (icon = Work B 40%, tooltip starts with Claude C, hides Work A 7d).
        let wb_default = assert_ok_json(home.path(), &clock, &["widget", "--waybar"]);
        assert_eq!(wb_default["percentage"], 40);
        let tip_lines: Vec<&str> = wb_default["tooltip"].as_str().unwrap().lines().collect();
        assert!(tip_lines[0].contains("Claude C"), "{tip_lines:?}");
        assert!(!wb_default["tooltip"].as_str().unwrap().contains("7d"));

        // Scoped instance 1: --profile Claude C (excludes Codex profiles & local logs).
        let json_c = assert_ok_json(
            home.path(),
            &clock,
            &["status", "--json", "--profile", &claude_c.profile_id],
        );
        assert_eq!(json_c["profiles"].as_array().unwrap().len(), 1);
        assert_eq!(json_c["profiles"][0]["id"], claude_c.profile_id);
        assert_eq!(
            json_c["local"]["scopes"].as_array().unwrap().len(),
            0,
            "profile scope must not attach unlabeled device logs (OU-LOG-015)"
        );
        let wb_c = assert_ok_json(
            home.path(),
            &clock,
            &["widget", "--waybar", "--profile", &claude_c.profile_id],
        );
        assert_eq!(wb_c["percentage"], 85);
        assert_eq!(wb_c["class"], "plenty");
        assert!(!wb_c["tooltip"].as_str().unwrap().contains("Work A"));

        // R3: bare `openusage` accepts Slice 6a flags directly (aliasing `status`).
        let bare_json = assert_ok_json(
            home.path(),
            &clock,
            &["--profile", &claude_c.profile_id, "--json"],
        );
        assert_eq!(bare_json["profiles"].as_array().unwrap().len(), 1);
        assert_eq!(bare_json["profiles"][0]["id"], claude_c.profile_id);
        assert_eq!(bare_json["local"]["scopes"], serde_json::json!([]));

        let bare_used = assert_ok_text(
            home.path(),
            &clock,
            &["--profile", &work_a.profile_id, "--direction", "used"],
        );
        assert!(
            bare_used.contains("Work A")
                && bare_used.contains("30% used")
                && bare_used.contains("80% used")
                && !bare_used.contains("left")
                && !bare_used.contains("Work B")
                && !bare_used.contains("Claude C"),
            "bare openusage --profile --direction used: {bare_used}"
        );

        // Scoped instance 2: --limit overrides tray hidden/icon on widget, status --json and statusline.
        let wb_a_sec = assert_ok_json(
            home.path(),
            &clock,
            &["widget", "--waybar", "--limit", &key_a_sec],
        );
        assert_eq!(wb_a_sec["percentage"], 20);
        assert_eq!(wb_a_sec["class"], "low");
        assert!(wb_a_sec["tooltip"].as_str().unwrap().contains("Work A"));
        assert!(!wb_a_sec["tooltip"].as_str().unwrap().contains("Work B"));

        let json_limit = assert_ok_json(
            home.path(),
            &clock,
            &["status", "--json", "--limit", &key_a_sec],
        );
        assert_eq!(json_limit["profiles"].as_array().unwrap().len(), 1);
        assert_eq!(json_limit["profiles"][0]["id"], work_a.profile_id);
        let limit_windows = json_limit["profiles"][0]["quota"]["windows"]
            .as_array()
            .unwrap();
        assert_eq!(limit_windows.len(), 1);
        assert_eq!(limit_windows[0]["role"], "secondary");
        assert_eq!(limit_windows[0]["remainingPercent"], 20);
        assert_eq!(json_limit["local"]["scopes"], serde_json::json!([]));

        let tmux_limit =
            assert_ok_text(home.path(), &clock, &["statusline", "--limit", &key_a_sec]);
        assert_eq!(tmux_limit.lines().count(), 1, "{tmux_limit}");
        assert!(
            tmux_limit.contains("Work A") && tmux_limit.contains("7d 20%"),
            "{tmux_limit}"
        );
        for excluded in ["5h", "Work B", "Claude C", "1.5K", "2.5K"] {
            assert!(!tmux_limit.contains(excluded), "{tmux_limit}");
        }

        // Scoped instance 3: --provider canonical ids, aliases, repeatable values and tool mapping.
        let json_provider = assert_ok_json(
            home.path(),
            &clock,
            &["status", "--json", "--provider", "claude"],
        );
        assert_eq!(json_provider["profiles"].as_array().unwrap().len(), 1);
        assert_eq!(json_provider["profiles"][0]["provider"], "claude");
        assert_eq!(
            json_provider["local"]["scopes"].as_array().unwrap().len(),
            1
        );
        assert_eq!(json_provider["local"]["scopes"][0]["tool"], "claude");
        // Missing estimate stays null (never "0").
        assert_eq!(
            json_provider["local"]["scopes"][0]["metrics"]["estimatedValueUsdMicros"]["value"],
            Value::Null
        );

        let json_claude_alias = assert_ok_json(
            home.path(),
            &clock,
            &["status", "--json", "--provider", "claude-code"],
        );
        assert_eq!(json_claude_alias["profiles"].as_array().unwrap().len(), 1);
        assert_eq!(json_claude_alias["profiles"][0]["id"], claude_c.profile_id);
        assert_eq!(
            json_claude_alias["local"]["scopes"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
        assert_eq!(json_claude_alias["local"]["scopes"][0]["tool"], "claude");

        for copilot_flag in ["github-copilot", "copilot"] {
            let json_copilot = assert_ok_json(
                home.path(),
                &clock,
                &["status", "--json", "--provider", copilot_flag],
            );
            assert_eq!(
                json_copilot["profiles"].as_array().unwrap().len(),
                1,
                "--provider {copilot_flag}"
            );
            assert_eq!(
                json_copilot["profiles"][0]["id"], copilot_d.profile_id,
                "--provider {copilot_flag}"
            );
            assert_eq!(
                json_copilot["profiles"][0]["provider"], "github-copilot",
                "--provider {copilot_flag}"
            );
            assert_eq!(
                json_copilot["local"]["scopes"].as_array().unwrap().len(),
                1,
                "--provider {copilot_flag} must map github-copilot <-> copilot local scope"
            );
            assert_eq!(json_copilot["local"]["scopes"][0]["tool"], "copilot");
            assert_eq!(
                json_copilot["local"]["scopes"][0]["metrics"]["totalTokens"]["value"],
                "900"
            );
        }

        let json_multi_provider = assert_ok_json(
            home.path(),
            &clock,
            &[
                "status",
                "--json",
                "--provider",
                "claude",
                "--provider",
                "copilot",
            ],
        );
        let multi_ids: Vec<&str> = json_multi_provider["profiles"]
            .as_array()
            .unwrap()
            .iter()
            .map(|p| p["id"].as_str().unwrap())
            .collect();
        assert_eq!(multi_ids.len(), 2);
        assert!(multi_ids.contains(&claude_c.profile_id.as_str()));
        assert!(multi_ids.contains(&copilot_d.profile_id.as_str()));
        let multi_tools: Vec<&str> = json_multi_provider["local"]["scopes"]
            .as_array()
            .unwrap()
            .iter()
            .map(|s| s["tool"].as_str().unwrap())
            .collect();
        assert_eq!(multi_tools.len(), 2);
        assert!(multi_tools.contains(&"claude") && multi_tools.contains(&"copilot"));
        assert!(!multi_tools.contains(&"codex"));

        let json_gemini_alias = assert_ok_json(
            home.path(),
            &clock,
            &["status", "--json", "--provider", "gemini-cli"],
        );
        assert_eq!(json_gemini_alias["profiles"], serde_json::json!([]));
        assert_eq!(json_gemini_alias["local"]["scopes"], serde_json::json!([]));

        let tmux_provider =
            assert_ok_text(home.path(), &clock, &["statusline", "--provider", "claude"]);
        assert!(tmux_provider.contains("Claude C"), "{tmux_provider}");
        assert!(tmux_provider.contains("1.5K"), "{tmux_provider}");
        assert!(!tmux_provider.contains("Work A") && !tmux_provider.contains("Codex"));

        // Unknown valid UUID produces empty scope without leaking any other profile.
        let missing_uuid = uuid(999);
        let json_none = assert_ok_json(
            home.path(),
            &clock,
            &["status", "--json", "--profile", &missing_uuid],
        );
        assert_eq!(json_none["profiles"], serde_json::json!([]));
        assert_eq!(json_none["local"]["scopes"], serde_json::json!([]));
        let wb_none = assert_ok_json(
            home.path(),
            &clock,
            &["widget", "--waybar", "--profile", &missing_uuid],
        );
        assert_eq!(wb_none["text"], "—");
        assert_eq!(wb_none["class"], "empty");
        assert!(wb_none.get("percentage").is_none() || wb_none["percentage"].is_null());

        // Scoped invocations never alter tray.v1.json or workspace files.
        assert_eq!(fs::read(&tray_path).unwrap(), tray_bytes);
        assert_eq!(workspace_snapshot(&workspace), before);
    }

    #[test]
    fn missing_values_measured_zero_marks_and_unconfirmed_resets_stay_honest() {
        let home = tempfile::tempdir().unwrap();
        let (workspace, mut storage) = create_key_file_workspace(home.path());
        let start = jiff::Timestamp::from_second(1_797_642_000)
            .unwrap()
            .as_millisecond(); // 01:00Z
        let now = start + 2 * HOUR; // 03:00Z
        let future_reset = (start + 4 * HOUR) / 1_000; // 05:00Z
        let clock = utc(now);

        let missing = add_profile(
            &mut storage,
            40,
            "Missing Quota",
            ProfileProvider::Codex,
            ProfileConnectionState::AuthenticationRequired,
        );
        let zero = add_profile(
            &mut storage,
            41,
            "Measured Zero",
            ProfileProvider::Codex,
            ProfileConnectionState::Connected,
        );
        let passed = add_profile(
            &mut storage,
            42,
            "Reset Passed",
            ProfileProvider::Codex,
            ProfileConnectionState::Connected,
        );
        let stale = add_profile(
            &mut storage,
            43,
            "Stale Fast",
            ProfileProvider::Codex,
            ProfileConnectionState::Connected,
        );
        let future_obs = add_profile(
            &mut storage,
            44,
            "Future Obs",
            ProfileProvider::Codex,
            ProfileConnectionState::Connected,
        );
        let no_reset = add_profile(
            &mut storage,
            45,
            "No Reset",
            ProfileProvider::Codex,
            ProfileConnectionState::Connected,
        );
        let moved_reset = add_profile(
            &mut storage,
            46,
            "Moved Reset",
            ProfileProvider::Codex,
            ProfileConnectionState::Connected,
        );

        // Measured zero: 100% used = 0% left, fresh, future reset.
        push_reading(
            &mut storage,
            &zero,
            700,
            "zero@example.invalid",
            "0.163.0",
            now,
            single_limit("codex", 100, Some(240), Some(future_reset)),
            true,
        );

        // Reset passed without confirmation: fast-burn history ending at 02:58Z (fresh!),
        // reset deadline was 02:59Z (1 minute ago!). Saved remaining MUST stay 20%, never 100%.
        let past_reset = (now - MINUTE) / 1_000;
        let last_passed_obs = now - 2 * MINUTE;
        for (k, used) in [68u8, 70, 72, 74, 76, 78, 80].into_iter().enumerate() {
            push_reading(
                &mut storage,
                &passed,
                710 + k as u32,
                "passed@example.invalid",
                "0.163.0",
                last_passed_obs - (6 - k as i64) * 5 * MINUTE,
                single_limit("codex", used, Some(240), Some(past_reset)),
                k == 0,
            );
        }

        // Stale fast-burn: exact 10-minute boundary (last reading at 02:50Z, now = 03:00Z).
        let stale_obs = now - 10 * MINUTE;
        for (k, used) in [48u8, 50, 52, 54, 56, 58, 60].into_iter().enumerate() {
            push_reading(
                &mut storage,
                &stale,
                720 + k as u32,
                "stale@example.invalid",
                "0.163.0",
                stale_obs - (6 - k as i64) * 5 * MINUTE,
                single_limit("codex", used, Some(240), Some(future_reset)),
                k == 0,
            );
        }

        // Unknown freshness: observed 1 minute in the future (03:01Z > 03:00Z).
        push_reading(
            &mut storage,
            &future_obs,
            730,
            "future@example.invalid",
            "0.163.0",
            now + MINUTE,
            single_limit("codex", 45, Some(240), Some(future_reset)),
            true,
        );

        // Missing reset timestamp: fresh reading, resets_at_unix = None.
        push_reading(
            &mut storage,
            &no_reset,
            740,
            "noreset@example.invalid",
            "0.163.0",
            now,
            single_limit("codex", 35, Some(240), None),
            true,
        );

        // R2: Provider moves reset forward without usage dropping; prior deadline stays unresolved
        // (`unconfirmed` before prior deadline, `due` once prior deadline passes while new reset is ahead).
        push_reading(
            &mut storage,
            &moved_reset,
            750,
            "moved@example.invalid",
            "0.163.0",
            now - 5 * MINUTE,
            single_limit("codex", 70, Some(240), Some((now + MINUTE) / 1_000)),
            true,
        );
        push_reading(
            &mut storage,
            &moved_reset,
            751,
            "moved@example.invalid",
            "0.163.0",
            now,
            single_limit("codex", 70, Some(240), Some((now + 90 * MINUTE) / 1_000)),
            false,
        );
        drop(storage);
        let before = workspace_snapshot(&workspace);

        // 1. Missing quota stays missing across every surface, never 0%.
        let miss_json = assert_ok_json(
            home.path(),
            &clock,
            &["status", "--json", "--profile", &missing.profile_id],
        );
        assert_eq!(miss_json["profiles"][0]["quota"]["state"], "not_available");
        assert_eq!(
            miss_json["profiles"][0]["quota"]["observedAtUtc"],
            Value::Null
        );
        assert_eq!(
            miss_json["profiles"][0]["quota"]["windows"],
            serde_json::json!([])
        );
        let miss_widget = assert_ok_text(
            home.path(),
            &clock,
            &["widget", "--profile", &missing.profile_id],
        );
        assert!(
            miss_widget.contains("Missing Quota") && miss_widget.contains("Not available"),
            "{miss_widget}"
        );
        assert!(
            miss_widget.contains("Authentication required"),
            "{miss_widget}"
        );
        assert!(
            !miss_widget.contains("0%"),
            "missing quota must never show 0%: {miss_widget}"
        );
        let miss_tmux = assert_ok_text(
            home.path(),
            &clock,
            &["statusline", "--profile", &missing.profile_id],
        );
        assert!(
            miss_tmux.contains("Missing Quota")
                && miss_tmux.contains("Not available")
                && miss_tmux.contains("Authentication required")
                && !miss_tmux.contains("0%"),
            "missing quota in statusline must never show 0%: {miss_tmux}"
        );
        let miss_wb = assert_ok_json(
            home.path(),
            &clock,
            &["widget", "--waybar", "--profile", &missing.profile_id],
        );
        assert_eq!(miss_wb["text"], "—");
        assert_eq!(miss_wb["class"], "unavailable");
        assert!(
            miss_wb.get("percentage").is_none() || miss_wb["percentage"].is_null(),
            "missing quota must not emit percentage 0: {miss_wb}"
        );
        assert!(
            miss_wb["tooltip"]
                .as_str()
                .unwrap()
                .contains("Not available")
        );

        // Missing never beats a real reading under `tightest`.
        let tightest_over_missing = assert_ok_text(
            home.path(),
            &clock,
            &[
                "widget",
                "--profile",
                &missing.profile_id,
                "--profile",
                &no_reset.profile_id,
            ],
        );
        assert!(
            tightest_over_missing.contains("No Reset") && tightest_over_missing.contains("65%")
        );

        // 2. Measured zero stays 0% (distinct from missing).
        let zero_json = assert_ok_json(
            home.path(),
            &clock,
            &["status", "--json", "--profile", &zero.profile_id],
        );
        assert_eq!(
            zero_json["profiles"][0]["quota"]["windows"][0]["usedPercent"],
            100
        );
        assert_eq!(
            zero_json["profiles"][0]["quota"]["windows"][0]["remainingPercent"],
            0
        );
        let zero_wb = assert_ok_json(
            home.path(),
            &clock,
            &["widget", "--waybar", "--profile", &zero.profile_id],
        );
        assert_eq!(zero_wb["percentage"], 0);
        assert_eq!(zero_wb["class"], "critical");
        assert!(zero_wb["text"].as_str().unwrap().starts_with("0%"));

        // 3. Passed reset time never confirms a reset and suppresses pace.
        let passed_json = assert_ok_json(
            home.path(),
            &clock,
            &["status", "--json", "--profile", &passed.profile_id],
        );
        let pw = &passed_json["profiles"][0]["quota"]["windows"][0];
        assert_eq!(
            pw["remainingPercent"], 20,
            "time passing must not reset quota"
        );
        assert_eq!(pw["resetState"], "due");
        assert_eq!(pw["pace"]["state"], "not_available");
        assert_eq!(pw["pace"]["evenPaceBp"], Value::Null);
        assert_eq!(pw["pace"]["projectedUsedBp"], Value::Null);

        let passed_status = assert_ok_text(
            home.path(),
            &clock,
            &["status", "--profile", &passed.profile_id],
        );
        assert!(passed_status.contains("20% left"));
        assert!(passed_status.contains("the expected reset time passed"));
        assert!(!passed_status.contains("Fast burn") && !passed_status.contains("projected"));

        let passed_tmux = assert_ok_text(
            home.path(),
            &clock,
            &["statusline", "--profile", &passed.profile_id],
        );
        assert!(passed_tmux.contains("20%"));
        assert!(!passed_tmux.contains("Fast burn") && !passed_tmux.contains("projected"));

        let passed_widget = assert_ok_text(
            home.path(),
            &clock,
            &["widget", "--profile", &passed.profile_id],
        );
        assert!(
            passed_widget.contains("20%") && passed_widget.contains("Reset time passed"),
            "{passed_widget}"
        );
        assert!(!passed_widget.contains("Fast burn") && !passed_widget.contains("projected"));

        let passed_wb = assert_ok_json(
            home.path(),
            &clock,
            &["widget", "--waybar", "--profile", &passed.profile_id],
        );
        assert_eq!(passed_wb["class"], "marked");
        assert_eq!(passed_wb["percentage"], 20);
        assert!(!passed_wb["text"].as_str().unwrap().contains("Fast burn"));
        assert!(
            passed_wb["tooltip"]
                .as_str()
                .unwrap()
                .contains("Reset time passed")
        );

        // 4. Stale reading (10 min exact boundary) suppresses pace and marks Waybar.
        let stale_json = assert_ok_json(
            home.path(),
            &clock,
            &["status", "--json", "--profile", &stale.profile_id],
        );
        assert_eq!(stale_json["profiles"][0]["quota"]["state"], "stale");
        assert_eq!(
            stale_json["profiles"][0]["quota"]["windows"][0]["pace"]["state"],
            "not_available"
        );
        assert_eq!(
            stale_json["profiles"][0]["quota"]["windows"][0]["pace"]["projectedUsedBp"],
            Value::Null
        );
        let stale_widget = assert_ok_text(
            home.path(),
            &clock,
            &["widget", "--profile", &stale.profile_id],
        );
        assert!(
            stale_widget.contains("Stale") && !stale_widget.contains("Fast burn"),
            "{stale_widget}"
        );
        let stale_wb = assert_ok_json(
            home.path(),
            &clock,
            &["widget", "--waybar", "--profile", &stale.profile_id],
        );
        assert_eq!(stale_wb["class"], "marked");
        assert!(stale_wb["tooltip"].as_str().unwrap().contains("Stale"));
        assert!(!stale_wb["tooltip"].as_str().unwrap().contains("Fast burn"));

        // 5. Future observation shows Freshness unknown (never Stale) and suppresses pace.
        let future_json = assert_ok_json(
            home.path(),
            &clock,
            &["status", "--json", "--profile", &future_obs.profile_id],
        );
        assert_eq!(future_json["profiles"][0]["quota"]["state"], "unknown");
        assert_eq!(
            future_json["profiles"][0]["quota"]["windows"][0]["pace"]["state"],
            "not_available"
        );
        let future_widget = assert_ok_text(
            home.path(),
            &clock,
            &["widget", "--profile", &future_obs.profile_id],
        );
        assert!(
            future_widget.contains("Freshness unknown") && !future_widget.contains("Stale"),
            "unknown freshness must not be labeled Stale: {future_widget}"
        );
        let future_wb = assert_ok_json(
            home.path(),
            &clock,
            &["widget", "--waybar", "--profile", &future_obs.profile_id],
        );
        assert_eq!(future_wb["class"], "marked");
        assert!(
            future_wb["tooltip"]
                .as_str()
                .unwrap()
                .contains("Freshness unknown")
        );
        assert!(!future_wb["tooltip"].as_str().unwrap().contains("Stale"));

        // 6. Missing reset time keeps resetsAtUtc null and fabricates no bounds or pace.
        let no_reset_json = assert_ok_json(
            home.path(),
            &clock,
            &["status", "--json", "--profile", &no_reset.profile_id],
        );
        let nw = &no_reset_json["profiles"][0]["quota"]["windows"][0];
        assert_eq!(nw["resetsAtUtc"], Value::Null);
        assert_eq!(nw["pace"]["state"], "not_available");
        assert_eq!(nw["pace"]["evenPaceBp"], Value::Null);
        assert_eq!(nw["pace"]["projectedUsedBp"], Value::Null);

        // 6b. R2: Moved deadline without usage drop stays `unconfirmed` before prior deadline,
        //     then becomes `due` once the unresolved prior deadline passes while the new deadline is ahead.
        let moved_now_json = assert_ok_json(
            home.path(),
            &clock,
            &["status", "--json", "--profile", &moved_reset.profile_id],
        );
        assert_eq!(
            moved_now_json["profiles"][0]["quota"]["windows"][0]["resetState"],
            "unconfirmed"
        );
        let moved_later = utc(now + 2 * MINUTE);
        let moved_due_json = assert_ok_json(
            home.path(),
            &moved_later,
            &["status", "--json", "--profile", &moved_reset.profile_id],
        );
        assert_eq!(moved_due_json["profiles"][0]["quota"]["state"], "current");
        assert_eq!(
            moved_due_json["profiles"][0]["quota"]["windows"][0]["resetState"],
            "due"
        );

        assert_eq!(workspace_snapshot(&workspace), before);

        // 7. Locked workspace & no workspace keep stable exit codes and never prompt (OU-CLI-006).
        let locked_home = tempfile::tempdir().unwrap();
        let (locked_ws, locked_storage) = create_key_file_workspace(locked_home.path());
        drop(locked_storage);
        fs::remove_file(locked_ws.join(openusage_keys::KEY_FILE)).unwrap();
        let (code, out, _) = run_cli(locked_home.path(), Some(&clock), &["status", "--json"]);
        assert_eq!(code, 7);
        assert_eq!(
            serde_json::from_str::<Value>(&out).unwrap()["error"]["code"],
            "locked"
        );
        assert_eq!(
            run_cli(locked_home.path(), Some(&clock), &["statusline"]),
            (7, "OpenUsage locked\n".into(), String::new())
        );
        assert_eq!(
            run_cli(locked_home.path(), Some(&clock), &["widget"]),
            (7, "OpenUsage locked\n".into(), String::new())
        );
        let locked_wb = assert_ok_json(locked_home.path(), &clock, &["widget", "--waybar"]);
        assert_eq!(locked_wb["text"], "—");
        assert_eq!(locked_wb["tooltip"], "OpenUsage locked");
        assert_eq!(locked_wb["class"], "unavailable");
        assert!(locked_wb.get("percentage").is_none() || locked_wb["percentage"].is_null());

        let empty_home = tempfile::tempdir().unwrap();
        let (code, out, _) = run_cli(empty_home.path(), Some(&clock), &["status", "--json"]);
        assert_eq!(code, 8);
        assert_eq!(
            serde_json::from_str::<Value>(&out).unwrap()["error"]["code"],
            "no_workspace"
        );
        assert_eq!(
            run_cli(empty_home.path(), Some(&clock), &["statusline"]),
            (8, "OpenUsage no data\n".into(), String::new())
        );
        assert_eq!(
            run_cli(empty_home.path(), Some(&clock), &["widget"]),
            (8, "OpenUsage no data\n".into(), String::new())
        );
        let empty_wb = assert_ok_json(empty_home.path(), &clock, &["widget", "--waybar"]);
        assert_eq!(empty_wb["text"], "—");
        assert_eq!(empty_wb["tooltip"], "OpenUsage no data");
        assert_eq!(empty_wb["class"], "unavailable");
        assert!(empty_wb.get("percentage").is_none() || empty_wb["percentage"].is_null());
    }

    #[test]
    fn private_identifiers_never_leak_into_bar_or_terminal_output() {
        let home = tempfile::tempdir().unwrap();
        let (workspace, mut storage) = create_key_file_workspace(home.path());
        let now = jiff::Timestamp::from_second(1_797_649_200)
            .unwrap()
            .as_millisecond();
        let reset = (now + 2 * HOUR) / 1_000;
        let clock = utc(now);

        let email = "canary-private-bar@example.invalid";
        let secret_root = "/home/canary-person/secret-client-folder/.claude";
        let project_alias = "top-secret-client-repo";

        let acct = add_profile(
            &mut storage,
            50,
            "Public Alias",
            ProfileProvider::Codex,
            ProfileConnectionState::Connected,
        );
        push_reading(
            &mut storage,
            &acct,
            800,
            email,
            "0.163.0",
            now,
            single_limit("codex", 40, Some(240), Some(reset)),
            true,
        );
        let src = storage
            .set_log_source("claude", secret_root, LogConsent::Granted, &clock)
            .unwrap();
        storage
            .grant_projects("claude", None, &|_| None, &clock)
            .unwrap();
        let grant_id = storage
            .project_consents()
            .unwrap()
            .remove("claude")
            .unwrap();
        let project_id = "9".repeat(64);
        storage
            .save_grouped_local_scan_with_projects(
                &GroupedLocalScan {
                    tool: "claude",
                    source_ids: &[src.id],
                    time_zone: Some("UTC"),
                    scanner_version: "20.0.48",
                    observed_at_utc: &clock,
                    periods: &[AgentPeriod {
                        period: UsagePeriod::Day("2026-12-19".into()),
                        total_tokens: 900,
                        details: TokenDetails::default(),
                        estimated_value_micros: Some(10_000),
                        models: vec![],
                    }],
                    sessions: Some(&[AgentSession {
                        session_key: "sess-secret-1".into(),
                        project: None,
                        first_activity_utc: Some(clock.clone()),
                        last_activity_utc: Some(clock.clone()),
                        total_tokens: 900,
                        details: TokenDetails::default(),
                        estimated_value_micros: Some(10_000),
                        models: vec![],
                    }]),
                },
                Some(&ProjectScan {
                    grant_id,
                    names: vec![ProjectName {
                        id: project_id.clone(),
                        alias: project_alias.into(),
                    }],
                    sessions: vec![("sess-secret-1".into(), Some(project_id))],
                    days: None,
                }),
            )
            .unwrap();
        drop(storage);

        let before = workspace_snapshot(&workspace);
        let home_str = home.path().to_string_lossy().into_owned();
        let forbidden = [
            email,
            secret_root,
            "canary-person",
            project_alias,
            &home_str,
        ];

        for args in [
            &["status", "--json"][..],
            &["status"][..],
            &["status", "--direction", "used"][..],
            &["statusline"][..],
            &["widget"][..],
            &["widget", "--waybar"][..],
        ] {
            let (code, out, err) = run_cli(home.path(), Some(&clock), args);
            assert_eq!((code, err.as_str()), (0, ""), "{args:?}");
            for needle in forbidden {
                assert!(
                    !out.contains(needle) && !err.contains(needle),
                    "OU-PORT-006 / OU-PROJ-003 leak of {needle:?} in {args:?}: {out}"
                );
            }
        }
        assert_eq!(workspace_snapshot(&workspace), before);
    }

    fn seed_overdue_reset_workspace(
        home: &Path,
    ) -> (
        PathBuf,
        String,
        Vec<(ProfileBinding, &'static str, u8)>,
        ProfileBinding,
    ) {
        let (workspace, mut storage) = create_key_file_workspace(home);
        let start = jiff::Timestamp::from_second(1_797_642_000)
            .unwrap()
            .as_millisecond(); // 2026-12-19T01:00:00Z
        let now = start + 2 * HOUR; // 2026-12-19T03:00:00Z
        let clock = utc(now);

        let past_due = add_profile(
            &mut storage,
            60,
            "Past Due Codex",
            ProfileProvider::Codex,
            ProfileConnectionState::Connected,
        );
        let deferred = add_profile(
            &mut storage,
            61,
            "Deferred Codex",
            ProfileProvider::Codex,
            ProfileConnectionState::Connected,
        );
        let deferred_fresh = add_profile(
            &mut storage,
            62,
            "Deferred Current",
            ProfileProvider::Codex,
            ProfileConnectionState::Connected,
        );
        let control = add_profile(
            &mut storage,
            63,
            "Current Control",
            ProfileProvider::Codex,
            ProfileConnectionState::Connected,
        );

        // 1. Reading observed 12 min ago (stale) with a passed reset deadline 2 min ago.
        let past_obs = now - 12 * MINUTE;
        let past_reset = (now - 2 * MINUTE) / 1_000;
        for (k, used) in [68u8, 70, 72, 74, 76, 78, 80].into_iter().enumerate() {
            push_reading(
                &mut storage,
                &past_due,
                900 + k as u32,
                "pastdue@example.invalid",
                "0.163.0",
                past_obs - (6 - k as i64) * 5 * MINUTE,
                single_limit("codex", used, Some(240), Some(past_reset)),
                k == 0,
            );
        }

        // 2. Stale reading (12 min old) whose provider moved resets_at 90 min ahead without
        //    confirming a reset; prior deadline passed 1 min ago so reset_state == "due".
        push_reading(
            &mut storage,
            &deferred,
            910,
            "deferred@example.invalid",
            "0.163.0",
            now - 17 * MINUTE,
            single_limit("codex", 70, Some(240), Some((now - MINUTE) / 1_000)),
            true,
        );
        push_reading(
            &mut storage,
            &deferred,
            911,
            "deferred@example.invalid",
            "0.163.0",
            now - 12 * MINUTE,
            single_limit("codex", 70, Some(240), Some((now + 90 * MINUTE) / 1_000)),
            false,
        );

        // 3. Fresh reading (current) with the same unresolved moved deadline -> reset_state == "due".
        push_reading(
            &mut storage,
            &deferred_fresh,
            920,
            "deferred-fresh@example.invalid",
            "0.163.0",
            now - 5 * MINUTE,
            single_limit("codex", 70, Some(240), Some((now - MINUTE) / 1_000)),
            true,
        );
        push_reading(
            &mut storage,
            &deferred_fresh,
            921,
            "deferred-fresh@example.invalid",
            "0.163.0",
            now,
            single_limit("codex", 70, Some(240), Some((now + 90 * MINUTE) / 1_000)),
            false,
        );

        // 4. Control: fresh reading with future reset and no unresolved deadline.
        push_reading(
            &mut storage,
            &control,
            930,
            "control@example.invalid",
            "0.163.0",
            now,
            single_limit("codex", 40, Some(240), Some((now + 90 * MINUTE) / 1_000)),
            true,
        );
        drop(storage);

        (
            workspace,
            clock,
            vec![
                (past_due, "stale", 20),
                (deferred, "stale", 30),
                (deferred_fresh, "current", 30),
            ],
            control,
        )
    }

    fn reset_mark_pos(line: &str) -> Option<usize> {
        line.find("Reset time passed")
            .into_iter()
            .chain(line.find("the expected reset time passed"))
            .min()
    }

    #[test]
    fn overdue_reset_mark_precedes_stale_in_status() {
        // H2 / OU-QUOTA-015: whenever reset_state == "due", `openusage status` must display the
        // unconfirmed-reset mark ahead of `Stale` (or in place of it), including when a provider
        // moved resets_at forward without confirming a reset.
        let home = tempfile::tempdir().unwrap();
        let (workspace, clock, cases, control) = seed_overdue_reset_workspace(home.path());
        let before = workspace_snapshot(&workspace);

        for (binding, expected_state, expected_remaining) in &cases {
            let json = assert_ok_json(
                home.path(),
                &clock,
                &["status", "--json", "--profile", &binding.profile_id],
            );
            assert_eq!(json["profiles"][0]["quota"]["state"], *expected_state);
            let w = &json["profiles"][0]["quota"]["windows"][0];
            assert_eq!(w["resetState"], "due");
            assert_eq!(w["remainingPercent"], *expected_remaining);
            assert_eq!(w["pace"]["state"], "not_available");

            let status_out = assert_ok_text(
                home.path(),
                &clock,
                &["status", "--profile", &binding.profile_id],
            );
            let window_line = status_out
                .lines()
                .find(|l| l.contains(&format!("{expected_remaining}% left")))
                .unwrap_or_else(|| {
                    panic!("missing {expected_remaining}% window line in {status_out:?}")
                });
            let mark = reset_mark_pos(window_line).unwrap_or_else(|| {
                panic!(
                    "openusage status must show unconfirmed-reset mark for reset_state=due ({expected_state}): {status_out:?}"
                )
            });
            if let Some(stale_pos) = window_line.find("Stale") {
                assert!(
                    mark < stale_pos,
                    "openusage status must show unconfirmed-reset mark ahead of Stale: {window_line:?}"
                );
            }
            assert!(!window_line.contains("Fast burn") && !window_line.contains("projected"));
        }

        let control_status = assert_ok_text(
            home.path(),
            &clock,
            &["status", "--profile", &control.profile_id],
        );
        assert!(
            reset_mark_pos(&control_status).is_none(),
            "{control_status:?}"
        );
        assert!(!control_status.contains("Stale"), "{control_status:?}");
        assert_eq!(workspace_snapshot(&workspace), before);
    }

    #[test]
    fn overdue_reset_mark_precedes_stale_in_statusline() {
        // H2 / OU-QUOTA-015: whenever reset_state == "due", `openusage statusline` must display
        // the unconfirmed-reset mark ahead of `Stale` (or in place of it), while staying one line
        // and suppressing pace details.
        let home = tempfile::tempdir().unwrap();
        let (workspace, clock, cases, control) = seed_overdue_reset_workspace(home.path());
        let before = workspace_snapshot(&workspace);

        for (binding, expected_state, expected_remaining) in &cases {
            let line_out = assert_ok_text(
                home.path(),
                &clock,
                &["statusline", "--profile", &binding.profile_id],
            );
            assert_eq!(line_out.lines().count(), 1, "{line_out:?}");
            let line_mark = reset_mark_pos(&line_out).unwrap_or_else(|| {
                panic!(
                    "openusage statusline must show unconfirmed-reset mark for reset_state=due ({expected_state}): {line_out:?}"
                )
            });
            if let Some(stale_pos) = line_out.find("Stale") {
                assert!(
                    line_mark < stale_pos,
                    "openusage statusline must show unconfirmed-reset mark ahead of Stale: {line_out:?}"
                );
            }
            assert!(line_out.contains(&format!("{expected_remaining}%")));
            assert!(!line_out.contains("Fast burn") && !line_out.contains("projected"));
        }

        let control_line = assert_ok_text(
            home.path(),
            &clock,
            &["statusline", "--profile", &control.profile_id],
        );
        assert!(reset_mark_pos(&control_line).is_none(), "{control_line:?}");
        assert!(!control_line.contains("Stale"), "{control_line:?}");
        assert_eq!(workspace_snapshot(&workspace), before);
    }
}
