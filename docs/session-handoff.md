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
| `6b · tests` (widgets, tray, app icon, presentation mode) | DONE (local merge, **HOLD push**) | `1864b125` (`main`, merged `56b643bc`) | settled | — | `SC-048` `bbb97f94` approved by Opus `high`; addendum items 1–6 in `56b643bc`. **Do NOT push `main`** until `6b · build` lands (`tray-journey.mjs:109` asserts `Refresh now` absent) |
| `6b · build` (widgets, tray, app icon, presentation mode) | DONE (local merge, **HOLD push**) | `b6d549c3` (`main`, merged `aa5eaa69`) | settled | — | Verified green (`typecheck`, `build`, `contract` 0 skipped, `build:web`, `test:web` 60/60, `desktop` 208+14+8 ok, `storage` 14/14 binaries ok). **Do NOT push `main`** until `6b · test-fixes` merges & verifies green |
| `6b · test-fixes` (defects A, B, C) | READY_FOR_REVIEW (verifying native) | `5962229e` (`slice6b-test-fixes`, base `b6d549c3`) | `mcp:a2da6a32-1345-4bbd-aa2f-c916c16580cf` (`antigravity_2` Helium `xhigh`) | `codex` slot (`8 web · tests` running) + `native-slice6b-surfaces` rerun | `slice6b-build/desktop/renderer` (20/20) & `tray-journey` PASS on `0ccb6048`; cross-vendor **Astra 6.3 `medium`** `SC-048` review once `codex` frees → merge, verify & push `main` |
| `8 web · tests` (public web profile & sharing UI) | RUNNING | `2b0b77c4` (`slice8-web-tests`) | `mcp:e26b61c7-80a3-4907-b44b-a2da42362808` (`codex` `gpt-6.3-astra` `medium`) | — | Path table + public-data privacy invariants + `field.ts` standalone → `Neon high` Step 2 review → `8 web · build` (`Opus 5.6 high`, once `6b` pushed & `Claude 5h < 90%`) |
| `10b` (final polish + public profile panel) | BLOCKED | — | new (`codex` `gpt-6.3-astra` `medium` tests / `Neon high` review / `Opus 5.6 high` build) | `8 web` tests done (for tests) / `8 web` merged (for build) | Extends frozen 10a specs → `10b` merge → `Slice 9` qualification |
| `Slice 9` (release qualification & owner 7-account test) | BLOCKED | — | `Astra 6.3 medium` + Helium `xhigh` checks/evidence + fresh `Astra medium` / `Neon high` CodexBar review (`Opus high` only if UI fixes) | `10b` merged+verified on `main` | Includes deferred `OU-UI-035` → `AT-136`; Sunday 19:00 IST owner test → 22:00 IST launch (owner explicit yes) |
| `tooling-fix9-eng-logs` + `recharts` lockfile cleanup | DEFERRED | `845623d2` (`tooling-fix9-eng-logs`) | worktree preserved | Post-launch (zero Claude spend on maintenance before Sunday!) | Review & merge after launch |

### Active Step Details & Preserved Scope

1. **`6b · build` (`b6d549c3` on local `main`, merged `aa5eaa69`, verified green) → `6b · test-fixes` (`0ccb6048` on `slice6b-test-fixes`, `mcp:a2da6a32-1345-4bbd-aa2f-c916c16580cf`):**
   - `6b · build` post-merge verification passed (`typecheck`, `build`, `contract` 0 skipped, `build:web`, `test:web` 60/60, `openusage-desktop` 208+14+8 ok, `openusage-storage` 14/14 binaries ok). `6b · build` and `6b · build-review` are settled.
   - `6b · test-fixes` (`antigravity_2` Helium `xhigh`) fixed confirmed frozen-test defects **A**, **B**, and **C** in `5962229e` (5 test/runner files, `+30/-20`, zero product edits). On `0ccb6048`: `slice6b-build`, `slice6b-desktop` (8/8), `slice6b-renderer` (20/20), `native-build`, `cli-native-build`, and `native-tray-journey` all PASS; `native=slice6b-surfaces` is rerunning on `5962229e` after aligning `projectPath` with `OPENUSAGE_NATIVE_LOG_HOME`. Waiting for `codex` slot (`8 web · tests`) for cross-vendor **Astra 6.3 `medium`** `SC-048` review (Rule 14: Helium cannot be reviewed by Neon).
2. **Push hold:** `origin/main` is at `bab4762c` (all green). Local `main` is ahead at `b6d549c3` (+ docs); **do NOT push** until `6b · test-fixes` is reviewed, merged, and verified green.
3. **Next:** `8 web · tests` (`mcp:e26b61c7-80a3-4907-b44b-a2da42362808`, `codex` · `gpt-6.3-astra` `medium`) is running in parallel on `slice8-web-tests` → `Neon high` Step 2 review → `8 web · build` (`Opus 5.6 high`, once `6b` verified & pushed and `Claude 5h < 90%`) → `10b` → `Slice 9`. Target: `.tools/machine-prototypes/source-4/*`.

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
