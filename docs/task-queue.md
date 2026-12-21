# Task queue

Updated December 20, 2026. Work one item at a time, top to bottom. Each item has frozen tests first ([practices](engineering-practices.md)). Status of what already works: [implementation status](implementation-status.md). Slice detail: [implementation slices](implementation-slices.md).

Keep routine work inside the app. Show the outcome and ask for a decision only when the user needs to make one. Everyday use should require no documentation.

[Single-launch monitoring plan and reference review](requirements/monitoring-launch.md). Treat the sequence as engineering order for one release.

## Slices for SRS 3.5

"Slice N" means the rows below, for example Slice 2 means 2a, 2b and 2c. Each part freezes and passes on its own. Slices 2–9 finish all function and UX. Slice 10 is design polish and launch. For each slice: Claude writes the frozen tests, Astra reviews them, the owner's implementer changes product code, and the slice is done when every listed case passes on the built app with recorded commands. The test session maps every other active AT case to exactly one slice in the [traceability matrix](acceptance-traceability.md).

| Slice | Outcome | Requirements | Cases |
|---|---|---|---|
| 1 | Codebase reconciliation | Done: `b148a80`, `8336ac5`, `dafd793`, `8f1adfe`, `1ea9930` | — |
| 2a | Any number of accounts | OU-CAP-001–008, OU-ACCT-002, OU-SCALE-003. First, the test owner reconciles the frozen ten-account CP-01 expectation | AT-02–04, AT-137 |
| 2b | Collection on the user interval | OU-MON-001–014, OU-SCALE-001, OU-NFR-003–004 | Scheduler cases of AT-138 (sync part stays in 8) |
| 2c | Sign-in, sign-out and keys for every account | OU-ACCT-020–023, OU-SRC-007–008, OU-AUTH-010. Refresh all for every provider (`desktop/src/profiles.tsx:361` refreshes Codex only), per-provider sign-out, Claude capture in monitoring, the Claude hook sign-in check before hook install (`main.rs:1788`), a clear sign-in capacity message, Add from Overview offers every provider instead of OpenAI only | AT-118, AT-119 |
| 3a | Adapter contract and capability record | OU-FLEET-005–006, OU-SRC-001–010 | AT-141 framework |
| 3b | Adapters by route | The SC-048 route table: device flow, provider CLI and user-key providers. Each adapter declares its interval floor. Antigravity follows the SC-049 rule | AT-141, one contract fixture per adapter |
| 4 | Account roster, pace and comparison | OU-FLEET-001–003, OU-UI-005. First release: no user-defined groups (SC-050). | AT-139, AT-152 |
| 5a | Log parity and duplicates | Local log parity on fixtures, OQ-1 attribution, Incomplete mark for unreadable or archived logs (OU-LOG-027), no old-folder total beside Folder changed | AT-07, AT-63–65, AT-114 fixture part |
| 5b | Cache and cost | OU-CACHE-001–002, OU-COST-001. First release: no local price overrides or exchange rates (SC-050). | AT-144, AT-145 |
| 5c | Speed and agent activity | OU-RATE-001, OU-AGENT-001, approval wait time (SC-049). First release: deferred in full until after launch (SC-050). | AT-146 |
| 5d | Projects | OU-PROJ-001–004 | AT-142, AT-143 |
| 6a | Bar and terminal surfaces | Waybar, tmux, GNOME entry, Plasma panel text, OU-UI-029, pace on each surface (SC-049) | Bar cases of AT-151, AT-147 bar part |
| 6b | Widgets, tray and icon | Floating widget, Plasma 6 widget, tray panel, icon-only, OU-PORT-003–006, OU-UI-026. Notification snooze and test, preview sample states, pace on each surface and its settings (SC-049). First release: compact surfaces have no account controls or refresh button, and the tray keeps Open dashboard and Quit (SC-050). | AT-151 |
| 6c | MCP and export | OU-PORT-002, local CSV and JSON export | AT-148, AT-31 |
| 7 | Light background and reliability | OU-NFR-017, OU-NFR-018, OU-NFR-022, OU-DIST-003. A separate small background process, the verified Codex download, sleep and wake (suspend-aware clock on Windows and macOS too), offline, expired sign-in, single instance with long socket paths. First release: Windows and macOS suspend clocks wait for Stage 2 (SC-050). | AT-44, AT-52, AT-81, AT-125, AT-137 scale runs at 10, 14, 50 and 100 profiles |
| 8 | Website, sync and sharing | Stop all sharing, public profile controls, multipart sync, web parity including pace (SC-049), Weather on the website. First release: Weather stays on the desktop (SC-050). | AT-133, AT-134, AT-138 |
| 9 | Release qualification | Install, upgrade and removal, full suites, real accounts with the owner, owner-PC log parity, backup password mismatch, display scaling 125% to 100%, Kani and mutation gates, name check for npm, AUR, crates.io and the installed `openusage` binary (SC-049), an independent review by a fresh agent that uses the app as a CodexBar user with only the SRS | AT-126, AT-147, AT-149, AT-150, AT-114 owner-PC part, OU-AUD-006 |
| 10 | Design polish and launch | 29 November baseline, 1 December Rank reference, public profile panel, tab underline that crosses inactive tabs, Settings text, the `deck-in` keyframe change in `stage.css:31`. Push, deploy and release only with owner approval | AT-85 final review |

AT-85 (Section 2.3 screen rules) applies to every slice with UI. AT-149 and AT-150 checks start in the T0 harness. A case with parts in several slices passes only when its final slice passes.

## Production gate for SRS 3.5

Before capacity implementation, independently reconcile the frozen ten-account expectations with AT-02–04 and AT-137–138. Keep the old results. Verify migration, restore and account isolation together. Then close the [§10B requirements](SRS.md#10b-account-and-usage-analysis-for-the-first-release) under AT-139–152 alongside the outstanding launch work below. No design pass takes priority over these functional gates. Use the [case map](acceptance-traceability.md#srs-35-case-map). Dated results retain their original scope. The elapsed month is a planning concern. No ship date overrides a mandatory gate.

AT-151 requires a complete journey without the main dashboard. AT-152 checks pace separately from low quota. OpenUsage observes only ([SC-048](srs-clarifications.md#sc-048-observe-only-scope-provider-access-and-test-ownership)).

## Ordered queue

| # | Task | Notes |
|---|---|---|
| 1 | ~~Fix Weather (no text on an existing profile) and "Reset due" on a seven-day window whose Plan reset is in the future~~ | **Done (`a312f66`).** Left > Squares shows `{calendar} reported` beside `Reset due`; Plan respects `resetState`; Weather shows `Weather unavailable` when opted in and unsettled/empty/rejected, and refreshes on `revision`. |
| 2 | ~~Clear the limit-insights CI failure~~ | **Done (`a312f66`).** `tests/native/limit-insights.mjs` checks `load_time_zone` midnight-crossing formatting; passed in both `Asia/Kolkata` and `TZ=UTC`. |
| 3 | Multi-provider accounts ([SC-042](srs-clarifications.md#sc-042-several-accounts-per-tool-and-how-tools-sign-in)) | **Code on `main`; live account checks open:** login slot (`33b14db`, `b369fa6`, `324b79e`); (A1) web snapshot parser & local-tools (`4542725`, `6f57aac`); (A2) schema v19 `provider`/`auth_mode` on `profiles`, backup/restore, projection (`a559803`); (A3) Codex browser sign-in (`OU-ACCT-005`) with port 1455 serialization & busy-port recovery (`4d54d3c`); (A4) `openusage capture claude` opt-in `statusLine` capture (`fdd360a`); (A5) `provider`/`authMode` IPC, `create_profile_for` & provider Add selector (`fdd360a`, `4d54d3c`, `bbaaf1a`). **Open:** live sign-in tests with real accounts (Codex browser + device, Claude `statusLine`, Antigravity `agy usage --json` fixture); cross-provider limit comparison polish. |
| 4 | Build the desktop app, run it on local logs; check predicted usage, Ghost Mode and Weather; link to the website | Log scans fixed (`5ae07b6`, `1de43a9`, `eaa85c1`, `0a5ab7c`), `.limits-lead` overlap fixed (`9328573`), Antigravity pricing overrides added (`4d54d3c`, Google Cloud Vertex AI / AI Studio list rates verified 2026-12-19; `tiered-high` marked estimated). Remaining: owner-side visual check, live website link. |
| 5 | ~~Cloud retention: Rank monthly fold and 12-month delete, 90-day silent snapshot delete, Refresh poll only while a browser is open, upload only on change~~ | **Done (`1beb005`).** Added `0006_monthly_days.sql` + `foldMonthlyDays` (folds complete months >400 days to preserve `PROFILE_DAYS` & `validDate` non-overlap), DO `alarm()` 90-day & orphan cleanup, `digest` column, stale ciphertext delete on epoch rotation, `claimRefresh` notify storm fix, browser-empty poll skip, desktop content-digest upload skip with 7-day keepalive, and pre-DO credential validation on `POST /refresh/result`. |
| 6 | ~~Cloud hardening: D1 batch size, `MAX_ROWS`, GitHub user fetch timeout, `pruneLimits` per write, Leagues active-day count, weather dedupe, standings caching~~ | **Done (`f85f6f5`).** Chunked `/v1/sync` D1 batches to `<= 50` statements, raised `MAX_ROWS` to `1000` (keeping 64 KiB cap), added `redirect: 'error'` + 5 s timeout on `fetchGitHubUser`, moved `pruneLimits` to cron only, excluded 0-token days from Leagues `active_days`, deduplicated `weatherRead`, cached public standings (`public, max-age=60, s-maxage=300`). |
| 7 | ~~Leagues on the website: standings in the encrypted sync, read-only on Rank~~ | **Done (`5579b6d`, `464683c`).** Merged `387988c` into `openusage-storage`, wired `fetch_snapshot_leagues()` in desktop `private_sync.rs`, validated `leagues` in `apps/web/src/snapshot.ts`, added lazy read-only `Leagues` tab on web Rank. |
| 8 | ~~Share hardening: size check before base64 decode, full PNG check, lock release before disk write, preview cache, empty-period portrait layout, aria-label escaping, one `compact()`~~ | **Done (`b083d35`).** |
| 9 | ~~GitHub star links on website and desktop; OnlyChai support link~~ | **Done.** Star links (`10a69d7`, `8ed653f`, `0a85de1`). The website header links the owner's OnlyChai page as Support (December 19, 2026). |
| 10 | ~~CI hygiene: Rust cache, path filters, web tests on PRs, Dependabot and `cargo-deny`, parallel Launch journeys, tray journey on WebKitGTK 2.54, observable dispatch pass wait~~ | **Done (`0c7bca1`, `4d54d3c`, `8b4b107`, `bbaaf1a`).** Added `paths-ignore`, PR `bun run test:web -- --project=chromium-laptop --project=chromium-phone`, parallel Launch journeys, `.github/dependabot.yml`, `deny.toml`, SHA-pinned `Swatinem/rust-cache`, `notification_dispatch_passes` replacing the six `delay(11000)` waits (both `operational-alerts` and `reset-notifications` pass), and `webkit_web_view_terminate_web_process` on destroy (`tray-journey` passes on WebKitGTK `2.54.5`). |
| 11 | Repeatable hosted deploy and release workflow (Linux-first bundling, wrangler preflight) | **Added.** Enabled `appimage`/`deb` bundling in `tauri.conf.json`, added `.github/workflows/release.yml`, and added `scripts/deploy-hosted.py` (dry-run by default; refuses placeholders). Redeploy/publish only with owner's OK. |
| 12 | Design pass: Left sub-pages and the cramped Public profile panel | Owner judges visuals. |

## Implicit requirements tasks (2026-12-19)

The requirements and their acceptance tests now live in [SRS 3.4](SRS.md). [Appendix A](SRS.md#appendix-a-earlier-requirement-ids) maps each earlier ID to its requirement and AT test. Each task is done only when its acceptance check passes with evidence (frozen test first, [practices](engineering-practices.md)). Work the likely failures first, then the checks. Likely-pass items still need Phase 2 evidence and are listed in the last table.

### Likely failures: fix

| # | ID | Task | Acceptance check | Evidence |
|---|---|---|---|---|
| F1 | OU-LOG-022 (IMP-DISC-03) | Saving Settings never turns off a tool the person did not untick, including tools hidden, not yet rendered, or found after the view loaded. | Journey: 18 tools on; open Settings > Tools; untick only Codex; Save. Exactly 17 stay on. Repeat with a tool added after the view loaded. | `desktop/src-tauri/src/workspace/local_logs.rs:50-58` withdraws every saved tool not in the renderer's list, so correctness rests on the renderer sending every visible and invisible tool. |
| F2 | OU-LOG-022 (IMP-DISC-04) | Preserve deliberate and ambiguous withdrawals. | Test first save, same timestamps, restart, discovery and selective re-enablement. Test a proven defect separately with an affected synthetic database. | No earlier owner workspace needs recovery. Upgrade evidence remains open. |
| F3 | OU-STATE-003 (IMP-NUM-05) | A zero is shown as 0; only a missing value is "Not available". | Fixture day with 0 tokens for a tool: shows 0 and 0%. | `desktop/src/viz.tsx:145` returns "Not available" when the total is 0, so a period with zero usage reads as missing. |
| F4 | OU-LOG-010 (IMP-TIME-01) | Day boundaries follow the system time zone, including in a workspace created before a zone change, unless the person picked another zone. | Workspace created under `TZ=UTC`; relaunch under `TZ=Asia/Kolkata`; a 23:30 UTC event lands on the Kolkata date. | `desktop/src-tauri/src/workspace.rs:452-455` sets the zone only when a workspace is created; later system zone changes are ignored. |
| F5 | OU-UI-032 (IMP-TIME-02) | A date-only value is shown as that calendar date in every zone. | Renderer test under `TZ=America/Los_Angeles`: day `2026-12-19` reads "Dec 19". | where formatted in local time: `desktop/src/local-usage.tsx:17` parses dates as UTC midnight. Verify the formatter's zone. |
| F6 | OU-LOG-028 (IMP-FRESH-04) | The person sees which tool failed to scan and when each tool was last read. | Fixture failure: Settings names the failed tool; others show their time. | `ScanStatus` (`desktop/src-tauri/src/local_logs.rs:361`) carries one state and time for all tools; the failing tool is not named. |
| F7 | OU-ACCT-022 (IMP-ACCT-01) | Each account signs in through its own tool's official flow; a provider without a flow is refused clearly, never sent to another tool's sign-in. | IPC test: begin sign-in for a Claude profile never spawns `codex`. | `desktop/src-tauri/src/workspace.rs:866-886` calls the Codex `begin_login`/`begin_browser_login` for every provider. |
| F8 | OU-SRC-016 (IMP-ACCT-04) | Claude limits captured by the status-line hook reach the app; the chained original status line still prints when capture fails. | Test: hook with a broken capture still prints the chained line; capture file is read into the profile. | no reader of the capture file, and a JSON error breaks the chain (`crates/openusage-cli/src/capture.rs`, review 2026-12-19). |
| F9 | OU-ACCT-023 (IMP-ACCT-05) | Source text names the real provider, never "Codex" for every account. | Claude profile's reading details say Claude. | `desktop/src/report/limit-charts.tsx:93` hard-codes "Saved provider reading, Codex". |
| F10 | OU-ACCT-005 (IMP-ACCT-08) | Codex browser sign-in works and recovers from a busy port 1455. | Test with a stub listener on 1455. | (no test; review 2026-12-19) |
| F11 | OU-SYNC-021 (IMP-CLOUD-01) | Retention runs on its own: silent private snapshots go after 90 days. | Worker test with a fake clock: the Durable Object alarm fires and deletes a 91-day-old snapshot, and the next alarm is set. | `website/private-sync/src/worker.mjs:450` treats the `alarm()` argument as a time. |
| F12 | OU-BOARD-017 (IMP-CLOUD-03) | Request size limits and row limits agree, so an upload under the row limit is never refused for size. | Test: an upload at `MAX_ROWS` fits under `MAX_BODY`. | `website/leaderboard/src/worker.mjs:11` (`MAX_ROWS` 1000 vs 64 KiB cap, about 400 rows). |
| F13 | OU-NFR-017 (IMP-RES-01) | ~~80 MiB RSS limit~~ superseded by SRS 3.5 OU-NFR-017 and AT-125 | Slice 7 | 100 MiB RSS reported 2026-12-19. |

### To check on the real app: verify, then fix any failure

| # | ID | Task | Acceptance check |
|---|---|---|---|
| V1 | OU-LOG-001 (IMP-DISC-01) | Every tool the bundled `ccusage` supports and whose log folder exists shows up with no manual step: Claude Code, Codex, OpenCode, Amp, Droid, Codebuff, Hermes, Pi, Goose, Kilo, Copilot, Gemini CLI, Antigravity, Kimi, Qwen Code, OpenClaw, Grok, ZCode. | Journey: synthetic home with one minimal log for each of the 18 tools in `crates/openusage-locallogs/sources/tools.json`; first launch; each tool appears with a non-zero total and no consent click. |
| V2 | OU-LOG-021 (IMP-DISC-02) | A tool is found at every root `ccusage` checks, including each `*_DATA_DIR`/`*_HOME` variable and every Antigravity variant (`antigravity`, `-cli`, `-ide`, `-backup`, `-acp`, `~/.config/antigravity`). | Table test over `tools.json` roots: a log under each root alone is detected for its tool. |
| V3 | OU-LOG-023 (IMP-DISC-05) | A tool the person turned off is shown as off with its saved totals, never silently deleted, and can be turned on again in one step. | Journey: turn Gemini off; its history stays visible as "off"; turn on; scan resumes. |
| V4 | OU-DES-011 (IMP-DISC-07) | When `ccusage` adds a tool, a bump of the pinned scanner and `tools.json` is enough; no other code lists tools by hand. | `rg` for hard-coded tool id lists outside `tools.json` and generated files returns none. |
| V5 | OU-LOG-024 (IMP-NUM-01) | Per tool, per day, per model: input, output, cache write, cache read, thinking and total tokens equal `ccusage daily --json` for the same zone. | Differential test per tool on fixtures; owner PC: script compares app DB to `ccusage <tool> daily --json --timezone <zone>`, 0 differences. |
| V6 | OU-LOG-024 (IMP-NUM-02) | Cost per tool and day equals `ccusage` cost wherever `ccusage` prices the model. | Same differential check on `costUSD`. |
| V7 | OU-LOG-025 (IMP-NUM-04) | Real model names, never internal codes (for example `model_placeholder_m528`). An unknown code stays unpriced and marked, never guessed. | Fixture with placeholder ids; UI shows the canonical name; an unknown id shows as unknown and unpriced. |
| V8 | OU-DUP-006 (IMP-NUM-06) | Combined totals equal the sum of the tools shown, with exact integer arithmetic. | Property test: combined = Σ tools for random fixtures, no float. |
| V9 | OU-LOG-024 (IMP-NUM-07) | Thinking tokens are counted once: inside output when the tool logs them so, never dropped and never double counted. | Gemini and Antigravity fixtures with thinking tokens: totals equal ccusage. |
| V10 | OU-DUP-006 (IMP-VIEW-01) | Usage opens on one combined total across all tools that are on. | Journey: first launch with 3 tools; Overview and Left headline show one combined number equal to the sum. |
| V11 | OU-DUP-006 (IMP-VIEW-02) | Per-tool breakdown and custom groupings are views the person picks; the choice survives restart. | Journey: pick "Claude + Codex"; restart; same view. |
| V12 | OU-DUP-006 (IMP-VIEW-03) | No per-folder picker by default; the desktop Left picker defaults to combined. | Journey: Left opens on "Combined", not "Claude Code · Folder 1". |
| V13 | OU-UI-004 (IMP-VIEW-04) | Unlike limits (Codex 5-hour, Claude 7-day, Antigravity model pools) are never ranked in one column. | Journey with 3 providers: no shared ranking across unlike windows. |
| V14 | OU-QUOTA-015 (IMP-TIME-03) | A reset time is in the future and shown in local time with a countdown; a past reset shows "Reset due" only when the provider has not confirmed. Time alone never confirms a reset. | Fixed clock; reset 2 h ahead shows "in 2 h"; reset passed without a new reading shows "Reset due". |
| V15 | OU-LOG-010 (IMP-TIME-04) | Week and month buckets use the same zone as days. | Fixture spanning a month boundary in Kolkata; the month total equals Σ days. |
| V16 | OU-UI-031 (IMP-FRESH-01) | After a scan finishes, every open view shows the new numbers with no restart. | Journey: add a log line; trigger scan; Overview updates within one scan. |
| V17 | OU-UI-031 (IMP-FRESH-02) | After a Settings save, the change shows with no restart. | Journey: turn a tool on; its usage appears after the queued scan. |
| V18 | OU-LOG-011 (IMP-FRESH-06) | A scan that would lower saved history (logs deleted) keeps the saved numbers and says so. | Fixture: delete a day's log; total stays, "Logs gone" shows. |
| V19 | OU-DATA-024 (IMP-FRESH-07) | Stale data is marked as stale, never shown as current. | Fixed clock 2 h past last reading: stale mark shows. |
| V20 | OU-ACCT-022 (IMP-ACCT-02) | Several accounts per tool, each in its own isolated home; a sign-in never touches the person's normal home. | Two Codex profiles: two `CODEX_HOME`s, `~/.codex` untouched (hash before and after). |
| V21 | OU-ACCT-023 (IMP-ACCT-03) | Each account's limits (5-hour, weekly, credits, model pools) and resets are tracked separately, or shown "Not available". | Two synthetic accounts with different limits: each card shows its own. |
| V22 | OU-LOG-015 (IMP-ACCT-07) | Usage from logs is matched to an account only when the logs prove it; otherwise it stays on the tool. Email never proves identity. | Fixture with two accounts and unlabeled logs: usage stays on the tool. |
| V23 | OU-BOARD-017 (IMP-CLOUD-02) | Rank days older than 400 days fold into months, and data older than 12 months is deleted. | Worker test: fold and delete run on cron and keep totals equal. |
| V24 | OU-SYNC-021 (IMP-CLOUD-04) | Desktops upload only on change and poll Refresh only while a browser is open. | Fake clock: unchanged data sends nothing for 7 days except keepalive. |
| V25 | OU-SYNC-021 (IMP-CLOUD-05) | Usage stays inside free-tier request budgets at expected scale, or the plan says which paid tier is needed. | Calculation in docs from measured request counts per desktop per day. |
| V26 | OU-NFR-018 (IMP-RES-02) | Idle CPU below 1% of one core outside scans. | Same soak: mean CPU < 1%. |
| V27 | OU-LOG-006 (IMP-RES-03) | Scans run at low priority, one at a time, and never block the UI. | During a scan the window responds within 100 ms. |
| V28 | OU-NFR-017 (IMP-RES-04) | ~~300 MiB window limit~~ superseded by SRS 3.5 OU-NFR-017 (200 MiB PSS) | Slice 7 |
| V29 | OU-NFR-022 (IMP-RES-05) | The app does not grow its own disk use without bound: logs, caches and backups rotate. | Run 30 synthetic days; app data stays under a set cap. |
| V30 | OU-UI-033 (IMP-RUN-01) | First run with no logs and no accounts shows a usable app, never a blank or crashed window. | Journey: empty home; app opens; every page renders a non-empty state. |
| V31 | OU-LOG-001 (IMP-RUN-02) | No first-launch screen or prompt that `ccusage` would not need. | Journey: first launch lands on Overview. |
| V32 | OU-LOG-005 (IMP-RUN-03) | A missing or tampered bundled scanner is reported plainly and the rest of the app works. | Replace the binary; app shows "Scanner unavailable"; limits still work. |
| V33 | OU-NFR-007 (IMP-RUN-04) | An old database opens after upgrade, or is reported with a recovery path; it is never wiped. | Open a schema-16 fixture with HEAD. |
| V34 | OU-UI-034 (IMP-RUN-05) | Only one instance runs; a second launch focuses the first. | Launch twice; one process. |
| V35 | Section 16.1 (IMP-RUN-06) | The app works on Hyprland/WebKitGTK and GNOME (AppIndicator noted in docs). | Launch on the owner PC with and without `WEBKIT_DISABLE_DMABUF_RENDERER=1`. |
| V36 | OU-CRYPT-009 (IMP-PRIV-02) | OpenUsage never stores another tool's tokens outside that tool's isolated home and the OS keyring; backups hold none. | Backup test greps for token patterns. |
| V37 | OU-DIST-010 (IMP-PRIV-03) | `ccusage` is credited with link and license in README, Settings and the website footer, and marked modified. | Journey and grep. |
| V38 | OU-DES-007 (IMP-PRIV-05) | Every page that shows a number can explain where it came from in one step. | Journey: each headline number opens a source detail. |

### Likely passing: record evidence only

| # | ID | Task | Acceptance check |
|---|---|---|---|
| P1 | OU-LOG-023 (IMP-DISC-06) | A tool the app knows but that has no logs on this PC does not clutter views. | Journey: home with only Claude logs; no empty tool cards. |
| P2 | OU-LOG-013 (IMP-NUM-03) | A model with no price shows "Not available", never $0, and totals that include it say they are incomplete. | Fixture with an unknown model; Overview, tool card, share and website show "Not available"/"Incomplete", never `$0.00`. |
| P3 | OU-LOG-014 (IMP-NUM-08) | Every cost is labelled an estimate at public API prices, with its pricing source; prices OpenUsage adds beyond `ccusage` are marked as its own. | Tooltip on any cost names the source; Antigravity override rates carry "estimated" where the published rate is missing. |
| P4 | OU-SYNC-010 (IMP-VIEW-05) | The same period shows the same numbers on desktop, tray, website and share card. | Fixed fixture; compare the four surfaces for "today" and "this week". |
| P5 | OU-LOG-017 (IMP-TIME-05) | Hour charts use local hours. | Fixture event 02:00 local shows at 02:00. |
| P6 | OU-SRC-010 (IMP-FRESH-03) | An empty, missing or unreadable log folder for one tool never stops the others from scanning. | Fixture: Gemini folder unreadable; Claude and Codex still update. |
| P7 | OU-LOG-028 (IMP-FRESH-05) | Background scans run at least every 10 minutes and on demand; never more often than the refresh interval while hidden. | Fake clock: one scan per interval; Refresh triggers one immediately. |
| P8 | OU-ACCT-023 (IMP-ACCT-06) | Removing an account removes its home, capture file and keyring entry, and nothing else. | Test exists per task queue; Phase 2 confirms. |
| P9 | OU-BOARD-004 (IMP-PRIV-01) | Message text, file paths and project names never leave the PC; uploads carry token rows only. | Inspect an upload payload in a test: only allowed fields. |
| P10 | OU-SYNC-004 (IMP-PRIV-04) | Nothing is uploaded until the person links the website and picks what to share. | Fresh link uploads nothing before "Start sharing". |

### Owner decisions from the implicit requirements

| # | Decision | Recommended | Blocks |
|---|---|---|---|
| D1 | Prices `ccusage` cannot provide (Antigravity rates in `pricing.rs`) make our cost differ from `ccusage` | Retained in SRS 3.4 (OU-LOG-026): keep our rates, mark them as OpenUsage prices, compare with `ccusage` only where it prices the model | IMP-NUM-02, IMP-NUM-08 |
| D2 | Time zone after the system zone changes | Retained in SRS 3.4 (OU-LOG-010): follow the system zone at each launch unless the person picked one; saved days keep their dates | IMP-TIME-01 |
| D3 | ~~Tray memory if 80 MiB RSS is out of reach~~ | Closed 2026-12-20 by SC-048: background without a web view, at most 30 MiB PSS | IMP-RES-01 |

### Requirements research tasks (2026-12-19)

New first-release requirements from the [requirements research](requirements/research-2026-12-19.md), retained in SRS 3.4. Items already above are left out. Blockers first.

| # | Requirement | Test | Task |
|---|---|---|---|
| R1 | OU-ALERT-020 | AT-120 | Alerts fire from the tray process with no web view (release blocker 17) |
| R2 | OU-WEB-009 | AT-130 | Privacy policy, terms, and a not-affiliated notice for the hosted services; needs the owner's contact (release blocker 20) |
| R3 | OU-WEB-005 | AT-130 | QR linking and private views work in Safari on iPhone (release blocker 21) |
| R4 | OU-DIST-011, OU-DIST-012, OU-DIST-013 | AT-119, AT-126 | Launcher entry on first launch; `openusage uninstall --integrations`; Node version message |
| R5 | OU-REL-007, OU-REL-009, OU-REL-011 | AT-126 | Survive an update while running; refuse a newer-schema database unchanged; children end with the app |
| R6 | OU-MON-017 | AT-117 | Start at login opens to the tray and waits 60 seconds before scanning |
| R7 | OU-UI-034, OU-PLAT-011, OU-PLAT-012, OU-REL-010 | AT-127 | Reopen the window with no tray host; automatic WebKitGTK renderer choice; XDG folders; no sleep inhibitor |
| R8 | OU-ALERT-021 | AT-120 | Alerts listed in the app; no stall without a notification service; opening an alert shows its limit |
| R9 | OU-UI-024, OU-ACC-006, OU-ACC-007 | AT-129 | Tray icon legible without color; reduced motion; 100% to 200% scaling |
| R10 | OU-CRYPT-018 | AT-128 | No background or repeated credential-store prompts |
| R11 | OU-LOG-006, OU-LOG-026, OU-LOG-027, OU-LOG-028 | AT-115, AT-116 | Scanner memory limit and low priority; repricing and price-table date; Incomplete mark for unreadable logs; scan progress |
| R12 | OU-UI-030, OU-UI-032, OU-ACCT-024 | AT-131, AT-135 | Which account to use now; separate reset and renewal dates; early provider reset; labels everywhere |
| R13 | OU-UI-035, OU-DIST-010 | AT-136 | Versions and Report a problem in Settings; `ccusage` credit |
| R14 | OU-SEC-023, OU-LEAGUE-004 | AT-133, AT-123 | One sharing list with Stop all; leaving deletes League memberships and Weather votes |
| R15 | OU-BOARD-009, OU-BOARD-011, OU-BOARD-015, OU-BOARD-016 | AT-132, AT-130 | Stable device ID; upload rate limit and daily cap; follow GitHub user ID; public profile preview card |
| R16 | OU-WEB-010 | AT-130 | No third-party scripts, fonts, or trackers; content security policy |
| R17 | OU-PLAT-007, Section 16.1 | Release review | Tray setup docs for GNOME, KDE, and Hyprland; Arch-based Hyprland in the test matrix |

## 2026-12-19 acceptance criteria (frozen)

Baseline 3.5 replaces the memory numbers in this dated section. Use OU-NFR-017 and AT-125.

Added before implementation and backed by frozen deterministic tests (`tests/renderer/multi-provider-accounts.spec.ts`, plus Rust tests for parser, hook install/chain/undo, backup hygiene, and home+keyring removal):

1. **Multi-provider Add account (`t3code` style)**: From **Accounts**, one unified **Add account** flow replaces `"Add OpenAI account"` (`desktop/src/accounts/accounts.tsx:167`). Users can add 2 Codex accounts (device code or browser with port 1455 lock), 1 Claude Code account (`claude auth login` with `CLAUDE_CONFIG_DIR`, never overriding `HOME`, plus opt-in chained/undoable `statusLine` hook), 1 Gemini CLI account (official sign-in in isolated `GEMINI_CLI_HOME`, honest `"Not available"` quota), and 1 Antigravity account (isolated home, manual `agy -p /usage --output-format json`, never private Google endpoints). Each shows its own limits (5h, weekly, credits, per-model pools) or `"Not available"` within one refresh.
2. **Token isolation & backup hygiene**: No tokens are stored outside each tool's own isolated home and the OS keyring. Encrypted backups contain no profile homes, capture files, or tokens.
3. **Clean account removal**: Deleting an account (`Delete History`) removes its isolated home directory, capture file, and OS keyring entry (leaving other profiles untouched). Archiving keeps local data and home.
4. **No unlike limit comparisons**: Accounts and Overview show provider badges and aliases, and never rank or compare unlike limits (e.g., Codex 5h vs Claude 7d vs Antigravity model pool vs Antigravity 5h) in one shared ranking or comparison column.
5. **Antigravity placeholder model IDs**: Placeholder IDs (`model_placeholder_m559` and others) resolve to the real canonical model name logged by the database/tool so pricing applies. Unknown or conflicting IDs remain unpriced and clearly marked, never guessed.
6. **Release soak test**: 5 minutes idle plus during a scan on a release build, recording RSS, PSS, and CPU. Target: tray-only at most 80 MB, idle CPU under 1%. Over-target results record root cause and plan.
7. **Full renderer suite**: Full renderer suite (`bun run test:renderer`) passes with root causes fixed.

## 2026-12-19 performance pass criteria (frozen)

Baseline 3.5 replaces the memory numbers in this dated section. Use OU-NFR-017 and AT-125.

Measured on release builds on both normal laptop and simulated old PC (`taskset -c 0,1 systemd-run --user --scope -p CPUQuota=30% -p MemoryHigh=4G`; UI also tested at 4× CPU throttle). Checked by deterministic CI gate (`scripts/perf-gate.mjs` / bundle+binary+timer checks) where deterministic:

1. **Tray-only idle (10 min)**: at most 50 MiB RSS (hard limit 80 MiB), ~0% CPU, at most 1 wakeup/sec average (measured via `/proc/<pid>/task/*/status` voluntary context switches/s when `powertop`/`perf` are unavailable), zero `WebKitWebProcess` processes alive.
2. **Window open & interaction**: cold open to interactive ≤ 300 ms on laptop, ≤ 1 s on simulated old PC; every page switch (Overview, Left, Accounts, Rank, Share, Settings) ≤ 100 ms; zero long tasks > 50 ms during normal use.
3. **Background log scan**: no changed files → < 200 ms and near-zero CPU (skip `openusage-ccusage` completely via directory mtime+size+count fingerprint). With changes → proportional to changed files only, `nice 19`, thread-capped (`RAYON_NUM_THREADS=1`, `TOKIO_WORKER_THREADS=1`), zero UI stutter.
4. **Release binary & bundle size**: reduced before/after across binary, JS, CSS, and logo/assets (exact bytes recorded in `docs/reviews/2026-12-19-performance.md`).
5. **No behavior regressions**: all native journeys, renderer tests, and exact `ccusage` token parity preserved.

## Open owner decisions

1. ~~**Name.**~~ Closed 2026-12-20 (SC-048): keep OpenUsage.
2. **OU-ACCT-005 live verification.** Codex browser sign-in with port 1455 serialization and busy-port recovery is implemented (`4d54d3c`); live testing against a real OpenAI account remains.
3. **SRS amendments** the owner alone makes (baseline 3.5 is adopted): SC-032, SC-035, SC-036, SC-041 and OU-UI-001 page names.
4. **Push.** First milestone push of local `main` (several commits ahead of `origin/main`).
5. **Hosting.** Cloudflare paid plan at launch (proposed), branch protection for `main`, deleting stale remote branches, the 6.9 GB `.recovery` cleanup.
6. **Later.** Domain, npm name, release.
7. **GitHub OAuth app for Copilot (OU-SRC-009, Slice 3).** Register an OpenUsage OAuth app with device flow on and give its client ID. The build uses the placeholder `openusage-github-copilot-app`, which GitHub rejects. A real-account check of `copilot_internal/user` follows under OU-AUD-006.
