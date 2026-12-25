# OpenUsage session handoff

Live step and slice workflow. Archive (heavy checks, build rules, finished repairs, instruction review, test brief, CI notes): [archive/session-handoff-archive.md](archive/session-handoff-archive.md).

## Next step

**Hybrid self-propelled chain (Rules 12–14; Prototype 4 target; nothing postponed).** Workers hand off directly (`notifyOnCompletion: false`, NEVER waking Planning) and `Chain check` (`antigravity_2` → `antigravity` Helium `high`, `freshSession: true`) recovers `HOLD`s, failures, and two-prerequisite steps using the single state table below.
- **On `HOLD`:** set the row to `READY` with `waits for` explaining why, commit this file on `main`, and stop (`Chain check` picks it up).
- **Before launching/sending any step:** update its row to `RUNNING` on `main` first so nothing launches twice.
- **Two-prerequisite steps** (e.g. `10a-3 · build`): **ONLY `Chain check` launches them**, after both prerequisites are `DONE` on `main`.
- **Safe pipelining (owner, 25 December):** start the next slice's Step 1 tests (`6b · tests`, then `8 web · tests`, then `10b · tests`) once the current build hands off to review, and wait for the current slice's merge before starting the next build.

### Active State Table (25 Dec 2026)

| Step | State | SHA / Branch | Thread | Waits for | Next |
|---|---|---|---|---|---|
| Lane 1 (7b, Repair, 9 proofs/Qual, 6c, 8 backend, CI) | DONE | `ffe8af88` (`main`) | settled | — | — |
| `10a-2 · tests` (`SC-048` fix `stage.spec.ts:66`) | READY, waits for a free worker slot (6 of 4) and the running Neon worker on `antigravity_3` | `5138b4b1` (`slice10a-2-tests`) | `mcp:launch:c953422307b77dc79ba1a68c2dc3d5f1644c883b1da5f23a869b6c1525500f60` | Gate `GO` for `antigravity_3` | Send `10a-2 · review` (`freshContext: true`) `git show 5138b4b1`: sign-off → merge to `main` (`NEW_10A2_FREEZE_SHA`) |
| `10a-3 · tests` (`R1`–`R4` Step 3 fixes) | RUNNING | `21865194` (`slice10a-3-tests`) | `mcp:launch:479656ad656487b38175d873ef18adc93305128e8d39ea8f23a110816b02fc77` | — | Merge directly to `main` per Rule 13 (no 2nd review round) after `10a-2 · tests` freezes |
| `10a-2 · build` (`B1` + `B2` fixes) | READY | `fb8d4acc` (`slice10a-2-build`) | `mcp:launch:d46ae3ad26ab352664c18717231c6b811054e6649e135d0eae85eec79e02cd61` | `10a-2 · tests` frozen on `main` (`NEW_10A2_FREEZE_SHA`) + Claude 5h <80% | Merge `main`, fix `B1` & `B2`, verify, hand off to `10a-2 · review` |
| `10a-2 · review` (Step 5 re-check & merge) | IDLE | — | `mcp:launch:d8ee3c52c54dc571cef64922c14253bd9488bc3d2ccfc6b7ad09bb04333c8224` (`antigravity_3` Neon `high`) | `10a-2 · tests` commit, then `10a-2 · build` commit | Sign off `stage.spec.ts:66` → later check `git diff fb8d4acc..HEAD`, merge `10a-2` to `main`, run post-merge check on `main`, push `main` under standing rule, settle `10a-2` |
| `10a-3 · build` (Accounts, Rank, Settings, sign-in/restore) | BLOCKED | — | new (`Opus 5.6 xhigh`, worktree from `main`) | **BOTH** `10a-2` merged+checked on `main` **AND** `10a-3 · tests` frozen on `main` (`Chain check` ONLY launches!) | `10a-3 · review` (`mcp:launch:40d8a2fcb634c14a85c80e2fed1c9a6dac5197a395b8d25adcb7cb2c83b2d7c5`, Neon `high`) |
| `6b · tests` (widgets, tray, app icon) | BLOCKED | — | new (`Opus 5.6 medium`, worktree from `main`) | `10a-3 · build` running + Claude 5h <80% | `6b · review` → `6b · build` → `8 web` → `10b` |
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
   - Verify tests cleanly, commit on `slice10a-3-tests`, and per Rule 13 (one review round, no re-review after Step 3 fixes) merge cleanly onto `main` once `10a-2 · tests` is merged (updating the table row to `DONE` with the freeze SHA; do NOT launch `10a-3 · build` directly — `Chain check` launches it once BOTH prerequisites are `DONE`).
3. **`10a-2 · build` (`d46ae3ad...`, worktree `slice10a-2-build`, `Opus 5.6 xhigh`, `freshContext: true`):**
   - **Wait until `10a-2 · tests` (`NEW_10A2_FREEZE_SHA`) is merged on `main`.** Merge `main`, then fix ONLY Step 5 blockers:
     - **B1:** fix 11 TS errors in `apps/web/src/art.tsx` from `art.tsx`/`field.ts` signature changes + remove `import { prefersReducedMotion } from '../viz'` at `desktop/src/stage/field.ts:1` so `Field` stays standalone for `8 web`.
     - **B2:** fix missing-as-zero at `desktop/src/stage/work.tsx:178`, `desktop/src/stage/left.tsx:307,315`, `desktop/src/stage/pictures.tsx:204`.
   - Run 1 locked verification (`bash tests/check-frozen.sh <NEW_10A2_FREEZE_SHA>`, `bun run typecheck`, `bun run build:web`, `bun run test:web`, affected stage/overview Playwright specs), commit on `slice10a-2-build`, and hand off directly to `10a-2 · review` (`d8ee3c52...`, `Neon high`, incremental `git diff fb8d4acc..HEAD` + any whole file needed).
   - After `10a-2 · review` merges `10a-2` to `main`, run a post-merge smoke check on merged `main` (`bun run typecheck && bun run build:web && bun run test:web` + stage/overview specs, since `main` gained 4,239 lines since `73acb843`), settle `10a-2` threads, and push `main` under the standing push rule (`gh api user --jq .login == Debrato2005` + `git merge-base --is-ancestor 4fc0de2 main` == `1`) once green! (Do NOT let read-only Neon edit `package.json` for `recharts`.)
4. **`10a-3 · build` (launched ONLY by `Chain check` once `10a-2` is merged+checked AND `10a-3 · tests` is frozen on `main`):**
   - **Full preserved scope:** **Accounts, Rank, Settings, sign-in and restore** assembled strictly from `10a-2`'s shared Prototype 4 hardware pieces (`.tools/machine-prototypes/source-4/*`, never bundled HTML, never commit prototype files or real-usage screenshots) **+ B4 Accounts Offline state + `profiles.tsx:177-183` narrow-resize `inert`/focus fix + Slice 9 UI/copy gaps + Settings export/MCP controls (AT-148 / OU-UI-011)** + side-by-side synthetic screenshot self-check before review.
   - Model: `claudeAgent` · `claude-opus-5-6` (`effort: xhigh`), clean worktree from `main` freeze SHA. Read-only review on `10a-3 · review` (`40d8a2fc...`, `antigravity_3` Neon `high`).
5. **Next after `10a-3`:** **`6b` → `8 web` → `10b`**. Target: `.tools/machine-prototypes/source-4/*`.

**Stop conditions, schedules & CI:** Stop only when no Rule 14 model is available or owner pauses; reversible questions never stop the chain ([Rule 14](engineering-practices.md#routing)). Sole active automation: **`Chain check (hourly)`** (`antigravity_2` → `antigravity` Helium `high`, `freshSession: true`) — zero automations bound to Planning. Older notes: [archive](archive/session-handoff-archive.md#standing-notes-and-hand-off-details).

## Steps for each slice

Three threads per slice/repair ([Rule 14](engineering-practices.md#routing)) in the **hybrid self-propelled chain** ([Rule 13](engineering-practices.md#cost-and-size)):
- **1 Tests** (path table of every route to each requirement → directly launch **2 Review** with `notifyOnCompletion: false`)
- **2 Review** (`Neon high` for UI / Opus `medium`/`high` for Gemini; check path table first; `CHANGES_REQUIRED` → directly send to **1 Tests**; `FREEZE_READY` → merge to `main`, update table, launch **4 Build** unless 2 prerequisites require `Chain check`)
- **3 Fix** (same **1 Tests** thread, `freshContext: true` if >150k/250k; per Rule 13 merge pre-freeze fixes directly without a 2nd review round; only post-freeze `SC-048` edits get reviewer sign-off)
- **4 Build** (clean worktree from `FREEZE_SHA`, product files only, `tests/check-frozen.sh FREEZE_SHA` → directly send to **2/5 Review**)
- **5 Check** (same review thread at `high`, incremental diff + whole files as needed; verify `check-frozen.sh FREEZE_SHA`; `CHANGES_REQUIRED` → **4 Build**; `APPROVE_FOR_MERGE` → merge to `main`, verify merged `main`, settle slice threads, update table, push `main` if complete and green, launch next step or let `Chain check` launch 2-prereq steps).

Run `python3 /home/debrato/Projects/OpenUsage/.tools/burn-gate.py --launch PROVIDER [--heavy]` before every launch/send ([Rule 12](engineering-practices.md#cost-and-size)). Heavy builds: at most **one** lock request per thread (`flock -o -w 3600 -E 75 /home/debrato/Projects/OpenUsage/.tools/heavy.lock bash -c 'a && b && c'`, none left queued at turn end) + `CARGO_BUILD_JOBS=4` ([recipe](archive/session-handoff-archive.md#heavy-checks)).

<a id="heavy-checks"></a><a id="refresh-repairs"></a><a id="page-repairs"></a><a id="instruction-review-22-december"></a><a id="brief-for-the-test-sessions"></a>Archived: [heavy checks](archive/session-handoff-archive.md#heavy-checks) · [refresh repairs](archive/session-handoff-archive.md#refresh-repairs) · [page repairs](archive/session-handoff-archive.md#page-repairs) · [instruction review](archive/session-handoff-archive.md#instruction-review-22-december) · [test brief](archive/session-handoff-archive.md#brief-for-the-test-sessions).
