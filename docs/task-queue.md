# Task queue

Updated December 19, 2026. Work one item at a time, top to bottom. Each item has frozen tests first ([practices](engineering-practices.md)). Status of what already works: [implementation status](implementation-status.md). Slice detail: [implementation slices](implementation-slices.md).

## Ordered queue

| # | Task | Notes |
|---|---|---|
| 1 | ~~Fix Weather (no text on an existing profile) and "Reset due" on a seven-day window whose Plan reset is in the future~~ | **Done (`a312f66`).** Left > Squares shows `{calendar} reported` beside `Reset due`; Plan respects `resetState`; Weather shows `Weather unavailable` when opted in and unsettled/empty/rejected, and refreshes on `revision`. |
| 2 | ~~Clear the limit-insights CI failure~~ | **Done (`a312f66`).** `tests/native/limit-insights.mjs` checks `load_time_zone` midnight-crossing formatting; passed in both `Asia/Kolkata` and `TZ=UTC`. |
| 3 | Multi-provider accounts ([SC-042](srs-clarifications.md#sc-042-several-accounts-per-tool-and-how-tools-sign-in)) | **Done so far:** slice 2 login slot (`33b14db`, `b369fa6`, `324b79e`). **Acceptance criteria & DoD for remaining slices:** (A1) `apps/web/src/snapshot.ts` accepts `codex`/`claude`/`gemini`/`antigravity` and validated `sourceMethod` while rejecting unknown providers/methods; `views.tsx` labels each account by provider and never compares unlike limits across providers; `desktop/src/local-tools.ts` widens `ProviderConnection`. (A2) Schema v19 adds `provider` and `auth_mode` to `profiles` (defaults `'codex'`/`'device_code'` for v1–v18); `backup_validation` and `restore_apply` preserve and validate both while resetting `connection_state` to `authentication_required`; `private_sync/projection.rs` emits `profile.provider` instead of `"codex"`. (A3) Codex browser sign-in (`OU-ACCT-005`) serialized on fixed port 1455 with loopback check and cancellation. (A4) Claude `CLAUDE_CONFIG_DIR` + consented `statusLine` capture (`openusage capture claude`, chains existing command, keeps only `rate_limits`, unverified identity); Antigravity `agy usage --json` manual-only check (no background polling per consumer ToS); Gemini CLI stays local-log only. (A5) Add account UI, aliases, cross-provider limit display, reconnect after restore. Deterministic tests first (frozen), no network, real-app verification where feasible. |
| 4 | Build the desktop app, run it on local logs; check predicted usage, Ghost Mode and Weather; link to the website | Log scans fixed (`5ae07b6`, `1de43a9`, `eaa85c1`, `0a5ab7c`) and desktop rebuilt on `b83c517`. Remaining: owner-side visual check + website link. |
| 5 | Cloud retention: Rank monthly fold and 12-month delete, 90-day silent snapshot delete, Refresh poll only while a browser is open, upload only on change | |
| 6 | Cloud hardening: D1 batch size, `MAX_ROWS`, GitHub user fetch timeout, `pruneLimits` per write, Leagues active-day count, 1 MiB body allocation | |
| 7 | Leagues on the website: standings in the encrypted sync, read-only on Rank | Design settled, not built. |
| 8 | Share hardening: size check before base64 decode, full PNG check, typed streak field, `light-dark()` support, aria-label escaping | |
| 9 | Star and coffee links on website and desktop | Needs the coffee URL. |
| 10 | CI hygiene: Rust cache, path filters, web tests on PRs, Dependabot and audit, stale branches | |
| 11 | Repeatable hosted deploy and release workflow (compile-time origins, wrangler placeholders, bundle settings) | Redeploy only with the owner's OK. |
| 12 | Design pass: Left sub-pages and the cramped Public profile panel | Owner judges visuals. |

## Open owner decisions

1. **Name.** `robinebers/openusage` (about 4,660 stars) uses the same name. The 2026-11-02 decision keeps it. Hold name-bound work (npm name, domain, logo) until the owner confirms.
2. **OU-ACCT-005 waiver.** Defer Codex browser sign-in? Answer owed.
3. **SRS amendments** the owner alone makes: SC-032, SC-035, SC-036, SC-041 and OU-UI-001 page names.
4. **Push.** First milestone push of local `main` (several commits ahead of `origin/main`).
5. **Hosting.** Cloudflare paid plan at launch (proposed), branch protection for `main`, deleting stale remote branches, the 6.9 GB `.recovery` cleanup.
6. **Later.** Domain, npm name, release.
