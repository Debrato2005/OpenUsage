# OpenUsage session handoff

Live step and slice workflow. Archive (heavy checks, build rules, finished repairs, instruction review, test brief, CI notes): [archive/session-handoff-archive.md](archive/session-handoff-archive.md).

## Next step

**Owner hold, 28 December.** Only Codex investigation and optimization may start. Both hourly checks and both pending Astra reset jobs are paused until the owner says resume. No product successors, recovery wakes or deadline dispatch. Preserve existing work. On release, reconcile live ownership and pending reviews before restoring automation. Revalidate expired reset jobs instead of replaying them. See [quota follow-up](task-queue.md#codex-quota-follow-up) and the [launch gate](#launch-gate).

### Briefs

Run `python3 tools/brief.py` from the main checkout with one mode below. In worktrees use the absolute path to main’s helper. If unavailable or incomplete, read the affected sections on local main. Output describes committed state only. A hold overrides all modes.

- Planning uses `status` for the checkpoint, then `status --since SHA` with the last unfiltered result in the same conversation. For a live update compare current runs once and inspect only changed or unresolved results. Leave routine dispatch to the worker or Chain check. When taking over explicitly, identify the transition and reconcile existing ownership first.
- Send workers the assignment, base..head, evidence, next action, fallback and one lookup such as `work SC-048 --topic 'Backup repair'`. Omit the topic for cross-cutting work. Batch IDs and related cases. Follow any lookup cuts or missing references to source. Read full requirements and diffs as needed.
- Use `dispatch` immediately before launch or continuation for the checkpoint, gate and current routing in one read. Use `recovery` for the hourly check. Neither command checks live ownership or authorizes action.

### Launch gate

Apply [Rule 12](engineering-practices.md#cost-and-size) at each handoff.

- **Launch gate for every start or continuation, including scheduled recovery.** Read the top of [Next step](session-handoff.md#next-step) on local main first. An owner hold overrides deadlines, retries and automatic succession. Check current routing and live runs including queued, starting, waiting and delegated work. Count each occupied slot once. Match repair, step and head against active and completed work. Reuse existing evidence. If ownership is unclear, reconcile it before dispatch. The Claude gate in Rule 12 cannot measure Codex. Use current provider quota when available. Never infer a fresh allowance from a new thread, a reset timestamp or a missing reading.
- **One dispatch per transition.** The designated worker owns a direct handoff. For coordinator-only actions or blocked handoffs transfer ownership once to Chain check. Never both start a successor and request that start from a coordinator. Recovery checks fill only unowned gaps. Group related probes that share a setup in one investigation and report all paths together. Preserve separate test, build and independent review roles.
- **Keep focused work together.** Collect related cases against the same head in one run, including every required path. Keep a warm session for an unfinished step. Before a large or idle retry, preserve the branch, base and head, uncommitted changes, checks and exits, evidence paths, blockers and next action in the live assignment. After an account change or likely cold restart, use that checkpoint with `freshContext: true` in the same thread once it is sufficient to recover. Verify the worktree before continuing. Never clear the only copy of a decision or an unfinished result.

### Chain check

- **Immediate handoff.** For integration or blocked dispatch, queue one fresh turn on the responsible coordinator (`mode: "queue"`, `freshContext: true`). Send the repair, step, base..head, verdict, evidence location, next action and fallback. Include any decision missing from the checkpoint. The coordinator handles that transition and its dependencies. Keep Planning out of routine handoffs.
- **Hourly recovery.** Compare the live checkpoint with active runs and failed or interrupted assignments in this slice. Match replacements and preserved work before retrying. Use run status and head first, then the latest result or changed activity for unresolved cases. Read full evidence whenever needed. If nothing needs action, return once without a status commit. Never poll.
- **Failover.** Check the primary's latest run. If it is active, leave it in charge. If it succeeded within 55 minutes and no work is stranded, exit. Otherwise recover only unowned work. Recheck ownership immediately before starting a successor, verify the actual start once and preserve the result. For a known reset reuse one wake. A reset does not resolve a login failure.
- **Scope.** Follow local main Rules 8 and 12–14, the current slice and the steps below. Preserve the existing worker roles, independent reviews, frozen tests, heavy lock and serialized merge with integrated checks. Update the checkpoint when ownership, evidence or a decision changes. Look up other history by repair or commit as needed.

### Slice 1 checkpoint

**Active slice: 1 of 5 — Local data and recovery.** [Scope, order and exit checks](task-queue.md#five-remaining-slices). This supersedes all older dispatch instructions. Only advance when the coordinator records independent acceptance and passing integrated checks for this whole slice. The original SRS numbers and repair IDs are separate.

**28 Dec 02:42 IST · Two-hour target for Slice 1.** At 04:42 IST assess integrated fixes and remaining release blockers against the existing acceptance checks. Focus on closing confirmed defects. Avoid speculative probes, extra scope and duplicate test runs. Keep the five-slice order and all mandatory checks. The deadline cannot establish acceptance.

- **Backup repair.** At 02:47 IST Astra stopped on quota before edits on `fix-backup-limit-28`. Helium High completed `finish-backup-limit-28` at `361fd896..5461da17` during the hold. Do not restart either job. After release check for an existing handoff before independent Astra Medium review and integration. The 07:07 IST wake is paused.
- Helium High on `recheck-cache-28` approved all seven findings in `af1a4ea7..97e71209`. Verify integration before closing #5. Next repair is discovery #7.

**28 Dec 02:14 IST · Two worker limit.** One repair or test owner and one independent review or investigation. Prioritize repairs and review over new probes. Settle completed Slice 1 threads while retaining worktrees, evidence and outstanding issues. Reopen original test owners when needed. Confirm live status, including replacement checkouts, before recovering interrupted tasks.

- **Cache #5.** `finish-cache-28` recovered the product edits from `repair-cache-review-27` at refrozen `af1a4ea7`. Committed at `97e71209`. Linux private synthetic checks passed (20 cache, 208 desktop, 2 hygiene, 209 storage, two ignored). Independent recheck passed. Never restart the superseded checkout.
- **Discovery #7.** `7b4a6dc1` preserves approved shared-root change and coverage. No exit logs survived for the seven suites. Resolve renamed symlink overrides and Goose layout/precedence review findings before final combined run.
- **Tests and recovery.** Chooser Step 3 `ab654725` and v33 Step 3 `70b319c0` need corrected runtime baselines. Restore revisions Step 3 committed at `31762562` on `test-restore-revisions-27`. Verify corrected runtime baseline. Initializer evidence `bbbccc6a` approved separately. Reviews requested corrections to compressed cache `64313994` and Claude scanner `8ac4357a`. No compressed product approval. Preserve migration and Design integration holds.

- **Backup list.** Step 2 requested proof that `361fd896` runs under umask 022 with explicit private permissions. Rebuilt that exact head. Setup passed and both overflow assertions reproduced on Linux synthetic data (exit 101, `/var/tmp/ou-cap.X51W4ctw/test.log`). No test changes needed to resolve that blocker. Retain optional hardening suggestions separately. Freeze at `361fd896`. Reuse the pinned setup. Verify the repair preserves the picked entry and caps the combined list with accurate truncation.
- **Compressed evidence.** Helium High began independent review of scanner and desktop tests `0b0f6de8..c669420b` on `review-compressed-suites-28`. Astra Medium completed the read-only storage trace on `trace-counter-storage-28` at `c669420b`. See the [queue](task-queue.md#five-remaining-slices). Claude authentication remains blocked. Prior Linux synthetic baselines showed 1 pass and 13 failures for restore and 1 pass and 5 failures for compressed cache. Non-UTC damage flags propagated across files. Keep Rule 8 and publishing holds.
- **Later slices.** 2 accounts, consent and sync → 3 usage and cost accuracy → 4 performance and release engineering → 5 Claude UI and final acceptance. Preserve pending tests and worktrees, including `725829bc` (grouped range, 3 pass / 1 expected perf fail: 800→55,449 VM steps) and `b54ae67a` (saved projects, 196→48,076 bundled SQLCipher VM steps; exact/revoke/regrant passed) for 4. No dispatch into later slices.

### Earlier handoffs

[Earlier assignments, evidence and the 25 December state table](archive/session-handoff-through-27-dec.md). Search by repair ID or commit when an unresolved dependency needs it. Current ownership above takes precedence.

## Steps for each slice

Use the three-thread workflow under [Rules 12–13](engineering-practices.md#cost-and-size). Apply the current routing exceptions. For a coordinator action below, send one concise result to the active Chain check coordinator. Check for an existing queued or running handoff first. Use the backup only when the primary cannot act.
- **1 Tests** (path table of every route to each requirement → directly launch **2 Review** with `notifyOnCompletion: false`, or wake `Chain check` if target pool is busy)
- **2 Review** (read-only cross-vendor: `Opus high` for Astra-written tests (queue if Opus is busy); `Astra medium` for Helium/Opus-written tests; check path table first; include 3-line focus note: *"Here are BASE..HEAD, the path table and the author's exit codes. Read the diff, then batch all whole-file reads into as few calls as possible. Don't rerun green suites. Report every finding at once. Aim to finish under 150k."* `CHANGES_REQUIRED` → directly send to **1 Tests**; `FREEZE_READY` → instant wakeup to `Chain check`)
- **3 Fix** (same **1 Tests** thread, `freshContext: true` if large/idle >60m; commit fixes → instant wakeup to `Chain check`; Rule 13: no 2nd review round unless post-freeze `SC-048`)
- **4 Build** (clean worktree from `FREEZE_SHA`, product files only, `tests/check-frozen.sh FREEZE_SHA` → directly send to **5 Check**)
- **5 Check** (read-only cross-vendor: choose by build author, using a separate reviewer who did not author the change. Astra 6.3 medium reviews Opus/Helium builds, Opus high reviews Astra builds (queue if Opus is busy); include the same 3-line focus note; incremental diff + whole files as needed; verify `check-frozen.sh FREEZE_SHA`; `CHANGES_REQUIRED` → **4 Build**; `APPROVE_FOR_MERGE` → instant wakeup to `Chain check` to merge via `.tools/chain-step.py`, verify merged `main`, settle slice threads, push when complete and green, and launch next ready row).

For locks, quiet logs, and Claude `5h < 90%` gating via `.tools/chain-step.py`, see [Rule 12](engineering-practices.md#cost-and-size) and [heavy checks](archive/session-handoff-archive.md#heavy-checks).

<a id="heavy-checks"></a><a id="refresh-repairs"></a><a id="page-repairs"></a><a id="instruction-review-22-december"></a><a id="brief-for-the-test-sessions"></a>Archived: [heavy checks](archive/session-handoff-archive.md#heavy-checks) · [refresh repairs](archive/session-handoff-archive.md#refresh-repairs) · [page repairs](archive/session-handoff-archive.md#page-repairs) · [instruction review](archive/session-handoff-archive.md#instruction-review-22-december) · [test brief](archive/session-handoff-archive.md#brief-for-the-test-sessions).
