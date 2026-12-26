//! Non-UI journeys through the encrypted store, scanner and desktop command handlers.
#![cfg(all(target_os = "linux", feature = "native-test"))]

use openusage_desktop::{
    WorkspaceService, local_logs,
    local_usage::{load_local_usage, projects::load_projects},
    provider::multi::ParsedQuota,
    service::Memory,
    workspace::{StorageState, Workspace},
};
use openusage_storage::*;
use serde_json::{Value, json};
use std::{
    env, fs, os::unix::fs::PermissionsExt, path::Path, process::Command, sync::mpsc, time::Duration,
};

const NOW: &str = "2026-12-19T12:00:00.000Z";
const DAY: &str = "2026-12-18";
const NEXT: &str = "2026-12-19";
const KEY: [u8; 32] = [42; 32];

fn private(run: fn(&Path, Storage)) {
    let name = std::thread::current().name().unwrap().to_owned();
    if env::var("OU_ESTIMATE_CASE").as_ref() == Ok(&name) {
        let root = env::current_dir().unwrap();
        assert_eq!(env::var_os("HOME").unwrap(), root.as_os_str());
        run(
            &root,
            Storage::create(&root.join("openusage.db"), &KEY).unwrap(),
        );
        return;
    }
    let temp = tempfile::Builder::new()
        .permissions(fs::Permissions::from_mode(0o700))
        .tempdir()
        .unwrap();
    let home = temp.path().join("home");
    fs::create_dir_all(home.join("data")).unwrap();
    fs::set_permissions(&home, fs::Permissions::from_mode(0o700)).unwrap();
    let mut cmd = Command::new(env::current_exe().unwrap());
    cmd.env_clear()
        .current_dir(&home)
        .env("HOME", &home)
        .env("XDG_DATA_HOME", home.join("data"))
        .env("OPENUSAGE_NATIVE_FIXTURE_ROOT", temp.path())
        .env("OPENUSAGE_NATIVE_LOG_HOME", &home)
        .env("OPENUSAGE_NATIVE_CLOCK", NOW)
        .env("OPENUSAGE_NATIVE_SEED", "21")
        .env("TZ", "UTC")
        .env("OU_ESTIMATE_CASE", &name);
    if let Some(scanner) = env::var_os("OPENUSAGE_NATIVE_CCUSAGE") {
        cmd.env("OPENUSAGE_NATIVE_CCUSAGE", scanner);
    }
    let result = cmd
        .args(["--exact", &name, "--nocapture"])
        .output()
        .unwrap();
    assert!(
        result.status.success(),
        "{}{}",
        String::from_utf8_lossy(&result.stdout),
        String::from_utf8_lossy(&result.stderr)
    );
}

fn service(root: &Path, db: Storage) -> WorkspaceService {
    drop(db);
    #[allow(clippy::field_reassign_with_default)]
    let memory = {
        let mut memory = Memory::default();
        memory.scans = Some(local_logs::Schedule::after_login());
        memory
    };
    let svc = WorkspaceService::start(memory, false);
    let mut ws = Workspace::with_services(root.into(), svc.1.clone(), svc.2.clone()).unwrap();
    assert_eq!(
        ws.bootstrap_with_key(|| Ok(Some(zeroize::Zeroizing::new(KEY))))
            .storage,
        StorageState::Ready
    );
    *svc.0.lock().unwrap() = Some(ws);
    svc
}

fn id(n: usize) -> String {
    format!("50000000-0000-4000-8000-{n:012}")
}
fn profile(db: &mut Storage, n: usize, p: ProfileProvider, key: Option<&str>) {
    let mode = match p {
        ProfileProvider::Claude => ProfileAuthMode::StatusLine,
        ProfileProvider::Codex => ProfileAuthMode::DeviceCode,
        _ => ProfileAuthMode::Cli,
    };
    db.create_profile_for(&id(n), &format!("Synthetic {n}"), &id(n), p, mode)
        .unwrap();
    let input = ProfileIdentityInput {
        profile_id: id(n),
        provider_group: provider_family(p.as_str()).into(),
        source_label: format!("adapter-{n}"),
        source_level: if key.is_some() {
            "official"
        } else {
            "provisional"
        }
        .into(),
        returned_email: Some("shared@example.invalid".into()),
        verified_account_id: key.map(str::to_owned),
        activity_tokens: Some(9007199254740993),
        updated_at: "2026-12-17T12:00:00.000Z".into(),
    };
    db.save_profile_identity(&input).unwrap();
}

use openusage_desktop::{projects::save_project_switch, tray::TrayService};
use std::path::PathBuf;

fn codex(root: &Path, n: usize, owner: Option<usize>, project: &str, tokens: u64) -> PathBuf {
    let dir = root.join(".codex/sessions/2026/12/18");
    fs::create_dir_all(&dir).unwrap();
    let file = dir.join(format!("rollout-{DAY}T12-00-00-{}.jsonl", id(n)));
    let mut meta = json!({"id":id(n),"cwd":format!("/synthetic/{project}"),"originator":"codex_cli_rs","cli_version":"0.166.0"});
    if let Some(k) = owner {
        meta["creator_account_id"] = json!(id(k));
    }
    let header =
        json!({"timestamp":"2026-12-18T12:00:00.000Z","type":"session_meta","payload":meta});
    let context = json!({"timestamp":"2026-12-18T12:00:01.000Z","type":"turn_context","payload":{"cwd":meta["cwd"],"model":"gpt-5-codex"}});
    fs::write(
        &file,
        format!(
            "{header}\n{context}\n{}\n",
            count("2026-12-18T12:00:05.000Z", tokens, tokens)
        ),
    )
    .unwrap();
    file
}
fn count(at: &str, last: u64, total: u64) -> Value {
    let usage = |n| json!({"input_tokens":n,"cached_input_tokens":0,"output_tokens":0,"reasoning_output_tokens":0,"total_tokens":n});
    json!({"timestamp":at,"type":"event_msg","payload":{"type":"token_count","info":{"last_token_usage":usage(last),"total_token_usage":usage(total),"model_context_window":272000}}})
}
fn owner(n: usize, k: usize) -> Value {
    json!({"type":"session-owner","sessionId":id(n),"owner":{"accountUuid":id(k),"organizationUuid":id(800),"via":"login"}})
}
fn claude(root: &Path, n: usize, markers: &[Value], tokens: u64) -> PathBuf {
    let dir = root.join(".claude/projects/-synthetic-cedar");
    fs::create_dir_all(&dir).unwrap();
    let file = dir.join(format!("{}.jsonl", id(n)));
    let msg = json!({"type":"assistant","sessionId":id(n),"uuid":id(n+100),"cwd":"/synthetic/cedar","timestamp":"2026-12-18T13:00:00.000Z","requestId":format!("req_{n}"),"message":{"id":format!("msg_{n}"),"type":"message","role":"assistant","model":"claude-sonnet-4-5-20250929","content":[],"usage":{"input_tokens":tokens,"output_tokens":0,"cache_creation_input_tokens":0,"cache_read_input_tokens":0}}});
    fs::write(
        &file,
        markers
            .iter()
            .chain([&msg])
            .map(|r| format!("{r}\n"))
            .collect::<String>(),
    )
    .unwrap();
    file
}

struct Device {
    svc: WorkspaceService,
    done: mpsc::Receiver<bool>,
}
impl Device {
    fn start(root: &Path, db: Storage, tools: &[&str]) -> Self {
        Self::scan(service(root, db), tools)
    }
    fn scan(svc: WorkspaceService, tools: &[&str]) -> Self {
        let (tx, done) = mpsc::channel();
        local_logs::on_scanned(move |changed| {
            let _ = tx.send(changed);
        });
        svc.access(|ws| ws.time_zone(Some("Asia/Kolkata"))).unwrap();
        let d = Self { svc, done };
        local_logs::save_local_log_consent(Some(&json!({"tools":tools})), &d.svc).unwrap();
        for _ in tools {
            d.wait();
        }
        d
    }
    fn wait(&self) {
        self.done.recv_timeout(Duration::from_secs(30)).unwrap();
    }
    fn rescan(&self) {
        local_logs::scan_local_logs(Some(&json!({})), &self.svc).unwrap();
        self.wait();
    }
    fn projects(&self, tool: &str, on: bool) {
        save_project_switch(Some(&json!({"tool":tool,"on":on})), &self.svc).unwrap();
        if on {
            self.wait();
        }
    }
    fn read(&self, since: &str, until: &str, scope: &str) -> Value {
        let v = json!(
            load_local_usage(
                Some(&json!({"since":since,"until":until,"period":"day","scope":scope})),
                &self.svc
            )
            .unwrap()
        );
        safe(&v);
        v
    }
    fn day(&self) -> Value {
        self.read(DAY, DAY, "combined")
    }
}
fn safe(v: &Value) {
    let text = v.to_string();
    for n in [700, 701, 800] {
        assert!(!text.contains(&id(n)), "raw account or organization");
    }
}
fn total(v: &Value, tool: &str, n: u64) {
    let rows = v["tools"].as_array().unwrap();
    assert!(
        rows.iter()
            .any(|r| r["tool"] == tool && r["totalTokens"] == n.to_string()),
        "scanner precondition {tool} {n}: {rows:?}"
    );
}
fn estimate(v: &Value, tool: &str, matched: u64, recorded: u64, incomplete: bool) -> Value {
    let rows = v["sessionEstimates"]
        .as_array()
        .expect("missing separate sessionEstimates");
    let mut found = rows.iter().filter(|r| r["tool"] == tool);
    let e = found.next().expect("missing tool estimate");
    assert!(found.next().is_none());
    for key in e.as_object().unwrap().keys() {
        assert!(
            matches!(
                key.as_str(),
                "tool" | "label" | "matchedTokens" | "recordedTokens" | "incomplete" | "rows"
            ),
            "unexpected estimate field {key}"
        );
    }
    assert_eq!(e["label"], "Estimated by session account");
    assert_eq!(e["matchedTokens"], matched.to_string());
    assert_eq!(e["recordedTokens"], recorded.to_string());
    assert_eq!(e["incomplete"], incomplete);
    let mut sum = 0u128;
    let mut known = 0u128;
    for row in e["rows"].as_array().unwrap() {
        let n = row["tokens"].as_str().unwrap().parse::<u128>().unwrap();
        sum += n;
        match row["kind"].as_str().unwrap() {
            "estimated" => {
                known += n;
                let alias = row["alias"].as_str().unwrap();
                assert!(!alias.trim().is_empty());
                assert!(
                    !alias.contains("50000000-")
                        && !alias.contains("shared@example.invalid")
                        && !alias.contains('/')
                );
            }
            "unknown" | "mixed" => assert!(row["alias"].is_null()),
            _ => panic!("unexpected owner class {row}"),
        }
        for key in row.as_object().unwrap().keys() {
            assert!(
                matches!(key.as_str(), "kind" | "alias" | "tokens" | "projectId"),
                "unexpected identifier or metric {key}"
            );
        }
    }
    assert_eq!((known, sum), (matched as u128, recorded as u128));
    e.clone()
}
fn row(e: &Value, kind: &str, n: u64) -> Value {
    let mut found = e["rows"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|r| r["kind"] == kind && r["tokens"] == n.to_string());
    let r = found
        .next()
        .unwrap_or_else(|| panic!("missing {kind} {n} in {e}"));
    assert!(found.next().is_none());
    r.clone()
}

#[test]
fn native_scopes_and_unknowns() {
    private(|root, db| {
        codex(root, 1, Some(700), "cedar", 17);
        codex(root, 2, None, "cedar", 23);
        claude(root, 3, &[owner(3, 700), owner(3, 700)], 31);
        claude(root, 4, &[owner(99, 700)], 41);
        claude(root, 5, &[owner(5, 700), owner(5, 701)], 53);
        let d = Device::start(root, db, &["codex", "claude"]);
        let v = d.day();
        total(&v, "codex", 40);
        total(&v, "claude", 125);
        let a = estimate(&v, "codex", 17, 40, true);
        let b = estimate(&v, "claude", 31, 125, true);
        assert_ne!(
            row(&a, "estimated", 17)["alias"],
            row(&b, "estimated", 31)["alias"]
        );
        row(&a, "unknown", 23);
        row(&b, "unknown", 41);
        row(&b, "mixed", 53);
        for (tool, e) in [("codex", a), ("claude", b)] {
            let scope = v["scopes"]
                .as_array()
                .unwrap()
                .iter()
                .find(|s| s["tool"] == tool)
                .unwrap();
            let one = d.read(DAY, DAY, scope["id"].as_str().unwrap());
            assert_eq!(one["sessionEstimates"], json!([e]));
        }
    });
}

#[test]
fn resumed_across_local_midnight() {
    private(|root, db| {
        let file = codex(root, 1, Some(700), "cedar", 37);
        let d = Device::start(root, db, &["codex"]);
        let first = d.day();
        total(&first, "codex", 37);
        use std::io::Write;
        writeln!(
            fs::OpenOptions::new().append(true).open(file).unwrap(),
            "{}",
            count("2026-12-18T18:30:00.000Z", 63, 100)
        )
        .unwrap();
        d.rescan();
        let before = d.day();
        let after = d.read(NEXT, NEXT, "combined");
        let both = d.read(DAY, NEXT, "combined");
        assert_eq!(both["timeZone"], "Asia/Kolkata");
        total(&before, "codex", 37);
        total(&after, "codex", 63);
        total(&both, "codex", 100);
        let alias = row(&estimate(&first, "codex", 37, 37, false), "estimated", 37);
        for (v, n) in [(before, 37), (after, 63), (both, 100)] {
            assert_eq!(
                row(&estimate(&v, "codex", n, n, false), "estimated", n)["alias"],
                alias["alias"]
            );
        }
    });
}

#[test]
fn duplicate_copy_and_changed_owner() {
    private(|root, db| {
        let file = claude(root, 1, &[owner(1, 700)], 61);
        let d = Device::start(root, db, &["claude"]);
        let initial = d.day();
        let other = root.join(".claude/projects/-synthetic-copy");
        fs::create_dir_all(&other).unwrap();
        let copy = other.join(file.file_name().unwrap());
        fs::copy(&file, &copy).unwrap();
        d.rescan();
        let copied = d.day();
        fs::write(
            &copy,
            fs::read_to_string(&file)
                .unwrap()
                .replace(&id(700), &id(701)),
        )
        .unwrap();
        d.rescan();
        let conflict = d.day();
        d.rescan();
        let replay = d.day();
        for v in [&initial, &copied, &conflict, &replay] {
            total(v, "claude", 61);
        }
        assert_eq!(
            estimate(&initial, "claude", 61, 61, false),
            estimate(&copied, "claude", 61, 61, false)
        );
        let mixed = estimate(&conflict, "claude", 0, 61, true);
        row(&mixed, "mixed", 61);
        assert_eq!(mixed, estimate(&replay, "claude", 0, 61, true));
    });
}

#[test]
fn codex_conflicting_metadata() {
    private(|root, db| {
        let file = codex(root, 1, Some(700), "cedar", 47);
        let text = fs::read_to_string(&file).unwrap();
        let header = text.lines().next().unwrap().replace(&id(700), &id(701));
        fs::write(file, format!("{text}{header}\n")).unwrap();
        let d = Device::start(root, db, &["codex"]);
        let v = d.day();
        total(&v, "codex", 47);
        row(&estimate(&v, "codex", 0, 47, true), "mixed", 47);
    });
}

#[test]
fn project_matrix_and_revocation() {
    private(|root, db| {
        claude(root, 1, &[owner(1, 700)], 11);
        claude(root, 2, &[owner(2, 701)], 19);
        claude(root, 3, &[], 7);
        let file = claude(root, 4, &[owner(4, 700)], 29);
        let other = root.join(".claude/projects/-synthetic-maple");
        fs::create_dir_all(&other).unwrap();
        fs::write(
            other.join(file.file_name().unwrap()),
            fs::read_to_string(&file).unwrap().replace("cedar", "maple"),
        )
        .unwrap();
        fs::remove_file(file).unwrap();
        let d = Device::start(root, db, &["claude"]);
        let read = || {
            json!(
                load_projects(
                    Some(&json!({"since":DAY,"until":DAY,"tool":"claude"})),
                    &d.svc
                )
                .unwrap()
            )
        };
        let off = d.day();
        d.projects("claude", true);
        let on = d.day();
        let projects = read();
        safe(&projects);
        let p = projects["projects"].as_array().unwrap();
        let key = |n: u64| {
            p.iter().find(|r| r["tokens"] == n.to_string()).unwrap()["id"]
                .as_str()
                .unwrap()
        };
        let cedar = key(37);
        let maple = key(29);
        assert_ne!(cedar, maple);
        let directory = root.join("exports");
        let receipt = json!(
            openusage_desktop::local_usage::projects::export_projects(
                Some(&json!({"format":"json","range":{"since":DAY,"until":DAY,"tool":"claude"}})),
                &d.svc,
                &directory
            )
            .unwrap()
        );
        let exported: Value = serde_json::from_slice(
            &fs::read(directory.join(receipt["fileName"].as_str().unwrap())).unwrap(),
        )
        .unwrap();
        safe(&exported);
        assert_eq!(exported.as_object().unwrap().len(), 4);
        let exported_rows = exported["projects"].as_array().unwrap();
        assert_eq!(exported_rows.len(), 2);
        for project in p {
            assert!(exported_rows.contains(&json!({"project":project["alias"],"tools":["Claude Code"],"totalTokens":project["tokens"]})));
        }
        d.projects("claude", false);
        let revoked = d.day();
        openusage_desktop::projects::delete_project_names(Some(&json!({"tool":"claude"})), &d.svc)
            .unwrap();
        d.rescan();
        let deleted = d.day();
        for v in [&off, &on, &revoked, &deleted] {
            total(v, "claude", 66);
        }
        let matrix = estimate(&on, "claude", 59, 66, true);
        let a = row(&matrix, "estimated", 11);
        let b = row(&matrix, "estimated", 19);
        let c = row(&matrix, "estimated", 29);
        assert_eq!(a["projectId"], cedar);
        assert_eq!(b["projectId"], cedar);
        assert_eq!(row(&matrix, "unknown", 7)["projectId"], cedar);
        assert_eq!(c["projectId"], maple);
        assert_eq!(a["alias"], c["alias"]);
        assert_ne!(a["alias"], b["alias"]);
        for v in [off, revoked, deleted] {
            let text = v.to_string();
            for secret in [cedar, maple, "cedar", "maple"] {
                assert!(!text.contains(secret));
            }
            let e = estimate(&v, "claude", 59, 66, true);
            assert_eq!(row(&e, "estimated", 40)["alias"], a["alias"]);
            assert_eq!(row(&e, "estimated", 19)["alias"], b["alias"]);
            row(&e, "unknown", 7);
            assert!(
                e["rows"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .all(|r| r["projectId"].is_null())
            );
        }
    });
}

#[test]
fn missing_denominator() {
    private(|root, db| {
        codex(root, 1, Some(700), "cedar", 37);
        let d = Device::start(root, db, &["codex"]);
        total(&d.day(), "codex", 37);
        let v = d.read(NEXT, NEXT, "combined");
        assert!(v["tools"].as_array().unwrap().is_empty());
        assert_eq!(
            v["sessionEstimates"],
            json!([]),
            "no measured denominator must be unavailable"
        );
    });
}

#[test]
fn omitted_history_and_unreadable_input() {
    private(|root, db| {
        use std::io::Write;
        let file = codex(root, 1, Some(700), "cedar", 37);
        let d = Device::start(root, db, &["codex"]);
        let good = d.day();
        let archive = file.with_extension("jsonl.gz");
        let mut zip = flate2::write::GzEncoder::new(
            fs::File::create(&archive).unwrap(),
            flate2::Compression::fast(),
        );
        zip.write_all(fs::read_to_string(&file).unwrap().as_bytes())
            .unwrap();
        // Exercise the expanded line bound even when the archive itself is small.
        let block = [b'x'; 65536];
        for _ in 0..128 {
            zip.write_all(&block).unwrap();
        }
        zip.write_all(b"\n").unwrap();
        zip.finish().unwrap();
        d.rescan();
        let oversized = d.day();
        let bad = file.with_extension("jsonl.zst");
        fs::write(&bad, b"invalid").unwrap();
        d.rescan();
        let partial = d.day();
        fs::remove_file(bad).unwrap();
        fs::remove_file(archive).unwrap();
        let hidden = codex(root, 2, Some(701), "cedar", 63);
        fs::set_permissions(&hidden, fs::Permissions::from_mode(0)).unwrap();
        assert!(fs::File::open(&hidden).is_err());
        d.rescan();
        let unreadable = d.day();
        for v in [&good, &oversized, &partial, &unreadable] {
            total(v, "codex", 37);
        }
        let a = row(&estimate(&good, "codex", 37, 37, false), "estimated", 37);
        for v in [oversized, partial, unreadable] {
            assert_eq!(
                row(&estimate(&v, "codex", 37, 37, true), "estimated", 37),
                a
            );
        }
    });
}

#[test]
fn creator_collision_does_not_allocate_or_change_quota() {
    private(|root, mut db| {
        profile(&mut db, 91, ProfileProvider::Codex, Some(&id(700)));
        profile(&mut db, 92, ProfileProvider::Claude, None);
        let svc = service(root, db);
        let quota = |s: &WorkspaceService| {
            s.access(|ws| Ok(json!(ws.load_profile_quota(&id(92))?.unwrap())))
                .unwrap()
        };
        svc.access(|ws| {
            ws.commit_cli_quota(
                &id(92),
                ProfileProvider::Claude,
                &id(92),
                ParsedQuota {
                    limits: vec![QuotaLimit {
                        limit_id: "claude".into(),
                        limit_name: None,
                        primary: Some(QuotaWindow {
                            used_percent: 38,
                            window_duration_mins: Some(300),
                            resets_at_unix: None,
                        }),
                        secondary: None,
                        reached_type: None,
                        monthly_credit_limit: None,
                        spend_control_reached: None,
                    }],
                    provider_version: "statusLine".into(),
                    observed_at_utc: NOW.into(),
                    redacted_payload: vec![38],
                    format_tag: "claude/statusLine/rate_limits/v1".into(),
                },
                None,
            )
        })
        .unwrap();
        let before = quota(&svc);
        assert_eq!(before["limits"][0]["primary"]["usedPercent"], 38);
        let identities =
            |s: &WorkspaceService| s.access(|ws| ws.load_account_identities()).unwrap();
        let old = identities(&svc);
        codex(root, 1, Some(700), "cedar", 71);
        let d = Device::scan(svc, &["codex"]);
        let v = d.day();
        total(&v, "codex", 71);
        assert_eq!(quota(&d.svc), before);
        let now = identities(&d.svc);
        assert_eq!(now.combined_accounts, old.combined_accounts);
        assert_eq!(now.verified_activity_tokens, old.verified_activity_tokens);
        let unassigned = json!([{"tool":"codex","profileId":null,"totalTokens":"71"}]);
        assert_eq!(json!(now.log_allocations), unassigned);
        assert_eq!(v["logAllocations"], unassigned);
        row(&estimate(&v, "codex", 71, 71, false), "estimated", 71);
    });
}

#[test]
fn presentation_hides_device_aliases() {
    private(|root, db| {
        claude(root, 1, &[owner(1, 700)], 43);
        let d = Device::start(root, db, &["claude"]);
        d.projects("claude", true);
        let tray = TrayService::start(d.svc.clone(), root.into(), None, None, false);
        tray.set_presentation_mode(false).unwrap();
        let visible = d.day();
        tray.set_presentation_mode(true).unwrap();
        assert!(tray.presentation_mode());
        let masked = d.day();
        tray.set_presentation_mode(false).unwrap();
        let restored = d.day();
        for v in [&visible, &masked, &restored] {
            total(v, "claude", 43);
        }
        let e = estimate(&visible, "claude", 43, 43, false);
        let a = row(&e, "estimated", 43);
        let hidden = masked["sessionEstimates"].to_string();
        let masked_rows = masked["sessionEstimates"].as_array().unwrap();
        assert_eq!(masked_rows.len(), 1);
        let m = &masked_rows[0];
        for field in [
            "label",
            "tool",
            "matchedTokens",
            "recordedTokens",
            "incomplete",
        ] {
            assert_eq!(m[field], e[field]);
        }
        assert_eq!(m["rows"].as_array().unwrap().len(), 1);
        row(m, "estimated", 43);
        for field in ["alias", "projectId"] {
            assert!(!hidden.contains(a[field].as_str().unwrap()));
        }
        assert!(!hidden.contains("cedar"));
        assert_eq!(estimate(&restored, "claude", 43, 43, false), e);
    });
}

#[test]
fn unsupported_grouped_source_stays_unknown() {
    private(|root, mut db| {
        use openusage_locallogs::{AgentPeriod, TokenDetails, UsagePeriod};
        let tool = "gemini";
        let n = 9_007_199_254_740_993;
        let source = db
            .set_log_source(tool, root.to_str().unwrap(), LogConsent::Granted, NOW)
            .unwrap();
        db.save_grouped_local_scan(&GroupedLocalScan {
            tool,
            source_ids: &[source.id],
            time_zone: Some("UTC"),
            scanner_version: "20.0.48",
            observed_at_utc: NOW,
            sessions: None,
            periods: &(9..=18)
                .map(|day| {
                    let n = if day == 18 {
                        7_199_254_740_993
                    } else {
                        1_000_000_000_000_000
                    };
                    AgentPeriod {
                        period: UsagePeriod::Day(format!("2026-12-{day:02}")),
                        total_tokens: n,
                        details: TokenDetails {
                            input_tokens: Some(n),
                            output_tokens: Some(0),
                            cache_read_tokens: Some(0),
                            cache_write_tokens: Some(0),
                            reasoning_tokens: None,
                        },
                        estimated_value_micros: None,
                        models: vec![],
                    }
                })
                .collect::<Vec<_>>(),
        })
        .unwrap();
        let svc = service(root, db);
        for scope in ["grouped:gemini", "combined"] {
            let v = json!(
                load_local_usage(
                    Some(&json!({"since":"2026-12-09","until":DAY,"period":"day","scope":scope})),
                    &svc
                )
                .unwrap()
            );
            total(&v, tool, n);
            row(&estimate(&v, tool, 0, n, true), "unknown", n);
        }
    });
}

#[test]
fn late_claude_marker_and_local_midnight() {
    private(|root, db| {
        let file = claude(root, 1, &[], 13);
        let original = fs::read_to_string(&file).unwrap();
        let mut next: Value = serde_json::from_str(&original).unwrap();
        next["timestamp"] = json!("2026-12-18T18:30:01.000Z");
        next["uuid"] = json!(id(151));
        next["message"]["id"] = json!("msg_51");
        next["requestId"] = json!("req_51");
        next["message"]["usage"]["input_tokens"] = json!(67);
        fs::write(file, format!("{original}{}\n{next}\n", owner(1, 700))).unwrap();
        let d = Device::start(root, db, &["claude"]);
        let first = d.day();
        let second = d.read(NEXT, NEXT, "combined");
        let both = d.read(DAY, NEXT, "combined");
        total(&first, "claude", 13);
        total(&second, "claude", 67);
        total(&both, "claude", 80);
        let alias = row(&estimate(&both, "claude", 80, 80, false), "estimated", 80);
        for (v, n) in [(first, 13), (second, 67)] {
            assert_eq!(
                row(&estimate(&v, "claude", n, n, false), "estimated", n)["alias"],
                alias["alias"]
            );
        }
    });
}

#[test]
fn legacy_session_end_cannot_partition_daily_usage() {
    private(|root, mut db| {
        let src = db
            .set_log_source("codex", root.to_str().unwrap(), LogConsent::Granted, NOW)
            .unwrap()
            .id;
        let rows = [(DAY, 37), (NEXT, 63)].map(|(date, n)| LocalUsageRow {
            local_date: date.into(),
            tool: "codex".into(),
            model: "gpt-5-codex".into(),
            input_tokens: n,
            output_tokens: 0,
            cache_write_tokens: 0,
            cache_read_tokens: 0,
            total_tokens: n,
            estimated_value_usd_micros: None,
        });
        let sessions = [(1, 70), (2, 30)].map(|(i, n)| LocalUsageSession {
            tool: "codex".into(),
            session_key: id(i),
            project_name: None,
            start_utc: None,
            end_utc: "2026-12-18T18:30:01.000Z".into(),
            input_tokens: n,
            output_tokens: 0,
            cache_write_tokens: 0,
            cache_read_tokens: 0,
            reasoning_tokens: None,
            total_tokens: n,
            estimated_value_usd_micros: None,
        });
        db.save_complete_local_scan_with_projects(
            &LocalUsageScan {
                log_source_ids: std::slice::from_ref(&src),
                scanner_version: "20.0.48",
                time_zone: "Asia/Kolkata",
                since: None,
                scanned_at_utc: NOW,
                rows: &rows,
            },
            &LocalSessionScan {
                log_source_id: &src,
                scanner_version: "20.0.48",
                scanned_at_utc: NOW,
                sessions: &sessions,
            },
            None,
            &[(id(1), id(700)), (id(2), id(701))].into_iter().collect(),
            &[],
            None,
        )
        .unwrap();
        let svc = service(root, db);
        for (day, n) in [(DAY, 37), (NEXT, 63)] {
            let v = json!(
                load_local_usage(
                    Some(&json!({"since":day,"until":day,"period":"day","scope":"combined"})),
                    &svc
                )
                .unwrap()
            );
            safe(&v);
            total(&v, "codex", n);
            row(&estimate(&v, "codex", 0, n, true), "unknown", n);
        }
    });
}

#[test]
fn readable_archive_conflict_is_mixed() {
    private(|root, db| {
        use std::io::Write;
        let file = codex(root, 1, Some(700), "cedar", 37);
        let d = Device::start(root, db, &["codex"]);
        let before = d.day();
        let archive = file.with_extension("jsonl.gz");
        let mut zip = flate2::write::GzEncoder::new(
            fs::File::create(archive).unwrap(),
            flate2::Compression::fast(),
        );
        zip.write_all(
            fs::read_to_string(&file)
                .unwrap()
                .replace(&id(700), &id(701))
                .as_bytes(),
        )
        .unwrap();
        zip.finish().unwrap();
        d.rescan();
        let after = d.day();
        total(&before, "codex", 37);
        total(&after, "codex", 37);
        row(&estimate(&before, "codex", 37, 37, false), "estimated", 37);
        row(&estimate(&after, "codex", 0, 37, true), "mixed", 37);
    });
}

#[test]
fn claude_owner_collision_stays_unassigned() {
    private(|root, mut db| {
        profile(&mut db, 93, ProfileProvider::Claude, Some(&id(701)));
        claude(root, 1, &[owner(1, 701)], 59);
        let d = Device::start(root, db, &["claude"]);
        let v = d.day();
        total(&v, "claude", 59);
        let identities = d.svc.access(|ws| ws.load_account_identities()).unwrap();
        assert!(
            identities
                .combined_accounts
                .iter()
                .any(|a| a.verified_account_id == Some(id(701)) && a.profile_ids == [id(93)])
        );
        let unassigned = json!([{"tool":"claude","profileId":null,"totalTokens":"59"}]);
        assert_eq!(json!(identities.log_allocations), unassigned);
        assert_eq!(v["logAllocations"], unassigned);
        row(&estimate(&v, "claude", 59, 59, false), "estimated", 59);
    });
}

#[test]
fn saved_estimates_survive_deletion_and_reopen() {
    private(|root, db| {
        let file = claude(root, 1, &[owner(1, 700)], 43);
        let d = Device::start(root, db, &["claude"]);
        let before = d.day();
        fs::remove_file(file).unwrap();
        d.rescan();
        let deleted = d.day();
        drop(d.svc.0.lock().unwrap().take());
        let mut ws =
            Workspace::with_services(root.into(), d.svc.1.clone(), d.svc.2.clone()).unwrap();
        assert_eq!(
            ws.bootstrap_with_key(|| Ok(Some(zeroize::Zeroizing::new(KEY))))
                .storage,
            StorageState::Ready
        );
        *d.svc.0.lock().unwrap() = Some(ws);
        let reopened = d.day();
        for v in [&before, &deleted, &reopened] {
            total(v, "claude", 43);
        }
        let expected = row(&estimate(&before, "claude", 43, 43, false), "estimated", 43);
        let incomplete = deleted["sessionEstimates"][0]["incomplete"]
            .as_bool()
            .unwrap();
        for v in [deleted, reopened] {
            assert_eq!(
                row(&estimate(&v, "claude", 43, 43, incomplete), "estimated", 43),
                expected
            );
        }
    });
}
