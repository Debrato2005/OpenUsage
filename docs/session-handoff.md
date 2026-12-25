# OpenUsage session handoff

Live step and slice workflow. Archive (heavy checks, build rules, finished repairs, instruction review, test brief, CI notes): [archive/session-handoff-archive.md](archive/session-handoff-archive.md).

## Next step

**Hybrid self-propelled chain (Rules 12–14; Prototype 4 target; nothing postponed).** At most **1 `RUNNING` row per pool** (`1` Claude UI-only + `1` Neon read-only review-only + Helium on `antigravity_2`/`antigravity`). Workers hand off **immediately** (`notifyOnCompletion: false`, NEVER waking Planning). **`Chain check` (Helium) is the single serialized writer to `main`** via `.tools/chain-step.py` (`.tools/main-merge.lock`): it merges approved branches, runs post-merge verification, updates this table, checks `chain-step.py gate` (`five_hour < 90%`) before Claude launches, pushes `main` via `chain-step.py push-check` when complete and green, and launches the next ready row.
- **Implementers** commit product files only; **Neon reviewers** stay strictly read-only. Neither edits `main` or this file.
- **Two-prerequisite steps** (e.g. `6b · build`, `8 web · build`): **ONLY `Chain check` launches them**, after both prerequisites are `DONE` on `main`.
- **Safe pipelining (owner, 25 December):** `6b · tests` runs now on Helium `xhigh` in parallel with `10a-3 · build` (unmerged until `10a-3` lands and pushes). For Claude test slices (`8 web · tests` → `10b · tests`), start Step 1 tests once the current build reaches review (max 1 running Claude step), and wait for the current slice's merge + post-merge verification before starting the next build.

### Active State Table (25 Dec 2026)

| Step | State | SHA / Branch | Thread | Waits for | Next |
|---|---|---|---|---|---|
| Lane 1 + `10a-2` + `10a-3 · tests` | DONE | `9c9dbd5e` (`main`) | settled | — | Lane 1 (`ffe8af88`), `10a-3 · tests` (`8ecdea69`), `10a-2` (`9c9dbd5e`, 300/300 Playwright + 60/60 web) all merged & verified |
| `10a-3 · build` (Accounts, Rank, Settings, sign-in/restore) | RUNNING | `9c9dbd5e` (`slice10a-3-build`) | `mcp:launch:33471e66c69e0835a9643c5755bd715550cd3c42b32c549cadffe105605c5291` (`Opus 5.6 xhigh`) | — | Hand off directly to `10a-3 · review` (`mcp:launch:40d8a2fcb634c14a85c80e2fed1c9a6dac5197a395b8d25adcb7cb2c83b2d7c5`, Neon `high`) → immediate `Chain check` wakeup |
| `OU-REL-009` pre-push backend fix (`storage`/`cli`) | READY_FOR_REVIEW | `732d4b1c` (`ou-rel-009-fix`, base `9c9dbd5e`) | `mcp:launch:9a71ebc345f145e47cad19c743083454aa44afacdd1aaa34d428e0d4cde9f2a0` (`antigravity_2` Helium `high`, completed) | `10a-3 · build` reaches review (first Claude slot; `10a-3` fixes take priority if any) | Opus `medium` read-only review (`+55/-14`, `check-frozen.sh 9c9dbd5e` exit 0, 830/830 Rust tests green) → merge to `main` (hold `main` push until `10a-3` lands, since `main` already holds `10a-3 · tests`) |
| `6b · tests` (widgets, tray, app icon, presentation mode) | RUNNING | `ab56c798` (`slice6b-tests`) | `mcp:launch:21b02ea072bfdccaf2a65895aacf97f4740f186acf2b15135cc2d932e36d1bca` (`antigravity_2` Helium `xhigh`, worktree `slice6b-tests`) | Runs now in parallel with `10a-3 · build` (one late short heavy-lock hold; keep unmerged until `10a-3` merges & pushes) | Opus `high` review (`6b · review`, after `OU-REL-009` review) → `6b · build` (`Opus 5.6 high`) → Neon `high` Step 5 check (`6b · build-review`, 4th thread for cross-vendor rule) |
| `8 web` (public web profile & sharing UI) | BLOCKED | — | new (`Opus 5.6 high` tests / `high` build, Neon `high` review) | `6b · build` reaches review (tests) / `6b` merged (build) | Keep `desktop/src/stage/field.ts` standalone (`Field` has zero imports); Opus `high` tests protect public-data privacy invariants → `8 web` merge → `10b` |
| `10b` (final polish + public profile panel) | BLOCKED | — | new (`Opus 5.6 medium` tests / `high` build, Neon `high` review) | `8 web` reaches review (tests) / `8 web` merged (build) | Extends frozen 10a specs → `10b` merge → `Slice 9` qualification |
| `Slice 9` (release qualification & owner 7-account test) | BLOCKED | — | Helium `xhigh` checks + Neon `high` CodexBar review + Opus `high` evidence check | `10b` merged+verified on `main` | Includes deferred `OU-UI-035` → `AT-136`; Sunday 19:00 IST owner test → 22:00 IST launch (owner explicit yes) |
| `tooling-fix9-eng-logs` + `recharts` lockfile cleanup | DEFERRED | `845623d2` (`tooling-fix9-eng-logs`) | worktree preserved | Post-launch (zero Claude spend on maintenance before Sunday!) | Review & merge after launch |

### Active Step Details & Preserved Scope

1. **`10a-3 · build` (running on `slice10a-3-build` from `9c9dbd5e`, `mcp:launch:33471e66...`):**
   - **Full preserved scope:** **Accounts, Rank, Settings, sign-in and restore** assembled strictly from `10a-2`'s shared Prototype 4 hardware pieces (`.tools/machine-prototypes/source-4/*`, never bundled HTML, never commit prototype files or real-usage screenshots) **+ B4 Accounts Offline state + `profiles.tsx:177-183` narrow-resize `inert`/focus fix + Slice 9 UI/copy gaps + Settings export/MCP controls (AT-148 / OU-UI-011)** + side-by-side synthetic screenshot self-check before review.
   - Model: `claudeAgent` · `claude-opus-5-6` (`effort: xhigh`). Read-only review on `10a-3 · review` (`40d8a2fc...`, `antigravity_3` Neon `high`), which wakes `Chain check` immediately on `APPROVE_FOR_MERGE`.
2. **`6b · tests` (Helium `xhigh` on `antigravity_2`, parallel now):**
   - Scope: Floating widget, Plasma 6 widget, tray panel, icon-only, `OU-PORT-003–006`, `OU-UI-026`, `OU-PROJ-001–004` presentation mode, notification snooze & test, preview sample states, pace on each surface and its settings (`SC-049`), first-release compact surface rules (`SC-050`: no account controls or refresh button; tray keeps Open dashboard & Quit), `AT-151`. Must include a full **path table**. Keep unmerged until `10a-3` lands and pushes.
3. **Next after `10a-3`:** **`OU-REL-009` Opus `medium` review → `6b · tests` Opus `high` review → `6b · build` → `8 web` → `10b` → `Slice 9` release qualification**. Target: `.tools/machine-prototypes/source-4/*`.

**Stop conditions, schedules & CI:** Stop only when no Rule 14 model is available or owner pauses; reversible questions never stop the chain ([Rule 14](engineering-practices.md#routing)). Active automations: **`Chain check (hourly)`** (`antigravity_2` Helium `high`, `freshSession: true`) + **`Chain check · backup (hourly · agy1)`** (`antigravity` Helium `high`, `freshSession: true`, failover) — zero automations bound to Planning. Older notes: [archive](archive/session-handoff-archive.md#standing-notes-and-hand-off-details).

## Steps for each slice

Three threads per slice/repair (four when Helium writes tests and Opus builds, e.g. `6b` — cross-vendor rule, [Rule 14](engineering-practices.md#routing)) in the **hybrid self-propelled chain** ([Rule 13](engineering-practices.md#cost-and-size)). **Instant wakeup:** whenever a step reaches `FREEZE_READY`, completed Step 3 `Fix`, or `APPROVE_FOR_MERGE`, send a 1-line `t3_thread_send` (`freshContext: true`, `mode: "queue"`) immediately to `Chain check (hourly)` (`thread:project:f32982e8-942a-45a3-9f4d-3952c31e0bf8:402bf5f2-1e5d-4cbc-85bd-1ab56244909e`; backup `mcp:launch:c3fc337aa37b668e7aac76bf2d9968cf340f5c9f2c17b0c52f0e2bad34e4faa6`):
- **1 Tests** (path table of every route to each requirement → directly launch **2 Review** with `notifyOnCompletion: false`, or wake `Chain check` if target pool is busy)
- **2 Review** (read-only `Neon high` for Opus / Opus `high` for Helium `6b`; check path table first; `CHANGES_REQUIRED` → directly send to **1 Tests**; `FREEZE_READY` → instant wakeup to `Chain check`)
- **3 Fix** (same **1 Tests** thread, `freshContext: true` if large/idle >60m; commit fixes → instant wakeup to `Chain check`; Rule 13: no 2nd review round unless post-freeze `SC-048`)
- **4 Build** (clean worktree from `FREEZE_SHA`, product files only, `tests/check-frozen.sh FREEZE_SHA` → directly send to **5 Check**)
- **5 Check** (read-only `Neon high` for Opus builds, incremental diff + whole files as needed; verify `check-frozen.sh FREEZE_SHA`; `CHANGES_REQUIRED` → **4 Build**; `APPROVE_FOR_MERGE` → instant wakeup to `Chain check` to merge via `.tools/chain-step.py`, verify merged `main`, settle slice threads, push when complete and green, and launch next ready row).

For locks, quiet logs, and Claude `5h < 90%` gating via `.tools/chain-step.py`, see [Rule 12](engineering-practices.md#cost-and-size) and [heavy checks](archive/session-handoff-archive.md#heavy-checks).

<a id="heavy-checks"></a><a id="refresh-repairs"></a><a id="page-repairs"></a><a id="instruction-review-22-december"></a><a id="brief-for-the-test-sessions"></a>Archived: [heavy checks](archive/session-handoff-archive.md#heavy-checks) · [refresh repairs](archive/session-handoff-archive.md#refresh-repairs) · [page repairs](archive/session-handoff-archive.md#page-repairs) · [instruction review](archive/session-handoff-archive.md#instruction-review-22-december) · [test brief](archive/session-handoff-archive.md#brief-for-the-test-sessions).
