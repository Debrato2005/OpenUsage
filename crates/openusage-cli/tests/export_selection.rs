//! OU-UI-011 / AT-31. Drive the production CLI against a private encrypted workspace.
#![cfg(target_os = "linux")]
use openusage_locallogs::{AgentPeriod, TokenDetails, UsagePeriod};
use openusage_storage::{
    ActivitySourceKind, GroupedLocalScan, LogConsent, ProfileAuthMode, ProfileBinding,
    ProfileBindingInput, ProfileConnectionState, ProfileIdentityEvidence, ProfileProvider,
    QuotaLimit, QuotaReading, QuotaWindow, Storage,
};
use serde_json::Value;
use std::{collections::BTreeSet, fs, os::unix::fs::PermissionsExt, path::Path, process::Command};
mod evidence {
    use openusage_storage as storage;
    include!("../../../tests/support/reading_evidence.rs");
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Account {
    n: u32,
    tool: &'static str,
    label: &'static str,
    percent: u8,
    tokens: &'static str,
    adapter: &'static str,
}
const CODEX: Account = Account {
    n: 1,
    tool: "codex",
    label: "Amber Canary",
    percent: 35,
    tokens: "400",
    adapter: "codex_app_server",
};
const OTHER: Account = Account {
    n: 2,
    label: "Blue Canary",
    ..CODEX
};
const CLAUDE: Account = Account {
    n: 3,
    tool: "claude",
    label: "Violet Canary",
    percent: 40,
    tokens: "900",
    adapter: "claude_status_line",
};
const ACCOUNTS: [Account; 2] = [CODEX, CLAUDE];
fn uuid(n: u32) -> String {
    format!("6c000000-0000-4000-8000-{n:012}")
}
impl Account {
    fn email(self) -> String {
        if self == CLAUDE {
            format!("claude-{}@local.invalid", uuid(self.n))
        } else {
            format!("canary-{}@example.invalid", self.n)
        }
    }
    fn seed(self, db: &mut Storage) {
        let (provider, auth, version) = if self == CLAUDE {
            (
                ProfileProvider::Claude,
                ProfileAuthMode::StatusLine,
                "statusLine",
            )
        } else {
            (
                ProfileProvider::Codex,
                ProfileAuthMode::DeviceCode,
                "0.163.0",
            )
        };
        let profile_id = uuid(self.n);
        let home_reference = uuid(1000 + self.n);
        let binding_id = uuid(2000 + self.n);
        db.create_profile_for(&profile_id, self.label, &home_reference, provider, auth)
            .unwrap();
        db.record_profile_connection(
            &profile_id,
            &home_reference,
            ProfileConnectionState::Connected,
        )
        .unwrap();
        let evidence = ProfileIdentityEvidence {
            email: self.email(),
            plan: Some("Pro".into()),
        };
        let observed = "2026-12-19T02:58:00.000Z";
        let association = ProfileBindingInput {
            profile_id: profile_id.clone(),
            expected_home_reference: home_reference.clone(),
            expected_previous_binding_id: None,
            new_binding_id: binding_id.clone(),
            evidence: evidence.clone(),
            observed_at_utc: observed.into(),
        };
        db.accept_quota(
            evidence::quota(QuotaReading {
                run_id: uuid(10000 + self.n),
                binding: ProfileBinding {
                    profile_id,
                    home_reference,
                    binding_id,
                },
                identity_evidence: evidence,
                provider_version: version.into(),
                source_kind: ActivitySourceKind::TestFixture,
                started_at_utc: observed.into(),
                observed_at_utc: observed.into(),
                completed_at_utc: observed.into(),
                limits: vec![QuotaLimit {
                    limit_id: self.tool.into(),
                    limit_name: None,
                    primary: Some(QuotaWindow {
                        used_percent: self.percent,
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
}

fn workspace(peer: bool) -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    let home = dir.path();
    assert!(home.is_absolute());
    let workspace = home.join("data/app.openusage.desktop/workspace");
    for path in [
        home.to_owned(),
        workspace.clone(),
        home.join("config/app.openusage.desktop"),
        home.join("out"),
    ] {
        fs::create_dir_all(&path).unwrap();
        fs::set_permissions(path, fs::Permissions::from_mode(0o700)).unwrap();
    }
    let key = [0x6c; 32];
    let file = workspace.join(openusage_keys::KEY_FILE);
    fs::write(&file, key).unwrap();
    fs::set_permissions(file, fs::Permissions::from_mode(0o600)).unwrap();
    let mut db = Storage::create(&workspace.join("openusage.db"), &key).unwrap();
    let clock = "2026-12-19T03:00:00.000Z";
    for account in ACCOUNTS {
        account.seed(&mut db);
        let tool = account.tool;
        let src = db
            .set_log_source(
                tool,
                &format!("/srv/synthetic/{tool}"),
                LogConsent::Granted,
                clock,
            )
            .unwrap()
            .id;
        db.save_grouped_local_scan(&GroupedLocalScan {
            tool,
            source_ids: &[src],
            time_zone: Some("UTC"),
            scanner_version: "20.0.48",
            observed_at_utc: clock,
            periods: &[AgentPeriod {
                period: UsagePeriod::Day("2026-12-19".into()),
                total_tokens: account.tokens.parse().unwrap(),
                details: TokenDetails::default(),
                estimated_value_micros: None,
                models: vec![],
            }],
            sessions: Some(&[]),
        })
        .unwrap();
    }
    if peer {
        OTHER.seed(&mut db);
    }
    dir
}

fn private(output: &str, allowed: Option<Account>) {
    for a in [CODEX, OTHER, CLAUDE] {
        for offset in [1000, 2000, 10000] {
            assert!(
                !output.contains(&uuid(offset + a.n)),
                "disclosed internal UUID"
            );
        }
        if Some(a) != allowed {
            for secret in [uuid(a.n), a.label.into(), a.email()] {
                assert!(!output.contains(&secret), "disclosed {secret}");
            }
        }
    }
    assert!(!output.contains(&CLAUDE.email()));
}

#[derive(Clone, Copy, Debug)]
struct Selection {
    profile: Option<Account>,
    provider: Option<Account>,
    identifiers: bool,
}
impl Selection {
    fn run(self, home: &Path, preview: bool, json: bool) -> Option<String> {
        let out = home.join("out/result.json");
        let mut cmd = Command::new(env!("CARGO_BIN_EXE_openusage"));
        cmd.current_dir(home)
            .env_clear()
            .env("HOME", home)
            .env("PATH", "/nonexistent")
            .env("TZ", "UTC")
            .env("XDG_DATA_HOME", home.join("data"))
            .env("XDG_CONFIG_HOME", home.join("config"))
            .env("XDG_CACHE_HOME", home.join("cache"))
            .args(["export", "--scope", "all", "--format", "json", "--output"])
            .arg(&out);
        if let Some(p) = self.profile {
            cmd.arg("--profile").arg(uuid(p.n));
        }
        if let Some(p) = self.provider {
            cmd.args(["--provider", p.tool]);
        }
        if self.identifiers {
            cmd.arg("--include-identifiers");
        }
        if json {
            cmd.arg("--json");
        }
        let result = cmd
            .arg(if preview { "--preview" } else { "--yes" })
            .output()
            .unwrap();
        let stdout = String::from_utf8(result.stdout).unwrap();
        let stderr = String::from_utf8(result.stderr).unwrap();
        if preview || !result.status.success() {
            assert_eq!(
                fs::read_dir(home.join("out")).unwrap().count(),
                0,
                "{self:?}"
            );
        }
        if !result.status.success() {
            assert!(
                matches!((self.profile,self.provider),(Some(a),Some(b)) if a!=b),
                "{self:?} {stdout} {stderr}"
            );
            assert_eq!(result.status.code(), Some(2), "{stdout} {stderr}");
            private(&stdout, None);
            let supplied_id = uuid(self.profile.unwrap().n);
            assert!(!stderr.contains(&CLAUDE.email()));
            private(&stderr.replace(&supplied_id, ""), None);
            if json {
                assert_eq!(parse(&stdout)["error"]["code"], "usage");
            } else {
                assert!(stderr.contains("(usage)"));
            }
            return None;
        }
        assert!(stderr.is_empty(), "{stderr}");
        let allowed = self
            .identifiers
            .then_some(self.profile.or(self.provider))
            .flatten();
        private(&stdout, allowed);
        if preview {
            return Some(stdout);
        }
        let file = fs::read_to_string(&out).unwrap();
        fs::remove_file(out).unwrap();
        private(&file, allowed);
        Some(file)
    }
}
fn parse(s: &str) -> Value {
    serde_json::from_str(s).unwrap()
}

fn control(home: &Path, a: Account, identifiers: bool) -> Value {
    let selection = Selection {
        profile: None,
        provider: Some(a),
        identifiers,
    };
    let doc = parse(&selection.run(home, false, false).unwrap());
    let s = &doc["selection"];
    assert_eq!(s["profileCount"], 1);
    assert_eq!(s["identifiersIncluded"], identifiers);
    assert_eq!(s["providers"], serde_json::json!([a.tool]));
    let rows = doc["readings"].as_array().unwrap();
    assert!(rows.iter().any(|r| r["metric"] == "used_percent"
        && r["value"] == a.percent.to_string()
        && r["adapter_id"] == a.adapter
        && r["unit"] == "percent"));
    for r in rows {
        assert!(r["adapter_id"].is_null() || r["adapter_id"] == a.adapter);
        if identifiers {
            assert_eq!(r["profile_id"], uuid(a.n));
            assert_eq!(r["profile_label"], a.label);
            assert!(r["email"].is_null() || r["email"] == a.email());
        } else {
            for field in ["profile_id", "profile_label", "email"] {
                assert_eq!(r.get(field), Some(&Value::Null));
            }
        }
    }
    if identifiers && a == CODEX {
        assert!(rows.iter().any(|r| r["email"] == a.email()));
    }
    let local = doc["localUsage"].as_array().unwrap();
    assert!(local.iter().all(|r| r["tool"] == a.tool));
    assert!(
        local.iter().any(|r| r["metric"] == "total_tokens"
            && r["value"] == a.tokens
            && r["unit"] == "tokens")
    );
    doc
}

#[test]
fn matching_filters_preserve_provider_only_rows_and_redaction() {
    let dir = workspace(false);
    for a in ACCOUNTS {
        for identifiers in [false, true] {
            let expected = control(dir.path(), a, identifiers);
            let matched = Selection {
                profile: Some(a),
                provider: Some(a),
                identifiers,
            };
            let doc = parse(&matched.run(dir.path(), false, false).unwrap());
            for field in ["readings", "localUsage"] {
                assert_eq!(doc[field], expected[field]);
            }
            assert_eq!(
                doc["selection"]["providers"],
                expected["selection"]["providers"]
            );
            assert_eq!(doc["selection"]["identifiersIncluded"], identifiers);
        }
    }
}

fn mentions(text: &str, tool: &str) -> bool {
    text.split(|c: char| !c.is_ascii_alphanumeric())
        .any(|word| word.eq_ignore_ascii_case(tool))
}

fn journey(home: &Path, choice: Selection) {
    let json = choice.run(home, true, true);
    let text = choice.run(home, true, false);
    let file = choice.run(home, false, false);
    assert_eq!(json.is_some(), file.is_some(), "{choice:?}");
    assert_eq!(text.is_some(), file.is_some(), "{choice:?}");
    let Some(file) = file else { return };
    let doc = parse(&file);
    let preview = parse(&json.unwrap());
    let text = text.unwrap();
    let selection = &doc["selection"];
    let rows = doc["readings"].as_array().unwrap();
    let local = doc["localUsage"].as_array().unwrap();
    let profiles = usize::from(!rows.is_empty());
    assert_eq!(preview["profileCount"], profiles);
    assert_eq!(selection["profileCount"], profiles);
    assert_eq!(preview["rowCount"], rows.len() + local.len());
    assert_eq!(
        preview["redactions"]["identifiersIncluded"],
        choice.identifiers
    );
    assert_eq!(selection["identifiersIncluded"], choice.identifiers);
    let account = choice.profile.or(choice.provider).unwrap();
    let conflict = choice.provider.is_some_and(|p| p != account);
    if !conflict {
        assert!(!rows.is_empty() && !local.is_empty());
    }
    let mut represented = BTreeSet::new();
    if !rows.is_empty() {
        assert_eq!(
            doc["readings"],
            control(home, account, choice.identifiers)["readings"]
        );
        represented.insert(account.tool);
    }
    if !local.is_empty() {
        let mut checked = 0;
        for a in ACCOUNTS {
            if choice.provider.is_some_and(|p| p != a) {
                continue;
            }
            let actual: Vec<_> = local
                .iter()
                .filter(|r| r["tool"] == a.tool)
                .cloned()
                .collect();
            let expected = control(home, a, choice.identifiers);
            assert_eq!(&actual, expected["localUsage"].as_array().unwrap());
            checked += actual.len();
            represented.insert(a.tool);
        }
        assert_eq!(checked, local.len(), "unexpected local provider");
    }
    let providers = selection["providers"].as_array().unwrap();
    let declared: BTreeSet<_> = providers.iter().map(|v| v.as_str().unwrap()).collect();
    assert_eq!(declared, represented, "selection.providers for {choice:?}");
    assert_eq!(providers.len(), declared.len());
    let mut summary = preview;
    summary.as_object_mut().unwrap().remove("destination");
    let summary = summary.to_string();
    let text = text.replace(home.to_str().unwrap(), "");
    for a in ACCOUNTS {
        let included = represented.contains(a.tool);
        if included || !conflict {
            for (route, body) in [("JSON preview", &summary), ("text preview", &text)] {
                assert_eq!(
                    mentions(body, a.tool),
                    included,
                    "{route} must describe {} presence for {choice:?}: {body}",
                    a.tool
                );
            }
        }
    }
}

macro_rules! scope_case {
    ($name:ident, $profile:expr, $provider:expr, $ids:expr) => {
        #[test]
        fn $name() {
            let dir = workspace(false);
            journey(
                dir.path(),
                Selection {
                    profile: $profile,
                    provider: $provider,
                    identifiers: $ids,
                },
            );
        }
    };
}
scope_case!(
    codex_profile_claude_provider,
    Some(CODEX),
    Some(CLAUDE),
    false
);
scope_case!(
    codex_profile_claude_provider_opt_in,
    Some(CODEX),
    Some(CLAUDE),
    true
);
scope_case!(codex_profile_only, Some(CODEX), None, false);
scope_case!(codex_profile_only_opt_in, Some(CODEX), None, true);
scope_case!(codex_provider_only, None, Some(CODEX), false);
scope_case!(codex_provider_only_opt_in, None, Some(CODEX), true);
scope_case!(codex_matching, Some(CODEX), Some(CODEX), false);
scope_case!(codex_matching_opt_in, Some(CODEX), Some(CODEX), true);
scope_case!(
    claude_profile_codex_provider,
    Some(CLAUDE),
    Some(CODEX),
    false
);
scope_case!(
    claude_profile_codex_provider_opt_in,
    Some(CLAUDE),
    Some(CODEX),
    true
);
scope_case!(claude_profile_only, Some(CLAUDE), None, false);
scope_case!(claude_profile_only_opt_in, Some(CLAUDE), None, true);
scope_case!(claude_provider_only, None, Some(CLAUDE), false);
scope_case!(claude_provider_only_opt_in, None, Some(CLAUDE), true);
scope_case!(claude_matching, Some(CLAUDE), Some(CLAUDE), false);
scope_case!(claude_matching_opt_in, Some(CLAUDE), Some(CLAUDE), true);

fn distinguish(json: bool, identifiers: bool) {
    let dir = workspace(true);
    let show = |account| {
        let choice = Selection {
            profile: Some(account),
            provider: None,
            identifiers,
        };
        let output = choice.run(dir.path(), true, json).unwrap();
        if json {
            let p = parse(&output);
            assert_eq!(p["profileCount"], 1);
            assert_eq!(p["redactions"]["identifiersIncluded"], identifiers);
        }
        output
    };
    let first = show(CODEX);
    let second = show(OTHER);
    assert_eq!(
        first,
        show(CODEX),
        "same selection must remain identifiable"
    );
    assert_ne!(
        first, second,
        "same provider, counts, period, redactions and destination, different selected accounts"
    );
}
#[test]
fn json_distinguishes_redacted_accounts() {
    distinguish(true, false);
}
#[test]
fn text_distinguishes_redacted_accounts() {
    distinguish(false, false);
}
#[test]
fn json_distinguishes_opted_in_accounts() {
    distinguish(true, true);
}
#[test]
fn text_distinguishes_opted_in_accounts() {
    distinguish(false, true);
}
