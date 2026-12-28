//! OU-SEC-018 / AT-31. Exercise the production Linux CSV writer under a file limit.
#![cfg(target_os = "linux")]

use openusage_locallogs::{AgentPeriod, TokenDetails, UsagePeriod};
use openusage_storage::{
    ActivitySourceKind, GroupedLocalScan, LogConsent, ProfileBinding, ProfileBindingInput,
    ProfileConnectionState, ProfileIdentityEvidence, QuotaLimit, QuotaReading, QuotaWindow,
    Storage,
};
use std::{
    collections::BTreeMap, ffi::OsString, fs, os::unix::fs::PermissionsExt, path::Path,
    process::Command,
};
mod evidence {
    use openusage_storage as storage;
    include!("../../../tests/support/reading_evidence.rs");
}

fn seed(home: &Path, scope: &str) {
    let workspace = home.join("data/app.openusage.desktop/workspace");
    for path in [
        home.to_owned(),
        workspace.clone(),
        home.join("config/app.openusage.desktop"),
        home.join("out"),
        home.join("tmp"),
    ] {
        fs::create_dir_all(&path).unwrap();
        fs::set_permissions(path, fs::Permissions::from_mode(0o700)).unwrap();
    }
    let key = [0x6c; 32];
    let file = workspace.join(openusage_keys::KEY_FILE);
    fs::write(&file, key).unwrap();
    fs::set_permissions(file, fs::Permissions::from_mode(0o600)).unwrap();
    let mut db = Storage::create(&workspace.join("openusage.db"), &key).unwrap();
    let observed = "2026-12-19T02:58:00.000Z";
    if scope == "local" {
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
            periods: &[AgentPeriod {
                period: UsagePeriod::Day("2026-12-19".into()),
                total_tokens: 400,
                details: TokenDetails::default(),
                estimated_value_micros: None,
                models: vec![],
            }],
            sessions: Some(&[]),
        })
        .unwrap();
        return;
    }
    let uuid = |n: u32| format!("6c000000-0000-4000-8000-{n:012}");
    let binding = ProfileBinding {
        profile_id: uuid(1),
        home_reference: uuid(2),
        binding_id: uuid(3),
    };
    db.create_profile(&binding.profile_id, "Synthetic", &binding.home_reference)
        .unwrap();
    db.record_profile_connection(
        &binding.profile_id,
        &binding.home_reference,
        ProfileConnectionState::Connected,
    )
    .unwrap();
    let identity = ProfileIdentityEvidence {
        email: "csv@example.invalid".into(),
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
            binding,
            identity_evidence: identity,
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
}

// A single-threaded launcher keeps signal dispositions and rlimits out of the Rust harness.
// Setup, exec and timeout failures must fail the test independently of the CLI status.
const LAUNCH: &str = r#"
import resource, signal, subprocess, sys
limit = int(sys.argv[1])
def setup():
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    if limit:
        resource.setrlimit(resource.RLIMIT_FSIZE, (limit, limit))
        signal.signal(signal.SIGXFSZ, signal.SIG_IGN if sys.argv[2] == 'ignore' else signal.SIG_DFL)
result = subprocess.run(sys.argv[3:], preexec_fn=setup, capture_output=True, timeout=30)
print(result.returncode)
sys.stderr.buffer.write(result.stderr)
"#;

fn export(home: &Path, scope: &str, overwrite: bool, limit: usize, disposition: &str) {
    let mut cmd = Command::new("/usr/bin/python3");
    cmd.current_dir(home)
        .env_clear()
        .env("HOME", home)
        .env("PATH", "/nonexistent")
        .env("TZ", "UTC")
        .env("TMPDIR", home.join("tmp"))
        .env("XDG_DATA_HOME", home.join("data"))
        .env("XDG_CONFIG_HOME", home.join("config"))
        .env("XDG_CACHE_HOME", home.join("cache"))
        .env("XDG_RUNTIME_DIR", home)
        .env(
            "DBUS_SESSION_BUS_ADDRESS",
            format!("unix:path={}", home.join("absent").display()),
        )
        .args([
            "-I",
            "-S",
            "-c",
            LAUNCH,
            &limit.to_string(),
            disposition,
            env!("CARGO_BIN_EXE_openusage"),
            "export",
            "--format",
            "csv",
            "--scope",
            scope,
            "--yes",
            "--output",
        ])
        .arg(home.join("out/result.csv"));
    if overwrite {
        cmd.arg("--overwrite");
    }
    let result = cmd.output().unwrap();
    assert!(result.status.success(), "{result:?}");
    let code: i32 = std::str::from_utf8(&result.stdout)
        .unwrap()
        .trim()
        .parse()
        .unwrap();
    assert_eq!(code == 0, limit == 0, "{result:?}");
}

fn files(dir: &Path) -> BTreeMap<OsString, Vec<u8>> {
    fs::read_dir(dir)
        .unwrap()
        .map(|entry| {
            let entry = entry.unwrap();
            assert!(entry.file_type().unwrap().is_file());
            (entry.file_name(), fs::read(entry.path()).unwrap())
        })
        .collect()
}

fn exercise(scope: &str, overwrite: bool, disposition: &str) {
    let root = tempfile::tempdir().unwrap();
    let home = root.path();
    seed(home, scope);
    let out = home.join("out");
    let dest = out.join("result.csv");
    fs::write(out.join(".openusage-export-Ab12Cd.tmp"), b"unrelated").unwrap();
    fs::write(out.join("other.csv"), b"keep").unwrap();
    if overwrite {
        fs::write(&dest, b"original").unwrap();
    }
    let before = files(&out);
    export(home, scope, overwrite, 0, disposition);
    let baseline = fs::read_to_string(&dest).unwrap();
    let marker = if scope == "local" {
        r#""total_tokens","400""#
    } else {
        r#""quota_summary""#
    };
    assert!(baseline.contains(marker));
    let limit = baseline.len() / 2;
    assert!(limit > baseline.lines().next().unwrap().len());
    let mut expected = before.clone();
    expected.insert("result.csv".into(), baseline.into_bytes());
    assert!(files(&out) == expected);
    if overwrite {
        fs::write(&dest, b"original").unwrap();
    } else {
        fs::remove_file(&dest).unwrap();
    }

    export(home, scope, overwrite, limit, disposition);
    let failed = files(&out);
    let tmp_failed = files(&home.join("tmp"));
    export(home, scope, overwrite, 0, disposition);
    let retried = files(&out);
    let tmp_retried = files(&home.join("tmp"));
    assert!(
        failed == before && retried == expected && tmp_failed.is_empty() && tmp_retried.is_empty(),
        "after failure: {:?}, tmp {:?}, after retry: {:?}, tmp {:?}, destination preserved: {}, retry matches: {}",
        failed.keys(),
        tmp_failed.keys(),
        retried.keys(),
        tmp_retried.keys(),
        failed.get(dest.file_name().unwrap()) == before.get(dest.file_name().unwrap()),
        retried.get(dest.file_name().unwrap()) == expected.get(dest.file_name().unwrap())
    );
}

macro_rules! case {
    ($name:ident, $scope:literal, $overwrite:literal, $signal:literal) => {
        #[test]
        fn $name() {
            exercise($scope, $overwrite, $signal);
        }
    };
}
case!(readings_create_default, "readings", false, "default");
case!(readings_create_ignore, "readings", false, "ignore");
case!(readings_overwrite_default, "readings", true, "default");
case!(readings_overwrite_ignore, "readings", true, "ignore");
case!(local_create_default, "local", false, "default");
case!(local_create_ignore, "local", false, "ignore");
case!(local_overwrite_default, "local", true, "default");
case!(local_overwrite_ignore, "local", true, "ignore");
