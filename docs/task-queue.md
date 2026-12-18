# Task queue

Updated December 19, 2026. Work one item at a time, top to bottom. Each item has frozen tests first ([practices](engineering-practices.md)). Status of what already works: [implementation status](implementation-status.md). Slice detail: [implementation slices](implementation-slices.md).

## Ordered queue

| # | Task | Notes |
|---|---|---|
| 1 | ~~Fix Weather (no text on an existing profile) and "Reset due" on a seven-day window whose Plan reset is in the future~~ | **Done (`a312f66`).** Left > Squares shows `{calendar} reported` beside `Reset due`; Plan respects `resetState`; Weather shows `Weather unavailable` when opted in and unsettled/empty/rejected, and refreshes on `revision`. |
| 2 | ~~Clear the limit-insights CI failure~~ | **Done (`a312f66`).** `tests/native/limit-insights.mjs` checks `load_time_zone` midnight-crossing formatting; passed in both `Asia/Kolkata` and `TZ=UTC`. |
| 3 | Multi-provider accounts ([SC-042](srs-clarifications.md#sc-042-several-accounts-per-tool-and-how-tools-sign-in)) | **Done on `main`:** login slot (`33b14db`, `b369fa6`, `324b79e`); (A1) web snapshot parser & local-tools (`4542725`, `6f57aac`); (A2) schema v19 `provider`/`auth_mode` on `profiles`, backup/restore, projection (`a559803`); (A4) `openusage capture claude` opt-in `statusLine` capture (`fdd360a`); (A5) `provider`/`authMode` IPC & `create_profile_for` with per-account `0700` homes (`fdd360a`). **Open:** (A3) Codex browser sign-in (`OU-ACCT-005`) blocked by upstream fixed port 1455 `/cancel` issue `27618`; Antigravity `agy usage --json` manual-only schema fixture pending; Add account UI & cross-provider comparison polish. |
| 4 | Build the desktop app, run it on local logs; check predicted usage, Ghost Mode and Weather; link to the website | Log scans fixed (`5ae07b6`, `1de43a9`, `eaa85c1`, `0a5ab7c`) and desktop rebuilt on `b83c517`. `.limits-lead` overlap fixed (`9328573`). Antigravity model pricing (`gemini-4-hydrogen`, `gemini-4-helium`) stays `"not available"` until a new pinned `ccusage` release updates its offline price table. Remaining: owner-side visual check + website link. |
| 5 | ~~Cloud retention: Rank monthly fold and 12-month delete, 90-day silent snapshot delete, Refresh poll only while a browser is open, upload only on change~~ | **Done (`1beb005`).** Added `0006_monthly_days.sql` + `foldMonthlyDays` (folds complete months >400 days to preserve `PROFILE_DAYS` & `validDate` non-overlap), DO `alarm()` 90-day & orphan cleanup, `digest` column, stale ciphertext delete on epoch rotation, `claimRefresh` notify storm fix, browser-empty poll skip, desktop content-digest upload skip with 7-day keepalive, and pre-DO credential validation on `POST /refresh/result`. |
| 6 | ~~Cloud hardening: D1 batch size, `MAX_ROWS`, GitHub user fetch timeout, `pruneLimits` per write, Leagues active-day count, weather dedupe, standings caching~~ | **Done (`f85f6f5`).** Chunked `/v1/sync` D1 batches to `<= 50` statements, raised `MAX_ROWS` to `1000` (keeping 64 KiB cap), added `redirect: 'error'` + 5 s timeout on `fetchGitHubUser`, moved `pruneLimits` to cron only, excluded 0-token days from Leagues `active_days`, deduplicated `weatherRead`, cached public standings (`public, max-age=60, s-maxage=300`). |
| 7 | ~~Leagues on the website: standings in the encrypted sync, read-only on Rank~~ | **Done (`5579b6d`, `464683c`).** Merged `387988c` into `openusage-storage`, wired `fetch_snapshot_leagues()` in desktop `private_sync.rs`, validated `leagues` in `apps/web/src/snapshot.ts`, added lazy read-only `Leagues` tab on web Rank. |
| 8 | ~~Share hardening: size check before base64 decode, full PNG check, lock release before disk write, preview cache, empty-period portrait layout, aria-label escaping, one `compact()`~~ | **Done (`b083d35`).** |
| 9 | GitHub star links on website and desktop; OnlyChai support link | **Star links done (`10a69d7`, `8ed653f`, `0a85de1`).** OnlyChai URL blocked (no `/home/debrato/Projects/smolink` repo in this workspace). |
| 10 | CI hygiene: Rust cache, path filters, web tests on PRs, Dependabot and `cargo-deny`, parallel Launch journeys | **Partial.** Added `paths-ignore`, PR `bun run test:web`, parallel Launch journeys, `.github/dependabot.yml`, `deny.toml`. Open: SHA-pinned Rust cache action (needs network lookup), tray journey on WebKitGTK 2.54, replacing six `delay(11000)` waits (`operational-alerts.mjs:189,209,211`, `reset-notifications.mjs:149,194,211`) with an observable `monitoring.rs` pass counter. |
| 11 | Repeatable hosted deploy and release workflow (Linux-first bundling, wrangler preflight) | **Added.** Enabled `appimage`/`deb` bundling in `tauri.conf.json`, added `.github/workflows/release.yml`, and added `scripts/deploy-hosted.py` (dry-run by default; refuses placeholders). Redeploy/publish only with owner's OK. |
| 12 | Design pass: Left sub-pages and the cramped Public profile panel | Owner judges visuals. |

## Open owner decisions

1. **Name.** `robinebers/openusage` (about 4,660 stars) uses the same name. The 2026-11-02 decision keeps it. Hold name-bound work (npm name, domain, logo) until the owner confirms.
2. **OU-ACCT-005 waiver.** Defer Codex browser sign-in? Answer owed.
3. **SRS amendments** the owner alone makes: SC-032, SC-035, SC-036, SC-041 and OU-UI-001 page names.
4. **Push.** First milestone push of local `main` (several commits ahead of `origin/main`).
5. **Hosting.** Cloudflare paid plan at launch (proposed), branch protection for `main`, deleting stale remote branches, the 6.9 GB `.recovery` cleanup.
6. **Later.** Domain, npm name, release.
