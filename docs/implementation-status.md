# Implementation status

December 25, 2026. **Unreleased.** [SRS 3.5](SRS.md). Baseline 3.5 makes the product observe-only, retires AT-140 and replaces the AT-125 memory limits ([SC-048](srs-clarifications.md#sc-048-observe-only-scope-provider-access-and-test-ownership)). Evidence covers synthetic Linux data unless noted. Older results apply only to their builds. Raw evidence stays private.

## December 25 · Slice 10a-1 accepted locally

Claude Opus 5.5 (`medium`) reviewed the build as the rule 14 stand-in for `gemini-4-neon` on `antigravity_3`, which was at its usage limit until about 06:36 IST. It wrote none of the tests or product code. Claude Opus 5.6 wrote the tests (freeze `8896ed20`) and the build (`ed4da70a`, `3df96f0b`), merged into local `main`. Not pushed: Slice 10a is not complete.

The app is Dark only (SC-061 point 5): no Appearance choice, the saved choice stays as it is, and the window and tray panel are dark before the script loads. Colours, textures and shadows have names in `theme.css`. Buttons, tabs and segments are keys. Remove, sign out, unlink, leave and delete share one question that names what goes and what stays. Errors that stay share one bar and one list. Accounts, Rank and Settings load after the first Overview.

| Check, Linux x86_64, synthetic data | Result |
|---|---|
| `check-frozen.sh 8896ed20 3df96f0b`, and a read of the whole product diff `beeb8371..3df96f0b` (78 files under `desktop/`) for inline tests and bypasses | Pass, none found |
| Reviewer's trusted run `20261224T234638Z-3df96f0bf8ca`: `slice10a1` | 94 of 94 in Chromium and WebKit |
| `slice10a1-first-open` in the same run | Pass. Start script 341,936 bytes gzip against 436,372. First Overview 436 ms against 682 ms (ratio 0.64). The 50% limit is due when 10a ends |
| Builder's runs `20261224T225454Z` and `20261224T232840Z`: native `backup-inspection`, `theme-select`, `persistence`, `navigation`, `restore-apply`, `smoke`, `leagues`; CI-style launch journeys `local-log-consent`, `tray`, `limit-insights`, `weather-votes`, `single-instance`, `background-core` | Pass (not repeated by the reviewer) |
| Builder: type check, IPC contracts (79), desktop and website builds, performance gate | Pass, on `ed4da70a`; type check again on `3df96f0b` |
| Builder: full renderer suites on `ed4da70a` | 480 pass, 2 fail in each browser. The failures are the test defects below |

**Test defects for the test owner** (none blocks this build): `workbench.spec.ts:373` expects square corners against SC-061 point 1. `activity-history.spec.ts:264` was already unstable in Chromium. `ledger.spec.ts:219` reads the session count before the year has loaded, and the same temporary 100 occurs on `beeb8371`.

Not verified: `visual` (needs `OPENUSAGE_VISUAL_FONT`), Windows, macOS, a real phone. The owner judges the look. Still different from Prototype 4 and left for 10a-2 and 10a-3: the key board frame and screws, LED bars, dials, play strip, phone dock and header, the place of the error bar, the first-run tool list, the loading board, the failed-start picture and sticky table heads. `--muted` is lighter than in the prototype to keep 4.5:1 contrast.

## December 24 · Slice 8a accepted locally

Claude Opus 5.6 (`medium`) reviewed the frozen tests, then the whole product difference `2b930c82..587a2a87` (9 files), and merged `587a2a87` into local `main` as `18982666`. It wrote none of the tests or product code. Gemini Neon wrote the tests (freeze `70171364`, correction T1 `9d8e7e91`) and Gemini Helium wrote the build.

A backup or checkpoint restore now brings back the saved Compare layout, and clears an old one when the copy has none. The readings export receipt accepts only account counts from 1 to 4294967295. The trusted runner runs the native journeys without Git. A paused account stays paused after a restart, for Codex and for the scheduled tools, until the person starts monitoring or signs in again. The pause is a `paused:PROFILE_ID` row in `adapter_settings`, so the schema version does not change. A restore clears every saved pause, because each restored account signs in again.

| Check, Linux x86_64, synthetic data | Result |
|---|---|
| `check-frozen.sh 70171364 587a2a87`, and `check-frozen.sh 9d8e7e91` on the merge, with a read of the full product diff for inline tests | Pass |
| Reviewer's trusted run `20261224T163932Z-587a2a87885e`: `slice8a` group and `native=slice8a` (3 journeys) | Pass |
| `monitoring` in the same run | Failed only on the old line 677, which expected Pause to save nothing. With the T1 assertion the whole journey passed on a scratch copy. It was not repeated at `9d8e7e91` |
| Restore with a paused account in the backup and in the workspace, and the checkpoint undo (temporary storage test) | Pass |
| Builder's trusted run `20261224T155928Z-587a2a87885e`: `backup`, `restore-preview`, `restore-apply`, `restore-checkpoint`, `codex-refresh`, `adapters` | Pass |
| Rust workspace in 52 processes, on a scratch merge with the same product tree | 778 tests: 775 pass, 0 fail, 3 ignored. Four passed only in a second run: three needed a shorter `TMPDIR`, and `cancellation` timed out once and then passed 3 of 3 (cause not confirmed) |
| Format, Clippy (workspace and `native-test`), type check, IPC contracts (79/79), dependency policy | Pass |

Not verified: Windows, macOS and real provider accounts. GitHub CI was red on `8bf1eb8e`. The push of this merge tests the separate `Background thirty days` job.

## December 24 · Slice 6a accepted locally

Gemini Neon (`xhigh`, `antigravity_3`, continuing "Slice 6a · review" under the temporary rule 14 fallback; wrote none of the tests or code) reviewed the Slice 6a tests (`57d18800`), blocked freeze on `R1`–`R3`, verified the test owner's CI `Launch journey` harness repair (`01550b7f`), reviewed the full product difference `3f94c16a..48498fc3` (5 files: `crates/openusage-cli/src/{main,status,widget}.rs`, `docs/install.md`, `crates/openusage-cli/README.md`) against freeze `06cd57f2` (`3f94c16a`), and merged `48498fc3` into local `main` as `7a149453`.

`openusage` (`status`, `status --json`, `statusline`, `widget`, `widget --waybar`, and bare `openusage`) now feeds Waybar, tmux, KDE Plasma Command Output, GNOME Executor and custom `status --json` bars strictly read-only with no webview/GTK dependency, while OpenUsage runs and after it closes. `status --json` (`schemaVersion: 2`) adds `provider`, provider-specific `quota.source`, `resetState` (`expected`, `due`, `unconfirmed`, `confirmed` from `reset_assessments`) and exact basis-point `pace` from the shared Rust calculation (`openusage_storage::pace::window_pace` + `Storage::past_window_warnings` per SC-058). Every surface supports repeatable `--profile`, `--provider` (with `claude-code`, `gemini-cli`, `copilot` aliases and `github-copilot`→`copilot` local tool mapping), `--limit`, `--direction remaining|used` (with low thresholds staying on remaining quota), and independent `--pace-state`/`--pace-mark`/`--pace-projection` controls without editing `tray.v1.json`. Unscoped `openusage widget` continues to follow desktop `tray.v1.json`, missing quotas stay `Not available` (`class: "unavailable"`, no `percentage`), empty scopes give `class: "empty"`, marks keep exact precedence (`Reset time passed` > `Stale` / `Freshness unknown` > `No reading record` for `legacy_gap`, each `class: "marked"`), connection labels stay visible with or without saved quota, and locked/no-workspace states exit `7`/`8` on `statusline`/`widget` (`0` with `class: "unavailable"` on `widget --waybar`).

| Check on `48498fc3` and the merge `7a149453`, Linux x86_64, synthetic data | Result |
|---|---|
| `bash tests/check-frozen.sh 3f94c16a` on `48498fc3` and `7a149453`, plus full diff review (5 product files) | Pass. Protected paths and inline tests unchanged; verified `legacy_gap` sets `complete: false` in `status.rs` and `No reading record` + `class: "marked"` in `widget.rs` |
| Independent trusted run `20261224T130750Z-48498fc3dc40` against `3f94c16a`: `cli` (6/6), `slice3a` (6/6), `slice3b` (6/6), `slice6a-unit` (26/26), `slice6a-prod` (2/2), `slice6a` (7/7), `native-bars` (`bars-and-terminal`) | Pass (all 7 groups) |
| Post-merge regression journeys on `7a149453`: `tray-journey.mjs` (`NATIVE-TRAY-001`) and `cli-status.mjs` (`NATIVE-CLI-STATUS-001`) | Pass |
| Format, workspace Clippy (`--workspace --all-targets -- -D warnings`), `openusage-cli` `--features native-test` Clippy, full `openusage-cli` tests (`default` + `native-test` `slice6a_bars`) | Pass |
| Whitespace (`git diff --check 552da142 HEAD`), dependency policy (`problems: []`), Python tool tests (118 run, 48 skipped, 0 fail), `test-hygiene` / `native-driver-stop` / `trusted-runner` / `git-safety` (17/17) | Pass |

Reversible choices, recorded in [SC-064](srs-clarifications.md#sc-064-bar-and-terminal-surfaces-pace-and-scoped-instances): CLI flag spellings (`--profile`, `--provider`, `--limit`, `--direction`, `--pace-state`, `--pace-mark`, `--pace-projection`), compact pace text layout, Waybar `class` split between `"empty"` and `"unavailable"`, and suppressing pace text when `pace.state == not_available`.

Not verified: Windows, macOS, real Waybar/Plasma/GNOME/tmux hosts, real provider accounts, and hosted GitHub CI (pending the push of `main`, which also re-runs `Launch journey` with the accepted `01550b7f` harness repair).

## December 24 · Slice 7a accepted locally

Claude Opus 5.6 reviewed the first build `e6b08d0d` and rejected it on B1 (lost Quit at hand-over), B2 (closed restore previews pruning the undo point) and B3 (installed size and duplicate soak report). Claude Opus 5.5 reviewed the new cases T1 to T4 and froze `98e0ef6a` (`cfcebc84`). Gemini Neon at `xhigh`, continuing this review thread under the temporary `antigravity_3` routing override, reviewed the full product difference `e6b08d0d..434ce69a` (11 Rust files and `docs/architecture.md`) and merged `51b915fb` into local `main` as `2761487e`. None of these reviewers wrote the tests or product code.

On Linux, OpenUsage now runs as one process that changes its program with `execve`: `openusage-desktop` while a window is open and `openusage-background` without a web view while closed to the tray. Both programs use the StatusNotifierItem tray icon (`status_icon.rs`). `Turn` (`handover.rs`) coordinates Quit, later launches, tray clicks and program changes under one lock, and `StatusIcon::close` half-closes D-Bus to drain already-delivered clicks before `execve`. One instance is enforced via a lock and socket in the data folder, also with long runtime paths or no runtime folder. Automatic restore points stay under 56 MiB (leaving 8 MiB of the 64 MiB cap for logs and caches) while `.undo` preserves the checkpoint that undoes the last applied restore across restarts and cancelled previews. SQLCipher no longer repeats `mlock` warnings and serializes concurrent initialization. The release profile uses `opt-level = "z"` and `lto = "fat"` while keeping unwinding.

| Check on `51b915fb` and the merge `2761487e`, Linux x86_64, synthetic data | Result |
|---|---|
| `bash tests/check-frozen.sh 797fa496` on `2761487e` and `check-frozen.sh cfcebc84` on `51b915fb` | Pass. Protected paths and inline tests unchanged |
| Independent trusted run `20261224T114828Z-51b915fb4d2e` against `cfcebc84`: `native-single-instance` and `native-background` | Pass. `quit-while-closing` 0/25 lost, `quit-while-opening` 0/16 lost, `thirty-days` 55.6 MiB / 75 points, `undo-after-previews` 20 previews / 54.2 MiB kept |
| Builder trusted run `20261224T105056Z-51b915fb4d2e` against `cfcebc84`: `cli`, `catalog`, `workers`, `renderer`, `dispatch`, `hook`, `single-instance`, `background`, `limit-insights`, `interval`, `connections`, `codex-refresh`, `projects` | Pass (the 3 restore journeys fail only on gitless `/tmp/ou-cand`, queued in 8a) |
| Independent `restore-preview`, `restore-apply`, `restore-checkpoint`, `points` (75 previews), `after` (0/25 stays) and `reverse` probes on `51b915fb` | Pass |
| Launch journeys in parallel on `2761487e`: `smoke`, `local-log-consent`, `tray-journey`, `leagues`, `limit-insights`, `weather-votes` | Pass (all 6) |
| Rust workspace in 50 processes on `2761487e` | 774 tests: 771 pass, 0 fail, 3 ignored. Doc tests and native oracles pass |
| Format, Clippy (`--workspace`, `native-test`, `pi-native-qualification`, `codex-native-qualification,pi-native-qualification` on Rust 1.99.1) | Pass |
| Dependency policy, whitespace, tool tests (16/16), type check, build, IPC contracts, leaderboard (79/79), Rank retention and private sync (29/29) | Pass |
| Standalone 25-minute release soak (`.recovery/slice-7a/soak-51b915fb/idle-budget.json`, SHA-256 `79b757f6…14`, app `81e49b01…f6` verified against `.tools/build-target/release/openusage-desktop`) | Pass (`failures: []`). Installed **47.43 / 48 MiB** (0.57 MiB room), tray **11.61 MiB** (<= 30 MiB target) / **0.003% CPU** / no web view / no timer < 60 s, open **454.18 MiB** / **0.483% CPU**, return **266 ms p95** (max 308 ms), Quit exit 0 |

Reversible choices, recorded in [SC-063](srs-clarifications.md#sc-063-the-background-process-one-instance-and-the-storage-cap): one process changing programs via `execve`, 56 MiB for restore points and 8 MiB for logs and caches (removed points cannot be recovered, while the undo point of the last applied restore always stays), hand-over waiting until reads, scans and sign-ins are idle, and 60-second checks for captures and website refreshes while closed.

Follow-ups recorded outside this slice: ship `openusage-background` in `scripts/package-npm.py` and `scripts/sbom.py` before Slice 9 (or combine background + CLI into `openusage`, which prototyped at 39.03 MiB, if later slices exceed the 0.57 MiB headroom); replace `#[allow(dead_code)] #[cfg(unix)]` with `#[cfg(all(test, unix))]` on `test_executable` in `desktop/src-tauri/src/lib.rs` (test owner cleanup). Open-window memory (454.18 MiB) still misses the non-blocking 200 MiB target.

Not verified: Windows, macOS, a real desktop tray, real accounts, AppImage and `.deb`, and hosted GitHub CI (pending the push of `main`, which also proves the `819e47f0` CI fixes on GitHub).

## December 24 · Slice 5d accepted locally

Claude Opus 5.6 at `xhigh`, standing in for Astra, reviewed all product files of the build `99002da0` and accepted them. It wrote none of the tests or code. The merge on `main` is `ff1da798`, and the freeze commit is `bec32f55`. The first check rejected `0c3e4459` with six defects (R1 to R6). The review of the repair found a seventh (R7). All seven were fixed at the first attempt, and R1 to R6 have a [frozen case](acceptance-traceability.md#december-24--slice-5d-cases-for-the-build-findings-r1-to-r6).

Settings, Tools has a project switch for Claude Code, Pi and ZCode, off by default. With it on, Overview shows tokens, share, estimated value and Change for each project. Tokens that the logs cannot place go to Unknown project. People can rename, link and unlink projects without changing a count. Names enter a backup or export only when the person ticks "Include project names". A restore turns no switch on.

| Check on the merge `ff1da798`, Linux x86_64, synthetic data | Result |
|---|---|
| Trusted run `20261223T230240Z-ff1da79844ad` against `bec32f55`: `cli`, `catalog`, `workers`, `renderer` and all 19 `projects` cases | Pass |
| Launch job: `smoke`, `local-log-consent`, `tray-journey`, `leagues`, `limit-insights`, `weather-votes` in parallel | Pass |
| `backup`, `restore-apply`, `restore-preview`, `restore-checkpoint`, `local-data-deletion`, `token-rate`, `agent-activity`, `alert-history`, `reset-notifications` | Pass |
| Rust workspace in 44 processes | 773 tests: 770 pass, 0 fail, 3 ignored. Doc tests pass |
| Format, Clippy, Pi and Codex qualification, native oracles | Pass |
| Type check, build, contracts, tool tests, Git safety, dependency policy, Rank and private sync services | Pass |
| Page tests in Chromium and WebKit | 897 of 898 pass |
| Web workspace on laptop and phone in Chromium and WebKit | 60 of 60 pass |

R7 has no frozen case. When a project report failed once after the switch went on, the app did not read unchanged logs again. The builder forced that failure in a temporary build: the project stayed missing on `37ea9443` and appeared after the next pass on `99002da0`.

The failing page test is `activity-race.spec.ts:258`. It fails 5 of 10 Chromium runs on an idle computer and is not a CI step. The [Slice 5c record](#december-23--slice-5c-accepted-locally) has the same rate on older builds. `token-rate` (`partial-day`) failed once while 13 journeys ran together, and passed with less load. `subscriptions`, `quota-read`, `operational-alerts`, `application-export`, `share-images` and `daily-chart` stop at steps older than this slice. The [test owner notes](session-handoff.md#refresh-repairs) list them.

Reversible choices, recorded in [SC-060](srs-clarifications.md#sc-060-project-names-consent-and-links): when Change is "Not available", and which folder names count as evidence of a project.

Not verified: real logs, a custom `PI_AGENT_DIR` through the app, Windows and macOS. Presentation mode arrives with Slice 6b.

## December 23 · CI repair accepted locally

Claude Opus 5.6 at `xhigh`, standing in for Astra, accepted the repair. It wrote none of the tests or code. The product build `19278451` is on `main` in `7b0a2825`. The test corrections are `fc234e71` (R3) and `79b41576` (R4 and R5), and `79b41576` is the freeze commit.

- **Tray (OU-NFR-017).** Closing to the tray no longer leaves dead web view helpers behind. The restarted app collects the ones it inherits.
- **Rank (OU-BOARD-002).** "Join with GitHub" works while the public standings load. The sign-in waits in the same queue as the reads, and leaving the section drops it unsent.

Every CI step that can run on this computer passes, on Linux x86_64 with synthetic data. The [full table](acceptance-traceability.md#december-23--ci-repair-check-on-the-merge-7b0a2825) covers `7b0a2825`. On `79b41576`, these steps ran again:

| Step | Result |
|---|---|
| Rust workspace | 773 tests in 44 processes: 770 pass, 0 fail, 3 ignored. Doc tests pass |
| Format, Clippy, Pi and Codex qualification, test hygiene, whitespace | Pass |

The workspace tests ran from the binaries of the CI command, but split into separate processes. In one process they took 20 minutes under load, and split they took under 4.

Not verified: hosted CI, Windows, macOS, the scanner rebuild and the full renderer suite. The Git `bash` path on Windows and `sudo prlimit` on the Linux runner need the first hosted run.

## December 23 · Slice 5c accepted locally

Claude Opus 5.5 reviewed `a87c5220` against freeze `20e8b805`, standing in for Astra during its usage limit. It reviewed all 25 product files and wrote none of the tests or code. No blocking finding. After the [CI repair](#december-23--ci-repair-accepted-locally), it merged the build into `main` as `669e8a21`. The guard passes on the build against `20e8b805`, and on the merge against `06a9243b`.

| Check on the merge `669e8a21`, Linux x86_64, synthetic data | Result |
|---|---|
| `token-rate` and `agent-activity` (trusted run `20261223T180457Z-669e8a215d02`) | Pass |
| Launch job: `smoke`, `local-log-consent`, `tray-journey`, `leagues`, `limit-insights`, `weather-votes` in parallel | Pass |
| Type check, build, contracts, renderer startup, leagues and consent steps, web workspace on laptop and phone | Pass |
| Format, Clippy, Pi and Codex qualification | Pass |
| Rust workspace in 44 processes | 773 tests: 770 pass, 3 ignored. Doc tests pass |

Overview shows average tokens per minute beside the cache breakdown. It shows dates, coverage as "N of M days", a breakdown by type and Not available for a missing part. Settings has a "Claude Code activity" switch, off by default, that shows every added hook before Turn on. Overview then lists sessions and subagents with state and counts. Activity lives in private files beside the database and stays out of backups, exports and sync.

The checks ran on Linux x86_64 with synthetic data in private homes. The frozen guard passed. Trusted run `20261223T142809Z-a87c52204f54` passed every token-rate and agent-activity journey. In a review journey with Gemini, one of the 16 tools that one scan reads together, the average fell from 0.2 to 0.1 tokens per minute between the 12:00 and 18:00 scans. Those tools rescan on each pass, so their end time moves without an unchanged check. Weather votes, limit insights and smoke pass on the candidate. Local consent fails as on `main` (see T1). The tray journey could not run outside the checkout that built its fixture.

Reversible choices accepted:

- A rate above 0 and below 0.1 shows <0.1. Only tools with saved data in the range count, as in the cache breakdown.
- An unchanged check refreshes the open page and counts only for the scan it names.
- A permission notice leaves the session alone while a subagent awaits approval. A session seen only through its subagents shows Unknown.
- Removing the hooks by hand turns activity off and deletes it.
- "Delete all local data" now accepts `captured`, the activity folder and the two scanner files. Before this, the deletion refused any workspace that held the fingerprint cache or a capture.
- Settings that cannot change after a deletion leave hooks that write nothing.

For the test owner: `tests/renderer/activity-race.spec.ts:258` fails about half of 40 repeated Chromium runs under load on both `20e8b805` and the candidate (builder's evidence). One storage test missed its own 10-second deadline with 20 test threads and passes alone.

Not verified: a real Claude Code process, live accounts, WebKit page tests, macOS and Windows.

## December 23 · Slice 4 warning follow-up accepted

Astra accepted `49db4e95` against freeze `4a314a30` after reviewing all seven product files. [SC-058](srs-clarifications.md#answers-23-december) lets qualified past windows add a warning when more than half of their errors would exhaust the time left at today's pace. Compare keeps the measured rate, hides the conflicting projection and counts the account once. A measured Fast burn stays. History warnings require a live account, even when the result for that reading is cached.

Independent Linux x86_64 checks used synthetic data in private homes. The frozen guard and whitespace checks passed. Trusted run `20261223T113122Z-49db4e95c8b7` passed 58 storage cases, 50 Chromium and WebKit cases and four native journeys covering roster, weekly and historical pace and Weather votes. All 79 contracts and the separate native limit insights journey passed.

On `a6347a7a`, pausing one of two accounts left both in High burn. The same native check on `49db4e95` counted one. The paused reading had 42% used with 1,799 seconds left at 84 points per hour, giving 83.98% projected. Reconnecting through the synthetic adapter restored the range and Fast burn on the same reading. This check did not exercise a real provider login, hosted service, macOS or Windows.

## December 23 · Slice 4 insights accepted locally

Astra accepted product commit `6802e245` against `3f39a2db` for [SC-056 items 1–3](srs-clarifications.md#sc-056-personal-usage-weather-and-launch-usability). Left and Compare share pace samples and window-dependent periods. A pending earlier reset stays visible beside a prediction for a future deadline. Ghost Mode uses up to 30 windows. Weather checks consent and current answers after opening the credential store and sends due votes even when Left is closed.

On Linux x86_64 with synthetic data and private homes, the independent frozen run `20261223T040009Z-6802e245289d` passed 30 pace, 17 insight, 5 Weather and 46 Chromium and WebKit cases plus the Weather votes, roster pace and weekly pace journeys. The separate limit insights journey and 79 contract cases passed. The frozen guard passed before integration. Astra reviewed the test owner's separate correction `61ac1d1b` under SC-048. It permits the shared reset helper to go unused in the Weather target. Integrated formatting and workspace Clippy passed on Rust 1.99.1.

The integrated run `20261223T040640Z-0d6be3575924` checked merge `0d6be357` against corrected freeze `61ac1d1b`. The guard, 52 storage cases, 46 renderer cases and three native journeys passed again. Type checking, all 79 contract cases and the separate native limit insights journey also passed.

[Item 3a-1](#december-23--slice-4-warning-follow-up-accepted) later corrected Lasts until reset when qualified history predicts an earlier run-out. The owner changed that rule after the freeze. Live accounts, the hosted service, macOS and Windows were outside this check.

## December 23 · Page repairs accepted locally

Astra accepted `89b47d88` after reviewing the product diff and the test owner's separate correction `987c3f3a`. Compare keeps status and controls inside the native row header and uses the visible alias as its accessible name. The corrected filter journey checks one header, its exact name and the visible alias. The old assertion also counted the timestamp and button text. The frozen guard passed against `72430e02` before integration and against `987c3f3a` afterwards.

The bundled table now prices saved days and shows its date. Unknown components remain unpriced and scanner estimates sum exactly per currency (SC-053). Account and window links use each profile's tool. Compare retains the table during reloads and opening Left skips failed quota loads.

Linux x86_64 checks used synthetic data and private native homes.

- Type checking, frontend build, 79 contracts, four hygiene checks and 276 affected Chromium and WebKit cases passed. Direct checks confirmed menu access at 320 and 360 pixels and no reread of the failed quota.
- Trusted run `20261222T204217Z-89b47d88cd69` used the integrated commit for both revisions. All 18 pace tests, 22 roster and 14 renderer cases, 14 native cache and pricing cases and the native roster journey passed.
- Formatting, Clippy and 257 storage tests passed with four test threads, including the concurrent export case. The crash helper runs only through its parent. A shared target reused another worktree's binaries in the first run (30 pace tests instead of 18). These results come from a fresh export that rebuilt the candidate under the shared lock.

## December 23 · Codex refresh accepted locally

GPT-6.3 Astra reviewed the Opus 5.6 build through `2be50dc2` against [the frozen cases](acceptance-traceability.md#december-22--refresh-repair-tests-frozen-at-1c0efc17). The candidate passed `bash tests/check-frozen.sh be049cfc`. Review of all 17 product files found no inline test changes or bypasses. The merge retains the owner’s workflow update at `72430e02`.

Codex resumes eligible accounts after restart with a reviewed program. Pause and Start work with that permission. Enabling another tool leaves Codex alone. Each successful sign-in ends the previous reading’s live status and requests one new reading, even with matching provisional descriptions (OU-ID-008, SC-057). The first read can occur during a manual cooldown. It respects provider spacing and backoff and leaves that cooldown unchanged (OU-MON-002, OU-MON-005, SC-052). The automatic cycle is five minutes regardless of legacy settings (SC-055).

Independent checks on Linux x86_64 used synthetic data and private homes.

- `codex-refresh`, `interval`, `adapters`, `roster`, `log-parity` and `monitoring` passed. The last ran for 912 seconds including restart. Desktop Rust with `native-test` passed 218 tests with one ignored.
- Repeating sign-in made the old reading stale and produced a fresh run. A changed account entered review. The backoff probe waited 35 seconds. Pause and Start after restart and the unrelated tool toggle passed. Two connected Codex profiles each read once after restart, with quota requests 2.017 seconds apart.
- The [test owner notes](session-handoff.md#refresh-repairs) cover two independently reproduced failures outside these groups. The builder also reported older failures in `device-login`, `first-account-read`, `refresh-cooldown` and `quota-read` on both builds. Full CI, real accounts, macOS and Windows remain unverified. No publication.

## December 22 · Checkpoint restore repaired and baseline closed

Opus 5.6 at xhigh reviewed and accepted `787ae14b`, standing in for Astra in a thread that wrote neither the code nor the tests. A checkpoint now restores over a workspace that holds adapter settings, usage observations, prices or account amounts (OU-BACKUP-008). Those four tables have no profile parent, so no cascade cleared them, and the old rows collided with the restored ones. Restore now clears every table it copies, inside the same transaction.

Linux x86_64, synthetic data, private homes, pinned Rust 1.99.1:

- The frozen case fails on `523522cb` with `WriteFailed` and passes on `787ae14b`. The frozen guard, formatting, workspace Clippy, type check and contract tests pass. The Rust workspace gives 732 passes, no failure and three ignored cases (two child entries and the dispatch test). Both independent backup verifier tests pass.
- The native restore-preview, restore-checkpoint, restore-apply, backup and backup-inspection journeys pass on the built app. They ran from the Git checkout, because the trusted runner cannot run them ([open](reviews/2026-12-22-slice-evidence.md#green-baseline)).
- A private probe filled all 60 exportable tables. After a restore from an empty or a version 1 source, only settings, notification receipts, operational alert state and the Compare layout keep rows. Restoring the checkpoint brings the other records back. The planned exceptions are the sign-in state, stopped monitoring, suppressed queued notices, paused reserves and removed recovery watches. A forced write failure during the restore left every table unchanged.
- A source without these rows leaves them empty. That is a full replacement, like theme and time zone. Tools return to their default on or off state, monitoring stays stopped, and an empty price table falls back to the bundled prices.

**Baseline closed**, except for the [page repairs](session-handoff.md#page-repairs). The page suites did not run again. Their last result stands, because no file in `desktop/src` changed since `c38e81cd`. Not run: the dispatch test, the `pi_grouped` and `pi_scale` targets, macOS and Windows.

## December 22 · Baseline tests frozen at fc3415b5

The [test results and reproducers](acceptance-traceability.md#december-22--baseline-tests-frozen-at-fc3415b5) cover synthetic Linux x86_64 data on product `c38e81cd`. No product files changed outside test regions. Restoring the checkpoint over an existing workspace failed with `WriteFailed` at this freeze (OU-BACKUP-008, repaired above).

- Doctor, type check, all 79 contract cases, native script syntax, test hygiene, Python tools, renderer build and Rust formatting passed. Workspace Clippy passed with the pinned Rust 1.99.1. System 1.100.1 separately flagged `needless_bool` in monitoring.rs and `needless_range_loop` in provider.rs.
- Engineering verify against `c38e81cd` stopped at the storage tests. A focused storage run passed 49 library cases. Running all five default storage integration targets with pinned Rust gave 44 passes and the checkpoint failure. The remaining workspace packages on system Rust gave 475 passes and two ignored cases (dispatch and a child entry point). No full pinned workspace pass claimed.
- Chromium and WebKit passed 864 of 884 cases. Each browser reproduced the eight queued page failures and both added Compare regressions. Ledger line 219 and Explore line 196 passed under suite load. The earlier Chromium run also timed out on reassociation consent at activity-race line 258. It passed in the final run, so the cause remains open. WebKit required the bundled host libraries.
- The native-test build and CLI came from Cargo JSON paths on the shared target. Private Xvfb runs with synthetic homes passed all 11 adapter and 12 existing cache and cost cases. Both added cost cases failed as recorded. No live account, other platform or hosted checks.

## December 22 · Refresh repairs accepted locally

Astra accepted `7d353abb`, merged at `066c7e62`. Three older defects are fixed. Connected adapter accounts refresh by themselves again after an app restart, with one immediate read. Before, they got a schedule only at creation. While Codex is turned off, Refresh Now and Start monitoring no longer reach it and answer `provider_disabled`. The status no longer says "Monitoring paused" while only adapter accounts refresh. Settings that cannot be read count as off.

Linux x86_64, synthetic data: the desktop tests, Clippy, the dispatch test and the native monitoring, interval, connections, persistence and smoke journeys passed. The adapters journey fails only the seven known cases, and the contract tests only the six known ones. Private probes cover the restart with a key put back by hand. A restart with the system key store, live providers, macOS and Windows are not verified. Codex still needs a sign-in and Start monitoring after each restart ([next](session-handoff.md#refresh-repairs)).

## December 22 · Direct spacing accepted locally

Slice 2b. Astra accepted `aef369b4`, rebased as `621e25bf` and merged at `f358f958`. Two reads of one provider start at least 2 seconds apart, whatever starts them (OU-MON-002, OU-MON-003, OU-MON-005, SC-052). `provider/start_gate.rs` holds one gate for each provider, and the 2 seconds run from the moment the contact is certain. Waits and direct reads no longer hold the workspace lock. Turning a tool off, Pause, a revoked permission and a longer interval stop a read that has not contacted its provider. `clock.rs` gives all limits one clock that counts sleep, as most comparable open-source tools do.

Linux x86_64, synthetic data: `verify --base c800e01 --run`, the frozen guard, the isolated dispatch test and the native monitoring, interval and connections (two runs) journeys passed on `aef369b4`. The adapters journey fails only the seven known `evaluatedAtMs` cases. After the rebase the desktop tests, Clippy and the guard passed again. Sleep was simulated.

Changed for the user: Refresh Now for an adapter respects the 30-second cooldown, the retry time of the provider and the adapter floor. A slow answer delays only the next read of the same provider.

Open: the Copilot sign-in poll still waits for the network under the workspace lock. Codex connection checks and sign-outs are not spaced. A read that falls due during sleep can start up to 60 seconds after waking. The page contract refuses the answers `rate_limited`, `disabled` and `error` of a refresh (`desktop/src/contracts.ts:2152`). Real suspend, live providers, macOS and Windows are not verified.

## December 22 · Review of Slices 1 to 10

The [review](reviews/2026-12-22-all-slices-review.md) has a verdict for each slice. On local `main` at `3df4fd7`, type check, contract tests, Clippy, the Rust workspace tests and the page tests fail, so CI would refuse it. Most failures are old test expectations. Eight page cases show four small product defects. Slice 2b is not complete, because direct reads ignore the two-second spacing. The Slice 5b cost panel prices one day only and lists one scanner amount for each saved row. The [task queue](task-queue.md#priority-order) has the order of repair.

## December 21 · Slice 5b accepted locally

Merged `slice5b-build` at `50de352` into local main. The candidate passed all 25 cache-cost and log-parity journeys on synthetic Linux x86_64 data in UTC. SQLCipher and static renderer checks confirmed partial coverage for mixed and grouped-only usage, with superseded legacy usage excluded. [Verification details](reviews/2026-12-22-slice-evidence.md) include the existing formatting failures in slice3b_fixtures.rs, identity.rs and virtual_time.rs. The full engineering gate remains open.

## December 21 · Slice 5b grouped cost coverage

Product `45d90ce` addresses E1 (OU-COST-001). The desktop counts each selected grouped period once as unpriced and retains its scanner estimate. A private SQLCipher probe reproduced the missing 90 tokens at `1251a4b`. The corrected mixed result had 160 priced and 90 unpriced tokens, both scanner estimates (160 and 4321 USD micros), unknown channel and no savings. Grouped alone had 90 unpriced tokens. Replacing legacy Codex with 50 grouped tokens left 140 unpriced and only the OpenCode estimate.

Linux x86_64 synthetic UTC run `20261221T151930Z-d3e912f28d86` passed native build, 12 cache-cost and 13 log-parity journeys. Doctor, frozen guard against `cd24307`, hygiene, whitespace and staged secret checks passed. Engineering verify against `1251a4b` stopped at rustfmt in unchanged slice3b_fixtures.rs, identity.rs and virtual_time.rs. The E1 probe checked Rust summaries. The subsequent independent check confirmed static rendering of the coverage counts.

## December 21 · Slice 5b build

Candidate `347bbd4` addresses C1 and C2. Complete and missing-input scans compare each source, date and model with the higher saved total in the same transaction. Schema 28 lets a difference refer to a source with raw evidence only. Backup validation requires a corresponding day or observation. The existing detail list reads these differences. Only the requested parser signature changed in virtual time.

Linux x86_64 synthetic UTC run `20261221T144304Z-d0a8bea28692` passed native build, 12 cache-cost and 13 log-parity journeys. Private SQLCipher probes kept 100 after repeated scans of 40, recorded one difference, raised another day and recorded disappearing days once. Snapshots validated after each scan. The earlier build also passed mixed scan transitions, rollback and backup export. A synthetic SQLite migration preserved an existing difference. Native backup inspection passed after flattening the validation query to respect the SQL depth limit. Doctor, protected paths, whitespace, staged secret checks, hygiene and renderer build passed. Engineering verify stopped at workspace rustfmt. The remaining virtual time hunks predate the slice.

`2dd6011` and `f1c0f26` later corrected this verifier, and the three restore journeys passed with candidate `930aedb`. At this build OU-BACKUP-008 was unverified. Run the unchanged native restore-preview, restore-checkpoint and restore-apply journeys in the Git checkout with the candidate binaries and a short private fixture root. All reached checkpoint verifier line 98. The expected profiles from list_profiles include provider and authMode. The verifier builds five fields without either and requires exact equality. Independent confirmation needed. The acceptance archive lacks Git metadata required by these three scripts and backup inspection.

### Earlier candidate

Candidate `de4a243` addresses B1–B3 from the check of `5c2a8d1`. Rust computes the selected cache rate after combining tool counts. Last-only Codex copies share a key based on thread, timestamp, model and counters. Ordinary scans use the [pinned LiteLLM snapshot](https://github.com/BerriAI/litellm/commit/1046716b6d3d45f30d5efad42becbd440d6187ee) only for the recorded date of November 2, 2026. The commit date is evidence of the snapshot, with no verified price interval. Other dates retain scanner estimates and report unpriced tokens.

Linux x86_64 synthetic UTC run `20261221T142421Z-a6d3f0b9b9cf` passed native build, 12 cache-cost and 13 log-parity journeys. Separate private native probes returned 90% with a zero-input tool, 16 total and 6 output for the archived last-only copy, and 4,600 priced tokens on November 2 versus 4,600 unpriced on November 3. Both scans kept the estimate of 9,875 USD micros. Doctor, frozen paths, changed Rust formatting and staged secret checks passed. Verification passed whitespace, hygiene and renderer build before workspace formatting failed. TypeScript reported TS2322 in the frozen roster spec at line 346. Independent check pending.

### Earlier fixes

Candidate `9e97803` on `slice5b-build` addresses the independent check of `b3a6f57` for OU-CACHE-001–002, OU-COST-001 and OU-LOG-011. The base is `d26e7f4` and the freeze is `018819d2d615805ea1f0ac47804337395079e591`. Independent recheck pending.

Scan evidence now shares the source transaction and retains the higher day/model total. Selected sources include earlier saved days. The view computes records from days before combining weekly or monthly buckets. The scanner retains its original USD estimates. Ordinary scans use component rates from the pinned LiteLLM snapshot for five exact model identifiers with assumed model availability dates. Unknown models and writes without a known duration remain unpriced. Unresolved quantities count toward incomplete coverage. Arithmetic and restore reads reject out-of-range values.

Linux x86_64, synthetic UTC run `20261221T141553Z-a3082b1abeb0` passed native build, 12 cache-cost journeys and 13 log-parity journeys. Frozen paths, whitespace, staged secrets, formatting of the Rust files changed in this fix and 15 report tests passed. Separate storage probes retained 100 tokens at 10% after a 40-token rescan, reported 6 priced and 100 unpriced with missing reads, returned 100% for maximum reads and rejected MAX + 1. A copied missing-input fixture produced 16 tokens in the pinned scanner.

`engineering.py verify --base d26e7f4 --run` passed whitespace, test hygiene and renderer build, then stopped at workspace rustfmt differences including frozen tests. Desktop Clippy has four remaining diagnostics in unchanged code. Storage checks passed 22 of 23, with the existing missing `active_profiles_limit` trigger in `altered_schema_and_broken_record_invariants_are_rejected`. Live accounts, historical price effective dates, full renderer coverage and other platforms remain unverified.

### Initial build and checks at 1a4cc8e

- Added `crates/openusage-storage/src/schema_v27.sql` (`usage_observations`, `usage_prices`, `usage_account_amounts`) and `crates/openusage-storage/src/usage_evidence.rs` with exact `u128` normalization of inclusive/disjoint token counts, weighted input cache hit rate calculation with explicit unavailable reasons (`Incompatible scope`, `Overlap unknown`, `Cache reads exceed input`, `Input tokens missing`, `Cache reads missing`, `Cache writes missing`, `No input tokens`), and separated billing-channel API-equivalent value and cache savings calculation (no cross-currency totals, no subscription/balance/metered mixing, partial price coverage counts, dated bundled rates). Wired schema v27 validation and copy in `crates/openusage-storage/src/backup_validation.rs`.
- The revised Codex reader processes bounded JSONL lines under consent and cancellation checks. Serde skips unrelated fields. The scanner reconciles missing input against deduplicated cumulative deltas at model, agent, day and report boundaries. Incomplete inspection withholds the split.
- Added `inputCacheHitPercent`, optional `cacheHitReason`, and optional `cost` to `LocalUsageView` (`desktop/src-tauri/src/local_usage.rs`, `desktop/src-tauri/src/local_usage/scopes.rs`, `desktop/src/contracts.ts`), keeping older mock fixture shapes valid while rejecting unknown keys.
- Added the `native-test`-only `usageEvidence` operation in `desktop/src-tauri/src/workspace/monitoring/virtual_time.rs` feeding raw observations, dated bundled prices, and account amounts directly into production storage/normalization/pricing.
- Added `[data-usage-breakdown="cache"]` and `[data-usage-breakdown="cost"]` with labelled `data-cost-row` entries (`price`, `balance`, `metered`, `direct`, `subscription`, `bedrock`, `vertex`, `unknown`, `scanner`) in `desktop/src/report/token-types.tsx` and `desktop/src/report/token-types.css` (matte noir, no combined currency totals, no `paid` or `saved on subscription` wording).

Verification (Linux x86_64, synthetic, UTC):
- `OPENUSAGE_TRUSTED=/home/debrato/Projects/OpenUsage TZ=UTC bash tests/acceptance.sh --freeze 018819d2d615805ea1f0ac47804337395079e591 --candidate 1a4cc8e3ea5be6f133795166772a761385337e08 native=cache-cost`: `native-build` passed and all 12 journeys passed (`weighted-codex`, `weighted-claude`, `measured-zero`, `zero-input`, `missing-input`, `missing-reads`, `excess-reads`, `mixed-missing-reads`, `unknown-overlap`, `different-scopes`, `effective-prices`, `partial-price`). Evidence: `.recovery/acceptance/20261221T135855Z-9c944e6d6c71`.
- `OPENUSAGE_TRUSTED=/home/debrato/Projects/OpenUsage TZ=UTC bash tests/acceptance.sh --freeze 018819d2d615805ea1f0ac47804337395079e591 --candidate 1a4cc8e3ea5be6f133795166772a761385337e08 native=log-parity`: `native-build` passed and all 13 Slice 5a journeys passed. Evidence: `.recovery/acceptance/20261221T140534Z-9c944e6d6c71`.
- `cargo clippy --offline --locked -p openusage-storage --lib -- -D warnings`: passed (0 warnings).
- `cargo test --offline --locked -p openusage-storage --lib -- --test-threads=1 local_logs local_usage_read backup_validation`: 22 passed, 1 pre-existing failure (`altered_schema_and_broken_record_invariants_are_rejected`: `no such trigger: active_profiles_limit`).
- `node --test tests/contract/bootstrap.test.mjs`: 73 passed, 6 pre-existing failures (tests 18, 21, 31, 32, 33, 60; `load_local_usage` tests passed).
- `bash tests/check-frozen.sh 018819d2d615805ea1f0ac47804337395079e591`, `python3 scripts/engineering.py verify`, and `git diff --check 018819d2d615805ea1f0ac47804337395079e591..HEAD`: passed.
- Not verified here: live providers, user price overrides/FX (deferred under SC-050), other operating systems, full renderer suite, and `openusage-desktop` Clippy (compiled cleanly with 1 pre-existing dead-code warning on `scan_all_controlled` and 1 non-test dead-code warning on `save_complete_log_reports*`, retained because existing `workspace/local_logs/tests.rs` calls `save_complete_log_reports`).

## December 21 · Slice 5a accepted

Merged `slice5a-build` at `30978e0` into local main after independent review against `ddb226d`. Frozen paths and whitespace passed. Linux x86_64 synthetic UTC run `20261221T132519Z-5d61d06a3ff3` passed the native build and all 13 log-parity journeys. An independent check with an oversized conflicting archive header confirmed all 4,600 tokens stayed Unattributed in storage and Overview. Live provider identity and other platforms remain unverified.

The targeted Chromium and WebKit run passed 56 of 68 cases. All 12 failures reproduced on the build base, as did six contract failures and the TypeScript mismatch in `tests/renderer/roster.spec.ts:346` (AT-139). Frozen tests remain unchanged.

## December 21 · Slice 5a follow-up to 3b1f765

Fingerprint checks no longer open files to test readability. Missing markers do not expand the scan to the tool home. Flat Claude sources use only direct JSONL files. Incomplete Codex directory traversal or an unresolved JSONL header discards partial account mappings across the source. The review of 9dcfd60 reproduced a hidden conflict in an oversized header under a different archive path. Lower rescans keep the saved session and its attribution together. Overview allocations use the selected saved sources and session end times in the displayed zone, before the session list limit.

## December 21 · Slice 5a check fixes

Addressed all three findings from the independent check of `a20526d` across `aa03b61`, `8538470`, and `9c179b4` on `slice5a-build` (base `ddb226d`, frozen test files matching `165e5c8`).

1. **Shared production identity ingestion, `OU-ID-013`, and normal UI/IPC consumption.** Added `source_level` (`official` / `unofficial` / `provisional`) with SQL and Rust checks in `schema_v26.sql` and `crates/openusage-storage/src/identity.rs` so only `official` adapter account IDs qualify as verified identity keys. Removed the `provider_account_ids` join so unofficial adapter IDs (e.g. GitHub Copilot) never act as verified keys. Added `desktop/src-tauri/src/workspace/identity.rs` (`record_profile_identity`, `load_account_identities`, `provider_adapter_identity`) and routed `quota_storage.rs`, `activity_storage.rs`, `collection_storage.rs`, `connections.rs`, and `virtual_time.rs` through it (unavailable email/ID/activity stay null; `persist_quota` and non-activity saves preserve prior `activity_tokens`). Added normal Tauri command `load_account_identities` (with `permissions/roster.toml` and `capabilities/main-window.json` entries; no email, prompts, or paths in payloads), wired optional summary displays into `desktop/src/quota-compare.tsx` and `desktop/src/local-usage.tsx` (with profile labels from `overview.tsx`). `git grep -nE 'save_profile_identity\(|\.combined_accounts\(|\.log_allocations\('` now hits only `crates/openusage-storage/src/identity.rs` and `desktop/src-tauri/src/workspace/identity.rs`.
2. **Prompt consent and cancellation guards (`OU-LOG-001`).** Added `allow_open` checks before every path, `read_dir`, and `File::open` in `inspect_group_paths` (with `check_readable = false` for metadata-only `group_fingerprint`), and checked consent/cancellation before entering directories, opening JSONLs, and reading lines in `read_codex_session_meta` / `read_codex_session_accounts`. Withdrawal or cancellation aborts promptly without marking `incomplete` or saving partial allocations. Added `local_scan_sources_granted` so still-granted folders replaced by symlinks report `failed` without opening files inside the symlink target (fixing `folder-change`).
3. **Fail-closed `sessions/` vs `archived_sessions/` collisions (`OQ-1`).** Tracked `by_rel_key` alongside `by_session_id` in `read_codex_session_accounts`. Any relative-path collision between `sessions/` and `archived_sessions/` with differing `(session_id, creator_account_id)` (including missing/unreadable siblings) marks the key ambiguous and omits it so the session stays Unattributed.

Verification (Linux x86_64, synthetic, UTC):
- `OPENUSAGE_TRUSTED=/home/debrato/Projects/OpenUsage bash tests/acceptance.sh --freeze ddb226d --candidate 9c179b4 native=log-parity`: `native-build` passed (exit 0) and all 13 journeys passed (`daily-parity`, `copy`, `fork`, `replay`, `compaction`, `archived`, `unreadable`, `folder-change`, `verified-once`, `two-sources`, `same-email-distinct`, `same-email-provisional`, `log-attribution`). Evidence: `.recovery/acceptance/20261221T130531Z-1da8d2f67ef8`.
- `bash tests/check-frozen.sh ddb226d` and `git diff --check ddb226d..HEAD`: passed.
- `cargo clippy --offline --locked -p openusage-storage --lib -- -D warnings` and `cargo test --offline --locked -p openusage-storage --lib local_logs` (8/8): passed on the matching storage changes.
- Pre-existing/environment limits unchanged: `backup_validation` `active_profiles_limit` trigger test failure, `table_count == 49` assertions in `reading_evidence.rs:612` and `application_export.rs:317,536`, `rustfmt` unavailable in `1.97.1`, and no live provider / cross-OS verification.

## December 21 · Slice 5a build

Implemented Slice 5a on `slice5a-build` at `1d4d143` from build base `ddb226d` (whose frozen test files match freeze `165e5c8`; only `docs/acceptance-traceability.md` and `docs/session-handoff.md` changed between `165e5c8` and `ddb226d`).

- Added `crates/openusage-storage/src/schema_v26.sql` (`profile_identities`, `local_session_accounts`) and `crates/openusage-storage/src/identity.rs` with production verified-identity grouping, duplicate detection (same normalized email within a provider family without a shared verified provider account ID), and OQ-1 local-session attribution (exact `u128` totals; unmatched sessions stay Unattributed). Wired backup validation/copy for schema v26 in `crates/openusage-storage/src/backup_validation.rs`.
- Kept `local_usage_sessions.log_account_key` null so existing storage validation rules remain intact. Added `save_complete_local_scan_with_accounts` and `save_complete_log_reports_with_accounts`, reading only `session_meta.payload.{id, creator_account_id}` from consented Codex `.jsonl` files under `sessions/` and `archived_sessions/` (keyed to `ccusage` relative session IDs; conflicting IDs fail closed to unattributed; emails and prompts are never read).
- Added `inspect_group_paths` and worker `incomplete_tools` tracking in `desktop/src-tauri/src/local_logs.rs`, returning optional `incomplete` on `load_local_log_tool_status` when a consented log folder contains compressed archives (`.gz`, `.zst`, `.zstd`, `.xz`, `.bz2`, `.zip`, `.tar`, `.tgz`, `.lz4`, `.br`, `.7z`) or unreadable files/directories. Kept `Outcome::Scanned` unchanged for existing inline unit tests.
- Rendered ` · Incomplete` within the affected tool entry in `desktop/src/local-logs.tsx` (OU-LOG-027) and excluded `replacement` (Folder changed) tools from `usedTools` so old-folder 30-day totals are not shown beside `Folder changed`.
- Added optional `possibleDuplicate` on `ProfileRecord` (computed in Rust; raw email is not sent to Compare) and rendered `Duplicate?` on each affected row in `desktop/src/quota-compare.tsx` (AT-64). Updated `desktop/src/contracts.ts` validators with optional keys so existing mock shapes remain compatible.
- Extended `native_test_step` (`setup` / `settle`) in `desktop/src-tauri/src/workspace/monitoring/virtual_time.rs` to persist synthetic official identity metadata via `Storage::save_profile_identity` and return production `combined_accounts()` and `log_allocations()` outputs without grouping or allocating inside the adapter.

Verification (Linux x86_64, synthetic, UTC):
- `OPENUSAGE_TRUSTED=/home/debrato/Projects/OpenUsage bash tests/acceptance.sh --freeze ddb226d --candidate 1d4d143 native=log-parity`: passed native build and all 13 journeys (`daily-parity`, `copy`, `fork`, `replay`, `compaction`, `archived`, `unreadable`, `folder-change`, `verified-once`, `two-sources`, `same-email-distinct`, `same-email-provisional`, `log-attribution`). Evidence: `.recovery/acceptance/20261221T125211Z-aabb13699407`.
- `bash tests/check-frozen.sh ddb226d`: passed (protected paths and frozen Rust test regions unchanged from `ddb226d`; note `ddb226d` itself modified `docs/acceptance-traceability.md` relative to `165e5c8`).
- `cargo test --offline --locked -p openusage-storage --lib local_logs`: 8/8 passed.
- `cargo test --offline --locked -p openusage-storage --lib backup_validation`: 9 passed, 1 pre-existing failure (`altered_schema_and_broken_record_invariants_are_rejected`: `no such trigger: active_profiles_limit`, removed in schema v21).
- `cargo clippy --offline --locked -p openusage-storage --lib -- -D warnings`: passed (0 warnings).
- `python3 scripts/engineering.py verify`: clean-tree plan only (`whitespace`). `git diff --check ddb226d..HEAD` passed.
- Not run/unavailable here: `cargo fmt --check` (`rustfmt` is not installed for toolchain `1.97.1-x86_64-unknown-linux-gnu`), live providers, other OSes, and full suite. Existing test-owner notes: `table_count == 49` assertions remain in `crates/openusage-storage/tests/reading_evidence.rs:612` and `crates/openusage-storage/src/application_export.rs:317,536`.

## December 21 · Slice 4 accepted

Merged `slice4-build` at `3761eea` into local main after independent review. Linux x86_64 synthetic UTC run `20261221T122401Z-c2f10e71d050` passed 18 arithmetic cases, 18 Chromium and WebKit cases, the native build and the native roster journey. Frozen paths matched the build base `b2addcc`.

## December 21 · Slice 4 build

At `94b030f`, Compare expires cached pace and High burn membership together at reset and on resume. An isolated Chromium probe reproduced the stale marker, rate, forecast and count on `21fe812`. The correction retained the measured 1% left and awaited confirmation. The first correction `9c66955` failed native roster because workspace and webview dates differed. Rust now supplies the evaluation instant so Compare can translate deadlines once on receipt. Clocks and frozen tests are unchanged. Linux x86_64 synthetic UTC evidence on `94b030f` against `b2addcc` passed 18 arithmetic and 18 browser cases (`20261221T122148Z-f43a527927e6`) plus native build and roster (`20261221T122031Z-f43a527927e6`).

Astra corrected two AT-152 boundaries in `294b501`. Pace expires at the reset instant and when loading an already expired saved window. Fast burn uses the exact projection before rounding. A synthetic probe confirmed no marker or projection at reset, Fast burn at 100.0033…%, and On pace at and just below 100%. Linux x86_64 synthetic UTC evidence `20261221T120129Z-e1ac30a2fc5a` passed all 18 pace cases, 18 Chromium/WebKit cases, native build and native roster against `b2addcc`. Frozen paths and formatting passed.

Added exact basis-point pace arithmetic in `openusage_storage::pace::window_pace`, schema 25 `roster_layout` persistence, `load_roster_layout` and `save_roster_layout` IPC commands (with Tauri permissions and strict validation), optional `pace` serialization on `load_profile_quota` windows backed by generation-scoped storage points, and virtual-time `setup` support for `windowMins`, `resetAtMs`, and `{ usedPercent }` outcomes. `Compare accounts` now shows whole-roster category counts (`active`, `sign_in`, `missing`, `low`, `high_burn`, `nominal`) synced with the `Filter accounts` control, provider matching/total counts, separate state labels and actions (`Sign in`, `Reconnect`, `Retry`, `Paused`, `Stale`), observation times, pace state/mark/rate/uncapped projection apart from the capped meter, row reorder controls, `Reset filters` and `Reset layout`, and reuses `Overview`'s loaded `useAccountReadings` state to avoid duplicate quota reads.

On Linux x86_64 with synthetic data in UTC, candidate `8b0ee4e` passed `slice4-pace` (18/18), `slice4-roster` (18/18 across Chromium and WebKit), `native-build`, and `native-roster` (`PASS roster-pace`) against base `b2addcc`, whose frozen test files match freeze `452a3ca` (evidence `20261221T113609Z-1a4bd20699fe`). Protected paths are unchanged against `b2addcc` (`2137b28` edited `docs/engineering-practices.md` between `452a3ca` and `b2addcc` on `main`). `git diff b2addcc..HEAD` adds no inline tests or test bypasses. `cargo fmt --check` and `openusage-storage` clippy passed; `openusage-desktop` clippy reported only one pre-existing `needless_bool` in `workspace/monitoring.rs:253`. TypeScript reported no errors in changed files. Earlier `workspace-design.spec.ts` `quota comparison` (12/12) passed on `ade8cb1`, and `WB-09` passed in Chromium after restoring `Filter accounts`.

Notes for the test owner (Slice 4 check):
- `desktop/src-tauri/src/workspace/quota_tests.rs:348` asserts `window.as_object().unwrap().len() == 6`; `SavedQuotaWindow` now carries the Slice 4 `pace` field (7 keys).
- `tests/renderer/multi-provider-accounts.spec.ts:680-700` calls `window.__TAURI__.core.invoke('refresh_provider_quota', ...)` directly after `Overview` loads without bumping `readingRevision`, and line 700 asserts `getByRole('rowheader').toHaveText(['Oak'])` while Slice 4 adds `Move` controls and observation time inside the row header (and `workspace-design.spec.ts:358` asserts exact `getByRole('cell')` count).

## December 21 · Slice 3 accepted

The test owner accepted `slice3-build` at `5307d07` against freeze `c5cf7a4` and merged it into local `main`. Every Slice 3 group passed on Linux x86_64 with synthetic data in UTC (evidence `20261221T102201Z-30184addc8e0`). The merge formats six product files and fixes four clippy errors. Clippy passes. Seven old tests fail before and after Slice 3 and stay with the test owner (see the handoff). Open item: the Copilot device poll makes a blocking request while the worker holds the workspace lock. Live Copilot access stays unverified under OU-AUD-006.

## December 21 · Slice 3 production scheduling

Key creation queues the first read. The production worker reserves an adapter slot and records the start before dispatching a read outside the workspace lock. It checks the request, profile and home before saving the result. Device polls now contribute to the worker wake time.

On Linux x86_64, synthetic data, UTC, candidate `792adcf` passed the frozen guard, dispatch regression, both CLI groups, native builds, capabilities and ten adapter journeys against `c5cf7a4` (evidence `20261221T095630Z-23f242873043`). R1 covered repeated DeepSeek and OpenRouter reads, provider spacing and balance persistence. Candidate `72535bf` passed the same groups with the existing OpenUsage GitHub OAuth client ID and JSON requests on the production transport (evidence `20261221T101839Z-335612927277`). Copilot requests no additional scopes. The synthetic response grants `read:user`. Live device authorization, quota access and subsequent leaderboard and sync sign-in remain unverified under OU-AUD-006.

## December 21 · Slice 3 second build pass

The main window has four explicit adapter permissions. Accounts receives the roster after profile creation. Capability labels and their descriptions have separate words. Schema 24 uses an integer primary key for adapter changes so SQLite does not add an internal sequence table to application exports.

Linux x86_64, synthetic data, UTC, freeze `4f07e7d`. The CLI contract suites passed 12 cases on `72c6118` (evidence `20261221T092651Z-9508b97fa670`). On `a75cf3e`, both native builds, Settings capabilities and the fleet passed (evidence `20261221T092834Z-0fdc9a6d14b8`). Seven journeys stopped before a second profile could run under OU-MON-002. GitHub Copilot and Antigravity reached AT-62 where the test scanner itself opens watched files. Awaiting test-owner review.

Live scheduling remains a separate concern. Device polling and periodic adapter dispatch appear only in the virtual scheduler. The GitHub client ID is a literal with no registration evidence. These synthetic runs do not qualify real provider access.

## December 21 · Slice 2

Schema 21 removes the active profile triggers in the existing transactional migration. Creation, reactivation, comparison, export and restore use the full roster. Accounts can search archived aliases. The frozen reference for this slice is `0b3c476`.

Settings stores the collection interval in schema 22. The scheduler uses two collection slots, per-provider spacing and per-profile deadlines. Native builds with the `native-test` feature and an isolated fixture home can step the scheduler with synthetic adapters.

Overview offers provider selection and suggests connections for enabled tools without creating profiles. On narrow screens, removing a profile closes the inspector and returns focus to the adjacent active row, or to Add account if none remain.

On Linux x86_64 with synthetic data in UTC, `e6ef131` passed 36 Chromium and WebKit cases, the roster and legacy checks (including interrupted migration), three installed-wrapper tests and the native interval and connections journeys. The profiles journey stopped after active deletion because the open inspector blocked the archive list at 720 px. With the focus fix in `b33661d`, the profiles journey passed, including the exact remaining homes after active deletion and after archived deletion and restart. Evidence under `.recovery/acceptance/` is in `20261221T004421Z-cf32b0a5d6a2` and `20261221T004904Z-5a2a099ce15f`.

Claude checked the build at `5b4f5f7` and merged it into local `main` by fast-forward. `bash tests/check-frozen.sh 0b3c476` passed. One trusted run of `slice2a slice2c hook native=profiles,interval,connections` passed every group on Linux x86_64 with synthetic data (evidence `20261221T005200Z-2cd7fca257ab`). The product diff adds no inline tests. The `native-test` feature gates the fixture providers and the clock step, and release builds refuse fixture profiles. Slice 2 is done.

## December 20 monitoring review

Compare supports alias search and provider filtering together with account selection, saved observation times, used or remaining values, low and unavailable filters, and sign-in needs. It retains rows without saved windows. Selection and filters last for the current view. Unknown durations stay in separate account columns. See the [original links and findings](requirements/monitoring-launch.md#original-links-in-submission-order). The Linux synthetic change plan passed the two affected renderer suites, desktop build, launch and persistence. No new provider sign-in has been qualified.

**Release blocked.** Slice 2a later removed the ten-account limit. AT-137–152 are [new acceptance obligations](requirements/monitoring-launch.md), including project opt-in, account scale and independent verification. The widget-only workflow and high-burn counts remain unqualified. Multipart sync remains open. No passing result is claimed for the new baseline.

## December 20 follow-up

When none of a tool’s granted folders match detection, Settings offers **Use new folder**. The app rechecks the folder selection before switching grants in one transaction. Automatic scans of unchanged logs keep the saved observation time and refresh status without reloading usage totals.

Linux detects suspend with the boot clock so clock corrections do not trigger catch-up. The wake pass counts up to 20 claimed notifications, including failed or uncertain deliveries. An uncertain receipt still prevents replay. Website settings include League standings in the summary when all sharing options are on.

The scanner and sync changes from the parallel checkouts are consolidated on local main. Scan results appear as groups finish. Pricing changes invalidate affected cached scans. Linux checks scanner resident memory against a 1 GiB limit. A CLI quota response cannot enter the Codex save path for a different provider.

Private sync negotiates browser presence with the service. With no open browser it checks presence periodically instead of claiming refresh requests. Older services still use linked browser state. Registration rolls back when alarm scheduling fails. Web Rank reloads after leaving Leagues and selects the newest available standings. Website sharing settings now expose the existing Leagues exclusion. Turning it off excludes standings from subsequent snapshots without changing account or tool choices.

Settings and discovery save each batch of log choices in one transaction. Only explicit withdrawals turn a tool off. An unrelated save leaves existing grants and their folders alone. New tools default on. An earlier development build could mistake a tool missing from the screen for an opt-out. The owner confirmed there is no earlier workspace to migrate for this build.

CLI quota refresh reuses matching provisional bindings and ignores exact duplicate captures. Claude checks sign-in in the selected hook folder before reading a capture. CLI output and process exit share a deadline. [Provider evidence](provider-evidence.md) describes the schema change.

## December 19 follow-up

The [original findings](#requirement-checks-of-december-19) predate these changes. At `2987ca1`, 14 targeted Chromium and WebKit checks passed for Settings consent during discovery, measured zero, calendar dates, attribution and diagnostics. Both engines also passed the ambiguous-history journey. These renderer checks use synthetic IPC.

Local changes through `718350c` restored Claude hook exit handling and settings preservation, added CLI version reporting, raised the Rust sync request allowance, implemented Rank inactivity cleanup and private snapshot expiry by revision age, and recognized catalog folder overrides. On Linux, all 107 local Worker checks passed, all six CLI acceptance cases passed and all 31 default and 31 override discovery cases passed. The built Privacy and Terms pages displayed the owner-provided email in Chromium. Website deployment and hosted migration remain pending. Legacy Rank accounts without an upload timestamp start their inactivity period at the first sweep after migration.

At `77454e3`, `bash tests/acceptance.sh cli hook catalog workers renderer` passed all 32 targeted checks on Linux with synthetic inputs (6 CLI, 3 installed wrappers, 2 catalog matrices, 7 Worker cases and 14 renderer executions).

Ten synthetic cached accounts passed the idle setup check. The instrumented release soak stopped before producing its result. AT-125 remains open. See [case map](acceptance-traceability.md#srs-35-case-map) for the remaining independent checks.

## Since December 17

December 19, 2026 (multi-provider & performance pass). Local `main` now includes Antigravity canonical field-19 placeholder resolution (`5e1fbdd`, rebuilt `openusage-ccusage` `86d6ccf6...`, zero `model_placeholder_*` across all 6 real tools), multi-provider isolated CLI runners/removal/backup-hygiene tests (`bf833fe`), unified `Add account` UI with provider badges and isolated per-provider comparisons (`5788f32`), release binary tuning and 98% smaller logo (`ac50687`), `60 s` monitoring cadence + compact Tokio runtime + HTTP/2 connection reuse (`0f88941`), scanner metadata fingerprint skip + binary digest cache (`4bd5ee6`, `81bd3a5`), single-CPU Linux `sched_setaffinity` pinning beside `nice 19` (`d6a96f4`), lazy-loaded `Rank` + dropped 15 s polling + StrictMode-safe dedup fixes + aligned renderer tests (`6095917`, `86a096a`), and CI `scripts/perf-gate.mjs` (`ef5d4c7`). All 806 renderer tests pass (765 initial + 41 re-verified); see [2026-12-19-performance.md](reviews/2026-12-19-performance.md) and [2026-12-19-verification.md](reviews/2026-12-19-verification.md).

December 19, 2026 (earlier). Local `main` includes reset-due/Weather/midnight-range fixes and toolbar hairline polish (`a312f66`), multi-provider web snapshots and schema v19 `provider`/`auth_mode` (`6f57aac`, `a559803`, `fdd360a`), Codex browser sign-in with port 1455 serialization (`4d54d3c`), `openusage capture claude` (`fdd360a`), Antigravity offline pricing overrides (`4d54d3c`), provider Add selector (`4d54d3c`, `bbaaf1a`), cloud retention and DO/upload churn cuts (`1beb005`), leaderboard hardening and caching (`f85f6f5`), GitHub star links (`10a69d7`–`0a85de1`), read-only web Leagues sync and UI (`5579b6d`, `464683c`), Share PNG/lock/cache/layout/escaping hardening (`b083d35`), `.limits-lead` dynamic height (`9328573`), `ccusage` MIT/patches attribution in desktop Privacy details and web footer (`bbaaf1a`), `WebKitWebProcess` destroy cleanup for close-to-tray on WebKitGTK 2.54 (`bbaaf1a`), `doctor` catalog tool labels (`bbaaf1a`), CI `rust-cache`/parallel Launch journeys/dispatch-pass wait (`0c7bca1`, `4d54d3c`, `8b4b107`), and release/deploy configs (`e96536f`). See the [2026-12-19 verification matrix](reviews/2026-12-19-verification.md) for measured checks, `ccusage` parity, and open owner-gated items.

December 18, 2026. The Codex consent fix (PR 21) and the deterministic journey and test hygiene rules (PR 22) merged. Tests derive tool state from the catalog, and `verify` and CI run the hygiene rules. Evidence is synthetic Linux data.

## Interface review

December 14, 2026. One [Share Story](design/interactive-dashboard.md) action on Overview opens the customizable Cool Grid portrait directly. Unfiltered Fingerprint periods keep their matching preview. WebKit checks cover keyboard and pointer access, explicit saving and focus return using synthetic IPC. Native file output still needs rechecking.

December 13, 2026. [Left and Rank](design/interactive-dashboard.md) use a solid black canvas in dark mode, separate tool colours and keyboard-accessible comparisons. The Workbench adds Ghost, Planner, Replay and Review to Left. The linked website shows saved capacity, without the desktop comparison history. The [acceptance matrix](acceptance-traceability.md#coordinated-build-matrix) separates renderer checks from end-to-end acceptance. Repeat use and preference over the earlier design remain unmeasured.

## What works

| Area | Verified scope and limits |
|---|---|
| Linux desktop | [Overview, Accounts, Rank and Settings](design/interactive-dashboard.md), both themes. Days includes Fingerprint and Records. Layout tests used synthetic IPC. |
| Storage | SQLCipher 4, WAL, schema 21: five Workbench tables in 16, private sync sharing choices in 17, `provider` and `auth_mode` on `profiles` in 19, Claude and Antigravity reading evidence in 20. OS key store or [workspace key file](../crates/openusage-keys/README.md#workspace-key-file). Export, encrypted backup, restore, checkpoints and local deletion. |
| Codex | Device sign-in, sign-out, archive, deletion, quota history, reset confirmation, daily activity and heatmaps. Compare only matching limit IDs, roles and durations. |
| Local logs | [18 enabled tools](provider-capabilities.md#source-matrix), daily rows and separate undated totals. Duplicate counts and AT-65 qualification remain open. An unpinned [Codex candidate](reviews/2026-12-17-codex-thread-identity.md) fixes both ordinary Codex count defects. |
| Plans and alerts | User-entered subscriptions, threshold, reset, failure, sign-in and renewal alerts, quiet hours and history. Alerts keep arriving while OpenUsage runs in the tray. |
| Tray and bar widgets | [Tray meter, menu and compact panel](decisions/2026-12-17-tray-and-bar-widgets.md), close to tray, start at login, `--panel` shortcut command and `openusage widget` for Waybar, KDE and GNOME. Linux only. The tray journey runs in CI with a synthetic tray host. Tray-only memory meets the 80 MiB target only after a release measurement. |
| CLI and sharing | [Reports, status, diagnostics and leaderboard](../crates/openusage-cli/README.md). Local images for Fingerprint, periods and records. |
| Public service | Local [standings and opt-in profiles](../website/leaderboard/README.md). Desktop public reads (SC-035). Uploads exclude unavailable token types and undated totals (SC-037). |
| Private website | Local [Overview, Accounts and Rank](../website/private-sync/README.md). Linked browsers decrypt snapshots, compare periods, show Fingerprint and Records and receive revision signals. [Native client](../crates/openusage-sync/README.md) enrollment and one queued packet survive restart. December 17: Settings has a plain Website pane for GitHub sign-in, QR and copy links, pause, browser removal and unlink. The desktop uploads every five minutes with backoff. Website Refresh reaches a running desktop within 30 seconds. Nothing uploads until the user chooses which accounts and tools the website gets, and excluded sources stay on the desktop. Synthetic IPC, local Worker and storage tests only. |

## Not built

- Public profile controls and hosted or real-account tests of private sync (L-8, [SC-033](srs-clarifications.md#sc-033-website-workspace-in-the-first-release)).
- Subscription price comparison (OU-SHARE-009).
- Additional adapters (5A), complete auditing (5B), duplicates (5D), session quota movement (L-1g4, OU-LOG-018).
- Dashboard customization and remaining graphs (OU-UI-026, OU-UI-027), WSL profiles (OU-ACCT-011, OU-ENV-006, AT-39).

## Partial

- Monitoring compares wall and monotonic elapsed time to detect a long suspend, rechecks deadlines and processes overdue notifications. Physical suspend and resume still need verification (OU-PROC-013, OU-MON-013, OU-ALERT-014, OU-ALERT-015).

- S-04 records evidence for new readings, history, exports and CLI status. `openusage doctor --audit-history` finds gaps. [SC-031](srs-clarifications.md#sc-031-evidence-for-historical-readings) requires original observations.
- Verified combined totals, identity conflicts and duplicate resolution await the [identity contract](identity-contract.md) (OU-ACCT-008, OU-ID-*). Local attribution and session quota movement depend on OQ-1.
- S-01 reviewed all screens. Manage accounts still opens quota readings through View usage instead of directly (OU-DES-007). SC-012 covers unknown freshness.
- Invalid credentials (OU-ALERT-007, SC-009), offline behavior (OU-MON-012, OU-STATE-009, OU-DATA-024), delivery state (OU-ALERT-016) and localization (OU-UI-010, currently en-US).

## Blocked

Live identity, credential renewal and revocation need authorized accounts. Browser sign-in awaits callback isolation (SC-005).

## Not yet run

- Formal AT-60. Two authorized Codex accounts saved readings on an earlier Linux build.
- Share Story native file output since the Cool Grid portrait change. `tests/native/share-images.mjs` last passed on December 12.
- Full native acceptance on this build. Routine desktop checks run only the startup and persistence journeys.
- Workbench end-to-end acceptance. Renderer, storage and schema checks passed; preference and repeat use are unmeasured.
- Sleep/wake, hosted services and [reference performance](performance-report.md). See [Windows and macOS coverage](compatibility-matrix.md) for preview CLI, compilation, scanner and outstanding real-machine checks.

## Leagues

December 17, 2026. [Friends and Leagues](../website/leaderboard/README.md#leagues) (WB-28) run on the Rank service and its uploads. A Leagues view sits beside Board and Field on the desktop Rank page. Sign in for Leagues only keeps a new account off public Rank. The native journey passed on Linux under Xvfb with synthetic data and the real Worker on SQLite. Not yet on the private website, and not deployed.

## Rank checks

Web Rank accepts safe numeric v1 entries and keeps unpriced rows on the Board. [WB-16](acceptance-traceability.md#coordinated-build-matrix) lists remaining gates.

## Release documents and evidence

[Evidence log](acceptance-traceability.md#evidence-log) · [Earlier results](implementation-history.md#archived-status-notes-from-december-12-2026) · [Provider evidence](provider-evidence.md) · [Draft release notes](release-notes/0.1.0.md) · [Documentation map](README.md)

## Requirement checks of December 19

A code read on 19 December found thirteen requirements likely to fail. The [review of 22 December](reviews/2026-12-22-all-slices-review.md#checks-on-the-earlier-defect-lists) found twelve fixed in the code. The last one, tray memory (OU-NFR-017), stays open for Slice 7. Git holds the original table at `3df4fd7`.

## Open items

[SRS §0.7](SRS.md#07-open-items) covers account attribution, npm naming, provider terms and scanner qualification. See the [launch checklist](implementation-slices.md#build-checklist). The owner controls live configuration, deployment and release.
