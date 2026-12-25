# OpenUsage session handoff

Live step and slice workflow. Archive (heavy checks, build rules, finished repairs, instruction review, test brief, CI notes): [archive/session-handoff-archive.md](archive/session-handoff-archive.md).

## Next step

**Hybrid self-propelled chain (Rules 12–14; Prototype 4 target; nothing postponed).** At most **1 `RUNNING` row per pool** (`1` Astra/Codex `gpt-6.3-astra` `medium`/`low` + `1` Claude UI-only + `1` Neon read-only review-only + Helium on `antigravity_2`/`antigravity`). Workers hand off **immediately** (`notifyOnCompletion: false`, NEVER waking Planning). **`Chain check` (Helium) is the single serialized writer to `main`** via `.tools/chain-step.py` (`.tools/main-merge.lock`): it merges approved branches, runs post-merge verification, updates this table, checks `chain-step.py gate` (`five_hour < 90%`) before Claude launches, pushes `main` via `chain-step.py push-check` when complete and green, and launches the next ready row.
- **Implementers** commit product files only; **Neon / Astra reviewers** stay strictly read-only. Neither edits `main` or this file.
- **Two-prerequisite steps** (e.g. `6b · build`, `8 web · build`): **ONLY `Chain check` launches them**, after both prerequisites are `DONE` on `main`.
- **Safe pipelining (owner, 25 December):** Step 1 tests (`8 web · tests` → `10b · tests`) now run on **Astra 6.3 Medium (`codex` · `gpt-6.3-astra`, `reasoningEffort: medium`)** without waiting on Claude, and may start as soon as the current build is in review or merged; wait for the current slice's merge + post-merge verification before starting the next UI build (`Opus 5.6 high`).

### Active State Table (25 Dec 2026)

| Step | State | SHA / Branch | Thread | Waits for | Next |
|---|---|---|---|---|---|
| Lane 1 + `10a-2` + `10a-3` + `OU-REL-009` | DONE (pushed) | `bab4762c` (`origin/main`) | settled | — | Pushed (`95446f29..bab4762c`, gitleaks clean); `OU-REL-009` (25/25 Rust binaries), `10a-3` (636/636 Chromium, 636/636 WebKit, 60/60 web, contract/typecheck/build green) |
| `6b · tests` + `6b · build` + `6b · test-fixes` | DONE (local merge `1618d85e`, **HOLD push**) | `1618d85e` (`main`) | settled | `8 web · build` | All `6b` checks green (`slice6b-build/desktop 8/8/renderer 20/20/tray-journey/native-slice6b-surfaces 56s`, `desktop` 208+14+8, `storage` 14/14, `SC-048` approved by Astra `medium`); push held with `8 web · tests` |
| `8 web · tests` (public web profile & sharing UI) | DONE (local merge `2f668e34`, **HOLD push**) | `2f668e34` (`main`, merged `8366e8f9`) | settled | — | `FREEZE_READY` from `Neon high`; `test:web` on `1618d85e` is `76 passed / 28 failed` (only the 7 new `Slice 8 web` tests × 4 projects awaiting `8 web · build`) — **do NOT push `main`** until `8 web · build` lands |
| `8 web · build` (public web profile & sharing UI) | DONE (local merge `85ff2259`, **HOLD push**) | `85ff2259` (`main`, merged `64513812`) | settled | `10b · build` | Verified green (`typecheck`, `build`, `build:web`, `test:web` 104/104, `leaderboard` 86/86, `private-sync` 8/8, affected renderer 181+1/182 WebKit flake rerun 2.7s) |
| `10b · tests` (final polish + public profile panel) | DONE (local merge `ed78d62c`, **HOLD push**) | `ed78d62c` (`main`, merged `495b6ad2`) | settled | — | `FREEZE_READY` from `Neon high` (R1–R3 closed, `SC-048` sign-off on `1a4a3ff9`); 2 expected failing contract tests for daily previews awaiting `10b · build` |
| `10b · build` (final polish + public profile panel) | RUNNING | `85ff2259` (`slice10b-build`) | `mcp:1744cce2-bbdf-454c-a7a4-b9824dafc726` (`Opus 5.6 high`) | — (`Claude 5h 20% -> GO`) | `SC-069` daily preview + `AT-85` + `OU-UI-035`/`AT-136` + Prototype 4 parity → `Neon high` Step 5 review → merge, verify & **push `main`** → `Slice 9` |
| `Slice 9` (release qualification & owner 7-account test) | BLOCKED | — | `Astra 6.3 medium` + Helium `xhigh` checks/evidence + fresh `Astra medium` / `Neon high` CodexBar review (`Opus high` only if UI fixes) | `10b` merged+verified on `main` | Includes deferred `OU-UI-035` → `AT-136`; Sunday 19:00 IST owner test → 22:00 IST launch (owner explicit yes) |
| `tooling-fix9-eng-logs` + `recharts` lockfile cleanup | DEFERRED | `845623d2` (`tooling-fix9-eng-logs`) | worktree preserved | Post-launch (zero Claude spend on maintenance before Sunday!) | Review & merge after launch |

### Active Step Details & Preserved Scope

1. **`6b` COMPLETE (`1618d85e` on local `main`):** `6b · tests`, `6b · build` (`b6d549c3`), and `6b · test-fixes` (`5962229e`, `SC-048` approved by Astra `medium`) are all merged, verified green, and settled. (Note for Slice 9: out-of-scope callers `idle-budget.mjs:145` and `openusage-native-alert-fixture.rs:277` still assume `.recovery/tmp`.)
2. **`8 web` COMPLETE (`85ff2259` on local `main`, merged `64513812`, verified green):** `typecheck`, `build`, `build:web`, `test:web` (`104/104`), `test:leaderboard` (`86/86`), `private-sync` (`8/8`), affected renderer (`181/182` + `stage.spec.ts:133` WebKit rerun `1/1` in `2.7s`). Threads settled. **`10b · build` (`mcp:1744cce2-bbdf-454c-a7a4-b9824dafc726`, `Opus 5.6 high`)** is now RUNNING off `85ff2259` → hands off directly to read-only `Neon high` on `antigravity_3`.
3. **Push hold:** `origin/main` is at `bab4762c`. Hold `main` push until `10b · build` merges and verifies green (resolving the 2 expected failing `10b` contract tests for daily previews) — then push ALL of `6b` + `8 web` + `10b` to `origin/main` and start `Slice 9` qualification! Target: `.tools/machine-prototypes/source-4/*`.

**Stop conditions, schedules & CI:** Stop only when no Rule 14 model is available or owner pauses; reversible questions never stop the chain ([Rule 14](engineering-practices.md#routing)). Active automations: **`Chain check (hourly)`** (`antigravity_2` Helium `high`, `freshSession: true`) + **`Chain check · backup (hourly · agy1)`** (`antigravity` Helium `high`, `freshSession: true`, failover) — zero automations bound to Planning. Older notes: [archive](archive/session-handoff-archive.md#standing-notes-and-hand-off-details).

## Steps for each slice

Three threads per slice/repair (four when Helium writes tests and Opus builds, e.g. `6b` — cross-vendor rule, [Rule 14](engineering-practices.md#routing)) in the **hybrid self-propelled chain** ([Rule 13](engineering-practices.md#cost-and-size)). **Instant wakeup:** whenever a step reaches `FREEZE_READY`, completed Step 3 `Fix`, or `APPROVE_FOR_MERGE`, send a 1-line `t3_thread_send` (`freshContext: true`, `mode: "queue"`) immediately to `Chain check (hourly)` (`thread:project:f32982e8-942a-45a3-9f4d-3952c31e0bf8:402bf5f2-1e5d-4cbc-85bd-1ab56244909e`; backup `mcp:launch:c3fc337aa37b668e7aac76bf2d9968cf340f5c9f2c17b0c52f0e2bad34e4faa6`):
- **1 Tests** (path table of every route to each requirement → directly launch **2 Review** with `notifyOnCompletion: false`, or wake `Chain check` if target pool is busy)
- **2 Review** (read-only cross-vendor: `Neon high` for Astra-written tests; `Astra medium` for Helium-written tests; check path table first; `CHANGES_REQUIRED` → directly send to **1 Tests**; `FREEZE_READY` → instant wakeup to `Chain check`)
- **3 Fix** (same **1 Tests** thread, `freshContext: true` if large/idle >60m; commit fixes → instant wakeup to `Chain check`; Rule 13: no 2nd review round unless post-freeze `SC-048`)
- **4 Build** (clean worktree from `FREEZE_SHA`, product files only, `tests/check-frozen.sh FREEZE_SHA` → directly send to **5 Check**)
- **5 Check** (read-only cross-vendor: `Neon high` when Astra wrote tests, or `Astra medium` when Helium/Opus wrote tests; incremental diff + whole files as needed; verify `check-frozen.sh FREEZE_SHA`; `CHANGES_REQUIRED` → **4 Build**; `APPROVE_FOR_MERGE` → instant wakeup to `Chain check` to merge via `.tools/chain-step.py`, verify merged `main`, settle slice threads, push when complete and green, and launch next ready row).

For locks, quiet logs, and Claude `5h < 90%` gating via `.tools/chain-step.py`, see [Rule 12](engineering-practices.md#cost-and-size) and [heavy checks](archive/session-handoff-archive.md#heavy-checks).

<a id="heavy-checks"></a><a id="refresh-repairs"></a><a id="page-repairs"></a><a id="instruction-review-22-december"></a><a id="brief-for-the-test-sessions"></a>Archived: [heavy checks](archive/session-handoff-archive.md#heavy-checks) · [refresh repairs](archive/session-handoff-archive.md#refresh-repairs) · [page repairs](archive/session-handoff-archive.md#page-repairs) · [instruction review](archive/session-handoff-archive.md#instruction-review-22-december) · [test brief](archive/session-handoff-archive.md#brief-for-the-test-sessions).
