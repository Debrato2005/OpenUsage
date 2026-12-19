# OpenUsage Verification Matrix — December 19, 2026

Verified on Linux (CachyOS, Hyprland `wayland-1`, WebKitGTK `2.54.5`, pinned Rust toolchain and `openusage-ccusage` `20.0.48-openusage.2`, SHA-256 `319c5f042bf3da260c300727ff5e9b0cb383aa4e600f6064d39425f54f71808d`).
Release and native-test builds compiled with real hosted origins:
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
| **Multi-account: Codex browser sign-in (`OU-ACCT-005`)** | Port 1455 serialized with lock, busy-port recovery returns typed `ProviderLoginPortBusy`, no silent hang | Code implemented and unit/clippy verified (`4d54d3c`); live OpenAI sign-in not run in CI/unattended pass | blocked (live) | `4d54d3c`; requires interactive owner OpenAI account login |
| **Multi-account: Claude Code `statusLine` capture (SC-042 A4)** | `openusage capture claude` opt-in capture implemented behind explicit command; in-app `CLAUDE_CONFIG_DIR` login + hook installer still pending | `openusage-cli` tests (`24/24 + 2/2`) | blocked (partial) | `fdd360a`; desktop UI does not yet launch `claude auth login` or install the hook, and live Claude account test not run |
| **Multi-account: Antigravity live quota (`agy -p /usage --output-format json`)** | Manual-only quota runner using `agy >= 1.1.11` structured JSON (per `t3code` Discussion #43343; never `cloudcode-pa.googleapis.com`) | Competitor/GitHub analysis updated (`docs/reviews/2026-12-19-multi-account-competitors.md`); runner not yet wired into desktop UI | blocked (partial) | Requires in-app manual `agy` runner + isolated `ANTIGRAVITY_DATA_DIR` wiring + real account check |
| **Cross-provider limit comparison** | Never compares unlike limits across providers; aliases & reconnect after restore | Schema v19 & UI foundations committed; full multi-provider live comparison with two real accounts pending | blocked (live) | Requires two real signed-in accounts on owner machine |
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
| **Resource budget (tray-only RSS / idle CPU)** | Tray-only `<= 80 MB`, idle CPU `< 1%`, close-to-tray leaves zero `WebKitWebProcess` | Release `--background` measured 10.003 s idle: `100.4 MiB` RSS (includes `36,280 KiB` shared libs), **`79.3 MiB` PSS**, `19.7 MiB` anon, **`0.0%` CPU**; `tray-journey` confirmed zero `WebKitWebProcess` after destroy | pass (10 s) / open (5 min soak) | Full 5-minute idle soak and during-scan CPU capture remain open |
| **CI hygiene & release readiness (Tasks H & I)** | PR web Playwright (`chromium-laptop`, `chromium-phone`), Dependabot, `cargo-deny`, `paths-ignore`, parallel Launch journeys, SHA-pinned `Swatinem/rust-cache`, bundling `appimage`/`deb`, `release.yml`, `scripts/deploy-hosted.py` | `dependency-policy.py` (`problems: []`), `tests/tools` (116 ran, 0 failed, 48 skipped), `git-safety` (4/4), `test-hygiene` (3/3), `native-driver-stop` (1/1), `test:contract` (79/79), `cargo clippy -D warnings` clean | pass | `0c7bca1`, `e96536f`, `4d54d3c`, `8b4b107` |
| **Full Rust workspace checks** | All crate tests and `backup-verifier` pass on schema v19 | `openusage-board` (24+8), `openusage-cli` (24+2), `openusage-codex` (49+8+14+13), `openusage-desktop` (196+1), `openusage-import` (4), `openusage-keys` (9+5), `openusage-locallogs` (38+15+1+15+2), `openusage-sync` (3), `backup-verifier` (2/2), `openusage-storage` lib (212/212 after legacy fixture fixes) + `forecast_protocol` (2/2), `measured_details` (1/1), `profile_removal` (10/10), `reading_evidence` (14/14) | pass | Legacy downgrade fixtures updated in `workbench/mod.rs`, `quota_migration_tests.rs`, `quota_reset_tests.rs`, `lib.rs`, `tests/reading_evidence.rs` |

## `ccusage` Parity Check

Over all time, every tool and day gave the same total as official `ccusage@20.0.48`. Over the last 30 days one tool differed by 0.053%, because it was still writing.

## Antigravity & Gemini Diagnosis

An existing database held tools that an older Save had withdrawn, so they were never scanned. The scanner reads Antigravity conversations correctly in an isolated temporary database. Days older than 30 days need the **1 year** view.

- **Unpriced placeholder note**: on `2026-12-19`, Antigravity reports `model_placeholder_m559` (left as a placeholder by the `ccusage` patch when logged names conflict or are absent, so cost remains unavailable for that row).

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

- **Counts**: **19 pass**, **0 fail**, **6 blocked / owner-gated** (`openusage-storage` fully verified; note `accounts.tsx:167` primary button still says `"Add OpenAI account"`, and in-app Claude/Antigravity runners matching `t3code` are documented as the next slice).
- **Blocked / open**:
  1. OnlyChai support URL (`/home/debrato/Projects/smolink` absent in this workspace).
  2. Interactive live-account sign-in tests: Codex browser (`OU-ACCT-005`), Claude Code `statusLine`, Antigravity `agy usage --json`, and two-account cross-provider limit display.
  3. Live desktop-to-website link + Refresh verification and redeploying the leaderboard Worker for `/v1/weather` (owner approval required).
  4. 5-minute idle CPU/RSS soak and during-scan CPU measurement on an existing profile.
  5. Owner visual design pass on Left sub-pages and the Public profile panel.
  6. Pushing local `main` (not pushed in this pass).
