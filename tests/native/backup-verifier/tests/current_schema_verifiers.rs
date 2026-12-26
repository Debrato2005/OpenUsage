#![cfg(unix)]

use openusage_storage::{CURRENT_SCHEMA_VERSION, Storage, Theme};
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    fs,
    io::Write,
    os::unix::fs::{DirBuilderExt, OpenOptionsExt, PermissionsExt},
    path::{Path, PathBuf},
    process::{Command, Output, Stdio},
    time::{SystemTime, UNIX_EPOCH},
};

struct Temporary(PathBuf);
impl Drop for Temporary {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn snapshot(root: &Path) -> BTreeMap<PathBuf, (u32, Option<Vec<u8>>)> {
    fn visit(root: &Path, path: &Path, output: &mut BTreeMap<PathBuf, (u32, Option<Vec<u8>>)>) {
        for entry in fs::read_dir(path).unwrap() {
            let path = entry.unwrap().path();
            let metadata = fs::symlink_metadata(&path).unwrap();
            assert!(!metadata.file_type().is_symlink());
            let bytes = metadata.is_file().then(|| fs::read(&path).unwrap());
            output.insert(
                path.strip_prefix(root).unwrap().into(),
                (metadata.permissions().mode(), bytes),
            );
            if metadata.is_dir() {
                visit(root, &path, output);
            }
        }
    }
    let mut output = BTreeMap::new();
    visit(root, root, &mut output);
    output
}

fn assert_unchanged(
    before: &BTreeMap<PathBuf, (u32, Option<Vec<u8>>)>,
    after: &BTreeMap<PathBuf, (u32, Option<Vec<u8>>)>,
    allow_live_read_metadata: bool,
    label: &str,
) {
    let mut after = after.clone();
    if allow_live_read_metadata {
        let shm = PathBuf::from("live.db-shm");
        if let (Some(original), Some(current)) = (before.get(&shm), after.get(&shm)) {
            assert_eq!(original.0, current.0, "Shared-memory permissions changed.");
            after.insert(shm, original.clone());
        }
    }
    let changed: Vec<_> = before
        .keys()
        .chain(after.keys())
        .filter(|path| before.get(*path) != after.get(*path))
        .collect();
    assert!(changed.is_empty(), "{label}: {changed:?}");
}

fn execute(binary: &str, database: &Path, envelope: &Path, request: &Value) -> Output {
    let mut child = Command::new(binary)
        .args([database, envelope])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    child
        .stdin
        .take()
        .unwrap()
        .write_all(&serde_json::to_vec(request).unwrap())
        .unwrap();
    child.wait_with_output().unwrap()
}

#[test]
fn current_schema_is_explicit_and_mismatch_refusal_preserves_the_synthetic_workspace() {
    let root = Temporary(std::env::temp_dir().join(format!(
        "openusage-verifier-schema-{}-{}",
        std::process::id(),
        SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()
    )));
    fs::DirBuilder::new().mode(0o700).create(&root.0).unwrap();
    let live = root.0.join("live.db");
    let checkpoint = root.0.join("checkpoint.db");
    let envelope = root.0.join("database-key.file.v1");
    let key = [0x58; 32];
    let mut key_file = fs::OpenOptions::new()
        .create_new(true)
        .write(true)
        .mode(0o600)
        .open(&envelope)
        .unwrap();
    key_file.write_all(&key).unwrap();
    drop(key_file);
    let id = "00000001-0000-4000-8000-000000000000";
    let home = root.0.join("profiles").join(id);
    fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(&home)
        .unwrap();
    let mut storage = Storage::create(&live, &key).unwrap();
    assert_eq!(
        storage.metadata().unwrap().schema_version,
        CURRENT_SCHEMA_VERSION
    );
    storage.set_theme(Theme::Dark).unwrap();
    storage
        .create_profile(id, "Synthetic current-schema profile", id)
        .unwrap();
    let source = storage
        .set_log_source(
            "amp",
            "/srv/synthetic/amp",
            openusage_storage::LogConsent::Granted,
            "2026-11-09T12:00:00.000Z",
        )
        .unwrap();
    storage
        .save_grouped_local_scan(&openusage_storage::GroupedLocalScan {
            tool: "amp",
            source_ids: &[source.id],
            time_zone: Some("UTC"),
            scanner_version: "20.0.48",
            observed_at_utc: "2026-11-09T12:00:00.000Z",
            periods: &[openusage_locallogs::AgentPeriod {
                period: openusage_locallogs::UsagePeriod::Day("2026-11-08".into()),
                total_tokens: 173,
                details: Default::default(),
                estimated_value_micros: None,
                models: vec![],
            }],
            sessions: None,
        })
        .unwrap();
    storage.create_encrypted_checkpoint(&checkpoint).unwrap();
    assert!(!fs::read(&live).unwrap().starts_with(b"SQLite format 3\0"));
    assert!(
        !fs::read(&checkpoint)
            .unwrap()
            .starts_with(b"SQLite format 3\0")
    );
    assert!(
        !fs::read(PathBuf::from(format!("{}-wal", live.display())))
            .unwrap()
            .is_empty()
    );
    let request = json!({
        "expectedSchemaVersion": CURRENT_SCHEMA_VERSION,
        "expected": {"theme":"dark", "accounts":"0", "profiles":[{
            "id":id, "label":"Synthetic current-schema profile", "archived":false,
            "environment":"native", "connectionState":"authentication_required",
            "provider":"codex", "authMode":"device_code"
        }]},
        "homeRoot": root.0,
        "homeMode":"fresh",
        "forbiddenHomes":[]
    });
    for (binary, path) in [
        (
            env!("CARGO_BIN_EXE_openusage-native-checkpoint-verifier"),
            &checkpoint,
        ),
        (env!("CARGO_BIN_EXE_openusage-native-live-verifier"), &live),
    ] {
        let before = snapshot(&root.0);
        let accepted = execute(binary, path, &envelope, &request);
        assert!(
            accepted.status.success(),
            "{binary}: {}",
            String::from_utf8_lossy(&accepted.stderr)
        );
        let report: Value = serde_json::from_slice(&accepted.stdout).unwrap();
        assert_eq!(report["schemaVersion"], CURRENT_SCHEMA_VERSION);
        for field in [
            "verified",
            "readOnly",
            "selectedSemanticFieldsMatched",
            "originalProtectedKeyUsed",
            "encryptedPagesAuthenticated",
        ] {
            assert_eq!(report[field], true, "{binary}: {field}");
        }
        assert_eq!(report["plaintextDiskStaging"], false);
        let after = snapshot(&root.0);
        if path == &live {
            let shm = PathBuf::from("live.db-shm");
            assert_eq!(
                report["sharedMemoryMetadataChanged"],
                before[&shm] != after[&shm]
            );
        }
        assert_unchanged(
            &before,
            &after,
            path == &live,
            "Successful verification changed synthetic files",
        );
        let before = after;
        let mut mismatch = request.clone();
        mismatch["expectedSchemaVersion"] = json!(1);
        let refused = execute(binary, path, &envelope, &mismatch);
        assert!(
            !refused.status.success(),
            "A current-schema database must refuse expected schema 1."
        );
        assert!(String::from_utf8_lossy(&refused.stderr).contains("schema version"));
        assert!(refused.stdout.is_empty());
        assert_unchanged(
            &before,
            &snapshot(&root.0),
            path == &live,
            "Schema mismatch changed synthetic files",
        );
        let before = snapshot(&root.0);
        for invalid in [
            None,
            Some(json!(null)),
            Some(json!("4")),
            Some(json!(-1)),
            Some(json!(4.5)),
            Some(json!(4294967296_u64)),
        ] {
            let mut malformed = request.clone();
            match invalid {
                Some(value) => {
                    malformed["expectedSchemaVersion"] = value;
                }
                None => {
                    malformed
                        .as_object_mut()
                        .unwrap()
                        .remove("expectedSchemaVersion");
                }
            }
            let refused = execute(binary, path, &envelope, &malformed);
            assert!(
                !refused.status.success(),
                "The expected schema must be an explicit u32."
            );
            assert!(String::from_utf8_lossy(&refused.stderr).contains("expected schema version"));
            assert!(refused.stdout.is_empty());
            assert_unchanged(
                &before,
                &snapshot(&root.0),
                false,
                "Invalid schema request changed synthetic files",
            );
        }
    }
    let activity_binary = env!("CARGO_BIN_EXE_openusage-native-activity-verifier");
    let mut default_tables = None;
    for flag in [None, Some("--profile-state"), Some("--unknown-state")] {
        let before = snapshot(&root.0);
        let mut command = Command::new(activity_binary);
        command.arg("database").arg(&live).arg(&envelope);
        if let Some(flag) = flag {
            command.arg(flag);
        }
        let mut child = command
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        child
            .stdin
            .take()
            .unwrap()
            .write_all(&serde_json::to_vec(&request).unwrap())
            .unwrap();
        let output = child.wait_with_output().unwrap();
        if flag == Some("--unknown-state") {
            assert!(
                !output.status.success(),
                "Unknown oracle flags must be refused."
            );
            assert!(output.stdout.is_empty());
        } else {
            assert!(
                output.status.success(),
                "Profile-state oracle failed: {}",
                String::from_utf8_lossy(&output.stderr)
            );
            let report: Value = serde_json::from_slice(&output.stdout).unwrap();
            assert_eq!(report["schemaVersion"], CURRENT_SCHEMA_VERSION);
            for field in [
                "verified",
                "readOnly",
                "originalProtectedKeyUsed",
                "encryptedPagesAuthenticated",
                "inputUnchanged",
                "keyEnvelopeUnchanged",
                "walRecordsUnchanged",
            ] {
                assert_eq!(report[field], true, "{field}");
            }
            assert_eq!(report["plaintextDiskStaging"], false);
            let mut tables = report["state"]["tables"].as_object().unwrap().clone();
            // These private workbench tables must start empty in both projections.
            if CURRENT_SCHEMA_VERSION >= 16 {
                for name in [
                    "reserves",
                    "recovery_watches",
                    "work_blocks",
                    "workbench_preferences",
                    "workbench_events",
                ] {
                    assert_eq!(tables.remove(name), Some(json!([])), "{name}");
                }
            }
            // Neither projection may omit the new tables, even in an empty account ledger.
            for name in [
                "adapter_settings",
                "profile_balances",
                "profile_balance_entries",
                "adapter_changes",
                "provider_account_ids",
                "roster_layout",
                "profile_identities",
                "local_session_accounts",
                "usage_observations",
                "usage_prices",
                "usage_account_amounts",
                "sharing_receipts",
                "private_sync_parts",
            ] {
                assert_eq!(tables.remove(name), Some(json!([])), "{name}");
            }
            if flag.is_none() {
                assert_eq!(tables.len(), 41);
                assert_eq!(tables["log_sources"].as_array().unwrap().len(), 1);
                assert_eq!(tables.get("subscriptions"), Some(&json!([])));
                assert_eq!(tables.get("alert_events"), Some(&json!([])));
                for table in [
                    "reset_alert_preferences",
                    "reset_alert_overrides",
                    "reset_notification_outbox",
                    "reset_notification_receipts",
                    "threshold_alert_events",
                    "threshold_alert_preferences",
                    "threshold_alert_overrides",
                    "notification_event_ids",
                    "operational_alert_outcomes",
                    "operational_alert_state",
                    "operational_alert_events",
                    "operational_alert_preferences",
                    "operational_alert_overrides",
                    "local_usage_days",
                    "local_usage_differences",
                    "local_usage_sessions",
                    "local_usage_hours",
                    "reading_evidence",
                    "reading_evidence_legacy",
                ] {
                    assert_eq!(tables.get(table), Some(&json!([])), "{table}");
                }
                assert!(!tables.contains_key("profiles"));
                default_tables = Some(tables);
            } else {
                assert_eq!(tables.len(), 44);
                let records = tables["local_usage_records"].as_array().unwrap();
                assert_eq!(records.len(), 1);
                assert_eq!(records[0]["total_tokens"], "173");
                assert!(records[0]["input_tokens"].is_null());
                assert!(records[0]["last_activity_utc"].is_null());

                let profiles = tables.remove("profiles").unwrap();
                assert_eq!(profiles.as_array().unwrap().len(), 1);
                let profile = &profiles[0];
                assert_eq!(profile.as_object().unwrap().len(), 11);
                assert_eq!(profile["id"], id);
                assert_eq!(profile["name"], "Synthetic current-schema profile");
                assert_eq!(profile["account_id"], Value::Null);
                assert_eq!(profile["environment"], "native");
                assert_eq!(profile["approved_home_reference"], id);
                assert_eq!(profile["connection_state"], "authentication_required");
                assert_eq!(profile["archived"], 0);
                assert_eq!(profile["provider"], "codex");
                assert_eq!(profile["auth_mode"], "device_code");
                for field in ["created_at", "updated_at"] {
                    assert!(!profile[field].as_str().unwrap().is_empty());
                }
                let settings = tables.remove("settings").unwrap();
                assert_eq!(settings.as_array().unwrap().len(), 1);
                assert_eq!(settings[0].as_object().unwrap().len(), 9);
                assert_eq!(settings[0]["collection_minutes"].as_i64(), Some(5));
                assert_eq!(settings[0]["theme"], "dark");
                assert_eq!(settings[0]["monitoring"], "stopped");
                assert_eq!(tables.remove("accounts").unwrap(), json!([]));
                assert_eq!(Some(tables), default_tables);
            }
        }
        assert_unchanged(
            &before,
            &snapshot(&root.0),
            flag != Some("--unknown-state"),
            "Profile-state oracle changed synthetic files",
        );
    }
}
