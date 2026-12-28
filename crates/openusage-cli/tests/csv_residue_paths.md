# Linux CLI CSV cleanup · OU-SEC-018 / AT-31

Run `cargo test --offline --locked -p openusage-cli --test csv_residue -- --test-threads=1` on Linux with Python 3 at `/usr/bin/python3`. Each test creates a private encrypted synthetic workspace with a file key, an unreachable private bus address and a disabled executable search path. Python launches the compiled CLI with a 30-second deadline. Only the CLI child receives the file limit and signal disposition. Core dumps are disabled for each invocation.

| Route in crates/openusage-cli/src/export.rs at 09567a63 | Independent tests |
| --- | --- |
| Readings CSV (735, 748), absent destination, no-clobber publication (482) | `readings_create_default`, `readings_create_ignore` |
| Readings CSV, existing regular destination, explicit --yes --overwrite (477–480) | `readings_overwrite_default`, `readings_overwrite_ignore` |
| Local CSV (736, 755), absent destination, no-clobber publication | `local_create_default`, `local_create_ignore` |
| Local CSV, existing regular destination, explicit --yes --overwrite | `local_overwrite_default`, `local_overwrite_ignore` |

Both scopes enter `write_atomic_private` (381–490) and `write_csv` (311–329). Each unrestricted control must contain seeded data. Half its byte length allows more than the header but cannot hold the document. The second run starts from the original directory state with that hard and soft RLIMIT_FSIZE. SIGXFSZ starts at default or ignored, covering interruption and a handled write error. Any unsuccessful CLI status is allowed. Launcher failures and timeouts fail independently.

Before retry, the output directory must match its initial regular files byte for byte, including an unrelated CSV and a temporary-looking peer. The unrestricted retry must reproduce the control with no other changes. Both snapshots include a check for an empty private TMPDIR. No cleanup between failure and retry. The oracle does not require a named temporary file, a signal death or a particular diagnostic.

At 09567a63 all four ignored cases passed. All four default cases retained an extra file at both checkpoints despite preserved destinations and exact retries. This covers Linux CLI CSV file-size failures only. Combined scope rejects CSV. JSON shares the writer but has separate serialization. Previews, cancellation, desktop exports, other directories, other signals and full AT-31 content qualification are outside this matrix.
