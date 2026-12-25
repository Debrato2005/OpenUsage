# CLI crate

The `openusage` command (SRS Section 11A). It has no webview dependency (OU-CLI-001). People, scripts and agents run the same commands and get the same data (OU-DES-012).

## Commands

| Command | Result |
|---|---|
| `openusage` or `openusage status [--json] [options]` | The saved quotas of each account (with provider provenance, `resetState`, and exact basis-point `pace`) and today's local log usage |
| `openusage statusline [options]` | One line for tmux and shell prompts |
| `openusage widget [--waybar] [options]` | The tray's limit for Waybar, KDE Plasma, and GNOME bars. Follows `tray.v1.json` unless scoped |
| `openusage report [--days N] [--yes] [--json]` | Local log totals for the last N days, 30 by default. It needs no database and saves nothing |
| `openusage capture claude [--profile ID] [--chain CMD] [--json]` | Opt-in Claude Code `statusLine` capture of `rate_limits.{five_hour,seven_day}` only. Streams `--chain` stdin intact once (capture capped at 64 KiB) and preserves its output and exit status |
| `openusage uninstall --integrations [--json]` | Removes OpenUsage's launcher entry, autostart entry, and owned Claude Code `statusLine` hooks while keeping saved data. Restores settings byte for byte if unchanged outside the hook, or preserves later unrelated edits |
| `openusage board sync --dry-run --device-id UUID [--days N] [--json]` | The exact prospective leaderboard body from saved local totals, with no network |
| `openusage board join [--reconnect] [--yes] [--json]` | GitHub enrollment or explicit reconnect of the saved device |
| `openusage board sync [--days N] [--yes] [--json]` | Exact saved local totals after consent |
| `openusage board leave [--reauthorize] [--yes] [--json]` | Account-wide public departure through the saved token or fresh GitHub authorization |
| `openusage board forget [--yes] [--json]` | Local enrollment erasure without a service request |
| `openusage export --format <csv\|json> [--scope readings\|local\|all] [--output PATH] [--preview\|--yes] [--overwrite] [--include-identifiers] [--json]` | Read-only local CSV/JSON export of saved readings and/or 14-column local usage totals |
| `openusage mcp` | Conditional read-only stdio MCP server (desktop-only grants, disabled by default, zero network listeners) |
| `openusage doctor [--json]` | One line for each check of this machine, with the fix for each failed check |
| `openusage doctor --audit-history [--json]` | Check evidence across saved provider quota and activity history |
| `openusage app` | Opens the desktop app, or prints the fix when it cannot start |
| `openusage --version` or `openusage -V` | The package version from build metadata, with no setup |

`status`, `statusline`, and `widget` (including `widget --waybar` and bare `openusage`) read saved data only. They open the database read-only, link no webview or GTK library, never prompt, never start a reading or scanner, and never use the network (OU-CLI-001, OU-CLI-002, OU-CLI-006). They work both while OpenUsage runs and after it closes. A workspace with a local key file opens without contacting the OS credential store. Other current workspaces use the OS store. An unreadable key file or an old development workspace with an app password returns `locked`. [Key handling](../openusage-keys/README.md) A reset time that passed says so, and never claims a reset. With the app closed and no WAL, the read opens the file as immutable and creates no file. With a WAL, SQLite can update its shared index in `-shm`, and the database and its WAL stay unchanged ([SC-020](../../docs/srs-clarifications.md#sc-020-a-read-only-cli-and-the-wal-index)).

### Bar, terminal, and scoped instance options

Use `openusage widget --waybar` for Waybar (`plenty`, `low`, `critical`, `marked`, `unavailable`, `empty`), `openusage widget` for KDE Plasma Command Output and GNOME Executor, `openusage statusline` for tmux, and `openusage status --json` (`schemaVersion: 2`) as the versioned feed for custom bar widgets.

Each surface accepts repeatable scope flags and display flags without editing `tray.v1.json`:

- `--profile <UUID>`: restrict to active profile(s); clears `local.scopes` so device logs are never attributed to an account.
- `--provider <PROVIDER>`: restrict to matching provider(s) and local tool(s) (`claude-code`, `gemini-cli`, and `copilot` aliases supported; `github-copilot` maps to the `copilot` local tool).
- `--limit <KEY>`: restrict to `<profileId>/<limitId>/<primary|secondary>`, showing the requested limit even if hidden in `tray.v1.json` and clearing `local.scopes`.
- `--direction <remaining|used>`: switch displayed percentages and even-pace marks (default `remaining`; `status` text prints `<N>% used` in used mode). Low thresholds always evaluate remaining quota.
- `--pace-state <show|hide>`, `--pace-mark <show|hide>`, `--pace-projection <show|hide>`: show (default) or hide pace state (`Fast burn`, `On pace`, `Idle`), `even <N>%`, and `<N>% projected` independently.

In `status --json`, each active profile includes `provider`, `quota.source` (`"codex app-server <version>"` for Codex, `"<provider> <version>"` for other providers), and each window includes `resetState` (`expected`, `due`, `unconfirmed`, `confirmed`) and `pace` (`state`, `evenPaceBp`, `rateBpPerHour`, `projectedUsedBp` in exact basis points). When pace is `not_available`, or a reading is stale, future-dated (`Freshness unknown`), missing reading evidence (`No reading record`), or past its reset deadline (`Reset time passed`), compact outputs suppress pace details and Waybar uses `class: "marked"`. Missing quotas stay `Not available` (`—`, `class: "unavailable"`, no `percentage`), empty scopes give Waybar `class: "empty"`, and locked or missing workspaces print `OpenUsage locked` (exit 7) or `OpenUsage no data` (exit 8) on `statusline` and `widget` (while `widget --waybar` exits 0 with `class: "unavailable"`).

Quota freshness uses the saved observation time (OU-STATE-005, OU-STATE-007).
An age from zero to less than 10 minutes is `current`. At 10 minutes or more,
it is `stale`. An observation after the current clock time has `unknown`
freshness. Text and statusline show Freshness unknown. The CLI preserves the
saved quota values and observation time.

Connection state and clock freshness are independent. JSON keeps the saved
`connectionState` on the profile and clock-derived `state` on its quota.
Text and statusline show Authentication required, Unauthorized, Offline,
Unsupported, or Error when the saved profile has that state. A valid accepted
observation time appears with the connection label. Stale and Freshness unknown
marks remain separate. A missing quota has no invented values or observation time.

`report` detects the known folders of all 18 tools by existence only. Before it reads a log, it asks once for consent on the terminal, or it takes `--yes` from a script (OU-CLI-003). With no terminal and no `--yes`, it stops with `consent_required`. Each tool gets one full daily report for all detected roots, with an empty private home. The pinned scanner receives these roots together. The CLI filters the complete report to the requested dates. It does not read sessions to invent missing daily details. A tool without dated rows adds nothing to the report, and a missing token detail stays unavailable. See the [local logs crate](../openusage-locallogs/README.md).

When detected sources have no usage in the selected dates, text says
No local usage in this date range. With no detected source folder, the existing
no-logs message remains, even when the platform has no scanner pin. A scan
still requires a pin. Both cases keep an empty JSON `tools` array. Neither
case creates a zero measurement.

## Output

Text goes to standard output. JSON uses `schemaVersion` 2. This replaces the version 1 local totals layout. Doctor and error envelopes use the same version.

In `status --json`, a saved `profiles[].quota` has an additive `audit` object.
For complete evidence, `quota.status` comes from the saved audit status.
A historical gap has `status: null` and `audit: {"availability":"legacy_gap"}`.
A profile without saved quota keeps its unavailable state and has no `audit` key.
The [saved-reading contract](../../docs/data-contracts.md#provider-quota-and-activity) owns the audit fields.

`doctor --audit-history` checks one read-only storage snapshot. It reports counts
of complete evidence and historical gaps across active and archived profiles.
It exits with code 1 when historical gaps remain. Invalid saved evidence returns
`read_failed`. A locked or missing workspace returns the saved-data error.
The check uses the same read-only workspace path as `status`.
[SC-031](../../docs/srs-clarifications.md#sc-031-evidence-for-historical-readings) owns the release rule.

`status.local.scopes` holds separate `grouped`, `legacy`, and `unplaced` records. Each record names the tool, scope ID, date, saved time zone, and latest scan time. Each dated scope uses today in its own zone. An unplaced record has no date or zone. The CLI never adds these records together. Text and statusline label each legacy folder separately. No account identity comes from local records.

Each scope and each `report.tools` entry has a `metrics` object. It holds total, input, output, cache-write, cache-read, reasoning, and estimated value. Each measurement has `value`, `state`, `status`, `source`, and `observedAtUtc`. Values use exact decimal strings. Estimated value uses millionths of a US dollar. A known zero is `"0"` with state `current`. An absent measurement is `null` with state `not_available`. A total estimate is unavailable if any included model lacks a price.

Local measurements have `status: null` under [SC-019](../../docs/srs-clarifications.md#sc-019-local-log-totals-in-cli-json). The enclosing record has `sourceLevel: local_log`. The source names the saved `ccusage` version. Grouped measurements use their accepted record's scan time, including retained records. `lastScanAtUtc` is separate. Legacy model maxima lack a measurement time, so `observedAtUtc` stays null. The output does not substitute the latest scan time. Daily legacy reports give no reasoning count, so that value stays unavailable.

Backup and restore keep the underlying scope records unchanged. `status` reads the shared storage projection through a read-only connection. It creates no scanner process.

## Online leaderboard commands

The CLI supports explicit join, sync, and leave commands on Linux.
Settings integration, hosted acceptance, macOS, and Windows remain open.
Missing build configuration leaves every online command inert.
Ordinary status and offline preview never construct an enrollment session.

Join uses GitHub device authorization and shows the fixed verification URL on standard error.
It never opens a browser automatically.
Use join --reconnect to authorize the saved device again.
An account change keeps the previous account's public data until that account leaves.
The [enrollment contract](../openusage-board/README.md#serialized-enrollment) describes interrupted-save recovery.

Sync uses the offline preview's saved-data serializer and sends its exact bytes.
It reads one SQLCipher snapshot and starts no scanner.
Interactive sync shows the exact upload before one confirmation.
Scripts use --yes. An upload contains no provider reading or local path.

Leave removes the account, all its devices, and all its public data.
The confirmation states that scope.
The local credential remains until the service confirms removal.
A transport failure or rejected token does not prove deletion.
If local cleanup then fails, the command reports the remote success and local failure separately.

Successful online JSON uses CLI schema 2 with command, state, deviceId, and accepted.
Unavailable device IDs and accepted counts are null.
Dry-run JSON remains the exact service payload without a wrapper.
GitHub credentials and service tokens never reach command output.


## Offline leaderboard preview

`openusage board sync --dry-run --device-id UUID [--days N] [--json]` prints the
exact prospective request body. The ID must be an explicit random, lowercase
version 4 UUID. It does not establish a joined identity. The command saves
nothing, reads no logs, starts no scanner, and uses no network. The workspace
opens through the same read-only key path as `status`. One read transaction
keeps the saved scopes, folders, and rows in one snapshot.

The preview and real sync use `Storage::leaderboard_upload` from the shared Rust storage crate.
The builder owns one transaction on the saved data and returns the exact body.
The CLI closes its read connection before consent and transport.
The [shared contract](../../docs/data-contracts.md#shared-leaderboard-upload) owns this boundary.

The default range is 30 days. `--days` accepts 1 through 366. Each source uses
its saved day zone. The command keeps the saved date without conversion. It
refuses a selected date that the service considers future in UTC.

Success prints compact JSON with only `deviceId` and `rows`, without an output
wrapper or added newline. Each row holds only the service aggregate fields.
Real sync sends these same serializer bytes unchanged. `--json` selects versioned JSON failures.

Current Claude Code and Codex history works when one folder supplies each tool,
all selected rows have complete coverage, and no grouped scope overlaps that
tool. Lower or missing scans retain model maxima. Those rows refuse preview.
Multiple folders for one tool also refuse preview because their histories can
overlap. The command never adds legacy and grouped history.

Grouped dated periods work only with complete model attribution. Each row
holds `totalTokens` and the estimate. The four token types are optional. A type
that the tool does not report is absent from the row. It never becomes zero.
The existing common agent parsers save missing model categories as unavailable
in `local_usage_record_models`. With all four types present, the total equals
their sum. Otherwise the total covers the types that are present. Undated
periods stay out of the preview. They do not stop it (SC-037). An unknown model
estimate remains `null`. Measured zero remains `0`. No saved rows produce an
empty `rows` array.

The command refuses invalid model identifiers, count limits above 10^12,
duplicate keys, more than 400 rows, or a body above 320 KiB. Failures never print
saved paths, account IDs, labels, email addresses, project names, or model text.
Select fewer days when an upload exceeds the size limits. Open the desktop app
to review incomplete or overlapping saved usage.

## Failures

Each failure prints one line to standard error: the message and its code. With `--json`, it prints `{"schemaVersion":2,"error":{"code":...,"message":...}}` to standard output. The exit code is the same in both modes (OU-CLI-005).

| Exit | Code | Meaning |
|---|---|---|
| 0 | | Success |
| 1 | `doctor_found_problems` | `doctor` found a check that needs a fix |
| 2 | `usage` | An unknown command or option |
| 3 | `consent_required` | `report` or a state-changing board command needs consent, or `--yes` |
| 4 | `ccusage_unavailable` | The pinned `ccusage` is missing, changed, or not pinned for this platform |
| 5 | `scan_failed` | A `ccusage` run failed. Nothing was saved |
| 6 | `app_unavailable` | The desktop app is missing or stopped at start |
| 7 | `locked` | The workspace key is unavailable or invalid, an old workspace requires an app password, or a deletion did not finish |
| 8 | `no_workspace` | No saved data on this device |
| 9 | `unsupported_schema` | The saved data has another schema version. Open the desktop app once |
| 10 | `read_failed` | The saved data could not be read |
| 11 | `board_incomplete_data` | Saved local usage cannot form exact upload rows |
| 12 | `board_invalid_data` | Saved local usage violates the upload contract |
| 13 | `board_too_large` | The upload exceeds service limits |
| 14 | `board_unconfigured` | Missing or invalid leaderboard build configuration |
| 15 | `board_credential` | Invalid, absent, or unavailable enrollment, credential store, or secure runtime |
| 16 | `board_busy` | Another leaderboard command holds the credential guard |
| 17 | `board_remote` | GitHub authorization or a service request failed |
| 18 | `board_partial` | The service changed, but credential saving or cleanup failed |
| 19 | `file_exists` | The export destination already exists (pass `--overwrite`) |
| 20 | `export_unsafe_text` | CSV export refused text starting with a spreadsheet formula prefix |

`statusline` prints its state on standard output, such as `OpenUsage locked`, so a prompt keeps one line.

## Files

The CLI looks for `openusage-ccusage` and `openusage-desktop` beside its own executable. A debug build can name them with `OPENUSAGE_CCUSAGE` and `OPENUSAGE_DESKTOP`. The pinned digest still applies, so only the pinned `ccusage` runs.

## Tests

`cargo test -p openusage-cli` runs the commands with scripts in place of `ccusage` and the desktop app, reads a synthetic encrypted workspace, and runs the built binary to check help, exit codes and errors. The board command tests use the existing synthetic scanner report, its production parser, and a private encrypted workspace. They check exact upload rows, repeat previews, unknown estimates, empty data, pinned zones, privacy, and refusal limits. `tests/native/cli-status.mjs` reads a real key-store workspace with the `native-test` build of the CLI.

## Departure recovery and local forgetting

`openusage board leave --reauthorize [--yes] [--json]` starts fresh GitHub authorization.
It removes the selected account, every device, and all its public data.
It creates no enrollment, including at the five-device cap.
It requires configured service endpoints and the shared credential guard.
An unavailable credential store does not prevent this remote action.

The service checks the fresh numeric GitHub identity.
It also checks any supplied service token in the deletion transaction.
Only an affirmative match permits removal of the exact saved local credential.
A different account, matching display login, or matching device UUID cannot authorize local cleanup.
Pending, malformed, and unrelated local records remain.
A failed local cleanup after confirmed departure returns `board_partial`, exit 18.
Restore store access, then explicitly run `board forget`.

`openusage board forget [--yes] [--json]` clears this device's leaderboard credential slot only.
It needs consent, the shared guard, and an available unlocked credential store.
It constructs no service client and needs no service configuration or database.
It makes no network request and does not change public data.
It also clears pending, malformed, and duplicate records in the selected slot.
An unavailable store refuses instead of claiming absence.

Recovery JSON uses schema 2 with `command`, `state`, `login`, and `credentialState`.
Departure returns state `left` and the authorized display login.
The local state is `removed`, `not_present`, `retained`, or `unavailable`.
Forgetting returns state `forgotten`, a null login, and `not_present` after confirmed absence.
These commands do not change ordinary status or offline preview behavior.
