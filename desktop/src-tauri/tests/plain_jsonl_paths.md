# Plain JSONL regression paths

Run on Linux x86_64 with the staged native scanner or set `OPENUSAGE_NATIVE_CCUSAGE` to its absolute path. The test verifies the platform pin before launching the child.

```sh
cargo test --offline --locked -p openusage-desktop --features native-test --test plain_jsonl -- --test-threads=1 --nocapture
```

Each suffix below runs with both `claude_` and `codex_` in [plain_jsonl.rs](plain_jsonl.rs). The direct scanner receives one synthetic source at a time. Desktop receives the same bytes and a distinct 550-token peer in a private home. All timestamps fall within one UTC day and each tool has one session.

| Requirement | Cases | Paths and checks |
| --- | --- | --- |
| OU-LOG-017, OU-LOG-024 | `bom`, `no_lf` | A UTF-8 BOM before the first object or a complete last object without LF must retain 110 + 220. Check the pinned offline daily agent and session rows against report totals, then check the desktop tool, day and session totals against 330. |
| OU-LOG-027, OU-LOG-017, OU-LOG-024 | `model`, `note` | Replace one byte in the middle model or an unrelated string with invalid UTF-8. Preserve both readable neighbors. Daily, session and saved totals must agree. If the middle 440 is lost, require Incomplete for the affected tool. Allow full recovery of the record. Rewrite the clean three records and require 770 and a clear mark on refresh and repeat. |
| OU-LOG-012, OU-LOG-028 | `append` | Stop before the final closing brace and LF. Expect 110 on both passes. Leave interim status unspecified. Append exactly those two bytes to the same file. Require 330 and a clear mark twice. |
| OU-LOG-012, OU-LOG-028 | All cases | Repeat direct reports and force desktop refresh without changing bytes. Require stable totals, unchanged sources and a current peer with 550, no failure and no Incomplete mark throughout. |

Direct calls use `daily --by-agent` and `<tool> session` with offline calculation. Desktop starts an encrypted workspace, grants both tools through `save_local_log_consent` and refreshes through `scan_local_logs`. After each notification, `load_local_logs` must reach idle before `load_local_log_tool_status` and `load_local_usage` are read. A per-tool notification alone can arrive mid-pass. The test collects total and mark mismatches through the repair phase.

Scope is plain local JSONL totals and scan status. These paths do not qualify pricing, compressed logs, scheduled scans, restart persistence, the renderer or other platforms.
