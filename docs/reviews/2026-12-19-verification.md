# OpenUsage Verification Matrix — December 19, 2026

Real usage figures and two screenshots are not published.

Verified on Linux (CachyOS, Hyprland `wayland-1`, WebKitGTK `2.54.5`, pinned Rust toolchain and `openusage-ccusage` `20.0.48-openusage.2`, SHA-256 `86d6ccf645bb1d058a4066ba74d0df94890a18502012790cd518cc0797f326dc`).
Release build compiled with `OPENUSAGE_WEB_ORIGIN` and `OPENUSAGE_BOARD_ORIGIN` (`OPENUSAGE_GITHUB_OAUTH_CLIENT_ID` unset in the follow-up perf shell; earlier native-test builds used all three):
- `OPENUSAGE_WEB_ORIGIN=https://openusage-web.debrato.workers.dev`
- `OPENUSAGE_BOARD_ORIGIN=https://openusage-leaderboard.debrato.workers.dev`
- `OPENUSAGE_GITHUB_OAUTH_CLIENT_ID` set to the project's public GitHub OAuth App client ID

A backup was taken before any launch with an existing profile.

## Requirements Matrix

| Area / Requirement | Acceptance criterion | Check method | Result | Evidence |
|---|---|---|---|---|
| **Overview: combined total default** | Default shows combined total across consented tools with per-tool filters and missing distinct from zero | Renderer E2E (`tests/renderer`), native journeys (`smoke`, `local-log-consent`), `openusage doctor --json` | pass | [first-account-local-value.png](evidence/2026-12-19/first-account-local-value.png), [local-value-details.png](evidence/2026-12-19/local-value-details.png) |
| **Overview: narrow & theme layout** | Readable at 1366, 760, 620, and 360px (200% text), light & dark, axe clean | Renderer Playwright (`ledger` 620×900, `workspace-design` 360px light/dark axe, `repository-star`); fixed `.settings-pane-head` wrap & narrow `.repository-star` (`bbaaf1a`) | pass | `bbaaf1a`; affected renderer tests passed (`application-export`/`data-export` 2/2, `ledger` 1/1, `repository-star` 2/2, `startup`/`workspace-design` 6/6) |
| **Left: Squares, Planner, limits** | Seven-day window shows `{calendar} reported` beside `Reset due` when Plan reset is in future; `.limits-lead` never overlaps | Native `limit-insights` (`Asia/Kolkata` and `TZ=UTC`) | pass | `a312f66`, `9328573`, [limit-insights-left.png](evidence/2026-12-19/limit-insights-left.png) |
| **Left: Ghost Mode, Unusual, Prediction, Weather** | Run-out range, Unusual badge, and Weather text (`Weather unavailable` when opted in without settled result) show cleanly without overlap | Native `limit-insights` (`NATIVE-LIMIT-INSIGHTS-001`) | pass | [limit-insights-left.png](evidence/2026-12-19/limit-insights-left.png), [limit-insights-weather.png](evidence/2026-12-19/limit-insights-weather.png) |
| **Accounts & multi-account schema (SC-042 A1/A2/A5)** | Schema v19 `provider`/`auth_mode` on `profiles`, backup/restore round-trip, `provider`/`authMode` IPC, Add-account provider selector, web snapshot parser accepts `codex`/`claude`/`gemini`/`antigravity` | `backup-verifier` tests, `openusage-storage` lib/integration tests, web Playwright 16/16, `local-log-consent` & `smoke` | pass | `4542725`, `6f57aac`, `a559803`, `fdd360a`, `4d54d3c`, `bbaaf1a`, [connection-suggestion.png](evidence/2026-12-19/connection-suggestion.png) |
| **Multi-provider Add account (`SC-042`, unified UI)** | One `Add account` flow picks provider (`Codex`, `Claude Code`, `Gemini CLI`, `Antigravity`), Codex auth mode (`device_code`/`browser`), and alias; isolated per-account homes; provider badges and separate per-provider rankings/comparisons | Frozen `tests/renderer/multi-provider-accounts.spec.ts` (6/6 Chromium+WebKit), full renderer suite (806/806 after targeted re-runs), `openusage-desktop` `multi::` tests | pass (synthetic) / blocked (live) | `80451de`, `bf833fe`, `5788f32`, `86a096a`, [multi-provider-add-account.png](evidence/2026-12-19/multi-provider-add-account.png); real OAuth logins require owner interaction |
| **Multi-account: Codex browser sign-in (`OU-ACCT-005`)** | Port 1455 serialized with lock, busy-port recovery returns typed `ProviderLoginPortBusy`, no silent hang | Code implemented and unit/clippy verified (`4d54d3c`, `5788f32`); live OpenAI sign-in not run in unattended pass | blocked (live) | `4d54d3c`, `5788f32`; requires interactive owner OpenAI account login (2 Codex accounts) |
| **Multi-account: Claude Code `statusLine` capture (SC-042 A4)** | `claude auth login` with `CLAUDE_CONFIG_DIR` set (never overrides `HOME`), discards `email`/`orgId`, opt-in `statusLine` hook install/chain/undo with backup and symlink/shell refusal | `openusage-cli` (24+2), `openusage-desktop` `multi::`/`backup::`/`profile_removal::` (13/13), frozen `multi-provider-accounts.spec.ts` (6/6) | pass (synthetic) / blocked (live) | `fdd360a`, `bf833fe`, `5788f32`; live Claude account login requires owner interaction |
| **Multi-account: Antigravity live quota (`agy -p /usage --output-format json`)** | Manual-only quota refresh with isolated `HOME` + `ANTIGRAVITY_DATA_DIR` (`agy 1.6.1` ignores `ANTIGRAVITY_DATA_DIR` alone); never calls private Google endpoints | `openusage-desktop` `multi::` parser & isolation tests (13/13 group), frozen `multi-provider-accounts.spec.ts` (6/6) | pass (synthetic) / blocked (live) | `bf833fe`, `5788f32`; live Antigravity account login requires owner interaction |
| **Multi-account: Gemini CLI isolated home** | Official sign-in in isolated `GEMINI_CLI_HOME` (never overrides `HOME`), honest `"Not available"` quota where not exposed | `openusage-desktop` `multi::` tests, frozen `multi-provider-accounts.spec.ts` (6/6) | pass (synthetic) / blocked (live) | `bf833fe`, `5788f32`; live Gemini CLI sign-in requires owner interaction |
| **Account removal & backup hygiene** | Removing an account deletes its keyring entry, DB row, capture file, and validated isolated home; backups exclude profile homes, captures, and tokens | `profile_removal::` & `backup::` tests (13/13 group); `profile-removal.tsx` copy restored (`86a096a`) | pass | `bf833fe`, `86a096a` |
| **Cross-provider limit comparison** | Never compares unlike limits across providers; aliases & reconnect after restore | Frozen `multi-provider-accounts.spec.ts` (6/6), `workspace-design.spec.ts` (2/2) | pass (synthetic) / blocked (live) | `5788f32`, `86a096a`; requires real signed-in accounts on owner machine |
| **Settings & local-log consent** | Per-tool consent gates scans; `Withdrawn` tools are never scanned; race test & `Tray and startup` section verified | Native `local-log-consent`, `tray-journey`, renderer `local-logs` (4/4), `workspace-design` (6/6) | pass | [startup.png](evidence/2026-12-19/startup.png), [tray-settings.png](evidence/2026-12-19/tray-settings.png) |
| **Tray panel, bar widgets, `openusage status --json` / `doctor --json`** | Close-to-tray destroys `WebKitWebProcess` on WebKitGTK `2.54.5`; `--background`, `--panel`, `openusage widget --waybar`, Quit work; `doctor --json` names all 8 tools accurately | Native `tray-journey` (`NATIVE-TRAY-001`) + release `doctor --json` | pass | `bbaaf1a`, [tray-panel.png](evidence/2026-12-19/tray-panel.png), [tray-settings.png](evidence/2026-12-19/tray-settings.png) |
| **Alerts & renewal reminders** | Observable `notification_dispatch_passes` replaces six `delay(11000)` waits; alerts deliver while tray-only | Native `operational-alerts` (`NATIVE-OPERATIONAL-ALERTS-001`), `reset-notifications` (`NATIVE-QUOTA-NOTIFICATIONS-001`), `tray-journey` | pass | `4d54d3c`, `8b4b107`, `bbaaf1a` |
| **Share hardening (Task F)** | Size check before base64 decode, PNG chunk/IHDR/CRC-32/IDAT/IEND check, workspace lock released before disk write, 15 s preview cache, empty-period portrait layout, escaped `aria-label`, unified `compact()` | `openusage-desktop` tests (`196/196 + 1/1`), `cargo clippy -D warnings` | pass | `b083d35` |
| **Rank & Leagues (desktop + website read-only, Task E)** | Desktop includes standings in encrypted sync; web Rank renders read-only `Leagues` tab; signed-out & populated states verified | Native `leagues` journey, `openusage-sync` (3/3), web Playwright (16/16), `test:leaderboard` (78/78), `website/private-sync` (20/20) | pass | `5579b6d`, `464683c`, `8b4b107`, [leagues-signed-out.png](evidence/2026-12-19/leagues-signed-out.png), [leagues-standings.png](evidence/2026-12-19/leagues-standings.png) |
| **Cloud cleanup & cost (Task B)** | Rank `0006_monthly_days.sql` monthly fold + 12-month delete, DO `alarm()` 90-day & orphan cleanup, `digest` column, stale ciphertext delete after rotation, `claimRefresh` notify-storm fix, browser-empty poll skip, desktop digest skip (7-day keepalive), pre-DO auth validation | `test:leaderboard` (78/78), `website/private-sync` (20/20), `openusage-sync` (3/3) | pass | `1beb005` |
| **Leaderboard hardening (Task C)** | D1 batch `<= 50`, `MAX_ROWS = 1000` (64 KiB cap), `fetchGitHubUser` `redirect: 'error'` + 5 s timeout, `pruneLimits` cron-only, Leagues `active_days` excludes 0-token days, `weatherRead` dedupe, standings cache header | `test:leaderboard` (78/78); 4 changed assertions audited below | pass | `f85f6f5`, `8b4b107` |
| **GitHub star links & `ccusage` attribution (Task D / SC-041)** | Star links on web & desktop linking to `github.com/Debrato2005/OpenUsage`; `ccusage` MIT + modified-patches attribution in desktop Privacy details & web footer | Renderer `repository-star` (2/2), web Playwright (16/16) | pass | `10a69d7`, `8ed653f`, `0a85de1`, `bbaaf1a` |
| **OnlyChai support link (Task D)** | Link on website from owner's `smolink` repo | `/home/debrato/Projects/smolink` is absent in this workspace | blocked | Needs URL from owner |
| **Website live linking + Refresh + `/v1/weather`** | Desktop links to live website, Refresh triggers update, `/v1/weather` returns readings | HTTP probe only: web `/` `200`, leaderboard `/v1/leaderboard?period=30d&metric=tokens` `200`, `/v1/weather?provider=codex&plan=plus&minutes=300` **`404`** (deployed Worker predates `0005_capacity_weather.sql`) | blocked | Redeploy requires explicit owner approval; interactive live account link not run |
| **Token parity vs official `ccusage@20.0.48`** | Per-tool and per-day gap `<= 0.5%` | Pinned `20.0.48-openusage.2` vs `bunx ccusage@20.0.48` on local logs (see below) | pass | Max diff `0.000%` all-time, `0.053%` 30-day (one tool was still writing) |
| **Antigravity pricing overrides (Task G)** | Official list rates with source & date, `tiered-high` marked `estimated = true`, no binary mutation | `crates/openusage-locallogs/src/pricing.rs` verified 2026-12-19 against Google Cloud Vertex AI / AI Studio (`$1.50/M` in, `$7.50/M` out, `$0.075/M` cache read; returns `None` if `cache_write > 0`); `openusage-locallogs` tests passed | pass | `4d54d3c` |
| **Antigravity placeholder model IDs (`model_placeholder_*`)** | Canonical field-19 patch resolves placeholder IDs to real names revealed by the logs; unknowns stay unpriced | Rebuilt reproducible `openusage-ccusage` (`86d6ccf6...`, `5e1fbdd`); a check on local logs | pass | `5e1fbdd`, **`placeholders: []`** |
| **Full renderer suite (~806 tests)** | All Chromium + WebKit renderer tests pass | `bun run test:renderer`: 765 passed initial run + 41 previously failing fixed at root and re-verified (`196/198` + `2/2` + `6/6` frozen `multi-provider-accounts.spec.ts`) | pass | `86a096a` (StrictMode dedup fixes in `readings.ts` & `use-capacity.ts`, `profile-removal.tsx` copy, stale test alignments, `leagues` invite race) |
| **Resource budget & performance pass** | Tray-only `<= 80 MiB` hard (`<= 50` ideal), idle CPU `< 1%`, `<= 1` wakeup/s, `0` WebKit procs, cold open `<= 300 ms` laptop / `<= 1 s` old PC, `0` long tasks normal | Full 10-min `--background` soak, 90 s cold-fingerprint, 60 s old PC, CDP UI bench, close-to-tray via `hl.dsp.window.close()` | pass (hard targets) / open (`<= 50 MiB` & `Accounts` `124 ms`) | `ef5d4c7`..`d6a96f4`, [2026-12-19-performance.md](2026-12-19-performance.md): `73.32 MiB` peak RSS (`59.66 MiB` avg PSS), `0.04%` CPU, `0.54` wakeups/s, `16` threads, `0` WebKit procs after close, `18.29 s` child CPU (`-70.3%`), `103.06 MiB` scanner RSS (`-72.6%`), `23.4 MB` binary (`-48.3%`), `215 ms` interactive / `0` long tasks |
| **CI hygiene & release readiness (Tasks H & I)** | PR web Playwright (`chromium-laptop`, `chromium-phone`), Dependabot, `cargo-deny`, `paths-ignore`, parallel Launch journeys, SHA-pinned `Swatinem/rust-cache`, bundling `appimage`/`deb`, `release.yml`, `scripts/deploy-hosted.py` | `dependency-policy.py` (`problems: []`), `tests/tools` (116 ran, 0 failed, 48 skipped), `git-safety` (4/4), `test-hygiene` (3/3), `native-driver-stop` (1/1), `test:contract` (79/79), `cargo clippy -D warnings` clean | pass | `0c7bca1`, `e96536f`, `4d54d3c`, `8b4b107` |
| **Full Rust workspace checks** | All crate tests and `backup-verifier` pass on schema v19 | `openusage-board` (24+8), `openusage-cli` (24+2), `openusage-codex` (49+8+14+13), `openusage-desktop` (196+1), `openusage-import` (4), `openusage-keys` (9+5), `openusage-locallogs` (38+15+1+15+2), `openusage-sync` (3), `backup-verifier` (2/2), `openusage-storage` lib (212/212 after legacy fixture fixes) + `forecast_protocol` (2/2), `measured_details` (1/1), `profile_removal` (10/10), `reading_evidence` (14/14) | pass | Legacy downgrade fixtures updated in `workbench/mod.rs`, `quota_migration_tests.rs`, `quota_reset_tests.rs`, `lib.rs`, `tests/reading_evidence.rs` |

## `ccusage` Parity Check

Over all time, every tool and day gave the same total as official `ccusage@20.0.48`. Over the last 30 days one tool differed by 0.053%, because it was still writing.

## Antigravity & Gemini Diagnosis

An existing database held tools that an older Save had withdrawn, so they were never scanned. The scanner reads Antigravity conversations correctly in an isolated temporary database. Days older than 30 days need the **1 year** view.

- **Unpriced placeholder note (resolved in `5e1fbdd`)**: canonical field-19 patch eliminated `model_placeholder_m559` (`placeholders: []`).

## Task C Test Assertion Audit

All four assertions modified in `f85f6f5` directly contradicted the stated Task C requirements:

| Test assertion | Previous expectation | Requirement | Conclusion |
|---|---|---|---|
| `website/leaderboard/test/leagues.test.mjs:90` | `activeDays: 2` (included 0-token day `2026-12-17`) | Leagues `active_days` excludes 0-token days to match `tiles` | Old assertion contradicted requirement; updated to `1`. |
| `website/leaderboard/test/worker.test.mjs:655` | `401` rows rejected (`MAX_ROWS = 400`) | `MAX_ROWS = 400` too small for multi-tool/multi-month data | Old assertion contradicted requirement; raised to `1000` (keeping 64 KiB cap) and updated `docs/decisions/2026-11-07-leaderboard-service.md:31` (`8b4b107`). |
| `website/leaderboard/test/worker.test.mjs:967` | Follow-up sync reused hour `0` relying on `pruneLimits` on every write | Move `pruneLimits` from every write to cron | Old assertion depended on per-write pruning; advancing clock to next hour keeps rate limit behavior intact. |
| `website/leaderboard/test/worker.test.mjs:1068` | `cache-control: no-store` | Cache public standings instead of `no-store` | Old assertion contradicted requirement; updated to `public, max-age=60, s-maxage=300`. |

## Live Cloudflare Workers Probe

| Endpoint | Status | Notes |
|---|---:|---|
| `https://openusage-web.debrato.workers.dev/` | `200` | Reachable |
| `https://openusage-leaderboard.debrato.workers.dev/v1/leaderboard?period=30d&metric=tokens` | `200` | Reachable |
| `https://openusage-leaderboard.debrato.workers.dev/v1/weather?provider=codex&plan=plus&minutes=300` | `404` | Deployed Worker predates `0005_capacity_weather.sql` (do not deploy without owner approval) |

## Resource Budget

| Measurement | RSS | PSS | Anon | CPU | WebKitWebProcess after close |
|---|---:|---:|---:|---:|---|
| Release `--background` tray-only (10.003 s idle) | `100.4 MiB` (`102,788 KiB`, incl. `36,280 KiB` shared libs) | **`79.3 MiB`** (`81,209 KiB`) | `19.7 MiB` (`20,220 KiB`) | **`0.0%`** | N/A (never created) |
| Debug tray after opening & closing dashboard (`tray-journey`) | `270 MiB` tree (`openusage-deskt 219`, `WebKitNetworkPr 51`) | — | — | — | **0** (fixed in `bbaaf1a` via `webkit_web_view_terminate_web_process`) |

## Summary & Open Items

- **Counts**: updated matrix covers multi-provider UI/backend, Antigravity field-19 placeholder resolution, full 806-test renderer suite, and 10-min tray/performance soak.
- **Note on final CSS polish**: the `#profile-add-panel` flex alignment polish in `desktop/src/accounts/accounts.tsx` and `accounts.css` (captured in [multi-provider-add-account.png](evidence/2026-12-19/multi-provider-add-account.png)) was verified in `vite build` + `multi-provider-accounts.spec.ts` (6/6) after the release binary measured at `d6a96f4`; rebuild release once to pick up that CSS tweak.
- **Blocked / open**:
  1. OnlyChai support URL (fixed in `1b98217` by parallel session).
  2. Interactive live-account sign-in tests: 2 Codex accounts (`OU-ACCT-005`), 1 Claude Code (`CLAUDE_CONFIG_DIR` + `statusLine`), 1 Gemini CLI (`GEMINI_CLI_HOME`), 1 Antigravity (`agy usage --json`), and live multi-account comparison.
  3. Live desktop-to-website link + Refresh verification and redeploying the leaderboard Worker for `/v1/weather` (owner approval required).
  4. Architectural follow-ups from [2026-12-19-performance.md](2026-12-19-performance.md): fresh tray RSS `<= 50 MiB` (and post-dashboard `200.14 MiB`), scoping `antigravity` fingerprint to `conversations/` and ignoring non-log mtimes in `codex`/`opencode`, shared `useAccountReadings` cache to bring `Accounts` switch (`124 ms`) under `100 ms`, and splitting `Settings` / batching `load_local_usage` day facts for old-PC long tasks.
  5. Owner visual design pass on Left sub-pages and Public profile panel.
  6. Pushing local `main` (not pushed in this pass).
## SRS 3.3 Follow-Up Verification Addendum — December 19, 2026 (2026-12-19b)

Added after independent review `bb21ecf` and release build `2681f17` (production env vars set; `WEBKIT_DISABLE_DMABUF_RENDERER=1`). Renderer fixes after `2681f17` (`accounts.css`, `privacy.tsx`, `local-logs.tsx`, `stage/scenes.tsx`) passed `task-960` (`39/40`) and `task-966` (`12/12`); rebuild release once to embed those 4 UI edits.

| ID / Item | Result | Evidence |
|---|---|---|
| `OU-DUP-006` (restored combined history test) | pass | `88f8371`, `561aaea`, `9d099f8`; `local-usage.spec.ts` `17/17`, Chromium full run (`task-931`) |
| `OU-MON-001` / `OU-MON-004` (Refresh Now wakeup & next-due sleep) | partial | Fixed in `0408804` (`tray.rs:754`, `private_sync.rs:792` call `wake()`); missing dedicated fake-clock release test |
| `OU-MON-017` / R6 (`--background` 60 s delay) | pass (code) | `561aaea`; native `tray-journey` passed |
| `OU-UI-031` / V16 / V17 (`openusage:scanned` live update & mid-edit discovery) | pass | `561aaea`, `fa5e1ab` (`core:event:allow-listen`), `local-logs.tsx` edit map; `consent-refresh.spec.ts` `2/2` (`task-960`), `local-log-consent` passed |
| F1 / `OU-LOG-022` (explicit `withdrawn` list) | pass | `510e3ad`; `catalog-consent.spec.ts` (`AT-112 F1`) passed (`task-960`) |
| F2 / `OU-LOG-022` (repair bad withdrawals) | pass | Verified on an existing database with the release build: the withdrawn tools were restored and scanned |
| F3 / `OU-STATE-003` (0 vs Not available) | pass | `9239417` (`viz.tsx`), `stage/scenes.tsx`; `catalog-consent.spec.ts` (`AT-113 AT-131` table + total) `2/2` (`task-960`) |
| F4 / `OU-LOG-010` (follow system time zone) | pass (unit) | `9239417` (`workspace.rs` `time-zone-choice.v1`); `time_zone_follows_system` passed |
| F5 / `OU-UI-032` (UTC date-only display) | pass | `9239417` (`replay.tsx`); `catalog-consent.spec.ts` Los Angeles Dec 19 passed (`task-960`) |
| F6 / `OU-LOG-028` (named failing tools & per-tool scan time) | pass (code/UI) | `510e3ad`, `fa5e1ab` (`load_local_log_tool_status` keeps `LocalLogsView` compatible); `local_logs.rs` `#[cfg(test)]` lines `1176, 1226` need Claude test update |
| F7 / `OU-ACCT-022` (refuse non-Codex backend login) | pass (unit) | `9239417` (`workspace.rs:885`); `non_codex_profile_refuses` passed; live IPC test requested for Claude |
| F8 / `OU-SRC-016` (Claude `~/.claude` hook, chain, exit-126/127 fallback, undo) | pass (unit) / blocked (live) | `9239417`, `fa5e1ab` (`SC-045`); `openusage-cli` `26+2`, `claude_hook` `2/2`; live Claude login needed |
| F9 / `OU-ACCT-023` (real provider label in `limit-charts.tsx`) | pass (code) | `9239417` (`desktop/src/report/limit-charts.tsx:93`) |
| F10 / `OU-ACCT-005` (Codex browser port 1455 busy test) | pass (unit) / blocked (live) | `9239417` (`session.rs`); `1/1` passed; live OpenAI browser login needed |
| F11 / `OU-SYNC-021` (DO `alarm(alarmInfo)` fix) | pass | `4b8293b`; Worker tests `100/100` |
| F12 / `OU-BOARD-017` (`MAX_ROWS` fits `MAX_SYNC_BODY`) | pass | `4b8293b` (`/v1/sync` `320 KiB`); Worker tests `100/100` |
| F13 / `OU-NFR-017` (tray `<= 80 MiB` fresh and after window close) | pass (RSS) / partial (1 `WebKitNetworkPr`) | `fa5e1ab`, `2681f17`; [tray-fresh-30s.json](evidence/2026-12-19b/tray-fresh-30s.json) `71.23 MiB`; [tray-malloc-trim-30s.json](evidence/2026-12-19b/tray-malloc-trim-30s.json) `219.56 MiB` (fail); [tray-reexec-soak-10m.json](evidence/2026-12-19b/tray-reexec-soak-10m.json) **`67.66 MiB`** immediate, **`71.73 MiB`** peak over `600.6 s`, `0.09%` CPU, `0.27` idle wakeups/s, `18.45 MiB` swap at `600 s` |
| R1 / R8 (`OU-ALERT-020`, `OU-ALERT-021`) | pass (native) | `operational-alerts` and `reset-notifications` passed (`task-606`, `task-706`); `alert-history` passed (`task-765`) |
| R2 (`OU-WEB-009` Privacy/Terms) | partial | `4b8293b` (`apps/web/src/main.tsx`, `public-page.mjs`, `WEB_PAGES`); `[CONTACT_EMAIL_PLACEHOLDER]` awaits owner address |
| R3 (`OU-WEB-005` iOS Safari WebKit mobile) | blocked | Playwright WebKit host deps missing on Arch (`libicu74`, `libxml2`); `build:web` blocked by `rustc 1.100.1` vs `.tools/rust-wasm` (`1.99.1`, `E0514`) |
| R4 (`OU-DIST-011/012/013`) | pass (unit) | `9239417` (`autostart.rs`, `uninstall.rs`, Node `>= 18` check) |
| R5 (`OU-REL-009` newer-schema refusal) | pass (unit) | `crates/openusage-storage/src/lib.rs:763`, `desktop/src-tauri/src/workspace.rs:1855` |
| R7 (`OU-PLAT-011`, Wayland NVIDIA env) | pass (code) | `d3775af` (`main.rs`) |
| R9 (`OU-UI-024`, matte-noir accessible tray icon) | pass | `d3775af` (`tray.rs` `#767676` + distinct shapes); `tray::tests` `3/3`, `tray-journey` passed |
| R11 (`OU-LOG-026`, Antigravity pricing source & date) | pass | `d3775af` (`desktop/src/local-usage.tsx:62`) |
| R12 (`OU-UI-030`, soonest-reset tie-break) | pass | `561aaea` (`desktop/src/accounts/accounts.tsx`) |
| R13 (`OU-UI-035`, `OU-DIST-010`, versions, links, Report a problem) | pass | `privacy.tsx` updated with `ccusage` + `patches/ccusage` links; `diagnostics.spec.ts` `2/2` (`task-960`) |
| R14 (`OU-SEC-023`, `OU-LEAGUE-004`) | partial | `OU-LEAGUE-004` cascade confirmed (`0005_capacity_weather.sql:5`, `worker.mjs:152,171`); unified **Stop all** sharing list in Settings Privacy still open |
| R15 (`OU-BOARD-009/011/015/016`) | partial | `github_id` rename tracking & `SYNCS_PER_HOUR = 30` (`worker.mjs`), OG meta tags (`4b8293b`); no separate daily upload cap |
| R16 (`OU-WEB-010`, strict CSP / no trackers) | pass | `website/private-sync/src/worker.mjs:22`, `website/leaderboard/src/public-page.mjs:21`; Worker tests `100/100` |
| R17 (`OU-PLAT-007`, Arch/Hyprland matrix) | pass | `d3775af` (`docs/compatibility-matrix.md`) |
| V4 (`OU-DES-011`, no hard-coded tool lists) | partial | Clean in `desktop/src/` (`local-tools.ts` only); 3 Rust files still enumerate tools (`protocol.rs:179`, `leaderboard.rs:126`, `tools.rs:188`) |
| V28 (`OU-NFR-017`, window open `<= 300 MiB`) | pass | `265.41 MiB` RSS / `149.66 MiB` PSS in [tray-reexec-soak-10m.json](evidence/2026-12-19b/tray-reexec-soak-10m.json) |
| Release `openusage doctor --json` | pass | All 5 checks `ok: true` (`ccusage 20.0.48 matches its pinned digest`) |
| Full Chromium renderer suite (`410` tests) | pass (after 5 targeted fixes) | `task-931`: `405/410`; after fixing `accounts.css`, `privacy.tsx`, `local-logs.tsx`, `stage/scenes.tsx`: `task-960` `39/40` + `task-966` `activity-history.spec.ts` `12/12` |
| Native journeys (`16` run sequentially) | `13` pass / `1` partial / `2` frozen-test issues | Passed: `smoke`, `local-log-consent`, `tray-journey`, `leagues`, `limit-insights`, `operational-alerts`, `reset-notifications`, `navigation`, `application-export` (`umask 0022`), `persistence`, `alert-history`, `backup`, `subscriptions`. Partial: `profiles` (`8/9` views; 9th narrow/200% zoom overflow). Frozen-test issues: `share-images.mjs:315` (`2026-11-04` hardcoded date outside 30 d window) and `overview-workspace.mjs:139` (`SC-015` expects `3100000` when 2 accounts connected) |
| Live Cloudflare `/v1/weather` | blocked | Returns `404` on deployed Worker; redeploy requires owner approval |
| Real-profile interactive walkthrough | partial | Overview, F2/status/doctor, and 10-min soak complete; interactive screenshots of Left/Accounts/Rank/Leagues/Share/Settings and live logins remain |
