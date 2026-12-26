# Task queue

Updated 24 December 2026 after the [review of Slices 1 to 10](reviews/2026-12-22-all-slices-review.md). This file holds open work only. Finished rows and their commits are in Git at `3df4fd7`. What works today is in the [implementation status](implementation-status.md).

Work one item at a time, from the top. Item 1, the green baseline, [closed on 22 December](implementation-status.md#december-22--checkpoint-restore-repaired-and-baseline-closed). [Item 2 closed on 23 December](implementation-status.md#december-23--codex-refresh-accepted-locally). [Item 3a-2, the CI repair, closed on 23 December](implementation-status.md#december-23--ci-repair-accepted-locally). [Item 4, Slice 5d, closed on 24 December](implementation-status.md#december-24--slice-5d-accepted-locally). [Item 5, Slice 7a, closed on 24 December](implementation-status.md#december-24--slice-7a-accepted-locally) (merged at ~17:45 IST, ~2h 45m late; later times shifted +3 hours below). [Item 6a, Slice 6a, closed on 24 December](implementation-status.md#december-24--slice-6a-accepted-locally) (merged at ~18:40 IST, ~6h 20m ahead of its Fri 25, 01:00 due time). [Item 8a, Slice 8a, closed on 24 December](implementation-status.md#december-24--slice-8a-accepted-locally) (~8 hours ahead of its Fri 25, 07:00 due time). Each feature has frozen tests first ([practices](engineering-practices.md)). Keep routine work inside the app, and ask a person for a decision only when they need to make one.

## Priority order

**SC-061 low-end qualification.** Optimize for a 4 GB laptop with an older low-end CPU and no dedicated GPU. Compare full-motion Prototype 4 against release desktop and laptop web on integrated graphics and separately with software rendering. Measure memory and CPU under OU-NFR-017/018. Verify mobile web independently. Distinguish simulations from actual hardware before claiming support.

**26 December repair priorities (SC-061).** Restore General as the initial Settings pane with Prototype 4 section navigation. Compare Tools rows, Accounts, Rank, Overview, Days, share cards and all remaining desktop and web states with the reference. Earlier reversible builder deviations need explicit resolution. Keep required functionality and accessibility. Route demonstrated test conflicts through SC-048 before changing any frozen expectation.

**Performance evidence at `460a0ede`.** Investigate cold Days issuing one full usage read per day (30 or 365), Clock reading 6 or 53 weeks, unnecessary day reads on Tools, redundant storage queries and canvas redraws after an unchanged picture. Cover exact data, invalidation and transition behavior before optimizing. These counts alone do not explain the entire reported stall.

**Launch blockers reported 26 December on `460a0ede`.** The owner saw 10–20 s startup and screen changes, slow motion and broad SC-061 mismatches including Days and share cards in the Linux native demo (7 synthetic accounts, 30 days, 16,628,600 tokens). The launcher selected Days / Bars. Check untouched startup separately. Preserve the CodexBar work in flight. No release sign-off on prior green tests.

- Helium timing (`0ac00be6`), Astra High diagnosis (`bbea016e`) and Astra Medium rendered parity review (`95278514`) are independent read-only investigations. Chain check collects their evidence and immediately routes the repairs through tests, independent review, freeze, build and recheck. Astra optimizes nonvisual performance, Opus 5.6 owns UI changes and UI tests, Astra Medium reviews UI. Keep test and build authors independent and serialize overlapping changes.
- Reproduce first, then repeat the same native and web journeys. Report cold and warm startup, navigation, frame stalls, normal and reduced motion, weaker hardware or clearly labelled throttling. Verify OU-NFR-001 (30 cold processes, cached unlocked dashboard p95 ≤1.5 s), OU-NFR-002 (100 display changes p95 ≤200 ms) and scale coverage. Preserve all detail and interactions. Compare every screen and exported card to Prototype 4 at matched states and sizes, document differences and owner review before sign-off.

**Confirmed causal findings from `bbea016e` (26 Dec, `460a0ede`, synthetic counts — not wall-time attribution):**
- **Nonvisual (Astra owner):** (1) `local_usage_read.rs:229-300` → `local_periods.rs:540-551,605-619` → `read_selected_records:324-384` runs twice per selection/tool; on 10k sessions + 4 day/unplaced rows, OR predicate scans 70,101+70,137 SQLite VM ops vs 185+227 with `kind IN (day,unplaced)` on existing indexes (144+187 `UNION ALL`), session query 70,217+70,353 vs 647+539 with dated/NULL `UNION ALL` + index (verify on bundled SQLCipher before any migration). (2) `local_usage/scopes.rs:177-255,386-419,533-550` double-fetches `workspace/local_logs.rs:449-478` + `local_usage_read.rs:320-348`, and `usage_evidence.rs:1005` reads days a third time — reuse one validated snapshot. (3) `presentation.ts:60-66` calls `load_surfaces` → `tray.rs:532-540,578-589` → `tray_summary.rs:116-174,264-290` under service mutex — add narrow saved-mode read preserving masking. (4) `activity_storage.rs:267` & `quota_storage.rs:148` collect `list_profiles` per active id instead of point lookup (`profiles.rs:174,393`); `projects.rs:675-686` selects models per overlapping grouped project session. (5) `local_logs.rs:2030-2036` detects tools under lock on every view change / listener registration (keep race-safe catch-up `local_logs.rs:948,1803`). (6) Share `share.rs:882-925,1113,1190` preserves stale-save refusal even with `with_sessions=false`.
- **UI/renderer (Opus 5.6 owner; Astra 6.3 medium review only):** (1) `main.tsx:163-180` uses `view` as log revision; `useRange` (`range.ts:28-33`, `overview-usage.ts:13-25`, `local-usage.tsx:29-40`, `rank.tsx:99-100`, `tools.tsx:22`) repeat reads on active/scan. (2) Cold Days = 30/365 full `load_local_usage` calls (peak 3), Clock = 6/53 (peak 2) via `facts.ts:46-95`; `overview.tsx:141-142`, `model-river.tsx:44-76` & views need shared bounded facts (leave 7-day hour command intact; preserve missing/masking/DST/exact ints/invalidation). (3) `facts.ts:71-87` → `overview.tsx:198-237` → `stage.tsx:44,59-70` → `Field.show("same")` resets rest/hold (19 full clears / 317ms sim; 935/1000 keys unmoved under repeated identical submit during 2s switch); avoid hidden drawing (`main.tsx:301`, `overview.tsx:309`). (4) Early `95278514` P4 parity HOLDs: Settings default General (`workspace-design.spec.ts:249-281,299-302` SC-048 conflict), Days Columns scale/90d/direction & app-only Bars, Share 3 portrait styles vs 24 + receipt/heatmap/fingerprint/badge.

**Confirmed timing findings from `0ac00be6` (26 Dec, `460a0ede`, Xvfb `:97` WebKitGTK 2.54.5 + Chromium web, `/tmp/ou-perf-TMQvmw/`):**
- **Nonvisual / Linux launcher (`main.rs:3101-3143`):** Unconditionally sets `WEBKIT_DISABLE_DMABUF_RENDERER=1` on Wayland when `/dev/nvidia0` or `0x10de` exists (matches `/tmp/ou-demo.OjU45W/start` on this hybrid Intel `0x8086` + NVIDIA `0x10de` host). Setting it on Xvfb blew up frame times **2x–7.6x** (`nav:accounts` max 47→162ms, `nav:rank` 18→136ms, `nav:overview` 27→146ms, `opt:left:History` 30→149ms, `opt:parts:Waffle` 44→117ms, all scenes 0 → 6–18 frames >50ms) and `spawn->totals` +50% (2683→4022ms). Needs safe real-Wayland/Intel-DRI3 & release-build verification (never blind-remove if NVIDIA Wayland crashes).
- **UI/renderer:** Reduced motion drops every step max frame to 16–17ms (`>33: 0, anim: 0`), leaving nav `firstMut 36–56ms / firstRaf 90–122ms` (4429–5369 DOM nodes vs P4 1226–2388; 70 vs 23 SVGs). Hotspots: `field.ts:189-207,260-303` (`layBed` JSON.stringify, `lay(8)` sprites blocking flight, `rest()` redraws), `JSON.stringify` equality checks on large views (`local-usage.tsx:34`, `range.ts:8-17`, `activity-dashboard.ts:18`, `main.tsx:58`), hidden views keeping 4k–5.7k DOM nodes. Web mobile 4x CPU (`apps/web/dist`): `/accounts` CLS **0.1386**, `/rank` CLS **0.0877**.
- **Ruled out / gaps:** `openusage-ccusage` 1x=29.82ms / 5x=35.28ms (not the bottleneck); `load_local_usage` dev IPC 6–28ms; `/tmp/ou-demo.OjU45W` is unoptimized dev binary (214MB); 10–20s hang not reproduced on Xvfb 7-acct/30d; Playwright `webkit-2388` blocked on Arch (`libicudata.so.74` missing).

**Readiness is on hold pending measured responsiveness and Prototype 4 parity.** Requalify the integrated result after repairs. Keep the device checks, one-hour seven-account trial and explicit publication approval as launch gates.

Audit Wave 2 (Non-UI `80e8c6d0` and UI `ed049476`) are both merged, verified on combined `main`, and pushed. Next automated gate is Slice 9 release qualification and the fresh independent CodexBar review (`Astra 6.3 medium`, read-only).

**Launch target: Sunday 27 December, 22:00 IST** (owner, 24 December: launch by the weekend). "Due" is when a part is accepted and merged. The times allow about 7 hours for a normal part, as Slice 5c took, 12 for Slice 8 and 11 for Slice 9. They run day and night and hold no reserve.

**The owner is the first user, and nothing is published before their yes** (owner, 24 December). The finished app is ready on Sunday 27 December at 19:00. The owner then uses it for an hour on their own computer and connects three Codex, two Claude Code and two Antigravity accounts. Each account shows its own limits. A failure blocks the launch. An earlier try with the same seven accounts follows Slice 5d, because sign-in is already built and one evening is too short to repair it.

- A due time never shortens a test, a review or a feature. **Nothing is postponed (owner, 24 December):** full scope (including all of Slice 8) stays in. **Two lanes are approved (owner, 24 December):** Claude UI lane (`10a → 6b → 8 web → 10b`) runs alongside the Gemini non-UI lane (`8a → Rest of 7 → 6c → 8 backend`), sharing `.tools/heavy.lock`. When a part is late, finish it, move the later times in this table and name the delay first in the reply.
- In Slice 10a the next part starts while the owner looks at the last one. Changes go into the next part or Slice 10b.
- **Check on Friday 25 December, 18:00.** If Slice 10a is not merged by then, report the honest new date to the owner without dropping any feature.

| # | Work | Due | Who | Done when | Why here |
|---|---|---|---|---|---|
| 5a | **Slice 10a, the new design — Prototype 4 ([SC-061](srs-clarifications.md#sc-061-machine-prototype-three-is-the-target-design)).** **Three steps** in the **Claude UI lane** (owner, 25 Dec — collapsed from 4 to 3 to build shared pieces once and cut waste): **(1) 10a-1:** colours, textures, physical key-style buttons/tabs/segments/displays, dialogs, shared states and faster start; **(2) 10a-2:** **ALL shared Prototype 4 hardware pieces built once** (framed metal key board with rivets/ticks/unlit dark keys/glowing keycaps/press & wipe motion, segmented LED bars, rotary dials, dark amber displays, play button & coloured year scrubber, recessed panels) **+ complete Overview (all 10 views, motion, desktop + mobile)**; **(3) 10a-3:** **Accounts, Rank, Settings, sign-in and restore** assembled from those exact shared pieces. | **Running now (UI lane):**<br>(1) Fri 25, 05:00<br>(2) Fri 25, 13:00<br>(3) Fri 25, 20:00 | Opus 5.6 `xhigh` only for builds (`high` for tests; never Neon edits; Neon read-only review). The owner judges each step. | Side-by-side synthetic screenshots and speed checks of SC-061 match `source-4` and the owner approves | Building all shared hardware pieces once in 10a-2 eliminates rework; 10a-3, 6b and 8 web reuse them directly. |
| 6 | **Slice 6a, 6b, 6c.** Bar and terminal, then widgets and tray, then export and conditional MCP (SC-056). **6a accepted (`7a149453`)**; 6b & 6c wait after 10a. | 6a Done (24 Dec, 18:40)<br>6b Sat 26, 09:00<br>6c Sat 26, 13:00 | Normal routing (temporary `antigravity_3` override) | AT-147 (bar part, done), AT-148 for retained scope, AT-151 | 6a closed non-UI bar/terminal surfaces early; 6b stays after 10a |
| 7 | **Rest of Slice 7.** Verified Codex download, offline, expired sign-in, 10 accounts ([SC-062](srs-clarifications.md#sc-062-launch-is-tested-with-10-accounts)). | **Running now (non-UI lane):** Fri 25, 14:00 | Normal routing | The other Slice 7 cases pass | Non-UI reliability work that can close while 10a waits for `claudeAgent` |
| 8 | **Slice 8.** Stop all sharing, public profile controls, multipart sync, web parity and Community Weather. | Sun 27, 06:00 (after 10a) | Normal routing | AT-133, AT-134, AT-138 | Hosting waits for the owner |
| 9 | **Slice 9.** Release qualification with the owner's real accounts. | Sun 27, 17:00 (tight if 10a waits past Fri 25) | Fresh agent and the owner | See the slice row | |
| 10 | **Slice 10b.** Final polish and launch. | Sun 27, 19:00. Launch by 22:00 | The owner judges the design | AT-85 | |

A slice is not accepted while a step of the CI list fails on `main`, also when the failure is older than the slice.

## Slices for SRS 3.5

"Slice N" means the rows below, for example Slice 2 means 2a, 2b and 2c. Each part freezes and passes on its own. Slices 2–9 finish all function and UX. Slice 10a brings the new design and runs after 7a (SC-061). Slice 10b is final polish and launch. For each slice: Claude writes the frozen tests, Astra reviews them, the owner's implementer changes product code, and the slice is done when every listed case passes on the built app with recorded commands. The test session maps every other active AT case to exactly one slice in the [traceability matrix](acceptance-traceability.md).

| Slice | Outcome | Requirements | Cases |
|---|---|---|---|
| 1 | Codebase reconciliation | Done: `b148a80`, `8336ac5`, `dafd793`, `8f1adfe`, `1ea9930` | — |
| 2a | Any number of accounts | OU-CAP-001–008, OU-ACCT-002, OU-SCALE-003. Accepted. | AT-02–04, AT-137 |
| 2b | Automatic five-minute collection (SC-055) | OU-MON-001–014, OU-SCALE-001, OU-NFR-003–004 | Scheduler cases of AT-138 (sync part stays in 8) |
| 2c | Sign-in, sign-out and keys for every account | OU-ACCT-020–023, OU-SRC-007–008, OU-AUTH-010. Accepted. Open: the Copilot sign-in poll waits for the network under the workspace lock (`poll_due_device_flows`, OU-REL-002) | AT-118, AT-119 |
| 3a | Adapter contract and capability record | OU-FLEET-005–006, OU-SRC-001–010 | AT-141 framework |
| 3b | Adapters by route | The SC-048 route table: device flow, provider CLI and user-key providers. Each adapter declares its interval floor. Antigravity follows the SC-049 rule | AT-141, one contract fixture per adapter |
| 4 | Account roster, pace and comparison | OU-FLEET-001–003, OU-UI-005. Apply SC-056 items 1–3. First release: no user-defined groups (SC-050). | AT-139, AT-152 |
| 5a | Log parity and duplicates | Local log parity on fixtures, OQ-1 attribution, Incomplete mark for unreadable or archived logs (OU-LOG-027), no old-folder total beside Folder changed | AT-07, AT-63–65, AT-114 fixture part |
| 5b | Cache and cost | OU-CACHE-001–002, OU-COST-001. First release: no local price overrides or exchange rates (SC-050). | AT-144, AT-145 |
| 5c | Tokens/min and optional agent activity | SC-056 items 4–5 narrow OU-RATE-001 and OU-AGENT-001. | AT-146 for approved scope |
| 5d | Projects | OU-PROJ-001–004. Accepted. Presentation mode is checked in 6b. | AT-142, AT-143 |
| 6a | Bar and terminal surfaces | Waybar, tmux, GNOME entry, Plasma panel text, OU-UI-029, pace on each surface (SC-049). Accepted (`7a149453`). | Bar cases of AT-151, AT-147 bar part |
| 6b | Widgets, tray and icon | Floating widget, Plasma 6 widget, tray panel, icon-only, OU-PORT-003–006, OU-UI-026. Notification snooze and test, preview sample states, pace on each surface and its settings (SC-049). First release: compact surfaces have no account controls or refresh button, and the tray keeps Open dashboard and Quit (SC-050). | AT-151 |
| 6c | Export and conditional MCP | SC-056 item 7, OU-PORT-002, local CSV and JSON export | AT-148 for retained scope, AT-31 |
| 7 | Light background and reliability | OU-NFR-017 (memory targets per SC-056), OU-NFR-018, OU-NFR-022, OU-DIST-003. **7a accepted locally (`2761487e`)**: a separate small background process and a single instance with long socket paths. **Then:** the verified Codex download, sleep and wake (suspend-aware clock on Windows and macOS too), offline, expired sign-in. First release: Windows and macOS suspend clocks wait for Stage 2 (SC-050). | AT-44, AT-52, AT-81, AT-125, AT-137 at 10 profiles. The runs at 14, 50 and 100 come after launch (SC-062) |
| 8 | Website, sync and sharing | Stop all sharing, public profile controls, multipart sync, web parity including pace (SC-049), Weather on the website. Match the desktop experience on phones too (SC-056). | AT-133, AT-134, AT-138 |
| 9 | Release qualification | `scripts/package-npm.py` and `scripts/sbom.py` with the program that Slice 7a adds for the background (the test owner changes them; without it the app keeps the web view in the tray), install, upgrade and removal, full suites, real accounts with the owner, owner-PC log parity, backup password mismatch, display scaling 125% to 100%, Kani and mutation gates, name check for npm, AUR, crates.io and the installed `openusage` binary (SC-049), an independent review by a fresh agent that uses the app as a CodexBar user with only the SRS | AT-126, AT-147, AT-149, AT-150, AT-114 owner-PC part, OU-AUD-006 |
| 10a | The new design | SC-061: machine prototype four on desktop and as shared parts for the website, dark only, at full quality and speed. Also settle here what still applies of the older notes: tab underline, Settings text, wrapping at 360 pixels and scanner estimate decimal precision | AT-85, speed checks of SC-061 |
| 10b | Final polish and launch | Public profile panel and what the owner still wants changed. Deploy and release only with owner approval | AT-85 final review |

AT-85 (Section 2.3 screen rules) applies to every slice with UI. AT-149 and AT-150 checks start in the T0 harness. A case with parts in several slices passes only when its final slice passes.

## Production gate for SRS 3.5

Close the [§10B requirements](SRS.md#10b-account-and-usage-analysis-for-the-first-release) under AT-139 to AT-152 together with the open launch work below. Except Slice 10a (SC-061), no design pass takes priority over these functional gates. Use the [case map](acceptance-traceability.md#srs-35-case-map). No ship date overrides a mandatory gate.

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

## Verified 25 Dec audit allocations

These verified bugs and 10× perf/cost wins (from `.recovery/audits-20261225/`: `slop-audit.md`, `perf-cost-audit.md`, `ci-tooling-wins.md`) enforce existing SRS rules (`OU-DAT-*`, `OU-SEC-*`, `OU-REL-*`, `OU-DES-011`, `OU-NFR-017/018`, `SC-048`) and do **not** require SRS edits. Fold each into its owning slice's frozen tests/build (and never touch `docs/SRS.md`):

| Target slice | SRS / rule | Exact items (`file:line`) |
|---|---|---|
| **Repair · Pre-launch** (Lane 1) | `OU-ENV-003`, `AT-41`, `OU-STATE-003`, `OU-REL-004`, `OU-NFR-017/018` | `widget.rs:60-69` (unbounded `fs::read` before 16 KiB cap + symlink check); `workspace.rs:498-503` (remove symlink-following `fs::write` fallback); `report.rs:82-104` (missing-as-zero `.unwrap_or(0)`/`$0.00`); `connections.rs:775-915,1021-1023` (swallowed DB writes); `workspace/local_logs.rs:490-519` (`validate_sources` Mutex + SQLCipher + `canonicalize` per JSONL line); `local_periods.rs:321-376` (`1+3N` N+1 + `tray_summary.rs:155` 60s amplification); `multi_provider.rs:165-166` (unused 5s `agent_activity()`). *(Rejected per SC-059 / OU-UI-031 review R1: `local_logs.rs:1751` `openusage:scanned(true)` is required so `range.ts:30` advances the tokens/min window.)* |
| **Slice 8 backend & web** (Lane 1/2) | `OU-NFR-017/018`, `OU-DES-011`, `OU-REL-*`, Cloudflare Free-tier math | `worker.mjs:290-308` (`no-store` overwriting `PUBLIC_CACHE` + double `rankingQuery` D1 scan); `foldMonthlyDays` `substr(d.date,1,7)` full-table cron scan; `wrangler.toml:12-15` (`run_worker_first = true` billing static assets/404s); `snapshots.mjs:42-93` (DO cold-wake DDL/PRAGMA write tx) & `worker.mjs:485-504`; `private_sync.rs:754-815,865,900-926` (60s idle poll, 5-min Rank HTTP/keyring loop with 0 browsers, swallowed `defer_private_sync`); provider-list drift in `weather.rs:4`, `snapshot.ts:24`, `views.tsx:162`. |
| **Slice 10a-2 / 10a-3** (Lane 2, Opus UI) | `OU-DAT-*`, `OU-NFR-017`, `SC-061` | Missing-as-zero in `planner.tsx:56`, `review.tsx:89` (`reserve ?? 0`), `entity.tsx:52` (`totalTokens: null` ranked as `0n`); drop `recharts` 3.10.1 (9.3 MiB used only for `account-donut.tsx:1-13`). |
| **Build & CI speed pass** (after `Repair` & `Slice 8` freeze) | `SC-048` (100% gates preserved) | Enable `/usr/bin/ld.lld` + `[profile.{dev,test}.package."*"] debug = 0` (`Cargo.toml`, `backup-verifier/Cargo.toml` + `libsqlite3-sys opt-level = 3`); CI build-once-test-many native artifact sharing, path-gate 4-OS `scanner-build`, add `rust-cache` to `cli-preview`/`scanner-build`/`release.yml`. *(All 4 morning buckets landed on `main`: `e2ea2e12`, `2e217fae`/`85ff2259`, `9c9dbd5e`/`bab4762c`, `ffe8af88`.)* |

### Verified 25 Dec evening adversarial audit allocations

Verified findings from `.recovery/audits-20261225/`: `security-audit-20261225.md`, `bughunt-logic-20261225.md`, and `slice9-prequal-and-blueprints-20261225.md` (enforcing existing SRS rules, no SRS edits):

| Target slice | SRS / rule | Exact items (`file:line`) |
|---|---|---|
| **Repair · Pre-Launch Security & Reliability** (non-UI; **DONE locally** `56b273ce`, push held until Post-10b) | `OU-BOARD-*`, `OU-SEC-023`, `OU-REL-011`, `OU-MON-*`, `OU-PORT-*`, `OU-ENV-003` | **Merged at `56b273ce`** (`998bf54c`, approved by `Opus 5.6 high` stand-in `7906e352`, `check-frozen.sh 04a07870 998bf54c` exit `0`, `rustfmt`, `leaderboard` 99/99, `prelaunch-reliability` 4/4, `retention`, `snapshots`, `openusage-cli` 61/61, `openusage-storage` 317/317, `openusage-desktop` non-Post10b 224/224, `prelaunch_audit` 13/13, workspace `clippy -D warnings` exit `0`). Fixed `SEC-01/02/04/05/08`, `B2/4/6/8/10/12/14/15` and Round 1 `R1`–`R5`, `S1`–`S3`. *(Confirmed false positives by Neon review: `B1`, `B5`.)* |
| **Pre-Launch review leftovers (`F1`–`F4`)** (non-blocking P2/P3 from `7906e352`, no frozen tests yet) | `OU-MON-*`, `OU-SEC-023`, `OU-BOARD-*`, `OU-SYNC-*` | **`F1` (P2):** `workspace/connections.rs:1136-1148,1155-1167` set `entry.issue` before `clear_initial_auth_required`, so its `SignInRequired` guard never applies there and a confirmed signed-out account becomes `error` after one unreadable or missing-method reply; call the helper first. **`F2` (P2):** `leaderboard.rs:998` refuses before opening the session, so after a failed Stop all plus a successful CLI leave, the token-free public board stays Unavailable until Join or Stop all; clear the marker when the session is `NotJoined`. **`F3` (P2):** while leave is pending, a user-confirmed Rank upload (`leaderboard.rs` `Kind::Sync`) and weather votes after opting in again (`weather.rs` `send_locked`) are not gated, unlike `set_public_profile`. **`F4` (P3):** "Sync now" in the first 30 s after launch can wait up to 30 s (`private_sync.rs:481-500`). |
| **Repair · Post-10b Frontend/E2E P1s** (tests frozen `d1f1bb57`, **Step 4 UI build next**) | `OU-SYNC-018`, `OU-STATE-002`, `OU-COST-001`, `OU-PROJ-003`, `OU-ACC-007`, `SC-061`, `SC-070` | `SEC-03` cryptographic refresh proof (`apps/web/src/sync.ts:159-165`, `website/private-sync/src/snapshots.mjs:512-534`, `desktop/src-tauri/src/private_sync.rs:1067-1088`); `B3` `ModelRiver` rendering unpriced models as `$0.00` instead of `Not available` (`desktop/src/report/model-river.tsx:84,100,141,159,225`); `B7` `desktop/src/presentation.ts:51-54` permanently latching `presentationMode = false` on initial `load_surfaces` failure; **`10b` test gap:** Overview → Days `90 days` and `1 year` at phone width (`320`/`390 px`) and `90 days` near `1100 px` freeze regression (`desktop/src/stage/keys.ts` `fitted()`/`larger()`, fixed in `b210e171`). *(Already covered in frozen `10b · tests` `ed78d62c`: `B9` `OU-UI-035`.)* |
| **Slice 9 pre-qualification gaps** (Step 1 tests RUNNING on `Astra 6.3 medium`; evidence sweep DONE `slice9-evidence-sweep-20261226.md`) | `OU-DES-011`, `OU-DIST-011–013`, `OU-REL-007/011`, `OU-SYNC-021`, `SC-049`, `AT-149/150` | `V4` hardcoded 18-tool lists (`worker.mjs:10`, `crates/openusage-board/src/protocol.rs:176-193`); `R4` `packaging/npm/openusage/README.md` Node 18+ note + clean-container `npm install -g` & first-launch `.desktop` check (`13/13` Python packaging/SBOM/qual tests & `/tmp` tarball/CycloneDX 1.5 dry-run PASS); `R5` live running-app upgrade + kill-during-scan (`<= 5s`, live orphan-scanner bug reproduced by Astra); `V25` measured Cloudflare budget ready (~168 blended desktops on Free; Workers Paid `$5.00`/`$5.10`/`$9.65`/`$79.81`/mo at 10/100/1k/10k desktops — commit doc; optional P2 win: 30–60m TTL cache on `private_sync.rs:899-914` `fetch_snapshot_leagues`); **`SC-049` ACTION REQUIRED (owner Sat 26, 15:00 IST):** npm `openusage` was unpublished 2026-06-14 with versions `0.1.0`–`2.0.6` so `openusage@0.1.0` cannot be republished (pick scoped `@openusage/openusage` / `@openusage-app/openusage` / `openusage-app` or bump `>2.0.6`; AUR has 4 neighbor packages incl. `openusage-cli` risking `/usr/bin/openusage` collision; all 11 crates.io names free) + add `publish = false` to `desktop/src-tauri/Cargo.toml`; `AT-149/150` missed `cargo-mutants` (`pricing.rs`, `quota_resets.rs`, `pace.rs`) + full fault-injection check; `idle-budget.mjs:145` & `openusage-native-alert-fixture.rs:277` `.recovery/tmp` assumptions; stale `privacy-details.tsx:8` audit; Class A legacy native journeys verification; fresh CodexBar-user SRS review. |
| **Slice 6b · clippy test-fix** (**DONE, pushed** `4fdf1531`) | `SC-048`, `ci.yml:136` | `desktop/src-tauri/tests/slice6b_surfaces.rs:129` `.chunks_exact(4)` → `.as_chunks::<4>().0.iter()` (`9da3ce06`, `SC-048` approved by `Astra 6.3 medium`, merged at `4fdf1531`; post-merge `cargo clippy --locked --workspace --all-targets -- -D warnings`, `slice6b_surfaces` 8/8, and `cargo fmt --check` exit `0`). *(Non-blocking notes from `10b · build` `b210e171`: longest task `98 ms` vs `50 ms` target, `92 ms` base; `SC-069` preview uses single key colour because daily rows carry no tool split; real phone, macOS, Windows, real accounts, `AT-85` review and owner visual judgement remain open.)* |

### Triaged 6 adversarial audits (`triage-6-audits-20261226.md`, vs. `5796d100`)

Deduplicated, live-verified triage of `codex-defect-repros-20261225.md` (`626a27fd`), `redteam-security-round2-20261225.md`, `srs-invariants-arch-audit-20261225.md`, `recent-slices-6b-8web-10a3-bughunt-20261225.md`, `fuzz-proptest-fault-audit-20261225.md`, and `perf-10x-hunt-20261225.md` (full report: `.recovery/audits-20261225/triage-6-audits-20261226.md`).

- **Bucket 1 — Already fixed or covered (12 full + 3 partial):** Fixed by `56b273ce` (`SEC-01`/`INV-13` overflow, `SEC-05` ext/`INV-18`, `INV-17`, `INV-19`, `INV-20`, `INV-23`); covered by frozen `d1f1bb57` (`B3`/`INV-01`/`CDR-09b` + `CDR-09a` path [verify mixed-`Other` in Post-10b Step 5], `INV-16`, `INV-22` TS half); fixed by `a483c7a7` (`INV-26`, `INV-27`); queued in Slice 9 (`INV-28` 18-tool lists / `V4`). Partials: `RT2-04`, `perf #2/#13`, `fuzz` WS3 `AT-149/150`.
- **Bucket 2 — False positives (0 net-new P0/P1):** Prior Codex discards re-confirmed; `F-11n` `EDGES` `1e16` unreachable post-`56b273ce`. **Warning:** **`RS-01` is NOT a false positive** despite the prior `B1` label (`surface_commands.rs:28-104` uses `#[tauri::command(async)]` without `run_on_main_thread`).
- **Bucket 3 — Launch-blocking P0/P1 (23 total: 11 Non-UI + 12 UI):**
  - **Repair · Audit Wave 2 (Non-UI P1s — 11 items; DONE, pushed `80e8c6d0`):**
    1. `RT2-01` (`private_sync.rs:668-674,762-766,1148-1159`, `sharing.rs:125-136`, `OU-SEC-023`, `OU-SYNC-001/004/014`): `stop_all_sharing` returns `stopped: true` without cancelling in-flight `run_link()`.
    2. `RS-01` (`surface_commands.rs:28-44,52-62,64-74,94-104`, `widgets.rs:23-29,226-243`, `OU-REL-*`): 4 `#[tauri::command(async)]` handlers call GTK window ops off the main thread.
    3. `CDR-01` (`website/leaderboard/src/worker.mjs:720-738`, `OU-BOARD-014`, `OU-STATE-002/003`, **repro `626a27fd`**): `foldMonthlyDays` overwrites instead of accumulating already-folded months.
    4. `INV-08` (`worker.mjs:251,725`, `profile.mjs:49`, `sharing.rs:366`, `OU-LEAGUE-001`, `OU-BOARD-014`, `AT-113`, `SC-069`, **repro `626a27fd`**): zero-token rows increment `activeDays`.
    5. `CDR-R1` (`crates/openusage-cli/src/mcp.rs:105-124,256-264`, `OU-PORT-002`, `OU-QUOTA-015`, `OU-RESET-002/003`, `SC-064`): `quota_state()` ignores auth/error/unsupported, overdue resets, and `reset_assessments`.
    6. `CDR-R2 + RS-02 (Rust)` (`desktop/src-tauri/src/workspace/tray_summary.rs:193-204,235-250`, `OU-QUOTA-015`, `OU-RESET-002/003`, `SC-064`): marks only `Offline` stale and ignores `reset_assessments`.
    7. `INV-22 (Rust)` (`desktop/src-tauri/src/surfaces.rs:230-236`, `crates/openusage-cli/src/status.rs:341-396`, `OU-PROJ-003`, `SC-067` item 6): corrupt/unreadable existing `surfaces.v1.json` fails open (`presentation_mode: false`).
    8. `RS-04` (`desktop/src-tauri/src/tray.rs:572,643-664`, `OU-PORT-006`, `SC-067`): `reset_surface(PANEL)` omits `preferences.tools = true`.
    9. `RS-05` (`crates/openusage-storage/src/private_sync/projection.rs:295+`, `SC-049`, `OU-SYNC-010`, `OU-WEB-004`): never emits `pace`, leaving web `/accounts` Pace controls dead.
    10. `F-03` (`website/leaderboard/src/leagues.mjs:24`, `worker.mjs:278`, `OU-LEAGUE-*`): `isoDay()` lacks `Number.isNaN` check (500 instead of 400 on `?week=2026-99-99`).
    11. `F-05` (`website/leaderboard/src/profile.mjs:21-26`, `OU-BOARD-016`, `SC-069`): SVG stacked board overflows 28 slots via `Math.max(1, ...)` and silently clips trailing tools.
  - **Repair · Audit Wave 2 (UI P0/P1s — 12 items; DONE, pushed `ed049476`):**
    1. `F-01` (P0, `apps/web/src/boards.ts:54-58`, `OU-WEB-005`): `linkBoard(w, h)` floors `pitch` to `0` at small sizes → infinite loop/OOM (`NaN` at `16x16`).
    2. `F-02` (P0, `desktop/src/stage/calendar.ts:7-12`, `OU-REL-*`): `shiftDay('9999-12-31', 1)` loops forever (`'+010000-01' <= '9999-12-31'`).
    3. `CDR-02` (`desktop/src/stage/facts.ts:121,128,135`, `OU-STATE-002/003`, `OU-LOG-013`, **repro `626a27fd`**): `until()` coerces `null` → `0n` for tool/model `estimatedValueUsdMicros`.
    4. `INV-09` (`desktop/src/entity.tsx:47,50`, `OU-CACHE-002`, `AT-144`): `Cache read` divides by `totalTokens` instead of total input incl. cached input.
    5. `INV-10` (`apps/web/src/quota.tsx:41,43,82,88-89`, `OU-QUOTA-015`, `OU-DES-006`): omits normative `Reset due` mark when `window.reset <= now`.
    6. `RS-02 (TS)` (`desktop/src/surface-contract.ts:54-59`, `OU-PORT-006`, `OU-QUOTA-015`): `level(limit)` ignores `signInNeeded(limit)`.
    7. `RS-03` (`desktop/src/panel/panel.ts:75-77,95-115`, `OU-PROJ-003`, `V17`): unsequenced `load()` overwrites fresh Presentation mode ON; IPC error wipes `Open dashboard`.
    8. `RS-06` (`desktop/src/accounts/views.tsx:71-79,95`, `OU-STATE-002/003`): `AccountCoverage` treats `null` as `false` for `>= 3` accounts; missing lower clamp in `block()`.
    9. `RS-07` (`desktop/src/settings/website.tsx:139-148,184-185,220-226`, `OU-SEC-023`, `OU-SYNC-*`): unsequenced 15s poll reverts mutations, leaks errors into `Unlink`, leaves buttons active while `working`.
    10. `RS-08` (`desktop/src/rank/rank.css:46-52`, `rank.tsx:181-183`, `OU-ACC-007`, `OU-BOARD-*`): narrow Rank board hides Estimated value even when ranked by Estimated value.
    11. `RS-09` (`desktop/src/rank/leagues.tsx:83-86,114-115,185,193`, `OU-LEAGUE-*`): cross-league races, `"0 behind"` on ties, missing effect deps, unguarded `showModal()`.
    12. `F-04` (`desktop/src/provider-errors.ts:66`, `desktop/src/presentation.ts:47,51`, `OU-PROJ-003`): plain-object lookups lack `Object.hasOwn(...)`.
- **Bucket 4 — Deferred post-launch (69 rows + 3 blueprints):** Tracked in `.recovery/audits-20261225/triage-6-audits-20261226.md` §Bucket 4:
  - **4A (45 P2/P3):** `CDR-04..08`, `CDR-10`, `CDR-R3`, `SEC-11`, `RT2-02..09`, `INV-02..07`, `INV-11..15` (`INV-14` `f64` JSON cost parser noted for owner `OU-NUM-007` tradeoff), `INV-19 (res)`, `INV-21`, `INV-24`, `INV-25`, `INV-28 (res)`, `INV-29`, `RS-10..20`. *(7 repros on `626a27fd`: `SEC-11`, `CDR-04`, `CDR-05`, `RS-14`, `CDR-06`, `CDR-07a`, `CDR-07b`.)*
  - **4B (4 review leftovers):** `F1`–`F4` (already detailed above).
  - **4C (6 fuzz/fault rows):** `F-06`–`F-10`, `F-11a–m`.
  - **4D (14 perf refactors):** `perf-10x-hunt-20261225.md` `#1`–`#14` (e.g. `useFacts` N+1, D1 `user_period_totals`, `validate_sources`, Claude single-pass, `useCapacity`, `local_periods.rs` `OR→UNION ALL`).
  - **3 engineering blueprints (outside bug count):** `fuzz` WS2 (`cargo-fuzz`/`proptest`), `fuzz` WS4 (16 timeout/outage items), `srs-invariants-arch-audit` WS3/WS4 (type-encoded invariants + `tests/arch/check-boundaries.py`).

### Slice 9 CodexBar-user SRS review (`mcp:launch:a149186d`, `66c9ccde`, `Astra 6.3 medium`, read-only)

4 confirmed findings (`FINDINGS_LOGGED`), queued as `Repair · CodexBar Review Findings` (UI/Plasma tests & build on `Opus 5.6 high`, read-only review on `Astra 6.3 medium` per Rule 14):

| # | Severity | SRS | Finding (`file:line`) & note |
|---|---|---|---|
| `CB-01` | P1 | `OU-PORT-002` | `desktop/src/settings/mcp.tsx:10`, `crates/openusage-cli/src/mcp.rs:223-246`: granting **Limits** (`quota_windows`) also returns `balances` (`kind`, `amount`, `unit`, and `observedAtUtc` if `observation_times` is enabled) without disclosing balances in the consent label. Both `crates/openusage-cli/tests/slice6c_export_mcp.rs:2068-2070,2191,2205-2225` (expects `balances` payload) and `tests/renderer/machine-settings.spec.ts:136,153` (clicks `'Limits'`) are frozen; reconcile consent wording with the frozen payload via `SC-048` test update. |
| `CB-02` | P2 | `OU-UI-005` | `desktop/src/profiles.tsx:129,260-263,756-757`, `desktop/src/contracts.ts:244`: Accounts only searches `archivedProfiles` by `profile.label`. Add active-account search by profile label or returned email (Compare stays alias-only per `OU-FLEET-001`; never bind by email or expose it in presentation mode). |
| `CB-03` | P2 | `OU-FLEET-003` | `packaging/plasma/app.openusage.widget/contents/ui/main.qml:72-87,102`: after crossing a reset deadline, Plasma simultaneously prints `On pace · even 100% · 91% projected · Reset time passed` (reproduced synthetically via Node). Suppress contradictory pace text when `limit.mark` indicates reset due/passed. |
| `CB-04` | P2 | `OU-FLEET-003`, `OU-PORT-006` | `packaging/plasma/app.openusage.widget/contents/ui/main.qml:228`: page cycling advances while unfocused during sign-in because the Plasma widget receives no sign-in state (reproduced synthetically). Verify `openusage status --json` schema v2 / sign-in signal and pause cycling during sign-in. |

### Launch blocker Prototype 4 parity review (`95278514`)

Final **HOLD** on `460a0ede` (`Astra 6.3 medium`, read-only, synthetic Vite + rustc drawing harness + headless Chromium 1360/768/390×844 + 390 DPR3; no native shell/elapsed perf/aesthetic sign-off). Private evidence in `/tmp/ou-review.WYERvlwE/` (`findings.txt`, `coverage.tsv`, `{1360,768,390}-index.jpg`, `reference-cards.jpg`, `app-cards.jpg`; 231 pairs, 82/90 showcase states captured, 8 reference-only: success/duplicate login, five download states, QR approval). Do not commit or upload captures.

| # | Area | Finding (`file:line`) & frozen conflict / note |
|---|---|---|
| `P4-1` | Settings (**hard frozen conflict**) | `desktop/src/main.tsx:46,275`, `settings/board.tsx:159-185`, `settings/general.tsx:15`, `settings/tray.tsx:163-167,235`, `settings/settings.css:2` reset pane to `null` (11-tile grid, 248px rail, scale-only General) vs P4 `pages.js:77,82,91`, `set2.js:23`, `style.css:261` (General open in persistent shell with Display/Background/Presentation, 236px icon rail, 390px horizontal section row). Reconcile `tests/renderer/workspace-design.spec.ts:249-291,299-302` and `machine-foundation.spec.ts:45-53` via `SC-048` (`machine-settings.spec.ts:428-434` compatible). Also reconcile Tools 100-cell vs meters (`local-logs.spec.ts:173`), Accounts/plans grouping, Alerts thresholds/dial/timeline (`reset-notifications.tsx:15-16,191`, `alert-history.tsx:25`), Tray live previews (`settings/tray.tsx:49-61,170-235`), Sharing 4 links+Weather vs 5 switches (`settings/sharing.tsx:85-99`), inline Backup/restore vs modals (`backup-restore.tsx:209`), Presentation masking (`OU-PROJ-004`/`SC-067`), and 5 download states (`set2.js:48-55`, `SC-066`). Keep Light/System & demo drawer out. |
| `P4-2` | Days & Bars | `overview.tsx:56,72,104-109,127-128,196-197,255,278`, `stage/kit.tsx:41`, `pictures.tsx:43,100-107`, `stage/art.tsx:23-44`: Columns uses 5M/key cap 1400 (1,379 lit) vs P4 10M/key cap 1180 (691 lit) (`views.js:32,131-139`); Parts/Race reversed (cap 580 vs 1180); 90d=90 cols vs 13 weeks; 365d partial week last vs first; click Dec 1 repeats 1 bar vs 24h; Ring loses Tools/Models & resets colors; Fingerprint 1 arm/day vs three 8h spokes. Keep app-only Bars. Add 1/2/7/30/62/63/90/100/101/365d, week bounds, hourly availability, selected color & reopen tests (`machine-overview.spec.ts:64-111,207`). |
| `P4-3` | Breakpoints & DPR | At 768 board is 642×223 vs P4 720×374 (`style.css:194,211`, `views.js:6` `<1140` vs `workspace-layout.css:91-109`, `stage/stage.css:28,188-203`, `stage/scenes.tsx:46`); at 390 346×304 vs 342×248; Days units differ; DPR3 capped at 2x (`field.ts:44` 692×608 vs `board.js:14` 1026×744). 2x cap & plain moving keys lack owner sign-off. |
| `P4-4` | Motion & input | `ArrowLeft`/`ArrowRight` stop at edges vs P4 wrap (`stage/bar.tsx:38`, `overview.tsx:245` vs `app.js:129`); `field.ts:53-69,187-215,233-243,262-267` vs `board.js:41-76` (offset/opposing wipe, flattened moving face, deferred spring steps); 26 single-day usage calls + `stage/facts.ts:69-85` fan-out. |
| `P4-5` | Remaining Overview | Table defaults to Sessions vs P4 Days and splits by tool (`ledger/ledger.tsx:43,96,120-122`, `ledger/rows.tsx:49`); Projects uses table modal vs full board (`projects/table.tsx:83-140`); Left History opens facts vs enlarged history/All limits (`stage/left.tsx:225-244`); Now groups by account vs duration; Sessions >62 forward vs backward (`stage/work.tsx:55,70`); Weekly Review current vs preceding week (`work.tsx:188`). |
| `P4-6` | Accounts & startup | Active/Archived replaced by Accounts/Activity (`accounts/accounts.tsx:171-179`, `profiles.tsx:750-774`); 48/100 accounts keep full cards vs dense roster; Add inline vs modal (`login.tsx:231-246`, preserve `machine-accounts.spec.ts:233-283`); held boot text plate without key logo/transition; Recovery lacks copies list; first-run lacks Scan again/folder choice (keep `machine-foundation.spec.ts:359-385`). |
| `P4-7` | Rank | Board/Field/Leagues replace Everyone/Friends/Leagues (`rank/rank.tsx:34,181-186,235`, `standing.tsx:76`); no Rank Share card key; Upload shows raw JSON (keep `leaderboard.spec.ts:401-414` + readable preview); Report/Block/Remove immediate vs select+confirm (`rank/leagues.tsx:231-249`, `leagues.spec.ts:170-178`); Compare lacks daily duel results (`rank/duel.tsx:27-32`, require real data). |
| `P4-8` | Web | Unlinked `/` lacks showcase/leaderboard/Weather (`apps/web/src/main.tsx:14-21,54-70,214,234`, `workspace.spec.mjs:231,240`, `SC-068`); Compare lacks model deltas/lower table (`periods.tsx:96-117`); Weather selects 1 group (`weather.tsx:58-79`); public profile fixed 400d/30d (`website/leaderboard/src/profile.mjs:5,60-80`, preserve `slice8-public.spec.mjs:74-92`). |
| `P4-9` | Share (**hard frozen conflict**) | `share.tsx:29-38,94-101,172-196` opens annual Cool Grid (3 styles × 3 palettes) vs P4 `tune.js:2`, `share.js:2,55-88` (Blocks/30d, 24 artwork styles, tool palettes, headline/4 facts/shuffle/reset); Orbit differs; Receipt landscape vs portrait. Reconcile `tests/renderer/share.spec.ts:65-75` via `SC-048`. |

## Open owner decisions

For the launch target, the owner's part is due before the work that needs it:

| By | From the owner |
|---|---|
| Thu 24 December, 15:00 | Designs for the shared screens. Then Overview by 22:00, Accounts and Rank by Fri 06:00, Settings by Fri 12:00. A screen without a design keeps its present layout (SC-061). |
| Thu 24 December, after Slice 5d | First try with the seven accounts (item 1) |
| Sat 26 December, 15:00 | Item 3 below, and the domain and npm name of item 7 |
| Sun 27 December, 06:00 | Item 6: the two phones |
| Sun 27 December, 19:00 | One hour with the finished app and all seven accounts, then the approval to publish |

1. **Real accounts.** Three Codex, two Claude Code and two Antigravity accounts, first after Slice 5d and again before the launch (OU-AUD-006, OU-ACCT-005). Copilot needs one check too and can wait for Slice 9.
2. **Text only you can change in the SRS:** SC-032, SC-035, SC-036, SC-041, SC-055, SC-056, SC-061 (Light and System in OU-UI-007), SC-062 (runs at 14, 50 and 100 accounts) and the page names in OU-UI-001.
3. **Hosting.** A paid Cloudflare plan at launch, the contact for the privacy page (R2), and branch protection for `main`.
4. **Local disk.** Settled on 24 December: agents may delete output that a build can make again. `.recovery` stays, because it holds test evidence.
5. **Activity for Codex and other tools.** SRS §1.3 allows OpenUsage to change only the Claude settings file. Codex activity needs a change there.
6. **Phones for testing.** One older Android phone and an iPhone, by Slice 9 (SC-061).
7. **Later.** Website homepage and landing choice, domain, npm name and release.
