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
12. **Token efficiency.** Short replies. Search with `rg`, or `graphify explain` and `graphify path` for a named symbol, then read line ranges. Re-run only the failing test, quietly. Run the full suite once before a milestone push.
13. **One word for each step.** Each step starts the next step in a new named thread by itself (owner rule, 2026-12-21). The agent takes the step from "Next step" in the [handoff](session-handoff.md#next-step), and the repository holds all context, so the owner never goes back to an old thread for it. Tests get one review round and no re-review after the fixes (owner rule, 2026-12-21). When a build check finds a product defect, it reports every path to the same requirement in one list, with a reproducer, and the fix starts on the build branch. An independent check follows the fix. A long thread hands off the same step. Stop only for the conditions in the handoff.

### Routing

14. **Which model does what** (from 22 December 2026). Read this rule on local `main` before every launch or continuation, including from worktrees. Keep an active step on its model.

    | Work | Provider instance | Model | Effort |
    |---|---|---|---|
    | Coordination, planning, acceptance tests, complex product fixes, checks of builds without Opus code | `claudeAgent` | `claude-opus-5-6` | `effort: high` |
    | Test review, checks of builds with Opus code, consultation, fallback | `codex` | `gpt-6.3-astra` | `reasoningEffort: medium` |
    | Competitor scouting, product builds and bounded implementation from an exact brief | `antigravity` | `gemini-helium` | `thought_level: xhigh` |

    - The test owner, the implementer and the reviewer are always different threads. Nobody reviews their own work.
    - Helium is eligible from 07:00 IST on 22 December. Until then use only Claude and Astra. Use only the `antigravity` instance until the owner restores `antigravity_2`.
    - Helium reports sources, licenses, changes, command results and remaining failures to Astra for diagnosis. A bounded brief names the goal, files, commands, expected output and stop point, and follows the delegation limits in [AGENTS.md](../AGENTS.md#frozen-acceptance-tests).
    - A complex defect, such as a cross-module failure or a recurring bug, goes to a fresh Opus product thread with the reproducer and the frozen baseline.
    - If Helium is unavailable, Astra takes its work. If Claude cannot start, Astra leads and a separate Astra thread owns the tests.

    **One-time reviews, 22 December 2026.** Claude leads both in sequence at extra high, then starts a third Claude thread at high to resume the queued work. Check the T3 launch keys and recorded results first. Use each key as `clientRequestId` for a fresh top-level `claudeAgent` / `claude-opus-5-6` thread. Never start competing writers or treat a launch as completion.

    1. **OpenUsage · instruction overhaul** (`openusage-instructions-20261222`). Finished on 22 December. [Sources, findings and open points](session-handoff.md#instruction-review-22-december).

    2. **OpenUsage · all slices review · 22 Dec** (`openusage-slices-review-20261222`). Include the first review’s source links in the second thread’s opening brief. During the OpenUsage audit, revisit relevant guidance directly from Claude.dev, Anthropic, Addy Osmani and Boris Cherny, including https://claude.dev/blog/getting-the-most-out-of-opus-5-6/ as an example. Check which ideas fit the repository evidence and owner requirements. Reassess slices 1–10, including accepted work, against original requirements, relevant authorized conversations, SRS, decisions, competitor evidence, code and checks. Identify gaps, regressions, dependencies and unnecessary work. Evaluate architecture, performance and usability. Keep functionality and working UX through Slice 9 and design polish in Slice 10. Update the queue and handoff with evidence and priorities. Preserve scope and owner blocks. Commit locally, mark both reviews complete and resume the eligible queued step exactly once under normal routing.

    If Claude cannot start, report the failure, preserve the unfinished review and let Astra coordinate available work with Helium. Do not mark either review complete or skip ahead. Resolve uncertainty through investigation, Astra consultation or targeted research before escalating material owner decisions. This routing overrides earlier role assignments only. A bounded brief specifies goal, files, commands, expected output and stop point. Follow the delegation checks in [AGENTS.md](../AGENTS.md).

## Delivery

15. **Local first.** Commit on local `main` in the owner's checkout. Push at milestones only (a working product or something important). Fix red CI without asking. Never discard the owner's local changes. Stage exact paths, because other agents may edit the same tree.
16. **GitHub writes** (pushes, PRs, releases) follow [AGENTS.md](../AGENTS.md): confirm the account is `Debrato2005`, push only the requested branch.
17. **Documents.** Update the owning doc in the same change. When the work and its documents are both yours, commit them together instead of one commit for each. In a frozen build the implementer commits product files only, and the thread that accepts the build updates the status and the handoff. When an owner rule is new, add it here or to an SC entry.

## Explaining

18. **For beginners.** Explain a diagnosis and why the fix works in plain words. Use a Mermaid diagram when a flow or architecture is easier to see than to read.
19. **Prototype with the owner's real numbers**, labelled "Example" where data is stand-in. Show screenshots, not artifact links. Artifacts are public by the owner's wish, but the tool cannot set sharing, so point to the Share menu.

## Design bar

20. Matte noir. No gloss, glass, glow, gradients or green accent. Extend the 2026-11-29 baseline in place instead of redesigning. Motion must carry meaning. No taglines or helper text; one short context line per number (OU-DES-003, OU-DES-005).

## Competitor code

21. **Learn from competitors first.** Before you invent a provider request, a response shape or a design, read how the competitors do it. Any agent may read any public competitor code for direction, whatever its license. Code under MIT, Apache or BSD may be copied: keep its copyright notice and name the source in the commit. Do not copy code from a GPL or unlicensed repository. Write it again in your own way (owner rule, 2026-12-21).
22. **Low-cost scout for competitor code.** Before Opus or Astra studies how competitors solve a task, a Helium scout reads the competitor repositories and reports the relevant files, links, licenses and a short summary of each. Opus or Astra then reads only those parts. Helium also takes small tasks with an exact spec and a full check, because Opus and Astra are expensive (owner rule, 2026-12-21).
