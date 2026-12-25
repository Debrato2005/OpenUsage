# Implementation status

December 25, 2026. **Unreleased.** [SRS 3.5](SRS.md). Baseline 3.5 makes the product observe-only, retires AT-140 and replaces the AT-125 memory limits ([SC-048](srs-clarifications.md#sc-048-observe-only-scope-provider-access-and-test-ownership)). Evidence covers synthetic Linux data unless noted. Older results apply only to their builds. Raw evidence stays private.

> **History:** Settled slice prose (`Slice 5d` down to December 17) lives verbatim in [implementation-history.md#archived-from-implementation-statusmd-2026-12-25](implementation-history.md#archived-from-implementation-statusmd-2026-12-25).

## December 25 · Slice 7b accepted locally

Gemini Neon (`high`, `antigravity_3`) reviewed repair 1 (`f967a14f` by Claude Opus 5.6 `medium`, over `a3bfe013`, freeze `7ef82cea`) with the Rule 14 anti-slop/anti-sabotage audit, wrote none of the tests or product code, and merged `f967a14f` into local `main` as `f5f1e94d`. Not pushed yet: remote push for completed Slice 7 stays coordinated by Planning 2.

Codex onboarding now uses a qualified installed `codex` on PATH first, then a verified previously downloaded companion in `XDG_DATA_HOME`, and on explicit user connect atomically downloads and SHA-256 verifies the pinned archive and executable (`OU-DIST-003`, `OU-PROTO-004`, `OU-PROTO-005`). Interrupted download temps (`.openusage-codex-*.tmp` and executable temps) are cleaned on startup under the instance lock (B2), `workspace/companions` and archive temps are managed safely by local deletion while active downloads return `local_deletion_busy` (B1), sign-out/removal/local deletion erase saved OS keyring entries regardless of `Offline` or rejected-key state with fail-closed `NO_SAVED_KEY` tracking (`OU-SRC-007`, B3), Offline accounts stay signed in for scheduled monitoring and Rust activity heatmaps while marking saved readings Stale across desktop, tray and CLI (`OU-DATA-024`, `AT-44`, B4 Rust part), wake/auth-required alerts dispatch cleanly, and Linux Wayland disables WebKitGTK DMABUF automatically on NVIDIA or unreadable render nodes (`OU-PLAT-011`).

| Check on `f967a14f` and merge `f5f1e94d`, Linux x86_64, synthetic data | Result |
|---|---|
| `check-frozen.sh 7ef82cea` on `f967a14f`, plus full diff read `7ef82cea..f967a14f` (21 Rust product files) | Pass; zero inline test edits, bypasses or slop |
| Trusted run `20261225T010615Z-f967a14f6dcd`: `slice7b` (`slice7b-build`, `slice7b-prod` 2/2, `slice7b-desktop` 1/1, `slice7b-cli-unit` 1/1, `slice7b-cli-bars` 1/1), `native=codex-download` (3/3), `native=reliability` (3/3) | Pass |
| Trusted runs `20261225T011312Z-f967a14f6dcd` & `20261225T011520Z-f967a14f6dcd`: `native=local-data-deletion`, `native=deletion-key-store-recovery`, `native=linux-env` (10-account switch p95 81.0 ms, statusline p95 14.88 ms) | Pass |
| Independent B1–B4 reproducer (`run.sh`) and repair-1 edge probes (`probe.sh`) against `f967a14f` binary | Pass (`b1-control`, `b1-installed`, `b1-leftover-temp`, `b2-sigterm`, `b2-sigkill`, `b3-offline-{disconnect,remove}`, `b3-rejected-{disconnect,remove}`, `p1-busy`, `p2-{connected,rejected}`, `p3-{connected,rejected}`, `p4-heatmap`) |
| Format (`cargo fmt --check`), whitespace (`git diff --check`), post-merge Clippy (`-D warnings` default + `native-test`) and `slice7b` Rust tests on `f5f1e94d` | Pass |

Follow-ups: test owner adds frozen regression cases for B1, B2 and B3 post-merge; Lane 2 (`10a-2` Overview, `10a-3` Accounts) covers the UI page part of B4 Offline display. Not verified: Windows, macOS, real hardware suspend/resume, live provider accounts.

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


## Settled slices summary

Full verbatim text for December 24 Slice 5d through December 17 moved to [implementation-history.md#archived-from-implementation-statusmd-2026-12-25](implementation-history.md#archived-from-implementation-statusmd-2026-12-25).

| Date | Slice / repair | Summary | Archive |
|---|---|---|---|
| Dec 24 | <a id="december-24--slice-5d-accepted-locally"></a>Slice 5d | Project names, consent and links accepted locally | [history](implementation-history.md#december-24--slice-5d-accepted-locally) |
| Dec 23 | <a id="december-23--ci-repair-accepted-locally"></a>CI repair | Tray registration and CI journey fixes accepted locally | [history](implementation-history.md#december-23--ci-repair-accepted-locally) |
| Dec 23 | Slice 5c | Rate and Claude Code activity accepted locally | [history](implementation-history.md#december-23--slice-5c-accepted-locally) |
| Dec 23 | Slice 4 insights + follow-up | Limit insights and warning follow-up accepted locally | [history](implementation-history.md#december-23--slice-4-insights-accepted-locally) |
| Dec 23 | <a id="december-23--page-repairs-accepted-locally"></a>Page repairs | Integrated page repairs accepted locally | [history](implementation-history.md#december-23--page-repairs-accepted-locally) |
| Dec 23 | <a id="december-23--codex-refresh-accepted-locally"></a>Codex refresh | Codex refresh repairs accepted locally | [history](implementation-history.md#december-23--codex-refresh-accepted-locally) |
| Dec 22 | <a id="december-22--checkpoint-restore-repaired-and-baseline-closed"></a>Baseline closed | Checkpoint restore repaired and baseline closed (`fc3415b5`) | [history](implementation-history.md#december-22--checkpoint-restore-repaired-and-baseline-closed) |
| Dec 22 | <a id="december-22--direct-spacing-accepted-locally"></a>Direct spacing | Direct spacing and refresh repairs accepted locally | [history](implementation-history.md#december-22--direct-spacing-accepted-locally) |
| Dec 21 | Slices 2–5b | Slices 2, 3, 4, 5a, 5b accepted locally | [history](implementation-history.md#december-21--slice-5b-accepted-locally) |
| Dec 17–20 | Pre-slice baselines | Dec 17–20 follow-ups, monitoring and interface reviews | [history](implementation-history.md#december-20-monitoring-review) |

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
