# OpenUsage session handoff

Live step and slice workflow. Archive (heavy checks, build rules, finished repairs, instruction review, test brief, CI notes): [archive/session-handoff-archive.md](archive/session-handoff-archive.md).

## Next step

**Launch before 31 December (owner, 29 December, [SC-073](srs-clarifications.md#sc-073-launch-before-31-december-and-the-largest-history)).** No loss of quality or function. Two tracks run side by side, because one after the other does not fit the date:

- **Design** (Slice 5, Opus): `Design Prototype to Real Second` on `design-p4-parity`. It starts from `docs/design-handoff.md` there and closes the rows of [Design requirements](design-requirements.md).
- **Lost functions** (Opus high, started by the owner's request of 29 December): `Bring back the lost functions` on `restore-lost-functions`, from `design-p4-parity`. Accounts, Plans, Export, Backup, Rank and Version of [the list](design-requirements.md#functions-to-bring-back). Design does Overview, Share and Consent. Design merges it. The first landing on `main` waits for both.
- **Backend** (Astra, Codex limit resets at 04:54 IST on 29 December): the packages below, in this order, one at a time. The hourly check starts the first unowned one.

| # | Package | Starts from |
|---|---|---|
| B1 | **Integration.** One branch `launch-integration-29` from local `main`, in its own worktree. Merge the committed head of `design-p4-parity`, then the approved repairs, then run the combined checks. Astra Medium | v33 `bb756413`, chooser `44144a15`, backup cap `5461da17`, restore `b67738f3`, compressed logs `a73ec5b2` with pin `b52d9954`. A trial merge of Design had conflicts in `report.rs`, `runner.rs`, `checkpoint.rs`, `lib.rs`, `restore_state.rs`, `desktop/src-tauri/src/local_logs.rs`, `packaging/ccusage-build.json` and two documents. Keep the repairs of `main` and its compressed reader |
| B2 | **Missing features.** What the design needs and the backend lacks, one thread for each | [Decisions](design-requirements.md#what-the-backend-lacked-and-the-decision). Files and data for each one: private `.recovery/missing-features-20261229.md`. Hours for each model and Codex hours start after B1. The Rank share card belongs to Design. The public profile read (tool split and days of another person) starts now on `rank-public-profile` from `main`: Helium writes the tests, Astra reviews them, another Helium thread builds. When Codex is at its limit, one Opus 5.6 high thread may build here, within the limit of two |
| B3 | **Sign-in.** A cancelled or expired Copilot sign-in still connects, and a failed save leaves its key | Review of `1d3e9151` |
| B4 | **Consent.** Withdrawal, saved choices, upload retry after withdrawal | `9dbab3b9`, `500f7674` |
| B5 | **Numbers.** Exact cost, time zones, prices, old Codex counters. Prices include [cache savings](task-queue.md#current-model-prices): its own list in `usage_evidence.rs` still has five old models, so every current model shows Unavailable | `458e9a81`, `f3fb00cb`, `c31f2e8b`, `e1cde584`, `7686a372`, `62ff80fe` |
| B6 | **Estimates by account and project.** Use the scanner's own result with its fast-mode price. Do not calculate it a second time | SC-071, `c22d4da3` |
| B7 | **Speed and memory.** Grouped ranges, saved projects, and memory within OU-NFR-017 | `725829bc`, `b54ae67a`, DR-07 |
| B8 | **Release checks.** Packages, uninstall, licences, privacy page and terms, power loss (AT-50). Also the tests that disappeared on 11 and 14 December (`1b7f3fc1`, `a6d64f06`, `20f39e1e`, list in `.recovery/history-check-20261229.md`): the test owner names the case that covers each one now, or writes it. The four on the encryption key and recovery come first | Slice 4 list, R1 to R17 |

**Less process until the launch.** A package has one test owner, one builder and one independent review, not one set for each defect. Frozen tests, the independent review, secret checks and the merged checks stay. No optional probes. Report in the final message of the thread and change one line here, without separate status commits. A step that touches the design branch is agreed with the design thread first. Landing on `main` needs green combined checks. `chain-step.py merge` also refuses a branch whose screens lost something that `main` has (`scripts/lost-functions.py main HEAD`). A name may go only through a line in `scripts/removed-functions.txt` on `main`, written by the reviewer: the new place, or the owner's decision. `main` was pushed on 29 December with the owner's yes, limit percentages included.

Kept for B5: the owner answered both questions of the test owner of `62ff80fe` with "follow the best practice of competitors". The analysis (`mcp:launch:6f7ca1f1`) recommends to treat ambiguous old zeros as unknown without overwriting the stored rows, and to keep the separate input count when cache writes are missing.

### Passing work on

[Rules 12 to 14](engineering-practices.md#cost-and-size) say how. The packages above are the live state: change the line of a package when its owner, head or blocker changes. The evidence behind each commit is in the [archive](archive/session-handoff-archive.md#slice-1-checkpoint-28-december) and the [queue](task-queue.md#five-remaining-slices): find it with `rg -n <commit> docs`.

`python3 tools/brief.py` prints this section from local `main`, also in a worktree. Add `dispatch` for the routing, or `work SC-048` for requirement text.

**Hourly check.** Compare the packages with threads that are running, failed or interrupted. Start a package that nobody owns from its last commit, one at a time. If all is well, stop without a commit.

### Earlier handoffs

[Earlier assignments, evidence and the 25 December state table](archive/session-handoff-through-27-dec.md). Search by repair ID or commit when an unresolved dependency needs it. Current ownership above takes precedence.

## Steps for each slice

Three threads, five steps, under [Rules 12 to 14](engineering-practices.md#cost-and-size). Each step starts the next one directly.

- **1 Tests.** Write the acceptance tests from the SRS with a path table of every route to each requirement. Next: 2.
- **2 Review** (read-only, other vendor). Check the path table first, then `BASE..HEAD` and the author's exit codes. Don't rerun green suites. `CHANGES_REQUIRED` goes to 3, `FREEZE_READY` to 4.
- **3 Fix** (the tests thread). Correct the findings and commit. No second review round, except for a post-freeze SC-048 correction. Next: 4.
- **4 Build** (clean worktree from `FREEZE_SHA`). Product files only. Run `bash tests/check-frozen.sh FREEZE_SHA`. Next: 5.
- **5 Check** (read-only, other vendor than the builder). Read the product diff and the whole files it needs, and verify `check-frozen.sh FREEZE_SHA`. `CHANGES_REQUIRED` goes to 4. `APPROVE_FOR_MERGE` goes to integration: merge with `.tools/chain-step.py`, verify merged `main`, and settle the threads of the slice.

<a id="heavy-checks"></a><a id="refresh-repairs"></a><a id="page-repairs"></a><a id="instruction-review-22-december"></a><a id="brief-for-the-test-sessions"></a>Archived: [heavy checks](archive/session-handoff-archive.md#heavy-checks) · [refresh repairs](archive/session-handoff-archive.md#refresh-repairs) · [page repairs](archive/session-handoff-archive.md#page-repairs) · [instruction review](archive/session-handoff-archive.md#instruction-review-22-december) · [test brief](archive/session-handoff-archive.md#brief-for-the-test-sessions).
