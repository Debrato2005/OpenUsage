# OpenUsage session handoff

This file holds the live step and the standing steps for each slice. Replace a finished step instead of adding below it. Its evidence goes to [implementation status](implementation-status.md) or a dated record in [reviews](reviews/). Evidence up to 22 December is in the [slice evidence record](reviews/2026-12-22-slice-evidence.md).

## Next step

**Two lanes active (owner approved 24 December, 21:47 IST; Prototype 4 target; nothing postponed).** Keep concurrent edits in separate worktrees, serialize heavy builds/tests under `.tools/heavy.lock`, and use distinct Playwright ports/`--output` dirs and `xvfb-run -n` display numbers.

### Lane 1 — Gemini non-UI lane
**Rest of Slice 7 tests, step 1** ([queue item 7](task-queue.md#priority-order)). Slice 8a is [accepted](implementation-status.md#december-24--slice-8a-accepted-locally) (`18982666`). `Slice 7b · tests` (`antigravity_3`, `gemini-4-neon` `high`, [rule 14](engineering-practices.md#routing)) writes the frozen tests, records the red list and hands off to `Slice 7b · review` (`claudeAgent`, `claude-opus-5-6` `high`). Due Fri 25, 14:00 for the merged slice. Next in Lane 1: **Slice 6c** → **Slice 8 backend**.

- **Scope:** the verified Codex download, sleep and wake on Linux, offline, expired sign-in, and capacity and speed with 10 accounts ([SC-062](srs-clarifications.md#sc-062-launch-is-tested-with-10-accounts): no new test above 11 accounts). Cases AT-44, AT-52, AT-81 and AT-137 at 10 profiles, plus the parts of AT-125 and AT-127 that 7a left. The slice row 7 in the [queue](task-queue.md#slices-for-srs-35) names the requirements.
- **Settle in the tests:** offline freshness under OU-DATA-024. Today an `Offline` account keeps a `current` quota and an `on_pace` pace ([note](acceptance-traceability.md)).
- **Include:** the `test_executable` cleanup from "For the test owner" below. Leave the two flaky renderer specs there to a separate change.
- No UI or styling work in this lane.

### Lane 2 — Claude UI lane
**Slice 10a-1 build, step 4** ([queue item 5a](task-queue.md#priority-order), Prototype 4 foundation: colours, textures, buttons, dialogs, shared states and faster start — [SC-061](srs-clarifications.md#sc-061-machine-prototype-three-is-the-target-design)). **Freeze commit: `8896ed20`** (`8896ed206d6d68612935618ab5035125d1ed7b7a`, on branch `slice10a-1-tests`, not yet on `main`). Findings R1 to R5 are closed and there is no second review. `Slice 10a-1 · build` (`claudeAgent`, `claude-opus-5-6` `high`, own worktree on branch `slice10a-1-build`) follows the [build rules](#steps-for-each-slice). Target: **`.tools/machine-prototypes/source-4`** (`machine-prototype-4.html`, SHA-256 `b9b271c2...`; read `source-4/*` directly, never the 780 KB bundled HTML, and never commit prototype files or real-usage screenshots). Due Fri 25, 04:00 (expect ~06:00–07:00 after the 3h restart gap). Next in Lane 2: **10a-2 → 10a-3 → 10a-4 → 6b → 8 web → 10b**. **Safe pipelining (owner, 25 December):** as soon as `10a-N · build` hands off to Step 5 review (Neon), start `10a-(N+1) · tests` in its own worktree (Opus 5.6 `medium`) so Claude does not sit idle waiting on review; still wait for `10a-N` to merge before starting `10a-(N+1) · build`.

- **Red list and implementer notes:** [test record](acceptance-traceability.md#december-24--slice-10a-1-tests-prototype-4-foundation-part-1) and [fixes](acceptance-traceability.md#december-25--slice-10a-1-test-fixes-r1-to-r5-closed).
- **Run:** `bash tests/acceptance.sh --freeze 8896ed20 --candidate HEAD slice10a1 native=theme-select,persistence,navigation,backup-inspection,restore-apply`, then the whole renderer suite. `activity-history` (narrow export) and `activity-race` were already unstable.
- **Start time:** Part 1 needs no hidden page before the first Overview and no larger script. Report the time too. The test owner adds `--max-ratio 0.5` when 10a ends.
- **No build has passed the red cases yet.** If a case looks wrong, report the SRS ID and a reproducer and move on.
- **Step 5, `Slice 10a-1 · review`:** `antigravity_3`, `gemini-4-neon` `high`, read-only. The owner judges the look.

**CI on `main`:** Run `51592198393` on `8bf1eb8e` was red only on `background-thirty-days`, where `create_backup` passed the 15-second WebDriver limit while nine journeys started together. Slice 8a gave that journey its own job, `Background thirty days`, with the same timeouts. Check the run of the push of 24 December, about 22:50 IST. If the journey still fails alone, investigate `create_backup` as a product defect. Fix red CI before you accept the next slice (rule 15).

The tray fixture binary bakes in `CARGO_MANIFEST_DIR`, so run tray from the checkout that built it. The Python helpers need the fixture root under `.recovery/tmp` of a short checkout path. On this computer, parallel `xvfb-run -a` calls can share one display, and the first journey to finish closes it for the others. Give each journey its own number with `xvfb-run -n`. Give parallel Playwright runs their own `--output` folder and port.

**Live routing (`claudeAgent` + `antigravity_3`, updated 24 December, 20:54 IST).** Native Claude (`claudeAgent`) is back online after reset; `antigravity_3` reset at 20:36 IST. Astra on `codex` is out until ~19:55 on 28 December. Helium on `antigravity` is out until ~19:30 on 27 December, and on `antigravity_2` until ~06:00 on 26 December (move Helium there first once back). Follow [rule 14](engineering-practices.md#routing) for dual-pool cross-vendor routing (`claudeAgent` for UI lane + reviews of Gemini work; `antigravity_3` for non-UI lane + orchestration + read-only reviews of Opus work). `Slice 8a · tests` runs on `antigravity_3` (`gemini-4-neon` `high`), and `Chain check (hourly)` switched to `antigravity_3` (`gemini-4-hydrogen` `medium`). For heavy checks use `flock -o -n -E 75 /home/debrato/Projects/OpenUsage/.tools/heavy.lock timeout 900 COMMAND`. Keep the build and its tests under one lock. Touch tracked sources before a shared-target build so Cargo recompiles the right worktree.

**For the test owner, outside this slice.** (1) In `desktop/src-tauri/src/lib.rs`, replace `#[allow(dead_code)]` + `#[cfg(unix)]` with `#[cfg(all(test, unix))]` on `mod test_executable` (T4 cleanup from Slice 7a — included in 7b). (2) `tests/renderer/activity-history.spec.ts:267` (narrow activity export) failed 10 of 15 Chromium runs on today's page code and none of 15 in WebKit. It times out while it waits for the consent box of the export form. Find out whether the page closes the form or the test acts too early: `bunx playwright test tests/renderer/activity-history.spec.ts:267 --repeat-each=15`. `tests/renderer/activity-race.spec.ts:258` fails 5 of 10 Chromium runs on an idle computer (24 December). It times out while it ticks a consent box too, so look for one cause. (3) **Opus 5.6 completed-slices audit follow-ups (bundle into one quick Lane 1 repair right after Slice 7b merges, before launch):** **H2** (`crates/openusage-cli/src/status.rs:725,778` — print unconfirmed-reset mark ahead of `Stale` when `reset_state == "due"` in `status` & `statusline`, plus `slice6a_bars.rs` assertions & SC-064 line); **H3** (`.github/workflows/ci.yml` — run `cargo test --locked -p openusage-cli --features native-test --test slice6a_bars` and add missing journeys `bars`, `slice8a`, `5a–5d` without overloading one job); **M1** (`docs/install.md:62` — add `"escape": true` to Waybar example config); **M3** (`tests/tools/test-hygiene.test.mjs:64` — fix regex to `/\brev-parse\b|--porcelain\b/`).

Two parallel lanes are approved (owner, 24 December: Claude UI lane + Gemini non-UI lane, nothing postponed). The launch target is Sunday 27 December, and each part has a due time in the [queue](task-queue.md#priority-order). **Owner hard rule (24 December): Neon must never build, edit or style UI/UX; Slice 10a Prototype 4 conversion (`SC-061`) must be built by `claude-opus-5-6` (`claudeAgent`) only** (Neon may review Opus UI builds read-only for spec/IPC/keyboard/frame times). The Design thread makes mockups only and is separate from this chain. The owner talks to it, so do not message it. An hourly scheduled check, "Chain check (hourly)", monitors both lanes and restarts any stalled step (owner, 23 December). Other threads do not need to watch the chain.

The owner explicitly approved resuming the chain on 22 December. Apply [SC-056](srs-clarifications.md#sc-056-personal-usage-weather-and-launch-usability) in the assigned slices. Users should not have to tune internal calculations. Keep sharing and activity opt-in.

**Hand-off.** Read [rule 14](engineering-practices.md#routing) on local main for each new assignment. Route bounded performance investigations to Helium first and pass the evidence to the independent reviewer. At the end of a step, commit the work together with its update to this section, then hand over the next step. Each slice or repair has [three threads](#steps-for-each-slice): tests, review and build. Start each one once, as a new top-level thread with `t3_thread_launch`. The message is `next` unless rule 14 gives a brief. After that, continue the same thread with `t3_thread_send` and give it the commit and the findings. Never end a turn with findings that no thread has received. New slice work is titled "Slice N · tests", "Slice N · review" or "Slice N · build". A fix to work that was already accepted is titled "Repair · subject · tests" and so on, for example "Repair · Codex refresh · build", so it does not look like the slice restarted. A build uses `workspaceStrategy` worktree from local `main` (`startFromOrigin: false`). Other steps use the main checkout. [A question never stops the chain](engineering-practices.md#routing): take the recommended option when it is reversible, otherwise leave that part open and start the next queue item that does not depend on it. Do the same after an SRS conflict or three failed attempts at one defect. The chain stops only when no model in rule 14 is available or the owner pauses it. If only one model is out, its stand-in takes the step. If a thread cannot launch, end the reply with "Next: write `next` in the THREAD thread." The owner can write `next` or any other prompt in any thread.

### Refresh repairs

All four items are accepted locally. See the [December 23 results](implementation-status.md#december-23--codex-refresh-accepted-locally) and [frozen cases](acceptance-traceability.md#december-22--refresh-repair-tests-frozen-at-1c0efc17). Pause persists through a restart since Slice 8a (SC-065), and the owner can still reverse that.

**For the test owner** (SC-048). Run the unchanged native journeys in a clean checkout with the matching binaries and private homes.

- [collection.mjs:209](../tests/native/collection.mjs#L209) compares cached readings across restart. Pace evaluation time changes between calls on both builds (OU-FLEET-003). Monitoring also changes from running to stopped without a reviewed program on the candidate (SC-057). Check persisted values and assert runtime fields separately. Later steps remain unverified.
- [account-signout.mjs:98](../tests/native/account-signout.mjs#L98) rejects both local verifier binaries at its pinned digest before launching the app. Check the verifier provenance and pin under OU-ENG-013.
- These journeys now get past "Add account" and stop later. None is a CI step. `activity-history` and `activity-history-export` expect monitoring `stopped` where it now runs (probably SC-057). `quota-history.mjs:185` finds one extra automatic reading (probably SC-057). `application-export` times out at the enabled "Manage profile" action, cause unknown. `provider-keyring` needs the `openusage-codex` companion beside the binary.
- Five more stop at the same step on an app from 22 December and on the Slice 5d merge (24 December). `subscriptions` presses a Settings control that is not there. `quota-read` does not expect the `audit` field. `operational-alerts` compares the pace evaluation time, like `collection`. `share-images` waits for visible usage after Gemini is added. `daily-chart` waits for the saved daily totals on Accounts.
- `owned-shutdown` stops at `begin_profile_collection_read` with `provider_collection_in_progress` (probably SC-057, seen on 24 December).
- The older removal mode of `monitoring` and `limit-insights` allow 45 and 60 seconds for a five-minute read. Manual approval alone in `first-account-read` should still leave monitoring stopped.

### Green baseline

Closed on 22 December at `787ae14b`. The remaining pricing and Compare repairs passed on 23 December. Three small gaps were older than the baseline. [Slice 8a](implementation-status.md#december-24--slice-8a-accepted-locally) closed them on 24 December:

1. **Compare layout in a restore (OU-FLEET-001, OU-BACKUP-001).** A backup contains `roster_layout`, but a restore neither writes nor clears it. On a new computer the hidden accounts, their order and the direction are lost. On the same computer the current layout stays, also after going back to a checkpoint. `copy_activity_records` and the delete phase of `restore_apply.rs` both leave the table out. The archive format does not have to change.
2. **Export receipt.** The page accepts an unsafe numeric profile count (`desktop/src/contracts.ts:1979`). With `profileCount: Number.MAX_SAFE_INTEGER + 1` in the invalid changes of the export contract case, `bun run test:contract` reports a missing rejection. Native receipts use u32.
3. **Trusted runner (OU-ENG-013, AT-149).** `bash tests/acceptance.sh --freeze 523522cb --candidate 787ae14b native=restore-apply` builds the app and then fails with `git rev-parse HEAD: not a git repository`. The runner tests a copy without Git, and 36 native journey files call `rev-parse`. Until the test owner corrects it, run those journeys from a clean checkout of the candidate with the binaries in `.tools/build-target-candidate`.

Keep the AT-125 performance targets in Slice 7a per SC-056.

### Page repairs

Accepted locally on 23 December. See the [integrated results](implementation-status.md#december-23--page-repairs-accepted-locally). The original `page-repairs` branch remains intact.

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
