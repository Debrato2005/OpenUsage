# OpenUsage session handoff

This file holds the live step and the standing steps for each slice. Replace a finished step instead of adding below it. Its evidence goes to [implementation status](implementation-status.md) or a dated record in [reviews](reviews/). Evidence up to 22 December is in the [slice evidence record](reviews/2026-12-22-slice-evidence.md).

## Next step

**Now: [step 3](#step-3--direct-spacing-build), "Baseline repairs · direct spacing build".** Steps 1 and 2 of the 22 December sequence are finished. The [review of Slices 1 to 10](reviews/2026-12-22-all-slices-review.md) has the evidence and the [task queue](task-queue.md#priority-order) has the order. After step 3 come the [green baseline](#green-baseline), the [page repairs](#page-repairs) and Slice 5d.

**Hand-off.** Read [rule 14](engineering-practices.md#routing) on local main for each new assignment. Route bounded performance investigations to Helium first and pass the evidence to the independent reviewer. At the end of a step, commit the work together with its update to this section, then start the next step in a new top-level thread with `t3_thread_launch`. The message is `next` unless rule 14 gives a brief. The title is "Slice N · step", for example "Slice 3 · review". A build uses `workspaceStrategy` worktree from local `main` (`startFromOrigin: false`). Other steps use the main checkout. Stop the chain only for an owner decision, an SRS conflict, a usage limit or three failed attempts at one defect. If a thread cannot launch, end the reply with "Next: write `next` in the THREAD thread." The owner can write `next` or any other prompt in any thread.

### Step 3 · Direct spacing build

A fresh Opus 5.6 high thread. Launch key `openusage-spacing-build-20261222`.

**Outcome.** Two reads of the same provider never start less than two seconds apart, whatever starts them: a schedule, Refresh Now, a provider update, activity, an adapter read or a key check (OU-MON-002, OU-MON-003, OU-MON-005, [SC-052](srs-clarifications.md#sc-052-which-reads-start-the-manual-cooldown)). No wait and no provider network read holds the workspace lock (OU-REL-002, OU-NFR-014). Cancellation, slot limits, eligibility, provider floors and an early read that waits through an interval edit keep working. Eligibility, capacity and cancellation are checked again at dispatch.

**Where.** Worktree `/home/debrato/.t3/worktrees/OpenUsage/baseline-direct-spacing-71c2180f78bf678d`, branch `baseline-direct-spacing-c800e01`, BASE_SHA `c800e01` until the rebase below. The work is uncommitted in two layers: staged, 2 files (78 lines added), and unstaged, 12 files (1,591 added, 168 removed). Save both layers as patches in the main checkout's `.recovery` before you replace any of it. No native monitoring run was active there at 06:00 on 22 December.

**Decide first: one gate or the present build.** The review read all paths. The present build has three start clocks (Codex, adapters and keys, the schedule) and two waiting queues, with calls that copy times between them. That is the shape in which three candidates each missed a path. Try this instead, and keep the present build only if a frozen case rules it out:

- One gate for each provider owns the last start. Every path asks it: the scheduler, the direct Codex reads (`workspace.rs:1225`, `:1312`, `:1390`), `execute_adapter_read` and `refresh_key`.
- The gate records the start and returns that same instant. `refresh_starts`, `previous_start` and the next due time all use it. Two separate readings of the clock make the frozen gaps fail by microseconds.
- A read that must wait does so in the thread it already has: the supervisor worker for Codex (`supervisor.rs:684`, before `before_start`) and the blocking task for adapters. It waits in order, can be cancelled and holds no lock.
- The gate uses `monitoring.now()`, and a virtual clock step wakes the waiting reads.
- A refusal for capacity stays immediate. The start cannot wait for `complete_*`: `sign_in_starts_beside_two_active_reads`, `two_reads_start_beside_one_sign_in` and `quota_exact_cancel` call `begin` only and expect the second child to start.
- Manual adapter reads can use the path that scheduled reads already use: prepare under the lock, fetch without it, apply under it (`PendingRead::Adapter`). That also ends the frozen window during a refresh (`main.rs:2016`).
- Keep the cooldown and schedule effects of SC-052 separate from the gate. On `main` a scheduled start wrongly uses up the manual cooldown.

This is a design from reading, not a prototype. Request counts alone do not prove that a worker started before a clock step, so check the dispatch order.

**Also in this branch, as a separate commit.** Clippy fails on `main` with three errors in `desktop/src-tauri/src/local_logs.rs` (`:562`, `:695`, `:1508`). `verify` runs Clippy, so fix them there. Leave the Copilot sign-in poll alone unless it shares the changed code.

**Limits.** Change Rust product code only. The [frozen boundaries](../AGENTS.md#frozen-acceptance-tests) apply. Run the frozen guard against `c800e01` before you bring newer `main` commits into the branch, because `main` has changed protected documents since then.

**Checks**, on Linux with synthetic data, one Cargo command at a time:

1. The five red cases and their controls: `cargo test --offline --locked -p openusage-desktop -- direct_spacing quota_exact_cancel_shared_slots_and_quiescence sign_in_starts_beside_two_active_reads two_reads_start_beside_one_sign_in monitoring_requires_committed`
2. The original seven: `cargo test --offline --locked -p openusage-desktop -- scheduled_collection_ignores scheduled_collection_retains monitoring_requires_committed monitoring_deadlines_stagger monitoring_busy_due saved_quota_reset_state native_profile_capacity_failure`
3. The desktop suite and the isolated dispatch test. Then rebuild with `native-test`, because the tests replace the executable.
4. `connections.mjs`, `adapters.mjs`, `interval.mjs` and `monitoring.mjs` with `openusage-native-run`, the CLI beside the desktop binary and `OPENUSAGE_BACKUP_SCANNER` set. Plain `xvfb-run` stalled at Start once. Run monitoring from a clean checkout with its Git data and allow 1,200 s.
5. `python3 scripts/engineering.py doctor`, `verify --base c800e01 --run`, the affected security checks and the frozen guard.

Filter `WARN MEMORY sqlcipher_mlock` out of saved Rust logs. The storage tests print gigabytes of it, and it filled `/tmp` twice on 22 December.

The [green baseline](#green-baseline) list fails before this change and is not yours to fix. Neither are seven native adapter cases (Cline, GitHub Copilot, GLM, MiniMax, Kiro, Antigravity and the fleet case), which differ only in `pace.evaluatedAtMs`.

**Then.** Commit locally and start an independent Astra check of the full diff. The branch starts from the old history, which must not return to `main`. After acceptance, with a clean worktree, run `git rebase --onto f2032a2 c800e01`, then the frozen guard against `f2032a2`, and only then merge into local `main` and resume the paused test thread `mcp:c85752c9-4845-4644-92b9-17ef87d5eb98` with `t3_thread_read`, then `t3_thread_send`. Do not start a second Slice 5d thread. Its first task is the green baseline. The Slice 5d tests follow the page repairs. Do not push at the end of this step: `main` stays red until the page repairs.

### Green baseline

For the paused test thread, before it writes Slice 5d tests. Then a fresh Astra thread reviews the change once.

**Outcome.** On `main`, type check, contract tests, Clippy, the Rust workspace tests and the page tests pass, so a new failure is visible. The eight page cases under [page repairs](#page-repairs) stay red until that build. Correct an expectation only where the SRS contradicts it. Never remove a check to get a pass.

| Failing check | Why it is wrong |
|---|---|
| `tests/renderer/roster.spec.ts:346` | TypeScript error TS2322 |
| `tests/contract/bootstrap.test.mjs`, 6 cases | They expect the app to refuse 11 accounts. OU-CAP-001 forbids a limit. |
| `crates/openusage-storage`, 15 cases, and `tests/profile_removal.rs:257` | Four expect 49 tables, and there are 60. Two still expect the ten-account limit (`profiles.rs:717`, `backup_validation.rs:1278`). Ten build an "old" database by removing tables from a new one and miss the tables and columns of schemas 19 to 28, so the fixture or its upgrade fails. A plain SQLite probe upgraded each of schemas 1 to 27 without loss, so build old fixtures from the real migration files. |
| `account-connect.spec.ts:5` (2), `local-logs.spec.ts:69` and `:240` (5), `workspace-design.spec.ts:240` | They look for "Add OpenAI account". Since Slice 2c the button is "Add account" and opens a provider form. |
| `local-usage.spec.ts:60` | It expects "Unsupported" for Claude Code, which now has a quota connection. |
| `catalog-consent.spec.ts:58`, table | It expects the columns from before Slice 5b and passes only when it reads the row early. |
| Seven native adapter cases | They differ only in `pace.evaluatedAtMs`. Read OU-FLEET-003 and OU-FLEET-006 first, because this one can also be a product defect. |
| `tests/tools/test_engineering.py:63`, GitHub check "Storage policy" | `check-frozen.sh` reads `tests/protected-paths` from the base commit since the T0 harness. The temporary repository of this case has no such file, so the guard exits 2. |
| `tests/native/idle-budget.mjs` | It still tests 300 and 80 MiB. OU-NFR-017 now sets 200 and 30 MiB PSS. Correct it with Slice 7a. |

Also add a case with several models and days to the cost panel tests ([SC-053](srs-clarifications.md#sc-053-which-days-the-bundled-price-table-covers)). For Slice 4, cover Compare staying visible during reload and reaching the last column at 360 pixels. Reproduce the intermittent failures in `ledger.spec.ts:219` and `explore.spec.ts:196` under load before attributing them to timing. A pass in isolation does not resolve a suite failure. Keep the existing assertions and deadlines.

### Page repairs

After the baseline tests freeze, reuse the product change `8c608821` from `page-repairs` (base `d86ded0d`). Apply only that commit in a clean worktree from the new freeze. Leave the original branch intact. Its notes at `d21679b7` predate this handoff. Do not rebuild the same fixes or bring back the older queue.

A fresh Astra review checks the full product diff, frozen guard and CI on the integrated candidate. Verify Slice 5b pricing across dates, missing prices and one scanner estimate per currency ([SC-053](srs-clarifications.md#sc-053-which-days-the-bundled-price-table-covers)). Check Slice 4 reset details, late readings, accessible row names, focus and scrolling across reloads, and access to all columns at 360 pixels. Inspect the status cell's grid role in the native table for accessibility and test bypasses. Verify menu access at that width. Leave visual polish to Slice 10. After acceptance and green checks, merge locally and resume the paused Slice 5d thread once.

**Slice 5d** covers OU-PROJ-001 to OU-PROJ-004, AT-142 and AT-143. A frozen consent journey expects project names before opt-in. Check it against OU-PROJ-001 and follow SC-048. SC-050 defers Slice 5c.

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

Use separate threads for tests, review, build and check. [Rule 14](engineering-practices.md#routing) picks the model for each role.

| Step | Thread | Does | Next |
|---|---|---|---|
| 1 Tests | Slice N tests | Writes one journey for each main user flow from the SRS. Uses unit or property tests only for arithmetic, parsers and state machines. Runs the cases and records the red list with reasons. For a rule that several paths share, covers every path. | 2 |
| 2 Review | Slice N review | Reviews once. Records blocking findings as R1, R2 and so on, each with the exact change. With no blocking finding, records the freeze commit. | 3, or 4 with no finding |
| 3 Fix | Slice N tests | Makes each listed change and records the freeze commit. No second review. | 4 |
| 4 Build | Slice N build | Follows the build rules below on its own branch. | 5 |
| 5 Check | Slice N check | Runs `bash tests/check-frozen.sh FREEZE_SHA` and the slice groups, reviews the product diff for inline tests or bypasses, and merges the build branch into local `main`. | Slice N+1, step 1, or 4 with all findings in one list |

- A finding blocks the freeze only for a test that fails on a correct build, a test that passes on a likely wrong build, or a broken test rule: real data, secrets, sleeps, wall clock or retries. Record other notes without a block.
- Reuse `native_test_step` and its operations. Add a test-only operation only when no journey can reach the state in another way.
- If the build reports a test defect, step 5 confirms it. The test writer fixes it in a separate commit, and the reviewer checks that commit in its thread.
- At steps 4 and 5, a thread in a worktree does the build. A thread in the main checkout does the check, and first finds the branch that holds the freeze commit and has newer commits.
- If a thread gets long, update "Next step" and launch a new thread with the same name and `next` to finish the step.

**Build rules (step 4).** Take the slice and the freeze commit from "Next step".

1. Read AGENTS.md, the red list for the slice and its rows in docs/task-queue.md. Read each SRS ID in docs/SRS.md before you change code.
2. Change product files only. Never add, edit, skip, weaken or delete a test, fixture, clock, evidence check, test command or CI file, including inline tests. tests/protected-paths lists the protected files.
3. Work one red case at a time: reproduce it, change product code, and run the affected cases through tests/acceptance.sh.
4. If a test looks wrong, do not change it. Report the SRS ID and a reproducer, and go to the next case. Build any test interface that the frozen tests define.
5. Rust owns secrets, provider sessions, processes, storage and exact arithmetic. Use synthetic data in private temporary homes only.

After three failed attempts at one defect, stop and report. The build is done when every case of the slice passes, `bash tests/check-frozen.sh FREEZE_SHA` passes and `python3 scripts/engineering.py verify` passes. Commit each part locally with exact paths, product files only. The check thread updates docs/implementation-status.md and this file when it accepts the build. A build thread does not push.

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

**Decisions to apply (SC-048).** Observe only, so AT-140 is retired. Keys that the user creates go to the OS credential store. Cookies and another tool's credentials stay prohibited. The refresh interval is 1 to 60 minutes, default 5. Compact surfaces are Waybar, tmux, a Plasma 6 widget, a GNOME entry, a floating widget, the tray and icon-only use. The background has no web view and stays at most 30 MiB PSS. The 19 December tray measured 41.78 MiB with no web view, so this needs a separate small background process. The window stays at most 200 MiB. OpenUsage's own installed files stay at most 48 MiB. Codex is not bundled (OU-DIST-003). Credential owners follow the OU-SRC-008 table. Scheduling precedence follows OU-MON-002. OQ-1 and OQ-5 are decided. The name stays OpenUsage.

**Decisions to apply (SC-049).** Antigravity refresh runs by hand only, with no gate for agy issue 1884 (3b). Approval wait time (5c). Notification snooze and test, and preview sample states (6b). Pace state, even-pace mark and projection on every surface, each with a show or hide setting (4, 6a, 6b, 8).

**Known defects for the red list.** The [review of 22 December](reviews/2026-12-22-all-slices-review.md) checked the older lists. Still open: a second instance starts with a long socket path (7a), adapter reads and the Copilot sign-in poll hold the workspace lock (step 3 and 2c), the cost panel (5b), and no code for Stop all sharing (8), project attribution (5d) or MCP (6c). Not confirmed: a backup kept after a password mismatch (9) and one WebKit date input failure.

## What to keep

- Use the single checkout on `main`. The original 31 worktree registrations are down to one. Older agent branches include patch-equivalent and superseded changes. Do not merge them in bulk.
- The private recovery directory `.recovery/retired-20261220/final-five/` holds verified patches, the original deployment values and the local Leagues databases. The corresponding base commits have local refs under `refs/archive/reconciliation-20261220/`. Keep these files local. The size-budget linter experiment and earlier web alternatives remain in separate stashes.
- Keep the installed release, offline Cargo home and frontend bundle. Run `bun run build` before compiling Tauri if the bundle is missing or stale. Use the shared target and private synthetic homes described in the [engineering workflow](engineering-workflow.md).
- The app now exposes the existing exclusion for League standings in Website settings. The history journey selects the intended account and checks visible rows against an independently read encrypted copy.
