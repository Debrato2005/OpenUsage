# Task queue

Updated 22 December 2026 after the [review of Slices 1 to 10](reviews/2026-12-22-all-slices-review.md). This file holds open work only. Finished rows and their commits are in Git at `3df4fd7`. What works today is in the [implementation status](implementation-status.md).

Work one item at a time, from the top. Each feature has frozen tests first ([practices](engineering-practices.md)). Keep routine work inside the app, and ask a person for a decision only when they need to make one.

## Priority order

| # | Work | Who | Done when | Why here |
|---|---|---|---|---|
| 1 | **Direct spacing build** (Slice 2b). [Step 3](session-handoff.md#step-3--direct-spacing-build) in the handoff. It also takes the network read of a manual adapter refresh off the workspace lock and fixes the three Clippy errors in `local_logs.rs`. | Opus build, Astra check | The five red spacing cases pass, no read or wait holds the workspace lock, and Clippy passes | Red tests block each later merge. Refresh can freeze the window (OU-REL-002). |
| 2 | **Green baseline.** Correct the [old test expectations](session-handoff.md#green-baseline) and add a cost panel case with several models and days. | The paused Slice 5d test thread, then Astra review | Type check, contract tests, Clippy, the Rust workspace tests and the page tests pass on `main`, except the cases of item 3 | CI would refuse `main` today, and old failures hid the defects of item 3 |
| 3 | **Page repairs.** One small build for the [cost panel](srs-clarifications.md#sc-053-which-days-the-bundled-price-table-covers) (Slice 5b) and [four page defects](session-handoff.md#page-repairs): the menu at 360 pixels, Next resets, and late readings and row names in Compare. | Normal routing | A month with several models shows one scanner estimate for each currency and a price for each known model (AT-145). The eight page cases pass. The CI list is green. | People meet these today, and Slice 5d cannot be accepted while CI is red |
| 4 | **Slice 5d, Projects.** Tests, review, build, check. | Normal routing | AT-142 and AT-143 pass | Last data slice. Slices 6c and 8 depend on it. |
| 5 | **Slice 7a, the background process.** Split it from the web view, measure OU-NFR-017 on a named commit, and keep one instance with a long socket path. | Opus build | AT-125 and the one-process part of AT-127 pass | It replaces the process that hosts the tray and widgets, so it comes before 6b |
| 6 | **Slice 6a, 6b, 6c.** Bar and terminal, then widgets and tray, then MCP and export. | Normal routing | AT-147 (bar part), AT-148, AT-151 | |
| 7 | **Rest of Slice 7.** Verified Codex download, offline, expired sign-in, 10 to 100 accounts. | Normal routing | The other Slice 7 cases pass | |
| 8 | **Slice 8.** Stop all sharing, public profile controls, multipart sync, web parity. | Normal routing | AT-133, AT-134, AT-138 | Hosting waits for the owner |
| 9 | **Slice 9.** Release qualification with the owner's real accounts. | Fresh agent and the owner | See the slice row | |
| 10 | **Slice 10.** Design polish and launch. | The owner judges the design | AT-85 | |

A slice is not accepted while a step of the CI list fails on `main`, also when the failure is older than the slice.

## Slices for SRS 3.5

"Slice N" means the rows below, for example Slice 2 means 2a, 2b and 2c. Each part freezes and passes on its own. Slices 2–9 finish all function and UX. Slice 10 is design polish and launch. For each slice: Claude writes the frozen tests, Astra reviews them, the owner's implementer changes product code, and the slice is done when every listed case passes on the built app with recorded commands. The test session maps every other active AT case to exactly one slice in the [traceability matrix](acceptance-traceability.md).

| Slice | Outcome | Requirements | Cases |
|---|---|---|---|
| 1 | Codebase reconciliation | Done: `b148a80`, `8336ac5`, `dafd793`, `8f1adfe`, `1ea9930` | — |
| 2a | Any number of accounts | OU-CAP-001–008, OU-ACCT-002, OU-SCALE-003. Accepted. Old ten-account expectations remain in some tests (item 2 above) | AT-02–04, AT-137 |
| 2b | Collection on the user interval | OU-MON-001–014, OU-SCALE-001, OU-NFR-003–004 | Scheduler cases of AT-138 (sync part stays in 8) |
| 2c | Sign-in, sign-out and keys for every account | OU-ACCT-020–023, OU-SRC-007–008, OU-AUTH-010. Accepted. Open: the Copilot sign-in poll waits for the network under the workspace lock (`poll_due_device_flows`, OU-REL-002) | AT-118, AT-119 |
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
| 7 | Light background and reliability | OU-NFR-017, OU-NFR-018, OU-NFR-022, OU-DIST-003. **7a, before 6b:** a separate small background process and a single instance with long socket paths. **Then:** the verified Codex download, sleep and wake (suspend-aware clock on Windows and macOS too), offline, expired sign-in. First release: Windows and macOS suspend clocks wait for Stage 2 (SC-050). | AT-44, AT-52, AT-81, AT-125, AT-137 scale runs at 10, 14, 50 and 100 profiles |
| 8 | Website, sync and sharing | Stop all sharing, public profile controls, multipart sync, web parity including pace (SC-049), Weather on the website. First release: Weather stays on the desktop (SC-050). | AT-133, AT-134, AT-138 |
| 9 | Release qualification | Install, upgrade and removal, full suites, real accounts with the owner, owner-PC log parity, backup password mismatch, display scaling 125% to 100%, Kani and mutation gates, name check for npm, AUR, crates.io and the installed `openusage` binary (SC-049), an independent review by a fresh agent that uses the app as a CodexBar user with only the SRS | AT-126, AT-147, AT-149, AT-150, AT-114 owner-PC part, OU-AUD-006 |
| 10 | Design polish and launch | 29 November baseline, 1 December Rank reference, public profile panel, tab underline that crosses inactive tabs, Settings text, the `deck-in` keyframe change in `stage.css:31`. Deploy and release only with owner approval | AT-85 final review |

AT-85 (Section 2.3 screen rules) applies to every slice with UI. AT-149 and AT-150 checks start in the T0 harness. A case with parts in several slices passes only when its final slice passes.

## Production gate for SRS 3.5

Close the [§10B requirements](SRS.md#10b-account-and-usage-analysis-for-the-first-release) under AT-139 to AT-152 together with the open launch work below. No design pass takes priority over these functional gates. Use the [case map](acceptance-traceability.md#srs-35-case-map). No ship date overrides a mandatory gate.

AT-151 requires a complete journey without the main dashboard. AT-152 checks pace separately from low quota. OpenUsage observes only ([SC-048](srs-clarifications.md#sc-048-observe-only-scope-provider-access-and-test-ownership)).

## Implicit requirements tasks (2026-12-19)

[Appendix A](SRS.md#appendix-a-earlier-requirement-ids) maps each earlier ID to its requirement and AT test. The twelve likely failures (F1 to F12) are fixed in the code, and the [review](reviews/2026-12-22-all-slices-review.md#checks-on-the-earlier-defect-lists) gives their state. OU-NFR-017 and AT-125 replace F13 and V28. A row below closes with the slice that owns its AT case, and at the latest in Slice 9.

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
## First push

Four older unpushed commits hold a person's name and two account handles. No current file does. The owner wants them out before anything is published. Removing them gives about half of the unpushed commits new IDs, and merging a branch that starts from the old history would bring the names back. So this is the last step before the first push, after items 1 to 3 of the [priority order](#priority-order).

1. Merge every build branch that will be used. Start with a clean checkout and no other thread at work in the repository.
2. Rehearse on a separate clone, then run `python3 -I .recovery/first-push/clean_history.py /home/debrato/Projects/OpenUsage --apply`. The script is private and stays out of Git, because it contains the names. It checks that no name is left, that authors and dates are unchanged and that every cited commit ID is updated. It keeps the old history on this computer as `refs/archive/before-name-removal`.
3. Run the full checks again.
4. Remove the block with `git config --unset remote.origin.pushurl`. When `gh api user --jq .login` prints `Debrato2005`, push `main`.
5. Never merge a branch made before step 2. Bring its work over as a patch. `commit-map.tsv` beside the script lists the old and new IDs.
6. Remove this section and the matching line in [AGENTS.md](../AGENTS.md#publishing).

## Open owner decisions

1. **First push.** Answered on 22 December: remove the names, then push. The [steps](#first-push) are below.
2. **Real accounts.** Codex browser sign-in, Claude capture, Antigravity and Copilot need one check each with your accounts (OU-AUD-006, OU-ACCT-005). They can wait for Slice 9.
3. **Text only you can change in the SRS:** SC-032, SC-035, SC-036, SC-041 and the page names in OU-UI-001.
4. **Hosting.** A paid Cloudflare plan at launch, the contact for the privacy page (R2), and branch protection for `main`.
5. **Local disk.** `/home` has about 10 GB free. `.recovery` holds 7.7 GB and `.tools/build-target-candidate` 11 GB. [Artifact retention](artifact-retention.md) protects them until you approve a cleanup.
6. **Later.** Domain, npm name and release.
