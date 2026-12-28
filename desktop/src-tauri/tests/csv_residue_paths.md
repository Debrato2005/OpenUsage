# Desktop CSV partial writes on Linux

[External backend cases](csv_residue.rs) cover OU-SEC-018 cleanup, OU-UI-011 overwrite consent and the CSV retry portion of AT-31. Each row runs with both default and ignored SIGXFSZ. The children use a private synthetic workspace and the public Rust operations behind the commands. The tests do not start Tauri or exercise the chooser.

| Command and saved selection | Publication path | Cases and destination |
| --- | --- | --- |
| `main.rs` → `export_saved_readings` → `save_readings_export` → `Workspace::readings_export` | `readings_export::create` → `publish` → random name, no clobber | `latest_default`, `latest_ignored` preserve the prior export and add exactly one complete CSV on retry |
| `export_quota_history` → same dispatcher → `Workspace::quota_history_export` | Same readings path | `quota_default`, `quota_ignored` preserve the prior export |
| `export_activity_history` → same dispatcher → `Workspace::activity_history_export` | Same readings path | `activity_default`, `activity_ignored` preserve the prior export |
| `commands.rs` → `local_usage_export::export_local_usage` → `Workspace::local_usage_export` | `publish_named` → `limited_write` → no clobber | `local_default`, `local_ignored` keep the requested name absent on failure |
| Same local command with an existing file | Refuse without overwrite consent, then `publish_named` → `limited_write` → replace on success | `overwrite_default`, `overwrite_ignored` require `ExportFileExists` and unchanged sentinel, including after a confirmed write fails |

The control establishes the complete, private CSV bytes. After opening the workspace the limited child sets RLIMIT_FSIZE to half that length. The parent requires a normal return with `ExportUnavailable` and an unchanged directory, including hidden files. It retries without a limit even if the first child died, compares bytes with the control and checks for extra files again. A generated sibling exercises preservation, not a forced random-name collision.

## Shared impact

Both buffering paths reach `LimitedWriter::write` in `readings_export.rs`. Check changes there against local JSON through `publish_named` and all other `publish` callers. Those include readings JSON, `local_usage/projects.rs` project CSV and JSON, `application_export.rs` application JSON and `share.rs` PNG and SVG. None of those additional formats or routes is exercised here. CLI commit `2d3921f4` and its separate `csv_residue` cases cover a different writer. Desktop readings always choose a new name. Only local usage offers named replacement in this matrix.

This is a file-size-limit regression. It does not establish disk exhaustion, cancellation, concurrent destination changes, full field semantics, GUI behavior or non-Linux behavior.

## Baseline at 0b89cb29

Linux x86_64, private synthetic homes. The initial Cargo run with `--features native-test --test csv_residue` exited 101. Its four local controls counted days instead of metric rows. The corrected check expects seven metrics for the saved day, matching `crates/openusage-storage/src/local_usage_export.rs` lines 228–238.

Compiled the corrected external test with `rustc --test` against that build's exact Cargo dependencies and ran all ten cases serially (exit 101). All five ignored-signal cases passed. All five default-signal children died from SIGXFSZ and left the exact first half of their control CSV after retry. Latest left 7,764 bytes, quota 6,072, activity 2,290 and each local case 780. All destinations stayed protected, both overwrite refusals passed and all ten retries matched the complete control bytes.
