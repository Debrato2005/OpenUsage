//! Slice 3b. OU-FLEET-005/006, OU-SRC-009, AT-10, AT-13, AT-46, AT-57–59, AT-141.
//! SC-048 route table, SC-049 Antigravity rule, SC-050 item 1, engineering practice rule 21.
//!
//! Each adapter of a kept route has one contract fixture in `tests/contract/adapters/`. The
//! fixture contract is in `tests/contract/adapters/fake-server.mjs`. This test checks each
//! fixture against `openusage capabilities --json` and against its sources. The native journey
//! `tests/native/adapters.mjs` replays the fixtures through the built app.
//!
//! Qwen has no quota route (SC-051 owner decision), so it has no fixture.
#![cfg(target_os = "linux")]
use serde_json::Value;
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    path::{Path, PathBuf},
    process::Command,
};

const COVERED: [&str; 9] = [
    "github-copilot",
    "antigravity",
    "kiro",
    "openrouter",
    "glm",
    "deepseek",
    "kimi",
    "minimax",
    "cline",
];
const SCENARIOS: [&str; 9] = [
    "valid",
    "addedField",
    "canary",
    "missing",
    "changedField",
    "expired",
    "rateLimited",
    "missingMethod",
    "wrongAccount",
];
/// AT-59. The canary scenario of every fixture carries each value in a field that the
/// adapter does not use. The app must never store or show one.
const CANARIES: [&str; 5] = [
    "canary.person.3b@example.com",
    "ou3b-canary-token-5f1e9c",
    "/home/canary3b/private/prompt.txt",
    "OU3B CANARY PROMPT refactor the billing module",
    "fn ou3b_canary_code() {}",
];
/// Rule 21: fixture bodies may be copied only from these sources.
const LICENSES: [&str; 6] = [
    "MIT",
    "Apache-2.0",
    "BSD-2-Clause",
    "BSD-3-Clause",
    "provider document",
    "this repository",
];

fn repository() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn record() -> Value {
    let home = tempfile::tempdir().unwrap();
    let output = Command::new(env!("CARGO_BIN_EXE_openusage"))
        .env_clear()
        .current_dir(home.path())
        .env("HOME", home.path())
        .env("PATH", "/nonexistent")
        .env("TZ", "UTC")
        .env("LC_ALL", "C.UTF-8")
        .env("XDG_DATA_HOME", home.path().join("data"))
        .env("XDG_CONFIG_HOME", home.path().join("config"))
        .env("XDG_CACHE_HOME", home.path().join("cache"))
        .args(["capabilities", "--json"])
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "capabilities --json exit {:?}: {}",
        output.status.code(),
        String::from_utf8_lossy(&output.stderr)
    );
    serde_json::from_slice(&output.stdout).expect("capabilities --json prints JSON")
}

fn fixtures() -> BTreeMap<String, Value> {
    let dir = repository().join("tests/contract/adapters");
    let mut map = BTreeMap::new();
    for entry in fs::read_dir(&dir).unwrap() {
        let path = entry.unwrap().path();
        if path.extension().and_then(|e| e.to_str()) != Some("json") {
            continue;
        }
        let fixture: Value = serde_json::from_str(&fs::read_to_string(&path).unwrap())
            .unwrap_or_else(|e| panic!("{}: {e}", path.display()));
        assert_eq!(fixture["schema"], 1, "{}: schema", path.display());
        let provider = fixture["provider"].as_str().unwrap().to_owned();
        assert!(
            map.insert(provider.clone(), fixture).is_none(),
            "second fixture for {provider}"
        );
    }
    map
}

fn strings(value: &Value) -> BTreeSet<String> {
    value
        .as_array()
        .map(|list| {
            list.iter()
                .map(|v| v.as_str().unwrap().to_owned())
                .collect()
        })
        .unwrap_or_default()
}

fn route_key(request: &Value) -> String {
    format!(
        "{} {}{}",
        request["method"].as_str().unwrap(),
        request["host"].as_str().unwrap(),
        request["path"].as_str().unwrap()
    )
}

fn applicable(scenario: &Value) -> bool {
    scenario.get("notApplicable").is_none()
}

#[test]
fn every_kept_adapter_has_one_fixture_that_matches_the_record() {
    let fixtures = fixtures();
    assert_eq!(
        fixtures.keys().cloned().collect::<BTreeSet<_>>(),
        COVERED.iter().map(|s| s.to_string()).collect(),
        "one fixture for each covered provider and no other"
    );
    let record = record();
    let providers: BTreeMap<_, _> = record["providers"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| (p["id"].as_str().unwrap().to_owned(), p.clone()))
        .collect();
    for (id, fixture) in &fixtures {
        let provider = &providers[id];
        let route = fixture["route"].as_str().unwrap();
        assert_eq!(provider["quotaRoute"], route, "{id}: fixture route");
        let adapters: Vec<_> = provider["adapters"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|a| a["signIn"] == route && a["level"] != "local_log")
            .collect();
        assert_eq!(adapters.len(), 1, "{id}: one {route} adapter");
        let adapter = adapters[0];
        if let Some(command) = fixture.get("command") {
            assert!(
                strings(&adapter["commands"]).contains(command["name"].as_str().unwrap()),
                "{id}: the record declares the command {}",
                command["name"]
            );
            assert!(
                fixture.get("requests").is_none(),
                "{id}: a CLI fixture has no HTTP requests"
            );
        } else {
            let hosts: BTreeSet<_> = fixture["requests"]
                .as_array()
                .unwrap()
                .iter()
                .map(|r| r["host"].as_str().unwrap().to_owned())
                .collect();
            assert_eq!(
                strings(&adapter["hosts"]),
                hosts,
                "{id}: declared hosts (OU-SRC-009)"
            );
        }
        // AT-141: each metric that the valid replay returns is available through this adapter.
        let expect = &fixture["scenarios"]["valid"]["expect"];
        for metric in ["quota", "balance"] {
            if expect[metric].as_array().is_some_and(|l| !l.is_empty()) {
                let cap = &provider["capabilities"][metric];
                assert_eq!(
                    cap["state"], "available",
                    "{id}: the valid replay returns {metric}"
                );
                assert_eq!(
                    cap["adapter"], adapter["id"],
                    "{id}.{metric}: through the {route} adapter"
                );
                assert!(
                    strings(&adapter["metrics"]).contains(metric),
                    "{id}: the {route} adapter declares {metric}"
                );
            }
        }
    }
    // SC-049: OpenUsage itself contacts no Antigravity host and runs only this command.
    assert_eq!(
        fixtures["antigravity"]["command"],
        serde_json::json!({ "name": "agy", "args": ["-p", "/usage", "--output-format", "json"] })
    );
}

#[test]
fn every_fixture_names_a_permitted_source_for_each_scenario() {
    for (id, fixture) in fixtures() {
        let sources = fixture["sources"].as_array().unwrap();
        assert!(!sources.is_empty(), "{id}: sources");
        for source in sources {
            let url = source["url"].as_str().unwrap();
            if let Some(path) = url.strip_prefix("docs/") {
                let file = path.split('#').next().unwrap();
                assert!(
                    repository().join("docs").join(file).is_file(),
                    "{id}: {url}"
                );
            } else {
                assert!(url.starts_with("https://"), "{id}: {url}");
            }
            if url.starts_with("https://github.com/") {
                assert!(
                    url.contains("/blob/")
                        && url.split('/').nth(6).is_some_and(|sha| sha.len() == 40),
                    "{id}: {url} names a fixed commit"
                );
            }
            let license = source["license"].as_str().unwrap();
            assert!(
                LICENSES.contains(&license),
                "{id}: {url} has license {license}"
            );
            for field in ["id", "use"] {
                assert!(
                    !source[field].as_str().unwrap().trim().is_empty(),
                    "{id}: source {field}"
                );
            }
        }
        for name in SCENARIOS {
            let scenario = &fixture["scenarios"][name];
            assert!(scenario.is_object(), "{id}: scenario {name}");
            if applicable(scenario) {
                assert!(
                    !scenario["source"].as_str().unwrap().trim().is_empty(),
                    "{id}/{name}: source"
                );
                assert!(scenario["responses"].is_object(), "{id}/{name}: responses");
                assert!(scenario["expect"].is_object(), "{id}/{name}: expect");
            } else {
                assert!(
                    scenario["notApplicable"].as_str().unwrap().len() > 20,
                    "{id}/{name}: the reason is a sentence"
                );
            }
        }
    }
}

#[test]
fn http_scenarios_answer_only_declared_requests() {
    for (id, fixture) in fixtures() {
        let Some(requests) = fixture["requests"].as_array() else {
            continue;
        };
        let declared: BTreeSet<_> = requests.iter().map(route_key).collect();
        for request in requests {
            assert!(
                ["GET", "POST"].contains(&request["method"].as_str().unwrap()),
                "{id}: read-only methods (AT-37)"
            );
        }
        let mut answers = vec![];
        if let Some(sign_in) = fixture.get("signIn") {
            answers.push(("signIn".to_owned(), &sign_in["responses"]));
        }
        for (name, scenario) in fixture["scenarios"].as_object().unwrap() {
            if applicable(scenario) {
                answers.push((name.clone(), &scenario["responses"]));
            }
        }
        for (name, responses) in answers {
            for (key, answer) in responses.as_object().unwrap() {
                assert!(
                    declared.contains(key),
                    "{id}/{name}: {key} is not a declared request"
                );
                let list = answer
                    .as_array()
                    .cloned()
                    .unwrap_or_else(|| vec![answer.clone()]);
                for item in list {
                    assert!(
                        item["status"].as_u64().is_some(),
                        "{id}/{name}: {key} status"
                    );
                }
            }
        }
        // AT-141: every HTTP adapter replays a rate limit and a missing method.
        for name in ["rateLimited", "missingMethod"] {
            assert!(
                applicable(&fixture["scenarios"][name]),
                "{id}: {name} applies to HTTP"
            );
        }
    }
}

#[test]
fn expectations_follow_the_scenario_rules() {
    let fixtures = fixtures();
    let mut durations = BTreeSet::new();
    let mut custom = false;
    let mut wrong_account = 0;
    let mut sparse = 0;
    for (id, fixture) in &fixtures {
        let scenarios = &fixture["scenarios"];
        let expect = |name: &str| scenarios[name]["expect"].clone();
        let valid = expect("valid");
        assert!(
            valid["quota"].as_array().is_some_and(|q| !q.is_empty())
                || valid["balance"].as_array().is_some_and(|b| !b.is_empty()),
            "{id}: valid expects a reading"
        );
        for window in valid["quota"].as_array().into_iter().flatten() {
            match window["windowDurationMins"].as_u64() {
                Some(minutes) => {
                    durations.insert(minutes);
                    let label = match minutes {
                        300 => "Five-hour",
                        10080 => "Seven-day",
                        _ => panic!("{id}: duration {minutes} has no fixed label"),
                    };
                    assert_eq!(window["label"], label, "{id}: AT-10 label");
                }
                None => {
                    assert!(
                        window["label"]["pattern"].is_string(),
                        "{id}: a custom window names its label"
                    );
                    custom = true;
                }
            }
        }
        assert_eq!(
            expect("addedField")["change"]["kind"],
            "added_field",
            "{id}: AT-58"
        );
        let changed = expect("changedField");
        assert_eq!(changed["issue"], "source_changed", "{id}: AT-57");
        assert_eq!(
            changed["history"], "unchanged",
            "{id}: AT-57 no guessed value"
        );
        assert_eq!(
            changed["change"]["kind"], "changed_field",
            "{id}: AT-57 record"
        );
        assert!(
            expect("missing")["absent"].is_object(),
            "{id}: missing is not zero"
        );
        assert_eq!(
            expect("expired")["issue"],
            "sign_in_required",
            "{id}: expired"
        );
        if applicable(&scenarios["missingMethod"]) {
            let missing = expect("missingMethod");
            assert_eq!(missing["issue"], "unsupported", "{id}: AT-46");
            assert_eq!(
                missing["change"]["kind"], "missing_method",
                "{id}: AT-46 record"
            );
        }
        if applicable(&scenarios["rateLimited"]) {
            let limited = &scenarios["rateLimited"];
            let seconds = limited["expect"]["retryAfterSeconds"].as_u64().unwrap();
            assert!(
                seconds > 300,
                "{id}: Retry-After {seconds} s extends the 300 s interval"
            );
            for answer in limited["responses"].as_object().unwrap().values() {
                assert_eq!(answer["status"], 429, "{id}: rate limit status");
                assert_eq!(
                    answer["headers"]["retry-after"],
                    seconds.to_string(),
                    "{id}: Retry-After"
                );
            }
        }
        if applicable(&scenarios["wrongAccount"]) {
            assert_eq!(
                expect("wrongAccount")["issue"],
                "account_changed",
                "{id}: wrong account"
            );
            wrong_account += 1;
        }
        if let Some(scenario) = scenarios.get("sparse") {
            assert!(
                scenario["expect"]["kept"].is_object(),
                "{id}: AT-13 names the kept state"
            );
            sparse += 1;
        }
        let canary = serde_json::to_string(&scenarios["canary"]["responses"]).unwrap();
        for value in CANARIES {
            let escaped = serde_json::to_string(value).unwrap();
            assert!(
                canary.contains(&escaped[1..escaped.len() - 1]),
                "{id}: canary {value}"
            );
        }
    }
    assert!(
        durations.contains(&300) && durations.contains(&10080) && custom,
        "AT-10 windows"
    );
    assert!(wrong_account >= 1, "AT-141 wrong account");
    assert!(sparse >= 1, "AT-13 sparse update");
}

#[test]
fn copilot_sign_in_uses_its_own_client_identity() {
    // OU-SRC-009: an adapter does not hide its client identity. The fixture lists the public
    // client IDs of VS Code and the GitHub CLI that competitors borrow. The journey rejects both.
    let fixture = &fixtures()["github-copilot"];
    assert_eq!(
        strings(&fixture["borrowedClientIds"]),
        ["Iv1.b507a08c87ecfe98", "178c6fc778ccc68e1d6a"]
            .iter()
            .map(|s| s.to_string())
            .collect()
    );
    assert!(fixture["signIn"]["responses"]["POST github.com/login/device/code"].is_object());
}

#[test]
fn record_carries_no_canary() {
    let text = serde_json::to_string(&record()).unwrap();
    for value in CANARIES {
        assert!(!text.contains(value), "capability record carries {value}");
    }
}
