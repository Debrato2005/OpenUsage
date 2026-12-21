//! Slice 3a. OU-FLEET-005, OU-FLEET-006, OU-SRC-001–010, AT-61, AT-141 record part.
//! SC-048 route table, SC-049 Antigravity rule, SC-050 kept provider routes.
//!
//! `openusage capabilities --json` prints the one capability record that the desktop,
//! the CLI and approved web views share. Contract, schema version 1:
//!
//! ```text
//! { "schemaVersion": 1,
//!   "providers": [ {
//!     "id": "codex", "name": "Codex",
//!     "quotaRoute": "sign_in" | "status_line" | "provider_cli" | "user_key" | "none",
//!     "logSources": ["codex"],                      // ids from tools.json, may be empty
//!     "adapters": [ {
//!       "id": "codex-app-server", "contractVersion": 1, "provider": "codex", "tool": "Codex CLI",
//!       "level": "official" | "unofficial" | "local_log",
//!       "metrics": ["quota", ...], "signIn": "sign_in" | "status_line" | "provider_cli" | "user_key" | "none",
//!       "hosts": ["api.example.com"], "folders": ["..."], "commands": ["codex"],
//!       "fingerprints": ["..."], "tolerances": { ... },
//!       "schedule": "interval" | "manual" | "passive" | "local_scan",
//!       "intervalFloorMinutes": 1..=60 for interval and manual, null for passive and local_scan,
//!       "document": "https://...",                  // required for official
//!       "termsReview": { "date": "YYYY-MM-DD", "url": "https://...", "result": "permitted" }, // required for unofficial
//!       "defaultEnabled": true | false } ],
//!     "capabilities": { "quota" | "balance" | "activity" | "cost" | "history" | "signIn":
//!       { "state": "available", "adapter": "<adapter id>", "level": "...", "interface": "...",
//!         "accountScope": "...", "authentication": "...", "terms": "https://...", "version": "...",
//!         "platforms": ["linux", ...], "fields": ["..."], "acceptance": "real_account" | "fixture",
//!         "mark": null | "Unverified" }
//!       | { "state": "not_available" | "unsupported", "reason": "<code>", "detail": "<sentence>",
//!           "evidence": "https://... or a docs/ path in this repository" } } } ] }
//! ```
#![cfg(target_os = "linux")]
use serde_json::Value;
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    path::{Path, PathBuf},
    process::Command,
};

const CAPABILITIES: [&str; 6] = ["quota", "balance", "activity", "cost", "history", "signIn"];
const ROUTES: [&str; 5] = ["sign_in", "status_line", "provider_cli", "user_key", "none"];
const NOT_AVAILABLE_REASONS: [&str; 7] = [
    "cookie_only",
    "borrowed_credentials",
    "no_documented_interface",
    "terms_forbid",
    "provider_does_not_supply",
    "excluded_scope",
    "provider_requested_disable",
];

/// OU-FLEET-005 names these providers. The bundled log sources come from tools.json.
const NAMED: [&str; 20] = [
    "codex",
    "claude-code",
    "gemini-cli",
    "antigravity",
    "cursor",
    "github-copilot",
    "opencode",
    "grok",
    "kimi",
    "glm",
    "minimax",
    "qwen",
    "mistral",
    "openrouter",
    "deepseek",
    "muse",
    "droid",
    "windsurf",
    "kiro",
    "cline",
];

fn repository() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn cli(home: &Path) -> Command {
    let mut cmd = Command::new(env!("CARGO_BIN_EXE_openusage"));
    cmd.env_clear()
        .current_dir(home)
        .env("HOME", home)
        .env("PATH", "/nonexistent")
        .env("TZ", "UTC")
        .env("LC_ALL", "C.UTF-8")
        .env("CLAUDE_CONFIG_DIR", home.join(".claude"))
        .env("XDG_DATA_HOME", home.join("data"))
        .env("XDG_CONFIG_HOME", home.join("config"))
        .env("XDG_CACHE_HOME", home.join("cache"));
    cmd
}

fn record_from(home: &Path) -> (Value, Vec<u8>) {
    let output = cli(home).args(["capabilities", "--json"]).output().unwrap();
    assert!(
        output.status.success(),
        "capabilities --json exit {:?}: {}",
        output.status.code(),
        String::from_utf8_lossy(&output.stderr)
    );
    let json: Value =
        serde_json::from_slice(&output.stdout).expect("capabilities --json prints JSON");
    (json, output.stdout)
}

fn record() -> Value {
    let home = tempfile::tempdir().unwrap();
    record_from(home.path()).0
}

fn providers(record: &Value) -> BTreeMap<String, Value> {
    let list = record["providers"]
        .as_array()
        .expect("providers is an array");
    let mut map = BTreeMap::new();
    for provider in list {
        let id = provider["id"].as_str().expect("provider id").to_owned();
        assert!(
            map.insert(id.clone(), provider.clone()).is_none(),
            "duplicate provider {id}"
        );
    }
    map
}

fn text(value: &Value, field: &str, context: &str) -> String {
    let text = value[field]
        .as_str()
        .unwrap_or_else(|| panic!("{context}: {field} is not a string"));
    assert!(!text.trim().is_empty(), "{context}: {field} is empty");
    text.to_owned()
}

fn https(value: &str, context: &str) {
    assert!(
        value.starts_with("https://") && value.len() > "https://".len() + 3,
        "{context}: {value} is not an https URL"
    );
}

fn catalog_ids() -> BTreeSet<String> {
    let path = repository().join("crates/openusage-locallogs/sources/tools.json");
    let catalog: Value = serde_json::from_str(&fs::read_to_string(path).unwrap()).unwrap();
    let tools = catalog.get("tools").unwrap_or(&catalog);
    match tools {
        Value::Object(map) => map.keys().cloned().collect(),
        Value::Array(list) => list
            .iter()
            .map(|t| t["id"].as_str().unwrap().to_owned())
            .collect(),
        _ => panic!("unexpected tools.json shape"),
    }
}

fn adapters(provider: &Value) -> BTreeMap<String, Value> {
    let mut map = BTreeMap::new();
    for adapter in provider["adapters"]
        .as_array()
        .expect("adapters is an array")
    {
        let id = adapter["id"].as_str().expect("adapter id").to_owned();
        assert!(
            map.insert(id.clone(), adapter.clone()).is_none(),
            "duplicate adapter {id}"
        );
    }
    map
}

#[test]
fn record_covers_every_named_provider_and_bundled_log_source_without_setup() {
    let home = tempfile::tempdir().unwrap();
    let (first, bytes) = record_from(home.path());
    assert_eq!(first["schemaVersion"], 1);
    let map = providers(&first);
    for id in NAMED {
        assert!(
            map.contains_key(id),
            "OU-FLEET-005 names {id}, but the record has no row"
        );
    }
    // Each bundled log source belongs to exactly one provider row.
    let mut owners: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for (id, provider) in &map {
        text(provider, "name", id);
        for source in provider["logSources"]
            .as_array()
            .expect("logSources is an array")
        {
            owners
                .entry(source.as_str().unwrap().to_owned())
                .or_default()
                .push(id.clone());
        }
    }
    for source in catalog_ids() {
        assert_eq!(
            owners.get(&source).map(Vec::len),
            Some(1),
            "bundled log source {source} needs exactly one provider row, found {:?}",
            owners.get(&source)
        );
    }
    // One record: a second run is byte-identical, and the command writes nothing.
    let (_, again) = record_from(home.path());
    assert_eq!(bytes, again, "the record changes between two runs");
    let left: Vec<_> = fs::read_dir(home.path())
        .unwrap()
        .map(|e| e.unwrap().file_name())
        .collect();
    assert!(
        left.is_empty(),
        "capabilities wrote into the home: {left:?}"
    );
}

#[test]
fn every_capability_has_source_evidence_or_a_specific_reason() {
    let record = record();
    for (id, provider) in providers(&record) {
        let own = adapters(&provider);
        let caps = provider["capabilities"]
            .as_object()
            .unwrap_or_else(|| panic!("{id}: capabilities"));
        let names: BTreeSet<_> = caps.keys().map(String::as_str).collect();
        assert_eq!(
            names,
            CAPABILITIES.into_iter().collect(),
            "{id}: capability names"
        );
        for name in CAPABILITIES {
            let cap = &caps[name];
            let context = format!("{id}.{name}");
            match cap["state"].as_str() {
                Some("available") => {
                    let adapter = text(cap, "adapter", &context);
                    let manifest = own.get(&adapter).unwrap_or_else(|| {
                        panic!("{context}: adapter {adapter} is not one of {id}'s adapters")
                    });
                    assert!(
                        manifest["metrics"]
                            .as_array()
                            .is_some_and(|m| m.iter().any(|v| v == name)),
                        "{context}: adapter {adapter} does not declare the {name} metric"
                    );
                    // Never use one tool's adapter to infer another tool's results.
                    assert_eq!(
                        manifest["provider"],
                        id.as_str(),
                        "{context}: adapter belongs to another provider"
                    );
                    let level = text(cap, "level", &context);
                    assert_eq!(
                        manifest["level"],
                        level.as_str(),
                        "{context}: level differs from the adapter"
                    );
                    for field in ["interface", "accountScope", "authentication", "version"] {
                        text(cap, field, &context);
                    }
                    https(&text(cap, "terms", &context), &context);
                    let platforms = cap["platforms"]
                        .as_array()
                        .unwrap_or_else(|| panic!("{context}: platforms"));
                    assert!(
                        platforms.iter().any(|p| p == "linux"),
                        "{context}: the first release ships on Linux"
                    );
                    let fields = cap["fields"]
                        .as_array()
                        .unwrap_or_else(|| panic!("{context}: fields"));
                    assert!(!fields.is_empty(), "{context}: fields is empty");
                    let acceptance = text(cap, "acceptance", &context);
                    assert!(
                        ["real_account", "fixture"].contains(&acceptance.as_str()),
                        "{context}: acceptance {acceptance}"
                    );
                    let mark = &cap["mark"];
                    if level != "official" && acceptance != "real_account" {
                        assert_eq!(
                            mark, "Unverified",
                            "{context}: an untested {level} source keeps the Unverified mark"
                        );
                    } else {
                        assert!(
                            mark.is_null() || mark == "Unverified",
                            "{context}: mark {mark}"
                        );
                    }
                    // A local log never becomes a quota or balance integration.
                    if level == "local_log" {
                        assert!(
                            !["quota", "balance", "signIn"].contains(&name),
                            "{context}: local log promoted"
                        );
                    }
                }
                Some("not_available") | Some("unsupported") => {
                    let reason = text(cap, "reason", &context);
                    assert!(
                        NOT_AVAILABLE_REASONS.contains(&reason.as_str()),
                        "{context}: reason {reason}"
                    );
                    let detail = text(cap, "detail", &context);
                    assert!(
                        detail.split_whitespace().count() >= 4,
                        "{context}: detail is not specific: {detail}"
                    );
                    let evidence = text(cap, "evidence", &context);
                    if evidence.starts_with("docs/") {
                        let path = evidence.split('#').next().unwrap();
                        assert!(
                            repository().join(path).is_file(),
                            "{context}: evidence {path} does not exist"
                        );
                    } else {
                        https(&evidence, &context);
                    }
                    assert!(
                        cap.get("adapter").is_none_or(Value::is_null),
                        "{context}: an unavailable capability names an adapter"
                    );
                }
                other => panic!("{context}: state {other:?}"),
            }
        }
    }
}

#[test]
fn every_adapter_declares_a_versioned_contract() {
    let record = record();
    let mut seen = BTreeSet::new();
    for (id, provider) in providers(&record) {
        for (adapter_id, adapter) in adapters(&provider) {
            let context = format!("{id}/{adapter_id}");
            assert!(
                seen.insert(adapter_id.clone()),
                "{context}: adapter id used twice"
            );
            assert_eq!(adapter["contractVersion"], 1, "{context}: contractVersion");
            assert_eq!(adapter["provider"], id.as_str(), "{context}: provider");
            text(&adapter, "tool", &context);
            let level = text(&adapter, "level", &context);
            assert!(
                ["official", "unofficial", "local_log"].contains(&level.as_str()),
                "{context}: level {level}"
            );
            let metrics = adapter["metrics"]
                .as_array()
                .unwrap_or_else(|| panic!("{context}: metrics"));
            assert!(!metrics.is_empty(), "{context}: metrics is empty");
            for metric in metrics {
                assert!(
                    CAPABILITIES.contains(&metric.as_str().unwrap()),
                    "{context}: metric {metric}"
                );
            }
            let sign_in = text(&adapter, "signIn", &context);
            assert!(
                ROUTES.contains(&sign_in.as_str()),
                "{context}: signIn {sign_in}"
            );
            let list = |field: &str| -> Vec<String> {
                adapter[field]
                    .as_array()
                    .unwrap_or_else(|| panic!("{context}: {field} is not an array"))
                    .iter()
                    .map(|v| v.as_str().unwrap().to_owned())
                    .collect()
            };
            let (hosts, folders, commands) = (list("hosts"), list("folders"), list("commands"));
            assert!(
                !(hosts.is_empty() && folders.is_empty() && commands.is_empty()),
                "{context}: declares no host, folder or command"
            );
            for host in &hosts {
                let plain = !host.is_empty()
                    && host.chars().all(|c| {
                        c.is_ascii_lowercase() || c.is_ascii_digit() || c == '.' || c == '-'
                    })
                    && host.contains('.')
                    && !host.starts_with('.')
                    && !host.ends_with('.');
                assert!(plain, "{context}: host {host} is not one exact host name");
                assert!(
                    !["localhost", "127.0.0.1"].contains(&host.as_str()),
                    "{context}: a shipped adapter declares a local host"
                );
            }
            for command in &commands {
                assert!(
                    !command.contains('/') && !command.contains(' '),
                    "{context}: command {command}"
                );
            }
            assert!(
                !list("fingerprints").is_empty(),
                "{context}: fingerprints is empty"
            );
            assert!(adapter["tolerances"].is_object(), "{context}: tolerances");
            // OU-MON-002: scheduled and manual provider reads keep an interval floor. Passive
            // capture has no interval. The local log scan keeps its own 10-minute schedule
            // (OU-LOG-028, AT-117).
            let schedule = text(&adapter, "schedule", &context);
            let floor = &adapter["intervalFloorMinutes"];
            match schedule.as_str() {
                "interval" | "manual" => {
                    let floor = floor
                        .as_u64()
                        .unwrap_or_else(|| panic!("{context}: intervalFloorMinutes"));
                    assert!(
                        (1..=60).contains(&floor),
                        "{context}: interval floor {floor}"
                    );
                }
                "passive" | "local_scan" => assert!(
                    floor.is_null(),
                    "{context}: a {schedule} adapter declares no interval floor"
                ),
                other => panic!("{context}: schedule {other}"),
            }
            assert_eq!(
                level == "local_log",
                schedule == "local_scan",
                "{context}: local log adapters, and only they, use the local scan schedule"
            );
            assert_eq!(
                sign_in == "status_line" && level != "local_log",
                schedule == "passive",
                "{context}: passive capture, and only it, is passive"
            );
            let enabled = adapter["defaultEnabled"]
                .as_bool()
                .unwrap_or_else(|| panic!("{context}: defaultEnabled"));
            match level.as_str() {
                "official" => https(&text(&adapter, "document", &context), &context),
                "unofficial" => {
                    assert!(
                        !enabled,
                        "{context}: an Unofficial adapter stays off until the user enables it"
                    );
                    let review = &adapter["termsReview"];
                    assert_eq!(review["result"], "permitted", "{context}: terms review");
                    https(&text(review, "url", &context), &context);
                    let date = text(review, "date", &context);
                    assert!(
                        date.len() == 10
                            && date.as_bytes()[4] == b'-'
                            && date.as_bytes()[7] == b'-',
                        "{context}: review date {date}"
                    );
                }
                _ => {}
            }
        }
    }
}

#[test]
fn quota_routes_follow_the_sc048_table() {
    let map = providers(&record());
    let route = |id: &str| {
        map[id]["quotaRoute"]
            .as_str()
            .unwrap_or_else(|| panic!("{id}: quotaRoute"))
            .to_owned()
    };
    let quota = |id: &str| map[id]["capabilities"]["quota"].clone();
    for (id, provider) in &map {
        assert!(
            ROUTES.contains(&route(id).as_str()),
            "{id}: quotaRoute {}",
            provider["quotaRoute"]
        );
    }
    // Kept for launch (SC-050 item 1).
    for (id, expected) in [
        ("codex", "sign_in"),
        ("github-copilot", "sign_in"),
        ("claude-code", "status_line"),
        ("antigravity", "provider_cli"),
        ("kiro", "provider_cli"),
        ("openrouter", "user_key"),
        ("glm", "user_key"),
        ("deepseek", "user_key"),
        ("kimi", "user_key"),
        ("minimax", "user_key"),
        ("cline", "user_key"),
    ] {
        assert_eq!(route(id), expected, "{id}: SC-048 route");
        let adapters = adapters(&map[id]);
        assert!(
            adapters
                .values()
                .any(|a| a["signIn"] == expected && a["level"] != "local_log"),
            "{id}: no adapter for the {expected} route"
        );
    }
    // None permitted: show Not available with the reason.
    for id in [
        "cursor",
        "grok",
        "opencode",
        "mistral",
        "droid",
        "gemini-cli",
        "qwen",
    ] {
        assert_eq!(route(id), "none", "{id}: SC-048 permits no quota route");
        assert_ne!(
            quota(id)["state"],
            "available",
            "{id}: quota must not be available"
        );
    }
    assert_eq!(quota("gemini-cli")["reason"], "borrowed_credentials");
    assert_eq!(quota("droid")["reason"], "cookie_only");
    // SC-051 owner decision, option 2: no public interface reads the Coding Plan quota with a
    // user key. The quota is Not available with that entry as evidence. Qwen local logs stay.
    let qwen = quota("qwen");
    assert_eq!(qwen["state"], "not_available", "qwen: SC-051 quota state");
    assert_eq!(qwen["reason"], "no_documented_interface");
    assert!(
        qwen["evidence"]
            .as_str()
            .is_some_and(|e| e.starts_with("docs/srs-clarifications.md#sc-051")),
        "qwen: SC-051 evidence, found {}",
        qwen["evidence"]
    );
    // The first release has working sources with real evidence for these rows (§5A.4).
    for id in ["codex", "claude-code"] {
        let quota = quota(id);
        assert_eq!(quota["state"], "available", "{id}: quota");
        assert_eq!(quota["level"], "official", "{id}: level");
    }
    for id in ["codex", "claude-code", "gemini-cli"] {
        assert_eq!(
            map[id]["capabilities"]["activity"]["level"], "local_log",
            "{id}: activity from local logs"
        );
    }
}

#[test]
fn antigravity_refresh_is_manual_and_off_by_default() {
    // SC-049: never schedule agy. §5A.4: Unofficial until a verified fixture and terms review pass.
    let map = providers(&record());
    let antigravity = &map["antigravity"];
    let cli: Vec<_> = adapters(antigravity)
        .into_values()
        .filter(|a| a["signIn"] == "provider_cli")
        .collect();
    assert_eq!(cli.len(), 1, "one Antigravity CLI adapter");
    let adapter = &cli[0];
    assert_eq!(adapter["schedule"], "manual");
    assert_eq!(adapter["commands"], serde_json::json!(["agy"]));
    assert!(
        adapter["hosts"].as_array().unwrap().is_empty(),
        "OpenUsage itself contacts no Antigravity host"
    );
    if adapter["level"] == "unofficial" {
        assert_eq!(adapter["defaultEnabled"], false);
        assert_eq!(antigravity["capabilities"]["quota"]["mark"], "Unverified");
    }
    // No other adapter is manual. Every other provider read runs on the user interval.
    // Passive capture and the local log scan follow every_adapter_declares_a_versioned_contract.
    for (id, provider) in &map {
        for adapter in adapters(provider).values() {
            if adapter["id"] == cli[0]["id"] {
                continue;
            }
            let passive = adapter["level"] == "local_log" || adapter["signIn"] == "status_line";
            if !passive {
                assert_eq!(
                    adapter["schedule"], "interval",
                    "{id}/{}: schedule",
                    adapter["id"]
                );
            }
            assert_ne!(
                adapter["schedule"], "manual",
                "{id}/{}: manual",
                adapter["id"]
            );
        }
    }
    // OU-MON-002: the Claude status line is passive capture.
    assert!(
        adapters(&map["claude-code"])
            .values()
            .any(|a| a["signIn"] == "status_line" && a["schedule"] == "passive"),
        "claude-code: a passive status line adapter"
    );
}

#[test]
fn record_never_carries_a_secret_path_or_personal_field() {
    // AT-59 for the record: no tokens, cookies, emails, prompts, code or full paths.
    let home = tempfile::tempdir().unwrap();
    let (_, bytes) = record_from(home.path());
    let body = String::from_utf8(bytes).unwrap();
    let lower = body.to_ascii_lowercase();
    for needle in [
        home.path().to_str().unwrap(),
        "/home/",
        "/users/",
        "bearer ",
        "set-cookie",
        "@gmail.",
        "\"sk-",
        " sk-",
    ] {
        assert!(
            !lower.contains(&needle.to_ascii_lowercase()),
            "the record contains {needle}"
        );
    }
}
