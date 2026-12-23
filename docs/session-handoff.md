# OpenUsage session handoff

This file holds the live step and the standing steps for each slice. Replace a finished step instead of adding below it. Its evidence goes to [implementation status](implementation-status.md) or a dated record in [reviews](reviews/). Evidence up to 22 December is in the [slice evidence record](reviews/2026-12-22-slice-evidence.md).

## Next step

**Slice 4 insights** ([queue item 3a](task-queue.md#priority-order)). The tests are frozen at `3f39a2db` on local `main`. It holds the cases that Astra accepted at `31ccfd0e`, the [red list](acceptance-traceability.md#december-23--slice-4-limit-insight-tests-frozen-at-31ccfd0e) and rule 13. No product code has changed yet. The trusted runner gives the same red list on `3f39a2db` (run `20261222T222217Z-3f39a2db8c15`).

**Now: the build.** Astra rejected `e5852956` with five findings, R1 to R5. Helium committed fixes at `371d6896` on `slice4-insights-build` and then ran out of quota. The Opus stand-in "Slice 4 insights · build (Opus)" (`mcp:launch:5b64684df171b7ecea7332e109a191aeaee2c91ade37be00f367580b5f016468`) finishes this step in the same worktree. Do not launch it again. Send new findings to that thread, not to the Helium thread (`mcp:launch:c0ea560fc0c39208be7cb00c76c91501c164cee8f89a0ad0ea32cb6b78ee2bc0`).

**Helium is out until about 19:30 on 27 December.** Until then its work goes to the stand-in in [rule 14](engineering-practices.md#routing), including the build of item 3a-1.

The first launch used these settings and this brief:

- Title "Slice 4 insights · build", `antigravity`, `gemini-helium`, `thought_level: xhigh`.
- `workspaceStrategy` worktree from local `main`, `startFromOrigin: false`, branch `slice4-insights-build`.
- Message: the brief below.

> **Goal.** Build [SC-056](srs-clarifications.md#sc-056-personal-usage-weather-and-launch-usability) items 1 to 3 with the rules of [SC-058](srs-clarifications.md#sc-058-pace-period-one-prediction-and-weather-votes): one pace whose period follows the window, one prediction for Left and Compare, Ghost Mode with more than nine windows, and Weather with an explanation before opt-in and votes for each real provider, plan and window. OU-FLEET-003, OU-INS-001 to OU-INS-006, AT-121, AT-152.
>
> **Read first.** AGENTS.md, the build rules in docs/session-handoff.md, SC-056, SC-058, the red list above and each SRS ID.
>
> **Files.** Product files only: `crates/openusage-storage/src/{pace.rs,quota.rs,workbench/}`, `desktop/src-tauri/src/{main.rs,weather.rs,workspace/workbench.rs,workspace/monitoring.rs,workspace/monitoring/virtual_time.rs}` and `desktop/src/workbench/`. Change another product file only when a red case needs it. Never change a test, fixture, clock value, evidence check, test command or CI file, including inline tests.
>
> **Test interface to build.** The header of `tests/native/weather-votes.mjs` defines it: in a `native-test` build, `setup` accounts keep their provider in storage, `renews` moves the reset on, a running synthetic account counts as live, and the workbench and the vote block follow the virtual clock.
>
> **Known in today's code.** Refresh readings saves a reading without changing `reading_revision`, so a vote sender that follows only that value misses it. Weather sends votes only when Left asks for shares, and always as Codex.
>
> **Commands.** One red case at a time with its own test command, under the shared lock (`flock -o -n -E 75 /home/debrato/Projects/OpenUsage/.tools/heavy.lock`; without `-o`, a program left over after a timeout keeps the lock). Then, for a commit: `bash /home/debrato/Projects/OpenUsage/tests/acceptance.sh --freeze 3f39a2db --candidate COMMIT slice4 native=weather-votes,roster`, `bun run test:contract` and `python3 scripts/engineering.py verify`. Run `limit-insights` from the build worktree ([command](../tests/native/README.md#limit-insights)), because it asks Git for the commit and the runner's copy has none.
>
> **Expected result.** Every red case passes, every other case still passes and `bash tests/check-frozen.sh 3f39a2db` passes. Commit each part locally with exact paths. No push.
>
> **Stop.** After three failed attempts at one defect, for an owner decision or for an SRS conflict. If a test looks wrong, report the SRS ID and a reproducer and go to the next case.
>
> **Hand over.** When the build is done, continue the review thread `mcp:launch:bab5a9e909c4cabcc5782d12fae4df6b04f16d427cf3bf2e796644ee5dacd7dc` once with `t3_thread_send`. Give it the branch, the last commit, the commands with their results and any test you think is wrong. Start no other thread.

**Then: the check.** Continue "Slice 4 insights · review" (`mcp:launch:bab5a9e909c4cabcc5782d12fae4df6b04f16d427cf3bf2e796644ee5dacd7dc`, Astra) with the build commit. It reviewed the tests. The tests thread is `mcp:launch:e245be391e7274ef3dbb509573d70892ce3ce764b00e929bdbb99507fefdc495`.

**Then: the follow-up**, [queue item 3a-1](task-queue.md#priority-order). The three questions of SC-058 are [answered](srs-clarifications.md#answers-23-december). The running build keeps the frozen tests at `3f39a2db`, so do not reject it for answer 2. After the merge, the review thread continues the tests thread with item 3a-1. Read the answers for the exact Left and Compare text.

**For the test owner, outside this slice.** `tests/renderer/activity-history.spec.ts:267` (narrow activity export) failed 10 of 15 Chromium runs on today's page code and none of 15 in WebKit. It times out while it waits for the consent box of the export form. Find out whether the page closes the form or the test acts too early: `bunx playwright test tests/renderer/activity-history.spec.ts:267 --repeat-each=15`.

Work on one queue item at a time (owner, 23 December). The Design thread makes mockups only and is separate from this chain.

The owner explicitly approved resuming the chain on 22 December. Apply [SC-056](srs-clarifications.md#sc-056-personal-usage-weather-and-launch-usability) in the assigned slices. Users should not have to tune internal calculations. Keep sharing and activity opt-in.

**Hand-off.** Read [rule 14](engineering-practices.md#routing) on local main for each new assignment. Route bounded performance investigations to Helium first and pass the evidence to the independent reviewer. At the end of a step, commit the work together with its update to this section, then hand over the next step. Each slice or repair has [three threads](#steps-for-each-slice): tests, review and build. Start each one once, as a new top-level thread with `t3_thread_launch`. The message is `next` unless rule 14 gives a brief. After that, continue the same thread with `t3_thread_send` and give it the commit and the findings. Never end a turn with findings that no thread has received. New slice work is titled "Slice N · tests", "Slice N · review" or "Slice N · build". A fix to work that was already accepted is titled "Repair · subject · tests" and so on, for example "Repair · Codex refresh · build", so it does not look like the slice restarted. A build uses `workspaceStrategy` worktree from local `main` (`startFromOrigin: false`). Other steps use the main checkout. Stop the chain only for an owner decision, an SRS conflict, three failed attempts at one defect, or when no model in rule 14 is available. If only one model is out, its stand-in takes the step. If a thread cannot launch, end the reply with "Next: write `next` in the THREAD thread." The owner can write `next` or any other prompt in any thread.

### Refresh repairs

All four items are accepted locally. See the [December 23 results](implementation-status.md#december-23--codex-refresh-accepted-locally) and [frozen cases](acceptance-traceability.md#december-22--refresh-repair-tests-frozen-at-1c0efc17). Whether Pause persists through restart remains open under SC-057.

**For the test owner** (SC-048). Run the unchanged native journeys in a clean checkout with the matching binaries and private homes.

- [collection.mjs:209](../tests/native/collection.mjs#L209) compares cached readings across restart. Pace evaluation time changes between calls on both builds (OU-FLEET-003). Monitoring also changes from running to stopped without a reviewed program on the candidate (SC-057). Check persisted values and assert runtime fields separately. Later steps remain unverified.
- [account-signout.mjs:98](../tests/native/account-signout.mjs#L98) rejects both local verifier binaries at its pinned digest before launching the app. Check the verifier provenance and pin under OU-ENG-013.
- The older removal mode of `monitoring` and `limit-insights` allow 45 and 60 seconds for a five-minute read. Manual approval alone in `first-account-read` should still leave monitoring stopped.

### Green baseline

Closed on 22 December at `787ae14b`. The remaining pricing and Compare repairs passed on 23 December. Three small gaps are older than the baseline and wait as [queue item 8a](task-queue.md#priority-order):

1. **Compare layout in a restore (OU-FLEET-001, OU-BACKUP-001).** A backup contains `roster_layout`, but a restore neither writes nor clears it. On a new computer the hidden accounts, their order and the direction are lost. On the same computer the current layout stays, also after going back to a checkpoint. `copy_activity_records` and the delete phase of `restore_apply.rs` both leave the table out. The archive format does not have to change.
2. **Export receipt.** The page accepts an unsafe numeric profile count (`desktop/src/contracts.ts:1979`). With `profileCount: Number.MAX_SAFE_INTEGER + 1` in the invalid changes of the export contract case, `bun run test:contract` reports a missing rejection. Native receipts use u32.
3. **Trusted runner (OU-ENG-013, AT-149).** `bash tests/acceptance.sh --freeze 523522cb --candidate 787ae14b native=restore-apply` builds the app and then fails with `git rev-parse HEAD: not a git repository`. The runner tests a copy without Git, and 36 native journey files call `rev-parse`. Until the test owner corrects it, run those journeys from a clean checkout of the candidate with the binaries in `.tools/build-target-candidate`.

Keep the AT-125 performance targets in Slice 7a per SC-056.

### Page repairs

Accepted locally on 23 December. See the [integrated results](implementation-status.md#december-23--page-repairs-accepted-locally). The original `page-repairs` branch remains intact.

**Slice 5d** covers OU-PROJ-001 to OU-PROJ-004, AT-142 and AT-143. A frozen consent journey expects project names before opt-in. Check it against OU-PROJ-001 and follow SC-048. SC-056 restores only measured Tokens/min and opt-in agent activity in Slice 5c.

## Instruction review, 22 December

Finished on 22 December 2026 in the thread "OpenUsage · instruction overhaul". The owner widened it during the run: the global instructions come first, they must not act as crutches, and Claude stops using ASD-STE100.

**What the sources say.** Measured results come first, opinion after.

| Source | Kind | What we used |
|---|---|---|
| [Getting the most out of Opus 5.6](https://claude.dev/blog/getting-the-most-out-of-opus-5-6/) (Addy Osmani) | Vendor tests and advice | Give the goal, the check and the limits, and leave the steps open. Run the tests for what changed once and the full suite once at the end. Check other agents' claims. Remove old terse-writing rules. |
| [Prompting Opus 5.6](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-opus-5-6), [Claude Code best practices](https://code.claude.com/docs/en/best-practices), [memory](https://code.claude.com/docs/en/memory) (passages) | Vendor guide | Write only what the model cannot find. Conflicting rules get picked arbitrarily. Put hard rules in hooks and CI. |
| [Unhobbling agent harnesses](https://claude.dev/blog/unhobbling-agent-harnesses/) | Measured, small benchmark | A verification ritual cost 23% more, a reviewer on every step 89% more and forced delegation 55% more, with no gain in accuracy. |
| [New rules of context engineering](https://claude.dev/blog/the-new-rules-of-context-engineering-for-claude-5-generation-models/) | Measured by the vendor | Over 80% of the Claude Code system prompt went with no measured loss. |
| [Four CLAUDE.md setups, 90 runs](https://ayautomate.com/blog/delete-claude-md-benchmark) | Measured by an agency on Opus 5.5, small Python tasks | Every setup that ran had the same quality. A three-line file cost $2.77, no file $3.05 and an old rules file with four skills $6.28. |
| [Do context files help?](https://arxiv.org/abs/2607.27250) (abstract only) | Measured | Context files did not measurably change correctness in 288 runs. |
| [Verification](https://claude.dev/blog/how-the-claude-code-team-thinks-about-verification/), [code review](https://claude.dev/blog/solving-code-review-at-anthropic/), [rethinking best practices](https://claude.dev/blog/rethinking-claude-code-best-practices/) | Team practice | Keep the checks out of the author's reach. Reviews must converge: name the class of defect, re-review the difference only and stop after three rounds. |
| [Audit your agent files](https://addyosmani.com/blog/audit-your-agent-files/), [agentic code review](https://addyosmani.com/blog/agentic-code-review/), [brownfield engineering](https://addyosmani.com/blog/brownfield-agentic-engineering/), [code quality](https://addyosmani.com/blog/agentic-code-quality/), [long-running agents](https://addyosmani.com/blog/long-running-agents/), [loop engineering](https://addyosmani.com/blog/practical-loop-engineering/) (Addy Osmani) | Opinion with some data | Write down what the code cannot say and nothing else. Review depth follows the damage a mistake can do. State the completion condition first and keep the author and the checker apart. |
| [Boris Cherny's tips](https://howborisusesclaudecode.com/) (third-party collection) and [notes on his July talk](https://zero0ne.dev/en/blog/2026-12-07-talk-cherny) | Opinion from the Claude Code lead | Give Claude a way to check its own work. Give the task, the limits and the criteria for done, not numbered steps. Delete old instructions, then add back only what a repeated failure needs. |
| [The ablation I haven't run](https://andrewchemis.dev/blog/the-ablation-i-havent-run.html), [79 rules sorted](https://reddit.com/r/ClaudeCode/comments/1vd9qfm/i_sorted_all_79_rules_in_my_claudemd_against) | Counterpoint | Facts, preferences and limits stay useful with a better model. Only corrections of old model behavior expire. Without a before-and-after test, a deletion is a guess. |

Gaps: Boris Cherny's own posts on X returned no text, and we did not watch the talk. No source measures a repository of this size.

**What we found here**

- Of 205 commits since 20 December, 108 changed only documents, and 97 touched this file. It had grown to 105 KB, with finished evidence inside "Next step". An agent had to read past it to find the live step.
- The provider spacing defect came back three times. Each fix covered only the path the last review had named, and four test freezes followed. No product change reached `main` between 21:02 on 21 December and 05:46 on 22 December.
- Five blocked build checks on Slice 5b each found a real defect, so the reviews earn their place. A new thread and a documents commit for each round are the waste.
- The model routing was written in three places, and four lines contradicted it or the hand-off rule. Two of our documents disagreed about when the full renderer suite runs.
- `graphify query` with free text returned about 2,000 tokens and none of the wanted symbols. `graphify explain <symbol>` returned the callers with line numbers.

**What changed**

| Where | Change |
|---|---|
| Global file for Claude, Codex and Antigravity | Rewritten around the outcome, root cause, no unrequested work, few comments, closed-loop checks and evidence for done. The owner's limits stay. |
| Claude Code setup | ASD-STE100 and its hooks removed for Claude. The superpowers plugin is off, because it forced a skill call before every reply. A fresh session still loaded it, which showed a second copy synced from the claude.ai account. That copy is off too. |
| Workspace file | Names one default for web pages (TinyFish, the owner's later choice) and one for papers (`local-research`). The two notes disagreed before. |
| Claude's project memory | 24 notes became 22, and stale model roles, page names and design history went. |
| `AGENTS.md`, `CLAUDE.md` | Only facts, limits and pointers. Every frozen-test, privacy, cleanup and publication rule stays. |
| [Engineering practices](engineering-practices.md) | Rule 14 is the one home of the routing. Rule 7 asks for every path to the same requirement. Rule 8 questions the design after a second failed fix and counts attempts across threads. Rule 13 asks a build check for all paths in one list. Rule 17 joins the work and its documents in one commit, except in frozen builds. |
| [Engineering workflow](engineering-workflow.md) | Affected renderer specs run while fixing, and the full suite runs at the milestone, as rule 4 says. |
| This file | Holds the live step and standing steps. Finished evidence moved to the [record](reviews/2026-12-22-slice-evidence.md). |

**Open points for the owner**

- **Push permission.** Answered on 22 December: agents push `main` when a slice is complete ([SC-054](srs-clarifications.md#sc-054-when-agents-push)).
- **History cleanup, 22 December.** Names, account handles, real usage data and two real screenshots were removed from the unpushed commits, so those commits have new IDs. The old history stays on this computer as `refs/archive/before-name-removal`, and `.recovery/first-push/commit-map.tsv` maps the IDs.

**Checked.** Instruction text that loads in every OpenUsage session fell from 20.3 KB to about 11 KB, and the starting context of a fresh Claude session from about 55,800 to 45,900 tokens. That session, asked from its loaded context alone, gave the right answers about pushes, a second failed fix, web tools and the live step, and named the remaining conflicts, which are now fixed. Every line of the old handoff is in this file, the record or rule 14, and links resolve.

**Independent check.** Astra 6.3 medium read the difference once and raised six points. We took five: the stop rule counts attempts per defect, frozen builds commit product files only, the shared admission check for spacing is a question to test and not a finding, two GitHub identity details came back, and `AGENTS.md` no longer repeats the evidence rule. We kept TinyFish as the web default, because the owner chose it on 17 December, after the older guide. It agreed with the renderer wording and with rule 14.

**Risks.** No before-and-after test measured the effect on real work. If an agent repeats a mistake that a removed line prevented, add that one line back. The originals are in Git and in the owner's local backup.

## Steps for each slice

Slices and repairs both use three threads: tests, review and build. [Rule 14](engineering-practices.md#routing) picks the model for each. If the tests are already frozen, start at step 4.

| Step | Thread | Does | Next |
|---|---|---|---|
| 1 Tests | Slice N tests | Writes one journey for each main user flow from the SRS. Uses unit or property tests only for arithmetic, parsers and state machines. Runs the cases and records the red list with reasons. For a rule that several paths share, covers every path. | 2 |
| 2 Review | Slice N review | Reviews once. Records blocking findings as R1, R2 and so on, each with the exact change. With no blocking finding, records the freeze commit. | 3 in the tests thread, or 4 with no finding |
| 3 Fix | Slice N tests | Makes each listed change and records the freeze commit. No second review. | 4 |
| 4 Build | Slice N build | Follows the build rules below on its own branch. | 5 |
| 5 Check | Slice N review, the same thread as step 2 | Runs `bash tests/check-frozen.sh FREEZE_SHA` and the slice groups, reviews the product diff for inline tests or bypasses, and merges the build branch into local `main`. | Accepted: step 1 of the next queue item. Rejected: 4 in the same build thread, with all findings in one list |

- A finding blocks the freeze only for a test that fails on a correct build, a test that passes on a likely wrong build, or a broken test rule: real data, secrets, sleeps, wall clock or retries. Record other notes without a block.
- Reuse `native_test_step` and its operations. Add a test-only operation only when no journey can reach the state in another way.
- If the build reports a test defect, step 5 confirms it. The test writer fixes it in a separate commit, and the reviewer checks that commit in its thread.
- The build thread works in a worktree. The tests and review threads work in the main checkout. Before the check, the review thread finds the branch that holds the freeze commit and has newer commits.
- After a merge, settle the item's three threads with `t3_thread_organize`, so the owner's list shows only live work.
- `/tmp` is a RAM disk. Leave the repeated `sqlcipher_mlock` warnings out of saved logs, which reach over 1 GB with them. Delete your own temporary files at the end of a step.
- If a thread gets long, update "Next step" and launch a new thread with the same name and `next` to finish the step.

**Build rules (step 4).** Take the slice and the freeze commit from "Next step".

1. Read AGENTS.md, the red list for the slice and its rows in docs/task-queue.md. Read each SRS ID in docs/SRS.md before you change code.
2. Change product files only. Never add, edit, skip, weaken or delete a test, fixture, clock, evidence check, test command or CI file, including inline tests. tests/protected-paths lists the protected files.
3. Work one red case at a time: reproduce it, change product code, and run the affected cases through tests/acceptance.sh.
4. If a test looks wrong, do not change it. Report the SRS ID and a reproducer, and go to the next case. Build any test interface that the frozen tests define.
5. Rust owns secrets, provider sessions, processes, storage and exact arithmetic. Use synthetic data in private temporary homes only.

After three failed attempts at one defect, stop and report. The build is done when every case of the slice passes, `bash tests/check-frozen.sh FREEZE_SHA` passes and `python3 scripts/engineering.py verify` passes. Commit each part locally with exact paths, product files only. The review thread updates docs/implementation-status.md and this file when it accepts the build. A build thread does not push.

## Context

T0 is done except the items under "Left from T0". [Baseline 3.5](SRS.md) and the [slice table](task-queue.md#slices-for-srs-35) govern. [SC-048](srs-clarifications.md#sc-048-observe-only-scope-provider-access-and-test-ownership) records the owner decisions. Slice 1 is done. Local `main` holds all work. [Publishing](../AGENTS.md#publishing) says when to push. Deployments and releases need owner approval.

## Brief for the test sessions

**Goal.** Each of Slices 2–9 gets a deterministic acceptance suite. It fails on the current code where behavior is missing. An implementer can run it but cannot change it.

**Roles.** [Rule 14](engineering-practices.md#routing) says who writes, reviews, builds and checks.

**Owner rules for tests** (Audit implementation against requirements, 19 December, and Deterministic quota tests, 20 December):

- Write each test from the SRS requirement, not from the code. Read the requirement first and the implementation last.
- Journeys on the built app come first. Use property, bounded and proof checks only for pure arithmetic, parsers and state machines. No brittle unit tests, such as the old Privacy and Terms contact check.
- Assert what a person sees and what the app stores. Do not assert internal names, environment variables, thread settings, timing or DOM structure. Use accessible roles and labels. Commits `026b777` and `5beaf48` show the coupling to avoid.
- A frozen test changes only for a proven defect against the SRS, or a check that slows the loop without adding coverage.
- The test suite must get smaller and stable, not larger. Confidence per test counts, not the number of tests.

**Sessions.** Tests for a slice freeze before its implementation starts. [Steps for each slice](#steps-for-each-slice) gives the threads.

**Left from T0** (finished on 20 December, with the results in the [record](reviews/2026-12-22-slice-evidence.md)):

- Local synthetic provider servers and provider contracts recorded from public documents. Build them in the Slice 3a session, because 3a defines the adapter contract.
- A fixed clock for native journeys. The app has no test clock. Slice 2b defines the interface for Claude review. The implementer builds it.
- The 30-second and 2-minute targets. Measure them on the core suite after the merges.
- A page clock in the 20 renderer specs that still lack one. Add it when a slice session works on the spec.

**Verification layers.**

| Layer | Use for | Runs |
|---|---|---|
| Journeys on the built app | Everything a person sees and does | Fast loop, affected cases only |
| Property tests | Exact arithmetic, parsers, deduplication (idempotence, order independence) | Fast loop |
| Bounded exhaustive checks | Reset confirmation, consent, scheduler, sync and sign-in state machines | Fast loop |
| Kani proofs | Reset rule, exact token sums without overflow, pace and percentage integer arithmetic, cache hit ratio bounds | Milestone gate. Use bounded enumeration where Kani cannot model the code |
| Mutation testing | Proof that the tests catch the agreed fault set | Milestone gate, `cargo-mutants --in-diff` while fixing |

**Agreed fault set.** Each fault must fail at least one test: a double-counted observation, zero for missing quota, a reset confirmed by time alone, a replayed reset, a reading on the wrong account, a scan after revoked consent, an accepted observation lost after restart, reordered snapshots, a partial sync revision shown as complete, a deletion that touches another account, a private field in an export, a stale value that starts a live alert, an overflow, a rounding error, an inclusive cache count added twice, a collection faster than the interval, bypassed backoff, a key sent to an undeclared host, and a cookie or another tool's credential read. Seed by hand each fault that `cargo-mutants` cannot generate.

**Done for the test system.** Zero test changes by implementers. Zero retries. Zero uncontrolled wall clock in journeys. The full fault set detected. Affected checks under 30 seconds and the core deterministic suite under 2 minutes on a warm build. Measure these before the targets freeze. Resource soaks and live provider checks run outside the 2-minute suite.

**Loop for implementers.** Frozen test, reproduce the failure, change product code, run the affected checks, then independent verification and `tests/check-frozen.sh BASE_SHA`. After three failed attempts at one fix, stop and report.

**Ruled out.** TLA+. Inline tests as acceptance. Unit tests outside arithmetic, parsers and state machines. Real accounts, credential homes or other tools' logs. Network in CI. Sleeps. Weakened assertions.

**Decisions to apply (SC-048).** Observe only, so AT-140 is retired. Keys that the user creates go to the OS credential store. Cookies and another tool's credentials stay prohibited. Automatic refresh is fixed at five minutes (SC-055). Compact surfaces are Waybar, tmux, a Plasma 6 widget, a GNOME entry, a floating widget, the tray and icon-only use. The background has no web view and targets 30 MiB PSS. The 19 December tray measured 41.78 MiB with no web view, so this needs a separate small background process. The open window targets 200 MiB (SC-056). OpenUsage's own installed files stay at most 48 MiB. Codex is not bundled (OU-DIST-003). Credential owners follow the OU-SRC-008 table. Scheduling precedence follows OU-MON-002. OQ-1 and OQ-5 are decided. The name stays OpenUsage.

**Decisions to apply (SC-049).** Antigravity refresh runs by hand only, with no gate for agy issue 1884 (3b). Approval wait duration stays deferred. Notification snooze and test, and preview sample states (6b). Pace state, even-pace mark and projection on every surface, each with a show or hide setting (4, 6a, 6b, 8).

**Known defects for the red list.** The [review of 22 December](reviews/2026-12-22-all-slices-review.md) checked the older lists. Still open: a second instance starts with a long socket path (7a), adapter reads and the Copilot sign-in poll hold the workspace lock (step 3 and 2c), the cost panel (5b), and no code for Stop all sharing (8), project attribution (5d) or MCP (6c). Not confirmed: a backup kept after a password mismatch (9) and one WebKit date input failure.

## What to keep

- Use the single checkout on `main`. The original 31 worktree registrations are down to one. Older agent branches include patch-equivalent and superseded changes. Do not merge them in bulk.
- The private recovery directory `.recovery/retired-20261220/final-five/` holds verified patches, the original deployment values and the local Leagues databases. The corresponding base commits have local refs under `refs/archive/reconciliation-20261220/`. Keep these files local. The size-budget linter experiment and earlier web alternatives remain in separate stashes.
- Keep the installed release, offline Cargo home and frontend bundle. Run `bun run build` before compiling Tauri if the bundle is missing or stale. Use the shared target and private synthetic homes described in the [engineering workflow](engineering-workflow.md).
- The app now exposes the existing exclusion for League standings in Website settings. The history journey selects the intended account and checks visible rows against an independently read encrypted copy.
