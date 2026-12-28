# Engineering practices

The owner's working rules, kept here so any agent can follow them without being told again. Product facts live in the [SRS](SRS.md) and [clarifications](srs-clarifications.md). Commands live in the [engineering workflow](engineering-workflow.md). Other documents cite these rules by number, so keep the numbers.

## Tests and proof

1. **Tests first, then frozen.** The test owner writes the acceptance tests before the change, and Astra 6.3 medium reviews them against the SRS before they freeze (SC-048). Commit them before you delegate product work, in the protected test directories rather than inline. Journeys on the built app come first. Property tests cover exact arithmetic and parsers, bounded exhaustive checks cover state machines, Kani proofs cover the reset rule and integer arithmetic, and mutation tests cover core modules. Kani and mutation runs are milestone gates. After the freeze, only a demonstrated material error or a reproducible verification bottleneck justifies a correction. The test owner makes it, with Astra review, and keeps the requirement and equal or stronger coverage.
2. **A test is the spec.** Fix the product code, never the test. Waits, retries, longer timeouts, keyboard-instead-of-click and looser assertions are not fixes. Change a test only when it is proven wrong against the SRS or an owner decision, and cite the proof. A failing test "expects the old look" only when you name, for that case, where a person now finds the same function (owner, 29 December).
3. **Deterministic.** Fixed clocks, no network, no sleeps, no real accounts, no model calls. Derive version numbers and digests from one source in code.
4. **Journeys on the real app.** Drive the real built app end to end and check what a person sees and does. Avoid new unit tests unless exact arithmetic or parsers strictly need them (SC-041, owner rule, 2026-12-19). While fixing, run only the affected journeys. Desktop rebuilds, long native journeys and performance qualification stay out of the fast loop. The required independent gates run at the milestone.
5. **Evidence-based done.** A claim of done names the check that ran, its result, the platform and whether the data was real or synthetic, with the command output or a screenshot. Say what was not verified.
6. **Test with synthetic data** in private temporary homes. Never read credential homes, browser cookies or other tools' logs without the owner's approval. The owner may approve a real-log check for a prototype (token counts and limits only, never message text).

## Fixing

7. **Root cause.** Reproduce first. Look for a product race or layout shift before blaming the test. Then list every path that can break the same requirement and fix it at the point they share. The provider spacing defect (SC-052) came back three times because each fix covered only the path the last review had named.
8. **Three-attempt checkpoint (owner, 26 December 2026).** Count failed fixes for the same defect across threads and branches. After two, map affected paths and reconsider the design. At three, pause automatic retries of that defect. Report once directly to the owner in chat with the symptom, user impact, severity, release risk, attempts and evidence, and a recommended next step. Record the checkpoint and report status in the queue and handoff. A log entry alone is insufficient. Coordinators must check that record before dispatch, avoid duplicate alerts and keep unrelated work moving. Keep the defect open until verified. Resume only on owner direction with a revised approach and a bounded retry budget. Include this rule from local main in repair briefs for older checkouts.
9. **Infer the implicit requirement.** If a request leaves a gap the owner would plainly want filled, fill it and say so. Ask only about product or visual choices, never plumbing.
10. **Simple path, fewer user steps.** No over-engineering. Ask whether `ccusage` would need a prompt before adding one to first launch (SC-032).

## Cost and size

11. **Lightweight and quick.** OpenUsage must not slow the computer. The memory, size and CPU limits are OU-NFR-017 and OU-NFR-018 (SC-048).
    - **Targets (owner, 26 December 2026).** 5–10 ms from input to the app preparing feedback on each control, and a steady 60 FPS during full motion.
    - **Measure what a person feels:** first usable content, input to visible response, transition end and frame stalls, each on its own, cold and warm, with p50, p95 and the worst case. Handler times and animation callbacks alone are partial evidence.
    - **Compare like with like.** Same workload, data, window, load and motion settings before and after, and against the rendered Prototype 4. Repeat on the integrated production build, and check desktop startup apart from the renderer. A passing functional suite does not prove parity.
    - Keep exact data, freshness, safety, accessibility, motion and visual detail. Report a speedup only for what was measured, with absolute times.
12. **Quality first, then tokens (agent-owned).** Spend what the result needs and nothing beside it. Leave out any saving that could cost quality (owner, 29 December). The agent manages context. The owner never has to ask.
    - **Never saved on:** requirement text, acceptance criteria, frozen tests, reproducing a bug, checking your own work on the running app, evidence for "done", the independent review, Prototype 4 parity, and whole files when a review needs them.
    - **One thread, one outcome.** Every call pays again for all that a thread has read. Start fresh at a step boundary. After a limit stop or an hour idle, a thread above about 100,000 tokens also starts fresh (`freshContext: true`) from its last commit and brief, once no decision or unfinished result exists only in the chat. A warm, unfinished step stays where it is. This holds for planning threads too: write each decision in its document when it is made, so the next planning thread needs only a link.
    - **The brief carries the job:** goal, acceptance criteria, base and head, files, the check that proves it, and the next step with its model. With that, start on the code. Open the handoff, the queue or this file only for something the brief lacks.
    - **Commit at each green point,** so that a usage limit costs nothing.
    - **Look up, don't load.** `python3 scripts/srs-lookup.py <ID>` for requirements, `rg -n` for code and for old records. Prototype parts are in `.tools/machine-prototypes/source-*`, not in the bundled HTML. List threads with `statuses` and `limit: 10`. Read another thread with `limit: 1`: its last message is the result.
    - **Shorten noise, never evidence.** Run builds and passing suites quietly, keep the full log on disk and print the last 60 lines on failure (`cmd > /tmp/run.log 2>&1 || { tail -n 60 /tmp/run.log; exit 1; }`). Source, diffs and failures come through whole, because a missing line costs a second run.
    - **Batch** independent reads and checks in one call. Keep the model and effort for the whole thread.
    - **Reviews.** Read `git diff BASE..HEAD` and the whole files it needs, and report every finding at once. A re-check reads `OLD_HEAD..NEW_HEAD`. A complex test brief lists a path table (every route to the requirement and its covering test), and the reviewer checks that first.
    - **Last message of a worker:** `verdict | BASE..HEAD | findings (file:line + reproducer) | commands + exit codes | unverified | next step`.
    - **Heavy work.** One lock request per thread (`flock -o -w 3600 -E 75 /home/debrato/Projects/OpenUsage/.tools/heavy.lock bash -c 'a && b && c'`), none left queued at turn end. `CARGO_BUILD_JOBS=4`. While fixing, run only the failing test, then the full affected suite once before merge or push.
    - **Before a Claude launch** run `python3 /home/debrato/Projects/OpenUsage/.tools/chain-step.py gate`. It holds only at 90% of the five-hour limit.
    - **No new gates, helpers, status files or rules to save tokens** (owner, 25 and 29 December). Remove waste instead. Write a Markdown file only when the owner or an existing home in the [documentation map](README.md) asks for it.
13. **The chain.** [Next step](session-handoff.md#next-step) holds the order and the live state.
    - **The thread that finishes a step starts the next one,** from its own brief, with `notifyOnCompletion: false`, and checks once that it runs. Nobody else starts it, so there is no need to ask around or compare owners. One assignment runs at a time in each track of the handoff.
    - If the next step is blocked, take the next eligible one. If none is left, write what must clear in the handoff and stop. Say who owns what in the handoff only when it changes.
    - **`Chain check`** (hourly, Helium Medium) only starts work that nobody owns. No one polls, and no one wakes a planning thread.
    - Pre-freeze tests get **one review round and no re-review after the fixes** (owner, 21 December 2026). Only post-freeze SC-048 corrections need the reviewer again.
    - A build check that finds a product defect lists every path at once with a reproducer and sends it straight to the build branch. An independent check follows.
    - After a merge, verify the merged result, not only a clean merge, before a dependent build starts. Merges go through `.tools/chain-step.py merge`.
    - **`pause`** from the owner: running threads finish, commit and stop. Work resumes on `next` or `continue` (owner, 23 December 2026).
    - **A question never stops the chain** (owner, 23 December 2026). For anything that can be changed later, take the recommended option, record it under its SC entry as reversible and not chosen by the owner, list it in the reply and go on. Only these wait: something irreversible, publishing beyond the [standing push rule](../AGENTS.md#publishing), credentials or cost, an SRS edit, and removing an agreed feature. Leave that part open under [Open owner decisions](task-queue.md#open-owner-decisions) and take the next item that does not depend on it.

### Routing

14. **Which model does what.** Current since 29 December 2026. This table replaces every earlier routing note, and older ones are in `git log -p docs/engineering-practices.md`. Whoever launches a thread sets provider, model and effort from it.

    | Work | Model | If it is unavailable |
    |---|---|---|
    | UI: design, tests, builds and fixes | `claudeAgent` · `claude-opus-5-6` `high`, and `xhigh` for Slice 10a builds | Wait |
    | Review of UI work, read-only | `codex` · `gpt-6.3-astra` `medium` | Wait |
    | Non-UI planning, tests, builds, scouts and release checks | Astra `medium`, and `low` for routine work | Helium `high` or `xhigh` for a tightly bounded task, otherwise wait |
    | Review of Astra's work, read-only | Opus 5.6 `high` | Helium `high` for bounded backend work while Claude is signed out, otherwise queue |
    | Review of Helium or non-UI Opus work, read-only | Astra `medium` | Wait |
    | Integration | Astra `low`, and `medium` for conflicts, migrations or complex dependencies | Wait |
    | Hourly `Chain check` | `antigravity` · `gemini-helium` `medium` | Skip the hour |

    - **Never start** Neon, `codex_2`, `antigravity_2` or `antigravity_3` without a new yes from the owner. No `claude-sonnet-5-6` above medium effort: `claude-opus-5-6` `medium` does better per token in the same pool.
    - **At most two Opus 5.6 threads at once,** design plus one other (owner, 27 December). Builds, reviews, subagents and waiting threads count. Queue the rest.
    - **Three threads for each slice or repair: tests, review, build.** Nobody reviews their own work, and the reviewer comes from another vendor than the author. A stand-in works in a thread that wrote none of the tests or code it reviews. Record which model reviewed. The fixes to the tests stay in the tests thread.
    - **A review of Opus work** also looks for slop, hardcoded shortcuts, silent fallbacks, weaker assertions, timeouts or selectors, unrequested refactors, duplicated UI parts, and changes to frozen paths or inline tests. A UI review reports `file:line` and a reproducer for spec, IPC, state, keyboard, focus, reduced motion and frame times. Opus fixes, and [Design requirements](design-requirements.md) set the look.
    - **Non-UI work goes on with its stand-in** after a limit, a failed start or a word from the owner. UI work waits. A reset does not repair a failed sign-in: report that.
    - **A scout** is worth a thread only when it reads more than about 40,000 tokens, its answer fits in a few `file:line` facts, and the next worker need not reopen the material.
    - **Parallel tracks** use separate worktrees, ports, `--output` folders and `xvfb-run -n` displays. Heavy builds share `.tools/heavy.lock`.
    - A complex defect, or one cleared to resume under Rule 8, goes to a fresh thread with the reproducer and the frozen baseline.

## Delivery

15. **Local first.** Commit on local `main` in the owner's checkout. Push `main` when a slice is complete, without asking ([AGENTS.md](../AGENTS.md#publishing) defines complete). Fix red CI without asking. Never discard the owner's local changes. Stage exact paths, because other agents may edit the same tree.
16. **GitHub writes** follow [Publishing in AGENTS.md](../AGENTS.md#publishing). Confirm the account is `Debrato2005` first. Pull requests, releases, deployments and other branches need approval each time.
17. **Documents.** Update the owning doc in the same change. When the work and its documents are both yours, commit them together instead of one commit for each. In a frozen build the implementer commits product files only, and the thread that accepts the build updates the status and the handoff. When an owner rule is new, add it here or to an SC entry. **Audit, triage & bug-hunt reports (owner rule, 2026-12-25):** In the same turn you analyze any report — before replying or moving on — commit every confirmed action item, queued repair and deferred gap into [docs/task-queue.md](task-queue.md) and [docs/session-handoff.md](session-handoff.md) on `main` (behind `flock -w 30 .tools/main-merge.lock` if another thread is active); never leave findings only in chat or defer logging them.

## Explaining

18. **For beginners.** Explain a diagnosis and why the fix works in plain words. Use a Mermaid diagram when a flow or architecture is easier to see than to read.
19. **Prototype with the owner's real numbers**, labelled "Example" where data is stand-in. Show screenshots, not artifact links. Artifacts are public by the owner's wish, but the tool cannot set sharing, so point to the Share menu.

## Design bar

20. Machine prototype four (superseding three) is the target design, with its movement and button feel ([SC-061](srs-clarifications.md#sc-061-machine-prototype-three-is-the-target-design), owner, 24–25 December). Never cut sharpness, keys or charts for speed. Motion must carry meaning. No taglines or helper text; one short context line per number (OU-DES-003, OU-DES-005). **Exact-source parity (owner, 25 December):** Slice 10a builds (`claude-opus-5-6` `effort: xhigh`) must lift exact CSS measurements, gradients, bevels, glows, textures, key/LED/dial geometry and motion physics directly from `.tools/machine-prototypes/source-4/*` (never approximate by eye), build every shared hardware piece once in 10a-2 and reuse it everywhere, and inspect side-by-side synthetic screenshots against Prototype 4 before handing off to review.

## Competitor code

21. **Learn from competitors first.** Before you invent a provider request, a response shape or a design, read how the competitors do it. Any agent may read any public competitor code for direction, whatever its license. Code under MIT, Apache or BSD may be copied: keep its copyright notice and name the source in the commit. Do not copy code from a GPL or unlicensed repository. Write it again in your own way (owner rule, 2026-12-21).
22. **Low-cost scout for competitor code.** Before Opus or Astra studies how competitors solve a task, an Astra Medium scout reads the competitor repositories and reports the relevant files, links, licenses and a short summary of each. Opus or Astra then reads only those parts.
