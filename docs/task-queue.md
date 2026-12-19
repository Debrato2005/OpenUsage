# Task queue

Updated December 19, 2026. Work one item at a time, top to bottom. Each item has frozen tests first ([practices](engineering-practices.md)). Status of what already works: [implementation status](implementation-status.md). Slice detail: [implementation slices](implementation-slices.md).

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

## 2026-12-19 acceptance criteria (frozen)

Added before implementation and backed by frozen deterministic tests (`tests/renderer/multi-provider-accounts.spec.ts`, plus Rust tests for parser, hook install/chain/undo, backup hygiene, and home+keyring removal):

1. **Multi-provider Add account (`t3code` style)**: From **Accounts**, one unified **Add account** flow replaces `"Add OpenAI account"` (`desktop/src/accounts/accounts.tsx:167`). Users can add 2 Codex accounts (device code or browser with port 1455 lock), 1 Claude Code account (`claude auth login` with `CLAUDE_CONFIG_DIR`, never overriding `HOME`, plus opt-in chained/undoable `statusLine` hook), 1 Gemini CLI account (official sign-in in isolated `GEMINI_CLI_HOME`, honest `"Not available"` quota), and 1 Antigravity account (isolated home, manual `agy -p /usage --output-format json`, never private Google endpoints). Each shows its own limits (5h, weekly, credits, per-model pools) or `"Not available"` within one refresh.
2. **Token isolation & backup hygiene**: No tokens are stored outside each tool's own isolated home and the OS keyring. Encrypted backups contain no profile homes, capture files, or tokens.
3. **Clean account removal**: Deleting an account (`Delete History`) removes its isolated home directory, capture file, and OS keyring entry (leaving other profiles untouched). Archiving keeps local data and home.
4. **No unlike limit comparisons**: Accounts and Overview show provider badges and aliases, and never rank or compare unlike limits (e.g., Codex 5h vs Claude 7d vs Antigravity model pool vs Antigravity 5h) in one shared ranking or comparison column.
5. **Antigravity placeholder model IDs**: Placeholder IDs (`model_placeholder_m559` and others) resolve to the real canonical model name logged by the database/tool so pricing applies. Unknown or conflicting IDs remain unpriced and clearly marked, never guessed.
6. **Release soak test**: 5 minutes idle plus during a scan on a release build, recording RSS, PSS, and CPU. Target: tray-only at most 80 MB, idle CPU under 1%. Over-target results record root cause and plan.
7. **Full renderer suite**: Full renderer suite (`bun run test:renderer`) passes with root causes fixed.

## Open owner decisions

1. **Name.** `robinebers/openusage` (about 4,660 stars) uses the same name. The 2026-11-02 decision keeps it. Hold name-bound work (npm name, domain, logo) until the owner confirms.
2. **OU-ACCT-005 live verification.** Codex browser sign-in with port 1455 serialization and busy-port recovery is implemented (`4d54d3c`); live testing against a real OpenAI account remains.
3. **SRS amendments** the owner alone makes: SC-032, SC-035, SC-036, SC-041 and OU-UI-001 page names.
4. **Push.** First milestone push of local `main` (several commits ahead of `origin/main`).
5. **Hosting.** Cloudflare paid plan at launch (proposed), branch protection for `main`, deleting stale remote branches, the 6.9 GB `.recovery` cleanup.
6. **Later.** Domain, npm name, release.
