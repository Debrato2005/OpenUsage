# Engineering practices

The owner's working rules, kept here so any agent can follow them without being told again. Product facts live in the [SRS](SRS.md) and [clarifications](srs-clarifications.md). Commands live in the [engineering workflow](engineering-workflow.md). Other documents cite these rules by number, so keep the numbers.

## Tests and proof

1. **Tests first, then frozen.** The test owner writes the acceptance tests before the change, and Astra 6.3 medium reviews them against the SRS before they freeze (SC-048). Commit them before you delegate product work, in the protected test directories rather than inline. Journeys on the built app come first. Property tests cover exact arithmetic and parsers, bounded exhaustive checks cover state machines, Kani proofs cover the reset rule and integer arithmetic, and mutation tests cover core modules. Kani and mutation runs are milestone gates. After the freeze, only a demonstrated material error or a reproducible verification bottleneck justifies a correction. The test owner makes it, with Astra review, and keeps the requirement and equal or stronger coverage.
2. **A test is the spec.** Fix the product code, never the test. Waits, retries, longer timeouts, keyboard-instead-of-click and looser assertions are not fixes. Change a test only when it is proven wrong against the SRS or an owner decision, and cite the proof.
3. **Deterministic.** Fixed clocks, no network, no sleeps, no real accounts, no model calls. Derive version numbers and digests from one source in code.
4. **Journeys on the real app.** Drive the real built app end to end and check what a person sees and does. Avoid new unit tests unless exact arithmetic or parsers strictly need them (SC-041, owner rule, 2026-12-19). While fixing, run only the affected journeys. Desktop rebuilds, long native journeys and performance qualification stay out of the fast loop. The required independent gates run at the milestone.
5. **Evidence-based done.** A claim of done names the check that ran, its result, the platform and whether the data was real or synthetic, with the command output or a screenshot. Say what was not verified.
6. **Test with synthetic data** in private temporary homes. Never read credential homes, browser cookies or other tools' logs without the owner's approval. The owner may approve a real-log check for a prototype (token counts and limits only, never message text).

## Fixing

7. **Root cause.** Reproduce first. Look for a product race or layout shift before blaming the test. Then list every path that can break the same requirement and fix it at the point they share. The provider spacing defect (SC-052) came back three times because each fix covered only the path the last review had named.
8. **Three tries.** If a second fix for the same requirement fails, question the design before trying another. After three failed attempts at one defect, stop and report. Count them across threads and branches.
9. **Infer the implicit requirement.** If a request leaves a gap the owner would plainly want filled, fill it and say so. Ask only about product or visual choices, never plumbing.
10. **Simple path, fewer user steps.** No over-engineering. Ask whether `ccusage` would need a prompt before adding one to first launch (SC-032).

## Cost and size

11. **Lightweight.** OpenUsage must not slow the computer. The memory, size and CPU limits are OU-NFR-017 and OU-NFR-018 (SC-048).
12. **Token efficiency.** Short replies. Search with `rg`, or `graphify explain` and `graphify path` for a named symbol, then read line ranges. Re-run only the failing test, quietly. Run the full suite once before a push.
13. **One word for each step.** Each step starts the next step in a new named thread by itself (owner rule, 2026-12-21). The agent takes the step from "Next step" in the [handoff](session-handoff.md#next-step), and the repository holds all context, so the owner never goes back to an old thread for it. Tests get one review round and no re-review after the fixes (owner rule, 2026-12-21). When a build check finds a product defect, it reports every path to the same requirement in one list, with a reproducer, and the fix starts on the build branch. An independent check follows the fix. A long thread hands off the same step. Stop only for the conditions in the handoff. When the owner writes `pause`, running threads finish their current step, commit and record the next one, but launch or continue nothing. Work starts again only when the owner writes `next` or `continue` (owner rule, 2026-12-23).

### Routing

14. **Which model does what** (updated 24 December 2026). Read this rule on local `main` before every launch or continuation, including from worktrees. Keep an active step on its model unless that model hits a limit or fails.

    **Temporary override — `antigravity_3` only (owner, 24 December 2026; active until the owner approves switching back after `claudeAgent` and `codex` renew).** Do not launch or continue threads on `claudeAgent` or `codex` while this override is active — **except Slice 10a (UI/UX prototype conversion), which is reserved strictly for `claude-opus-5-6` (`claudeAgent`) once the owner confirms `claudeAgent` is reset/renewed.** For all non-UI slices, this override supersedes older `Who` labels in [task-queue.md](task-queue.md). `antigravity_3` has two separate quota buckets: a **Gemini bucket** (`gemini-4-neon`, `gemini-helium`, `gemini-4-hydrogen`) for high-turn work, and a smaller **Claude 5.5 bucket** (`claude-opus-5-5`, `claude-sonnet-5-5`) reserved for short, quiet, high-leverage turns. Once `antigravity` or `antigravity_2` resets (26–27 Dec), send low-cost Helium tasks there first to protect `antigravity_3`'s Gemini bucket for Neon.

    | Work / Slice Step | Primary (`antigravity_3`) | Escalation (after fail / high complexity) | Fallback (if bucket hits limit) |
    |---|---|---|---|
    | Coordination, orchestration, triage, planning, SRS/doc checks | `gemini-4-neon` (`thought_level: high`) | `gemini-4-neon` (`thought_level: xhigh`) | `gemini-helium` (`thought_level: high`) or `gemini-4-hydrogen` (`thought_level: high`) |
    | Hourly chain check & low-complexity, highly constrained tasks with clear instructions (scouts, benchmarks, profiling, diagnostics, routine doc/handoff edits) | `gemini-helium` (`thought_level: high`) or `gemini-4-hydrogen` (`thought_level: medium`–`high`) | `gemini-helium` (`thought_level: xhigh`, only for multi-file perf hunts) | `gemini-4-neon` (`thought_level: medium`) |
    | Step 1: Writing frozen acceptance tests | `gemini-4-neon` (`thought_level: xhigh`) | `claude-opus-5-5` (`thought_level: medium`, short spec check only) | `gemini-helium` / `gemini-4-hydrogen` (`thought_level: xhigh`) |
    | Step 2 & Step 5: Independent test review, code review & build checks | `claude-opus-5-5` (`thought_level: medium`, cross-vendor check; diff & quiet summaries only) | `claude-opus-5-5` (`thought_level: high`, high-risk Rust/IPC/security diff) | Fresh `gemini-4-neon` (`thought_level: xhigh`) thread that wrote neither tests nor build |
    | Step 3: Applying exact review fixes (`R1..Rn`) | `gemini-helium` (`thought_level: high`) or `gemini-4-hydrogen` (`thought_level: high`) | `gemini-4-neon` (`thought_level: high`) | `claude-sonnet-5-5` (`thought_level: low`) |
    | Step 4a: Scoped builds, review-list repairs, CLI/bar/export (6a–6c, 8a) | `gemini-helium` (`thought_level: high` → `xhigh`) or `gemini-4-hydrogen` (`thought_level: high` → `xhigh`) | `gemini-4-neon` (`thought_level: high`) | `claude-sonnet-5-5` (`thought_level: medium`, tightly scoped) |
    | Step 4b: Core Rust/IPC/daemon builds (7a, 7, 8 backend) | `gemini-4-neon` (`thought_level: high`) | `gemini-4-neon` (`thought_level: xhigh`) → `claude-opus-5-5` (`thought_level: high`) on Rule 8 (2nd failed fix) | `gemini-helium` / `gemini-4-hydrogen` (`thought_level: xhigh`) |
    | Step 4c: Slice 10a UI / UX & Prototype 3 conversion | **Hold for `claude-opus-5-6` (`claudeAgent`, `effort: high`)** — owner hard rule (24 Dec): **Neon must never work on UI/UX** | `claude-opus-5-6` (`effort: xhigh`) | **No Gemini fallback.** While `claudeAgent` is out, leave Slice 10a waiting and run non-UI queue items next: **6a → 8a → Rest of 7** (keep 6b & 8 after 10a) |

    Temporary efficiency & UI guardrails:
    - **Hard UI/UX rule (owner, 24 December 2026):** `gemini-4-neon` must **never** build UI/UX or convert the design prototype into the real app. Slice 10a builds are strictly `claude-opus-5-6` (`claudeAgent`).
    - Never run `claude-sonnet-5-5` at `high` (escalate `medium` → `claude-opus-5-5` `medium`).
    - Keep `claude-opus-5-5` / `claude-sonnet-5-5` threads short and quiet: inspect diffs and tail summaries only; run noisy test loops on `gemini-helium` / `gemini-4-hydrogen` / `gemini-4-neon`.
    - Reserve `gemini-helium` `xhigh` for multi-file scoped builds (Step 4a) and hard perf hunts — use `high` for routine low-cost tasks and hourly checks so it does not drain the shared Gemini bucket.
    - Do not switch models mid-thread unless recovering from a rate limit or failure (switching breaks prompt caching).
    - Keep reviews independent across vendors wherever quota allows: Gemini builds/tests ↔ `claude-opus-5-5` reviews; Slice 10a `claude-opus-5-6` UI builds ↔ `gpt-6.3-astra` `medium` (when back) or a fresh review thread (never Neon editing UI).

    **Permanent routing (resume only after the owner approves switching back once `claudeAgent` and `codex` renew).**

    | Work | Provider instance | Model | Effort |
    |---|---|---|---|
    | Coordination, orchestration, hourly chain check, triage, bounded research | `antigravity_3` | `gemini-4-neon` | `thought_level: high` (escalate to `xhigh` for cross-slice architecture) |
    | Step 2 & Step 5: Primary independent review of tests and builds, SRS analysis, consultation | `codex` (or `codex_2`) | `gpt-6.3-astra` | `reasoningEffort: medium` |
    | Secondary cross-vendor review (while Astra is out or wrote code) | `antigravity_3` | `gemini-4-neon` | `thought_level: xhigh` |
    | Step 1: Frozen acceptance tests; Step 4b: Core Rust/IPC/daemon & Slice 10a UI/motion builds | `claudeAgent` | `claude-opus-5-6` | `effort: high` (`medium` for standard multi-file builds; `xhigh` only for Rule 8 2nd failures or tertiary review) |
    | Step 3: Applying exact `R1..Rn` test fixes; Step 4a: Scoped builds & review-list repairs | `claudeAgent` | `claude-sonnet-5-6` | `effort: high` (`medium` for docs/handoff; never `xhigh` — escalate to Opus 5.6 `medium`) |
    | Competitor scouting, benchmarks, profiling, diagnostics, bounded builds | `antigravity` or `antigravity_2` | `gemini-helium` | `thought_level: high` (`xhigh` only for multi-file bounded builds) |

    - **Each slice and each repair uses three threads: tests, review and build** (owner, 23 December). The review thread reviews the tests and later checks the build, so one model does both. Nobody reviews their own work.
    - Both `antigravity` and `antigravity_2` are approved for Helium (owner, 24 December). Keep routine Helium work off `antigravity_3` while `antigravity` or `antigravity_2` has quota so `antigravity_3` stays free for Neon.
    - Give bounded investigations, regression reproductions, benchmarks, profilers, competitor scouts and other low-complexity, tightly constrained tasks with clear instructions to the low-cost worker first (`gemini-helium` `high` / `gemini-4-hydrogen` under the temporary override, `gemini-helium` `high` in permanent routing). Include the goal, files, commands, expected result and stop point. Follow the [delegation limits](../AGENTS.md#frozen-acceptance-tests). Escalate only the unresolved question with its evidence.
    - Use the existing independent review for verification. Routine measurements need no extra review round.
    - The owner leads the design in the Design thread, and Slice 10a builds it (SC-061). Agents do not message that thread. Keep functional UX checks in every slice.
    - A complex defect, such as a cross-module failure or a recurring bug (Rule 8), goes to a fresh high-reasoning product thread with the reproducer and the frozen baseline.
    - **When a model is unavailable, the work goes on with its stand-in.** This always applies: a usage limit, a failed start or a model the owner says is out. Do not wait for the model to return. The stand-in always works in a thread that did not write the tests or code it reviews (or continues an interrupted non-review thread from its committed and uncommitted work after switching models). With that separation, its review counts wherever AGENTS.md, an SC entry or the handoff names the missing model. Record which model reviewed. After each launch or resume, check once that the thread started.

    **One-time reviews, 22 December 2026. Both are complete.** Do not launch them again. Git holds the owner's brief at `3df4fd7`.

    1. **OpenUsage · instruction overhaul** (`openusage-instructions-20261222`). [Sources, findings and open points](session-handoff.md#instruction-review-22-december).
    2. **OpenUsage · all slices review · 22 Dec** (`openusage-slices-review-20261222`). [Verdicts and evidence](reviews/2026-12-22-all-slices-review.md).

    "Baseline repairs · direct spacing build" (`openusage-spacing-build-20261222`) finished the spacing build and does the refresh repairs. Do not launch it again. The [handoff](session-handoff.md#next-step) has the live work.

    - **A question never stops the chain** (owner, 23 December: the chain must keep going). For a calculation, threshold, wording or another detail that can be changed later, take the recommended option, record it under its SC entry as reversible and not chosen by the owner, list it at the end of the reply and go on. Only these wait for the owner: something irreversible, publishing beyond the [standing push rule](../AGENTS.md#publishing), credentials or cost, an SRS edit, and removing an agreed feature. Then leave only that part open under [Open owner decisions](task-queue.md#open-owner-decisions) and start the next queue item that does not depend on it.

    Resolve uncertainty through investigation, consultation or targeted research before escalating material owner decisions. This routing overrides earlier role assignments only. A bounded brief specifies goal, files, commands, expected output and stop point. Follow the delegation checks in [AGENTS.md](../AGENTS.md).

## Delivery

15. **Local first.** Commit on local `main` in the owner's checkout. Push `main` when a slice is complete, without asking ([AGENTS.md](../AGENTS.md#publishing) defines complete). Fix red CI without asking. Never discard the owner's local changes. Stage exact paths, because other agents may edit the same tree.
16. **GitHub writes** follow [Publishing in AGENTS.md](../AGENTS.md#publishing). Confirm the account is `Debrato2005` first. Pull requests, releases, deployments and other branches need approval each time.
17. **Documents.** Update the owning doc in the same change. When the work and its documents are both yours, commit them together instead of one commit for each. In a frozen build the implementer commits product files only, and the thread that accepts the build updates the status and the handoff. When an owner rule is new, add it here or to an SC entry.

## Explaining

18. **For beginners.** Explain a diagnosis and why the fix works in plain words. Use a Mermaid diagram when a flow or architecture is easier to see than to read.
19. **Prototype with the owner's real numbers**, labelled "Example" where data is stand-in. Show screenshots, not artifact links. Artifacts are public by the owner's wish, but the tool cannot set sharing, so point to the Share menu.

## Design bar

20. Machine prototype three is the target design, with its movement and button feel ([SC-061](srs-clarifications.md#sc-061-machine-prototype-three-is-the-target-design), owner, 24 December). Never cut sharpness, keys or charts for speed. Motion must carry meaning. No taglines or helper text; one short context line per number (OU-DES-003, OU-DES-005).

## Competitor code

21. **Learn from competitors first.** Before you invent a provider request, a response shape or a design, read how the competitors do it. Any agent may read any public competitor code for direction, whatever its license. Code under MIT, Apache or BSD may be copied: keep its copyright notice and name the source in the commit. Do not copy code from a GPL or unlicensed repository. Write it again in your own way (owner rule, 2026-12-21).
22. **Low-cost scout for competitor code.** Before Opus or Astra studies how competitors solve a task, a Helium scout reads the competitor repositories and reports the relevant files, links, licenses and a short summary of each. Opus or Astra then reads only those parts. Helium also takes small tasks with an exact spec and a full check, because Opus and Astra are expensive (owner rule, 2026-12-21).
