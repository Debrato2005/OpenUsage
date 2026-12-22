# Review of Slices 1 to 10, 22 December 2026

This is a dated record. The live order is in the [task queue](../task-queue.md) and the live step is in the [handoff](../session-handoff.md#next-step). It covers local `main` at `3df4fd7` on one Linux x86_64 laptop with synthetic data in private homes. No product code, test or CI file changed.

**Ran** means a command in this review produced the result. **Read** means the code, a test or an earlier record says so, and this review did not run it.

## Result

Slices 1 to 5b work for the journeys that accepted them. Five things need repair before the next feature:

1. **Local `main` fails its own CI steps.** Type check, contract tests, Clippy, the Rust workspace tests and the page tests are all red. Most failures are old expectations, and they hide real defects. Each accepted slice recorded the failures as already there.
2. **Two-second spacing has three clocks.** The unfinished build adds a second waiting queue to keep them in step. One gate for each provider is simpler and covers every path.
3. **A manual refresh can freeze the window.** Adapter reads wait for the network while they hold the workspace lock.
4. **The cost panel is not usable with real history.** It prices one day only, 2 November 2026, and prints one scanner amount for each saved row.
5. **Four small page defects hid among the old failures.** They are under [Usability](#usability).

One change of order follows from the evidence. The small background process in Slice 7 has to come before the tray and widgets in Slice 6b, because it replaces the process that hosts them.

## What we ran

| Check | Result |
|---|---|
| `python3 scripts/engineering.py doctor` | Pass. It reports a second Rust target at the root. |
| `bun run typecheck` | **Fail.** `tests/renderer/roster.spec.ts:346` (TS2322). Test defect. |
| `bun run build`, bundle limit | Pass. The first bundle is 1,803,180 of 1,900,000 bytes. |
| `bun run test:contract` | **6 of 79 fail** (18, 21, 31, 32, 33, 60). Each expects the app to refuse 11 accounts. OU-CAP-001 forbids that limit. Test defects. |
| Leaderboard, private sync, retention, repository hygiene | Pass: 79, 24, 5 and 8 tests |
| `cargo fmt --all --check` | Pass |
| `cargo clippy --workspace --all-targets -- -D warnings` | **Fail, 3 errors** in `desktop/src-tauri/src/local_logs.rs`: `:562` and `:1508` (type complexity) and unused `scan_all_controlled` at `:695`. Slices 5a and 5b added them. Product defects. |
| Rust workspace tests | **Fail, 24 cases.** Desktop: 209 of 218 pass, 8 spacing and cooldown cases fail (step 3) and 1 is ignored. Storage: 197 of 213 pass, 15 fail on old fixtures and 1 is ignored. `profile_removal`: 9 of 10 pass, and 1 expects 49 tables where there are 60. All other binaries pass, and so do the independent backup checks in `tests/native/backup-verifier`. |
| Renderer suite, Chromium and WebKit | **Fail, 17 cases in each engine.** 827 of 878 passed under load. We ran the 51 failures again on a quiet machine: 34 still fail. Eight cases show product defects and nine have old expectations. One more case passes only when it reads the table before its last columns load. On 20 December 823 of 826 passed, and the other three passed when they ran again. |
| Upgrade probe (one account in a database at each of schemas 1 to 27, plain SQLite) | Pass. All 27 reach schema 28 with the account and all links intact. |
| Cost panel probe (90 saved rows, 30 days, 3 models, encrypted database) | 90 separate scanner amounts. 4.8 million tokens priced on 2 November, 139.2 million unpriced. |
| Tray memory, release build, empty home, 30 s | 72.5 MiB PSS, then 133.7 MiB. The limit is 30 MiB. One rough run without the settling time of OU-NFR-017, on an executable built at 02:52 from an unrecorded commit. |

The first Rust run filled `/tmp`. SQLCipher prints a warning for each `mlock` that the 8 MiB limit refuses, and the storage tests print gigabytes of them. We ran the Rust tests again with those lines filtered. Only the second run counts.

We did not run the native journeys, the seven adapter cases, live providers, hosted services, Windows or macOS.

## Slices

| Slice | Verdict | Works | Missing, wrong or not needed | Depends on |
|---|---|---|---|---|
| 1 Reconciliation | **Done** | One checkout and one history (read). | Two old build folders and 7.7 GB in `.recovery` remain. `/home` has 10 GB free. | Owner approval to delete |
| 2a Any number of accounts | **Works. Tests are stale.** | The limit is gone from the schema and the pages (read). | Old ten-account expectations still fail in the contract tests and `backup_validation.rs:1392`. `ProfileError::CapacityReached` survives only for a test that still expects the limit, `profiles.rs:717` (OU-CAP-001). In Compare, the name of a row also contains its Up and Down buttons, so AT-137 fails at five sizes. | Green baseline |
| 2b User interval | **Not complete** | Schedule, two slots, backoff and wake (read). | Scheduled reads use up the manual cooldown, and direct reads ignore the two-second spacing (OU-MON-002, OU-MON-005, SC-052). The Rust cases are red (ran). | Step 3 |
| 2c Sign-in, sign-out, keys | **Works, with one freeze** | Refresh all covers each supported provider. The hook checks sign-in first. A busy port 1455 has a message and a test (read). | Copilot sign-in polls the network under the workspace lock (OU-REL-002). The test provider `FixtureApi` lives in production types and code paths. Live sign-in is unverified (OU-AUD-006). | Manual reads off the lock. Owner for live accounts |
| 3a, 3b Adapters | **Works on fixtures** | One contract and one fixture for each adapter (read, and the Rust cases pass). | `execute_adapter_read` waits for the network under the lock (`main.rs:2016`, OU-REL-002, OU-NFR-014). Seven native cases differ only in `pace.evaluatedAtMs` (OU-FLEET-003, OU-FLEET-006). No live account. | Step 3, then the test owner |
| 4 Roster, pace, comparison | **Works** | Compare, pace and sign-in marks (read; 18 pace tests pass). | Compare no longer shows a reading that arrives while Overview is open (ran). No check covers search by email in account management (OU-UI-005). | Page repairs, then the test owner |
| 5a Log parity | **Works** | Copies, forks and replays count once. Archived logs show Incomplete (read; the local log tests pass). | The owner's real logs wait for Slice 9 (AT-114). | None |
| 5b Cache and cost | **Regressed in use** | The cache rate and the separate scopes match the frozen journeys (read). | `SNAPSHOT_DATE` in `usage_evidence.rs:739` prices one day. `scanner_estimates` at `:1174` keeps one amount for each row, and `token-types.tsx:193` prints them all (ran). The frozen cases use one amount and injected prices, so they cannot see this (OU-COST-001, OU-LOG-026). | Test owner, then a small build |
| 5c Speed and activity | **Deferred by the owner** (SC-050) | Nothing to do. | None | Launch |
| 5d Projects | **Not started** | The test thread is paused. | No project consent or drill-down exists (OU-PROJ-001 to OU-PROJ-004). One frozen consent journey expects project names before the person opts in. | Green baseline |
| 6a Bar and terminal | **Partly there** | Waybar, KDE and GNOME text in `widget.rs` and a tmux segment (read). | Pace on each surface, and the frozen cases (SC-049). | 5d |
| 6b Widgets, tray, icon | **Partly there** | Tray panel and notifications (read). | Plasma 6 widget, floating widget, snooze and sample states. | **7a**, which replaces the process that hosts them |
| 6c MCP and export | **Partly there** | JSON and CSV export (read). | No MCP server (OU-PORT-002). | 5d for project fields |
| 7 Background and reliability | **Largest risk** | Suspend detection on Linux. The tray restarts itself to drop the web view (read). | Tray memory is over the limit in each measurement (OU-NFR-017). A second instance starts when the socket path is too long (`instance.rs`, OU-UI-034). No verified Codex download (OU-DIST-003). `idle-budget.mjs` still tests the old 300 and 80 MiB limits. | None. Start 7a early |
| 8 Website, sync, sharing | **Partly there** | Rank, Leagues, encrypted sync and retention pass their Worker tests (ran). | No Stop all sharing (OU-SEC-023), no multipart sync, no public profile controls. | 5d and 6c for what syncs. Owner for hosting |
| 9 Release qualification | **Not started** | Package and release workflows exist (read). | Live accounts, platforms, mutation and proof gates, and a password mismatch on backup, which is unconfirmed. | Everything above, and the owner |
| 10 Polish and launch | **Not started. Keep it last.** | The perf limit passes. | Visual work only. `deck-in` at `stage.css:31` is still there. | Slice 9 |

## Architecture

**Sound where it matters.** Rust owns secrets, processes, storage and arithmetic. The renderer reaches them through typed commands. The Codex worker already checks its executable and home just before it starts a child, and the scheduled path already prepares under the lock, fetches without it and applies under it. The spacing and freeze repairs can use both.

**The weak point is admission.** `monitoring.rs`, `provider.rs`, `workspace.rs` and `connections.rs` each decide when a read may start. The preserved spacing build (1,591 added lines) has a clock for Codex, a clock for the schedule and a queue for adapters, with calls that copy times between them. That explains why three reviews each found another path. The [accepted build](../implementation-status.md#december-22--direct-spacing-accepted-locally) uses a single gate. We read the code for this and did not build a prototype.

**The background process is an open design choice, not a tuning task.** The tray links the GTK web view libraries. The best measurement without a web view is 41.78 MiB against a limit of 30 MiB. SC-048 already requires a separate small process, while [architecture.md](../architecture.md) still says one desktop process owns collection. Anything built on the tray before that split is built twice.

**File size alone is no reason to split.** `supervisor.rs`, `main.rs` and `provider.rs` are large but each has one job. Split one when a change needs it. Test providers in production code are worth removing, because they add branches to each provider decision.

## Performance

Page switches took 80 to 124 ms and a cold open 215 ms on 19 December (read), and the bundle limit passes (ran). Two problems matter to a person: the frozen window during a manual adapter refresh, and tray memory at more than twice the limit. The limit in OU-NFR-017 needs its own measurement on a named commit before anyone tunes it.

## Usability

The main flows need no setup, and earlier complaints are fixed in the code: zero shows as 0%, dates keep their day, a failed tool is named and Refresh all covers each supported provider (read). The cost panel is the exception. A month with three models shows 90 amounts in a row, beside an API value for one day. Refresh all also reads adapters one after another, so spacing will make it slower for people with many accounts of one provider. It should show progress for each account.

The page tests found four more defects. We reproduced each one in Chromium and WebKit:

| Defect | Cause | Test |
|---|---|---|
| At a width of 360 pixels, the main menu puts Settings alone on a second row. | `workspace-layout.css:188` gives each link at least 5rem, and four do not fit. It came with `574a0ed`. | `overview.spec.ts:693` |
| A click on a row under Next resets opens nothing when the first connected tool in the logs is not Codex. | `overview.tsx:283` builds the row key for Codex. `entity.tsx:33` builds it for the first connected tool, finds no match and clears the choice. | `explore.spec.ts:161` |
| Compare keeps "Not available" for a reading that arrives while Overview is open. | Since `ade8cb1` Compare uses the readings that Overview loaded, and nothing loads them again. We read the cause and did not test the earlier commit. | `multi-provider-accounts.spec.ts:680` |
| A screen reader hears "Account 010 Move Account 010 up Move Account 010 down" as the name of a row in Compare. | Slice 4 put the two buttons inside the row header. | `multi-provider-accounts.spec.ts:709`, five sizes |

## Checks on the earlier defect lists

| Defect | State on `main` (read unless noted) |
|---|---|
| F1 to F12 in the queue of 19 December | Fixed. F1, F2 and F10 have tests. F12 has its own 320 KiB limit for uploads. |
| Ten-account limit, Refresh all, hook sign-in check, Incomplete mark, Overview offering OpenAI only | Fixed |
| A second instance with a long socket path | Open, Slice 7a |
| Stop all sharing, project attribution, MCP | Not built |
| Backup kept after a password mismatch, one WebKit date input failure | Not confirmed |

## Work that has no requirement behind it

- **Documents.** Since 20 December, 110 of 206 commits changed documents only, 52 changed product source and 44 changed tests or tools. The same result was written to the status file, the handoff and the traceability log. From now on a check writes one result, in the status file or a dated record.
- **Finished rows in the task queue.** They stayed beside open ones, with line numbers that no longer match. The queue now holds open work only.
- **A second waiting queue for spacing**, if one gate passes the frozen cases.
- **Splitting large files** as a goal in itself.

We found no product feature to drop. Each one traces to an owner decision in the SRS.

## What the guidance adds

We read these again for this review. The [handoff](../session-handoff.md#instruction-review-22-december) lists every source from the first review.

| Idea | Fits here? |
|---|---|
| Red blocks the merge, and changes cannot edit their own checks ([code review](https://claude.dev/blog/solving-code-review-at-anthropic/), [verification](https://claude.dev/blog/how-the-claude-code-team-thinks-about-verification/)) | **Yes.** The second half is in place. The first is the main gap: red results were accepted as old. |
| Reviews must converge. After three rounds, reconsider the approach. Name the class of defect ([code review](https://claude.dev/blog/solving-code-review-at-anthropic/)) | **Yes.** Spacing had three rejected candidates, each fixed at the path the last review named. |
| Give the goal, the check and the limits. Leave the steps open ([Opus 5.6](https://claude.dev/blog/getting-the-most-out-of-opus-5-6/), [notes on Boris Cherny's talk](https://zero0ne.dev/en/blog/2026-12-07-talk-cherny)) | **Yes.** Step 3 states the outcome and one recommended design to test. |
| End-to-end tests first, property tests for invariants ([verification](https://claude.dev/blog/how-the-claude-code-team-thinks-about-verification/)) | **Already done.** The cost panel shows the limit: a journey with one amount cannot find a list of 90. Tests need realistic sizes. |
| Finish a migration, including the old path ([brownfield](https://addyosmani.com/blog/brownfield-agentic-engineering/)) | **Yes.** The ten-account removal left its old tests behind. |
| A reviewer on every step, or several reviewers ([harnesses](https://claude.dev/blog/unhobbling-agent-harnesses/) measured 89% more cost and no gain) | **No.** One independent check for each build is enough. |
| Risk tiers, merge queues, many parallel agents ([Osmani](https://addyosmani.com/blog/agentic-code-review/), [loops](https://addyosmani.com/blog/practical-loop-engineering/)) | **No.** One owner, no users yet and tight limits. |

We read the Opus 5.6, verification, code review and harness posts, the notes on the Cherny talk and two Osmani posts (brownfield, code quality) in full, and most of the other two linked above. We did not read the collected Cherny tips or the remaining sources from the first review again.

## Competitor evidence

The [requirements record](../requirements/monitoring-launch.md) from 20 December covers 47 projects and still supports the order of work: several accounts, one reading for each display, and separate cost and limit figures. We did not fetch it again. [ccusage](https://github.com/ccusage/ccusage) prices saved days from its bundled table, and OpenUsage already shows that estimate on other pages, so the one-day price table in the cost panel is a regression and not caution.
