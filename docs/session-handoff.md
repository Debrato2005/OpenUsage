# OpenUsage session handoff

Live step and slice workflow. Archive (heavy checks, build rules, finished repairs, instruction review, test brief, CI notes): [archive/session-handoff-archive.md](archive/session-handoff-archive.md).

## Next step

**Hybrid self-propelled chain (Rules 12–14; Prototype 4 target; nothing postponed).** At most **1 `RUNNING` row per pool** (`1` Claude UI-only + `1` Neon read-only review-only + Helium on `antigravity_2`/`antigravity`). Workers hand off **immediately** when their target pool is free (`notifyOnCompletion: false`, NEVER waking Planning): implementers send directly to review; read-only reviewers send `CHANGES_REQUIRED` directly back to the worker, and send `FREEZE_READY` / `APPROVE_FOR_MERGE` **immediately** to **`Chain check (hourly)`** (`thread:project:f32982e8-942a-45a3-9f4d-3952c31e0bf8:402bf5f2-1e5d-4cbc-85bd-1ab56244909e`, `freshContext: true`, `mode: "queue"`; fallback backup `mcp:launch:c3fc337aa37b668e7aac76bf2d9968cf340f5c9f2c17b0c52f0e2bad34e4faa6`) so the chain NEVER stalls waiting for an hourly tick. **`Chain check` (Helium) is the single serialized writer to `main`**: it merges approved branches, runs post-merge verification, updates this table, pushes `main` when a slice is complete and green, and launches the next ready row (checking only live Claude `five_hour < 90%` from T3 provider logs — no `burn-gate.py`).
- **Implementers** commit product files only; **Neon reviewers** stay strictly read-only (`APPROVE_FOR_MERGE` or `CHANGES_REQUIRED`). Neither edits `main` or this file.
- **Two-prerequisite steps** (e.g. `10a-3 · build`): **ONLY `Chain check` launches them**, after both prerequisites are `DONE` on `main`.
- **Safe pipelining (owner, 25 December):** start the next slice's Step 1 tests (`6b · tests` → `8 web · tests` → `10b · tests`) once the current build finishes and reaches review (keeping at most 1 running Claude step at a time), and wait for the current slice's merge + post-merge verification before starting the next build.

### Active State Table (25 Dec 2026)

| Step | State | SHA / Branch | Thread | Waits for | Next |
|---|---|---|---|---|---|
| Lane 1 (7b, Repair, 9 proofs/Qual, 6c, 8 backend, CI) | DONE | `ffe8af88` (`main`) | settled | — | — |
| `10a-2 · tests` (`SC-048` fix `stage.spec.ts:66`) | DONE | `434ca3aa` (`main`, merged `5138b4b1`) | `mcp:launch:c953422307b77dc79ba1a68c2dc3d5f1644c883b1da5f23a869b6c1525500f60` | — | — |
| `10a-3 · tests` (`R1`–`R4` Step 3 fixes) | DONE | `8ecdea69` (`main`, merged `c21a47d0`) | `mcp:launch:479656ad656487b38175d873ef18adc93305128e8d39ea8f23a110816b02fc77` | — | — |
| `10a-2 · build` (`B1` + `B2` fixes) | DONE | `9c9dbd5e` (`main`, merged `3102e852`) | `mcp:launch:d46ae3ad26ab352664c18717231c6b811054e6649e135d0eae85eec79e02cd61` (settled) | — | Merged + verified on `main` (`typecheck`, `build`, `build:web`, `test:web` 60/60, stage/overview/machine Playwright 300/300) |
| `10a-2 · review` (Step 5 read-only check) | DONE (`APPROVE_FOR_MERGE`) | `3102e852` (`slice10a-2-build`) | `mcp:launch:d8ee3c52c54dc571cef64922c14253bd9488bc3d2ccfc6b7ad09bb04333c8224` (settled) | — | B1/B2 closed, `check-frozen.sh 434ca3aa` exit 0 |
| `OU-REL-009` pre-push backend fix (`storage`/`cli`) | RUNNING | `9c9dbd5e` (`ou-rel-009-fix`) | `mcp:launch:9a71ebc345f145e47cad19c743083454aa44afacdd1aaa34d428e0d4cde9f2a0` (`antigravity_2` Helium `high`) | Independent of UI (Helium lane) | Distinguish older vs newer schema without breaking frozen tests; wake `Chain check` for Opus `medium` review once Claude slot opens, then merge & push `main` |
| `10a-3 · build` (Accounts, Rank, Settings, sign-in/restore) | RUNNING | `9c9dbd5e` (`slice10a-3-build`) | `mcp:launch:33471e66c69e0835a9643c5755bd715550cd3c42b32c549cadffe105605c5291` (`Opus 5.6 xhigh`) | — (both `10a-2` `9c9dbd5e` & `10a-3 · tests` `8ecdea69` merged) | Hand off directly to `10a-3 · review` (`mcp:launch:40d8a2fcb634c14a85c80e2fed1c9a6dac5197a395b8d25adcb7cb2c83b2d7c5`, Neon `high`) → immediate `Chain check` wakeup |
| `6b · tests` (widgets, tray, app icon) | BLOCKED | — | new (`Opus 5.6 medium`, worktree from `main`) | `10a-3 · build` reaches review (max 1 Claude step running) + live Claude `five_hour < 90%` | `6b · review` → immediate `Chain check` wakeup → `6b · build` → `6b` merge |
| `8 web` (public web profile & sharing UI) | BLOCKED | — | new (`Opus 5.6 medium` tests / `high` build, Neon `high` review) | `6b · build` reaches review (tests) / `6b` merged (build) | `8 web` merge → `10b` |
| `10b` (final polish + public profile panel) | BLOCKED | — | new (`Opus 5.6 medium` tests / `high` build, Neon `high` review) | `8 web` reaches review (tests) / `8 web` merged (build) | `10b` merge → `Slice 9` qualification |
| `Slice 9` (release qualification & owner 7-account test) | BLOCKED | — | Helium `xhigh` checks + Neon `high` CodexBar review + Opus `high` evidence check | `10b` merged+verified on `main` | Sunday 19:00 IST owner test → 22:00 IST launch (owner explicit yes) |
| `tooling-fix9-eng-logs` + `recharts` lockfile cleanup | DEFERRED | `845623d2` (`tooling-fix9-eng-logs`) | worktree preserved | Post-launch (zero Claude spend on maintenance before Sunday!) | Review & merge after launch |

### Step Details & Preserved Scope

1. **`10a-2 · tests` (`c9534223...`, `Opus 5.6 high`, `freshContext: true`):**
   - 1-line `SC-048` frozen-test fix confirmed by Neon review: exclude `'total'` from `> 100` lit keys at `tests/renderer/stage.spec.ts:66` (Prototype 4 `"6.9B"` = 54 lit keys). Commit on `slice10a-2-tests` and hand off directly to `10a-2 · review` (`d8ee3c52...`, `Neon high`) for quick sign-off → merge onto `main` (`NEW_10A2_FREEZE_SHA`) → hand off to `10a-2 · build` (`d46ae3ad...`, `freshContext: true`).
2. **`10a-3 · tests` (`479656ad...`, `Opus 5.6 high`, `freshContext: true`):**
   - Close `Slice 10a-3 · review (Neon high)` (`40d8a2fc...`) findings **R1–R4** (defer `OU-UI-035` to Slice 9/`AT-136`):
     - **R1:** update `tests/renderer/workspace-design.spec.ts:253` to include `'Sharing'` before `'Privacy and data'` + note in `docs/acceptance-traceability.md`.
     - **R2:** `tests/renderer/pages-fixture.ts` require `args.confirmed === false && args.overwrite !== true` + reject unknown keys on export preview; replace invented error codes with `'storage_unavailable'` / `'remote_unavailable'`.
     - **R3:** `tests/renderer/machine-accounts.spec.ts:331-336` assert zero lit `.leds`/`.led-steps` segments AND zero `.dial-tick[data-lit]` on `readings: false`.
     - **R4:** `tests/renderer/machine-settings.spec.ts:133-147` assert Weather off/on sends `enabled: false`/`true` for every ID in `accountIds`.
   - Verify tests cleanly, commit on `slice10a-3-tests`, and STOP (`Chain check` Helium merges `slice10a-3-tests` onto `main` per Rule 13 — no 2nd review round — and marks the row `DONE`, then launches `10a-3 · build` once BOTH `10a-2` and `10a-3 · tests` are `DONE`).
3. **`10a-2 · build` (`d46ae3ad...`, worktree `slice10a-2-build`, `Opus 5.6 xhigh`, `freshContext: true`):**
   - Merge `434ca3aa`, then fix ONLY Step 5 blockers:
     - **B1:** fix 11 TS errors in `apps/web/src/art.tsx` from `art.tsx`/`field.ts` signature changes + remove `import { prefersReducedMotion } from '../viz'` at `desktop/src/stage/field.ts:1` so `Field` stays standalone for `8 web`.
     - **B2:** fix missing-as-zero at `desktop/src/stage/work.tsx:178`, `desktop/src/stage/left.tsx:307,315`, `desktop/src/stage/pictures.tsx:204`.
   - Run 1 locked verification (`bash tests/check-frozen.sh 434ca3aa`, `bun run typecheck`, `bun run build:web`, `bun run test:web`, affected stage/overview Playwright specs), commit product files only on `slice10a-2-build`, and hand off directly to `10a-2 · review` (`d8ee3c52...`, `Neon high`, read-only incremental `git diff fb8d4acc..HEAD` + any whole file needed).
   - Once read-only Neon `10a-2 · review` returns `APPROVE_FOR_MERGE`, **Helium `Chain check` merges `slice10a-2-build` to `main`, runs a post-merge check on merged `main`** (`bun run typecheck && bun run build:web && bun run test:web` + stage/overview specs, since `main` gained 24,653 lines since `73acb843`), settles `10a-2` threads, and pushes `main` under the standing push rule (`gh api user --jq .login == Debrato2005` + `git merge-base --is-ancestor 4fc0de2 main` == `1`) once green!
4. **`10a-3 · build` (launched 25 Dec from `9c9dbd5e`, `mcp:launch:33471e66...`):**
   - **Full preserved scope:** **Accounts, Rank, Settings, sign-in and restore** assembled strictly from `10a-2`'s shared Prototype 4 hardware pieces (`.tools/machine-prototypes/source-4/*`, never bundled HTML, never commit prototype files or real-usage screenshots) **+ B4 Accounts Offline state + `profiles.tsx:177-183` narrow-resize `inert`/focus fix + Slice 9 UI/copy gaps + Settings export/MCP controls (AT-148 / OU-UI-011)** + side-by-side synthetic screenshot self-check before review.
   - Model: `claudeAgent` · `claude-opus-5-6` (`effort: xhigh`), clean worktree `slice10a-3-build` from `9c9dbd5e`. Read-only review on `10a-3 · review` (`40d8a2fc...`, `antigravity_3` Neon `high`), which wakes `Chain check` immediately on `APPROVE_FOR_MERGE`.
5. **Next after `10a-3`:** **`6b` → `8 web` → `10b` → `Slice 9` release qualification**. Target: `.tools/machine-prototypes/source-4/*`.

**Stop conditions, schedules & CI:** Stop only when no Rule 14 model is available or owner pauses; reversible questions never stop the chain ([Rule 14](engineering-practices.md#routing)). Active automations: **`Chain check (hourly)`** (`antigravity_2` Helium `high`, `freshSession: true`) + **`Chain check · backup (hourly · agy1)`** (`antigravity` Helium `high`, `freshSession: true`, staggered failover) — zero automations bound to Planning. Older notes: [archive](archive/session-handoff-archive.md#standing-notes-and-hand-off-details).

## Steps for each slice

Three threads per slice/repair ([Rule 14](engineering-practices.md#routing)) in the **hybrid self-propelled chain** ([Rule 13](engineering-practices.md#cost-and-size)):
- **1 Tests** (path table of every route to each requirement → directly launch **2 Review** with `notifyOnCompletion: false`)
- **2 Review** (read-only `Neon high` for UI / Opus `medium`/`high` for Gemini; check path table first; `CHANGES_REQUIRED` → directly send to **1 Tests**; `FREEZE_READY` → immediately send a 1-line wakeup to `Chain check (hourly)` `402bf5f2-1e5d-4cbc-85bd-1ab56244909e` with `freshContext: true`, `mode: "queue"` so Helium merges to `main`, updates the table, and launches **4 Build** right away)
- **3 Fix** (same **1 Tests** thread, `freshContext: true` if large/idle >60m; commit fixes and immediately send a 1-line wakeup to `Chain check (hourly)` `402bf5f2-1e5d-4cbc-85bd-1ab56244909e` with `freshContext: true`, `mode: "queue"` — per Rule 13 Helium merges pre-freeze fixes directly without a 2nd review round; only post-freeze `SC-048` edits get reviewer sign-off)
- **4 Build** (clean worktree from `FREEZE_SHA`, product files only, `tests/check-frozen.sh FREEZE_SHA` → directly send to **2/5 Review**)
- **5 Check** (same review thread, read-only at `high`, incremental diff + whole files as needed; verify `check-frozen.sh FREEZE_SHA`; `CHANGES_REQUIRED` → **4 Build**; `APPROVE_FOR_MERGE` → immediately send a 1-line wakeup to `Chain check (hourly)` `402bf5f2-1e5d-4cbc-85bd-1ab56244909e` with `freshContext: true`, `mode: "queue"` so Helium merges to `main`, verifies merged `main`, settles slice threads, updates table, pushes `main` if complete and green, and immediately launches the next ready row).

No custom `burn-gate.py` script: before launching a Claude step, `Chain check` checks live `five_hour.utilization` from `~/.t3/userdata/logs/provider/*.log` and pauses ONLY if `five_hour >= 90%`. Heavy builds: at most **one** lock request per thread (`flock -o -w 3600 -E 75 /home/debrato/Projects/OpenUsage/.tools/heavy.lock bash -c 'a && b && c'`, none left queued at turn end) + `CARGO_BUILD_JOBS=4` ([recipe](archive/session-handoff-archive.md#heavy-checks)). Use quiet/compact test flags or redirect verbose build/test logs to a temp file (printing summary + tail on failure) per Rule 12.

<a id="heavy-checks"></a><a id="refresh-repairs"></a><a id="page-repairs"></a><a id="instruction-review-22-december"></a><a id="brief-for-the-test-sessions"></a>Archived: [heavy checks](archive/session-handoff-archive.md#heavy-checks) · [refresh repairs](archive/session-handoff-archive.md#refresh-repairs) · [page repairs](archive/session-handoff-archive.md#page-repairs) · [instruction review](archive/session-handoff-archive.md#instruction-review-22-december) · [test brief](archive/session-handoff-archive.md#brief-for-the-test-sessions).
