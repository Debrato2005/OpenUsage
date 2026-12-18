# Task queue

Updated December 19, 2026. Work one item at a time, top to bottom. Each item has frozen tests first ([practices](engineering-practices.md)). Status of what already works: [implementation status](implementation-status.md). Slice detail: [implementation slices](implementation-slices.md).

## Ordered queue

| # | Task | Notes |
|---|---|---|
| 1 | Fix Weather (no text on an existing profile) and "Reset due" on a seven-day window whose Plan reset is in the future | Run `tests/native/limit-insights.mjs` locally. |
| 2 | Clear the limit-insights CI failure ("A live limit shows its predicted run-out range, the Unusual badge and community Weather") | Likely cause: system zone `Etc/UTC` replaced stored `UTC`. |
| 3 | Multi-provider accounts, five slices ([SC-042](srs-clarifications.md#sc-042-several-accounts-per-tool-and-how-tools-sign-in)) | Storage, login slot, Add account, Claude adapter, records. Web snapshot parser must accept non-Codex providers first. **Handoff 2026-12-19:** slice 2 (login slot) is done and committed: frozen tests `33b14db`, fix `b369fa6` (`supervisor.rs` start_operation gives sign-in one slot beside two reads; `provider.rs` `read_count`). Supervisor and provider tests pass. Not started: storage for any provider (profiles table has no provider column), `ProviderConnection = 'codex'` in `desktop/src/local-tools.ts`, web parser `apps/web/src/snapshot.ts` rejecting non-Codex, Codex browser sign-in on fixed port 1455 (serialize flows), Add account, Claude `statusLine` adapter, `agy usage --json`. Competitor study not done. Old worktree `.tools/worktrees/multi-provider` has nothing else to bring. |
| 4 | Build the desktop app, run it on local logs; check predicted usage, Ghost Mode and Weather; link to the website | Owner-side check for the three proven tools. |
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
