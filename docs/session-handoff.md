# OpenUsage session handoff

Live step and slice workflow. Archive (heavy checks, build rules, finished repairs, instruction review, test brief, CI notes): [archive/session-handoff-archive.md](archive/session-handoff-archive.md).

## Next step

**Self-propelled autonomous chain (owner rules 21 Dec & 25 Dec 16:33 IST; Prototype 4 target; nothing postponed).** Every step hands off **directly** to the next step (`1 Tests → 2 Review → 3 Fix → 4 Build → 5 Check → merge → update this file → next slice`) with `notifyOnCompletion: false`. **NEVER route completions or scheduled timers back to Planning** (Planning is strictly for talking with the owner). Up to **8 workers / 4 heavy-lock slots** (`burn-gate.py`), serialized on `.tools/heavy.lock`, with distinct Playwright ports/`--output` dirs and `xvfb-run -n` display numbers.

### Lane 1 — Gemini non-UI lane
**ALL Lane 1 backend slices, Slice 9 non-UI suites, & CI/regression hygiene ACCEPTED & MERGED locally on `main` (`ffe8af88`, 25 Dec)!** Active Helium waterfall: **`antigravity_2`** first (resets Sat ~06:00 IST — exhaust hard!), then **`antigravity`** (resets Sun ~19:30 IST). Protect `antigravity_3` (`gemini-4-neon` `high`) strictly for UI reviews and owner planning (`claude-opus-5-5` exhausted until ~31 Dec).
- **Slice 7b** merged (`f5f1e94d` + B1–B3 `a5ebbd47`); **Repair · Pre-launch** merged (`4913e7cc`, `d3086e7d`); **Slice 9 · proofs & Qual** merged (`fff13990`, `bfc480be`); **Slice 6c** merged (`f5a80691`); **Slice 8 backend** merged (`2e217fae`); **Lane 1 CI speed, `provider.rs:2799` clippy fix & 5 reviewer regression tests** merged (`ffe8af88`). All settled.
- **Optional zero-Claude Lane 1 hygiene (`antigravity_2` Helium `high`):** fix `scripts/engineering.py:302-362` failure log preservation (forensic Fix #9) and `tests/native/local-log-consent.mjs:18` honoring `OPENUSAGE_NATIVE_CCUSAGE`, reviewed by Claude `medium` once Claude 5h resets.
- **Ready for Claude review at 17:06 IST (`tooling-fix9-eng-logs`, commit `845623d2`, base `0553f8e5`, worktree `/home/debrato/.t3/worktrees/OpenUsage/tooling-fix9-eng-logs-5af4dd7008815429`):** Forensic Fix #9 (`scripts/engineering.py` + `tests/tools/test_engineering.py`, 36/36 passed) and `tests/native/local-log-consent.mjs` (`OPENUSAGE_NATIVE_CCUSAGE` override, `node --check` passed); launch read-only `claudeAgent` `claude-opus-5-6` (`effort: medium`, `notifyOnCompletion: false`) to merge onto `main` and settle on `APPROVE_FOR_MERGE` (Claude 5h currently HOLD at 85%).

### Lane 2 — Claude UI lane (resumes automatically at 17:00 IST Claude 5h reset!)
Claude 5h window is at 85% (weekly 45%, **resets 17:00 IST**). As soon as `burn-gate.py --launch claudeAgent` prints `GO` (at 17:00+ IST), `Chain check` kicks off all three short Opus fixes directly (all using `freshContext: true`, each instructing direct self-propelled handoff to review — NEVER back to Planning!):

1. **Slice 10a-2 · build (`mcp:launch:d46ae3ad26ab352664c18717231c6b811054e6649e135d0eae85eec79e02cd61`, worktree `slice10a-2-build`, commit `fb8d4acc`, freeze `73acb843`, Opus 5.6 `xhigh`, `freshContext: true`):**
   - Fix Step 5 review blockers ONLY: **B1** (`apps/web/src/art.tsx` 11 TS errors from `art.tsx`/`field.ts` signature changes + remove `import { prefersReducedMotion } from '../viz'` at `desktop/src/stage/field.ts:1` so `Field` stays standalone for `8 web`), **B2** (missing-as-zero at `desktop/src/stage/work.tsx:178`, `desktop/src/stage/left.tsx:307,315`, `desktop/src/stage/pictures.tsx:204`).
   - Run 1 locked verification (`check-frozen.sh 73acb84301ddbd392f8d463017819b6b7c8629ad`, `bun run typecheck`, `bun run build:web`, `bun run test:web`, affected stage/overview specs), commit on `slice10a-2-build`, and **send directly** to `Slice 10a-2 · review` (`mcp:launch:d8ee3c52c54dc571cef64922c14253bd9488bc3d2ccfc6b7ad09bb04333c8224`, already lowered to `antigravity_3` Neon `high`, `freshContext: true`, diff-first!) for `APPROVE_FOR_MERGE` → merge to `main` → remove `recharts` from `package.json`/`bun.lock` in a separate tooling commit → settle 10a-2 threads → launch `Slice 10a-3 · build` directly!
2. **Slice 10a-2 · tests (`mcp:launch:c953422307b77dc79ba1a68c2dc3d5f1644c883b1da5f23a869b6c1525500f60`, branch `slice10a-2-tests`, Opus 5.6 `high`, `freshContext: true`):**
   - 1-line `SC-048` frozen-test fix confirmed by Neon review: exclude `'total'` from `> 100` lit keys at `tests/renderer/stage.spec.ts:66` (Prototype 4 `"6.9B"` = 54 lit keys). Commit and **send directly** to `Slice 10a-2 · review` (`d8ee3c52...`, Neon `high`) to merge onto `main`!
3. **Slice 10a-3 · tests (`mcp:launch:479656ad656487b38175d873ef18adc93305128e8d39ea8f23a110816b02fc77`, branch `slice10a-3-tests`, commit `21865194`, Opus 5.6 `high`, `freshContext: true`):**
   - Close `Slice 10a-3 · review (Neon high)` (`mcp:launch:40d8a2fcb634c14a85c80e2fed1c9a6dac5197a395b8d25adcb7cb2c83b2d7c5`) findings **R1–R4** (defer `OU-UI-035` to Slice 9/`AT-136`):
     - **R1:** update `tests/renderer/workspace-design.spec.ts:253` to include `'Sharing'` before `'Privacy and data'` + note in `docs/acceptance-traceability.md`.
     - **R2:** `tests/renderer/pages-fixture.ts` require `args.confirmed === false && args.overwrite !== true` + reject unknown keys on export preview; replace invented error codes with `'storage_unavailable'` / `'remote_unavailable'`.
     - **R3:** `tests/renderer/machine-accounts.spec.ts:331-336` assert zero lit `.leds`/`.led-steps` segments AND zero `.dial-tick[data-lit]` on `readings: false`.
     - **R4:** `tests/renderer/machine-settings.spec.ts:133-147` assert Weather off/on sends `enabled: false`/`true` for every ID in `accountIds`.
   - Commit on `slice10a-3-tests` and **send directly** to `Slice 10a-3 · review (Neon high)` (`40d8a2fc...`, diff-first!) → `FREEZE_READY` → merge onto `main` → once `10a-2` is also merged, launch **`Slice 10a-3 · build`** (`claudeAgent` Opus 5.6 `xhigh`, worktree from `main` freeze SHA) directly!
- **Next after 10a-3:** **6b → 8 web → 10b**. Target: `.tools/machine-prototypes/source-4/*` (never bundled HTML, never commit prototype files or real-usage screenshots).

**Stop conditions, schedules & CI:** Stop only when no Rule 14 model is available or owner pauses; reversible questions never stop the chain ([Rule 14](engineering-practices.md#routing)). Sole active automation: **`Chain check (hourly)`** (`antigravity_2` Helium `high`, `freshSession: true`) — zero automations bound to Planning. Older notes: [archive](archive/session-handoff-archive.md#standing-notes-and-hand-off-details).

## Steps for each slice

Three threads per slice/repair ([Rule 14](engineering-practices.md#routing)) in a **self-propelled chain** ([Rule 13](engineering-practices.md#cost-and-size)):
- **1 Tests** (include a path table of every route to each requirement; when done, directly launch **2 Review** with `notifyOnCompletion: false`)
- **2 Review** (fresh diff-first `Neon high` for UI / Opus `medium`/`high` for Gemini; check path table first; if `CHANGES_REQUIRED`, send directly to **1 Tests**; if `FREEZE_READY`, merge to local `main`, update this file, and directly launch **4 Build** with `notifyOnCompletion: false`)
- **3 Fix** (same **1 Tests** thread, `freshContext: true` if >150k Antigravity / >250k Claude; when done, send directly back to **2 Review** or merge per Rule 13)
- **4 Build** (clean worktree from `FREEZE_SHA`, product files only, `tests/check-frozen.sh FREEZE_SHA`; when done, send directly to **2/5 Review** with `notifyOnCompletion: false`)
- **5 Check** (same review thread at `high`, `freshContext: true` if >150k/250k, diff-first: verify `check-frozen.sh FREEZE_SHA`, if `CHANGES_REQUIRED` send directly to **4 Build**; if `APPROVE_FOR_MERGE`, merge to local `main`, settle the slice's threads, update this file, and directly launch the next slice's **1 Tests**!).

Run `python3 /home/debrato/Projects/OpenUsage/.tools/burn-gate.py --launch PROVIDER [--heavy]` before every launch/send ([Rule 12](engineering-practices.md#cost-and-size)). Heavy builds: at most **one** lock request per thread (`flock -o -w 3600 -E 75 /home/debrato/Projects/OpenUsage/.tools/heavy.lock bash -c 'a && b && c'`, stop queued requests before turn end) + `CARGO_BUILD_JOBS=4` ([recipe](archive/session-handoff-archive.md#heavy-checks)).

<a id="heavy-checks"></a><a id="refresh-repairs"></a><a id="page-repairs"></a><a id="instruction-review-22-december"></a><a id="brief-for-the-test-sessions"></a>Archived: [heavy checks](archive/session-handoff-archive.md#heavy-checks) · [refresh repairs](archive/session-handoff-archive.md#refresh-repairs) · [page repairs](archive/session-handoff-archive.md#page-repairs) · [instruction review](archive/session-handoff-archive.md#instruction-review-22-december) · [test brief](archive/session-handoff-archive.md#brief-for-the-test-sessions).
