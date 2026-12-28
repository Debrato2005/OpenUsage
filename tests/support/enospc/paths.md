# Export on a full disk

OU-REL-005 requires an actionable error and preservation of accepted records. OU-SEC-018 covers temporary files. OU-UI-011 requires explicit replacement consent. AT-31 covers the exported data. These cases compare the retry with the same selection on the same database before the fault. Existing export tests own field semantics.

## Path table

[CLI](../../../crates/openusage-cli/tests/export_enospc.rs) and [desktop](../../../desktop/src-tauri/tests/export_enospc.rs) run [Export.test_matrix](matrix.py). Subtests identify size, route, format, stage, overwrite and human output, in that order.

| Entry and selection | Production writer | Cases |
| --- | --- | --- |
| CLI export, readings | command → write_atomic_private → write_and_persist → CSV table or JSON serializer | readings CSV and JSON |
| CLI export, local usage | Same writer, local table or document | local CSV and JSON |
| CLI export, combined selections | Same writer, combined document | all JSON only. Argument parsing rejects combined CSV |
| Desktop export_saved_readings → save_readings_export | Workspace::readings_export → readings_export::create → publish | latest CSV and JSON |
| Desktop export_quota_history → same dispatcher | Workspace::quota_history_export → same create and publish | quota CSV and JSON |
| Desktop export_activity_history → same dispatcher | Workspace::activity_history_export → same create and publish | activity CSV and JSON |
| Desktop local usage | export_local_usage → Workspace::local_usage_export → publish_named | local CSV and JSON, absent and confirmed replacement |
| Desktop export_application_data | application_export::create → publish → Workspace::write_application_export | application JSON only |

Every large-seed route exercises creation, a real short write followed by ENOSPC, file sync, publication and parent sync. All CLI routes cross 64 KiB, as do desktop latest, local and application exports. Quota and activity histories exercise smaller final flushes. Smaller CLI controls exercise final flush separately. Each CLI case runs with and without an existing destination and through both human stderr and JSON stdout. Desktop readings and application exports generate new names. Desktop calls start behind the Tauri dispatcher and check serialized errors, not rendered text.

[trace.c](trace.c) follows only the test child and its threads on Linux x86_64. It matches the private output directory, checks file permissions at write time, skips one matching syscall and supplies ENOSPC on exit. Parent sync is targeted only after successful publication. A missed injection fails the test. The tracer follows the current single export writer and its write syscall. No filesystem is filled.

Before publication the directory must remain unchanged. After failed parent sync either the old state or one complete private export is allowed. If published, both CLI error formats must identify that outcome and uncertain durability. Existing named files must resist unconfirmed retries. A successful retry must preserve other files and match the control except for the receipt timestamp. The tests check directory entries including hidden files. Desktop returns the existing `insufficient_space` signal in either state. Its unit error carries no publication or durability fields. Desktop wording and warnings remain unverified. The CLI must supply the cause and remedy directly.

## Run

Use the project Cargo environment with a C compiler, Python 3 and permission to trace a child.

```sh
cargo test --offline --locked -p openusage-cli --test export_enospc -- --test-threads=1
cargo test --offline --locked -p openusage-desktop --features native-test --test export_enospc -- --test-threads=1
```

Separate coverage is needed for project exports and share images that also call publish, actual power loss, concurrent edits, process-directed SIGXFSZ, the chooser, renderer and other platforms.

## Baseline at 34b7687d

Linux x86_64, offline synthetic databases. One locked Cargo run exited 101 in each suite. Initial setup reused a profile ID in the CLI and the application control was under 64 KiB. The corrected external tests were compiled with rustc --test against those exact Cargo dependencies. Both exited 101.

All 120 CLI cases reached the guidance check and failed. Large writes reported encoding errors while small writes reported final flush errors. Desktop failed 47 of 55 cases with a generic error, including large JSON writes for latest and both local modes. Eight other writes returned the space-specific error. All 175 cases passed the file, consent and retry comparisons. After parent sync failed, all 20 CLI cases and both desktop replacements retained complete exports. Nine desktop generated or new files were removed.
