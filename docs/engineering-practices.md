# Engineering practices

The owner's working rules, kept here so any agent can follow them without being told again. Product facts live in the [SRS](SRS.md) and [clarifications](srs-clarifications.md). Commands live in the [engineering workflow](engineering-workflow.md).

## Tests and proof

1. **Tests first, then frozen.** Claude writes the acceptance tests. Astra 6.3 medium reviews them against the SRS before they freeze (SC-048). Only a demonstrated material error or a reproducible verification bottleneck justifies a correction by the test owner, with Astra review. Layers: journeys on the built app, property tests for exact arithmetic and parsers, bounded exhaustive checks for state machines, Kani proofs for the reset rule and integer arithmetic, and mutation testing of core modules. Kani and mutation runs are milestone gates. Keep these checks in protected test directories, not inline. Preserve the requirement and show equivalent or stronger coverage. Write the deterministic acceptance tests before the change. Commit them before delegating product work. Report done only when they pass, with the command output or a screenshot.
2. **A test is the spec.** Fix the product code, never the test. Waits, retries, longer timeouts, keyboard-instead-of-click and looser assertions are not fixes. Change a test only when it is proven wrong against the SRS or an owner decision, and cite the proof.
3. **Deterministic.** Fixed clocks, no network, no sleeps, no real accounts, no model calls. Derive version numbers and digests from one source in code.
4. **Journeys on the real app.** Drive the real built app end to end. Check what a person sees and does. Avoid new unit tests unless strictly required for exact arithmetic or parsers (SC-041); prefer fast E2E checks (owner rule, 2026-12-19). Run only the affected journeys during a fix. Keep desktop rebuilds, long native journeys and performance qualification out of the default fast loop. Run the required independent gates at the milestone.
5. **Evidence-based done.** A claim of done names the check that ran, the platform and whether the data was real or synthetic. Say what was not verified.
6. **Test with synthetic data** in private temporary homes. Never read credential homes, browser cookies or other tools' logs without the owner's approval. The owner may approve a real-log check for a prototype (token counts and limits only, never message text).

## Fixing

7. **Root cause.** Reproduce first. Look for a product race or layout shift before blaming the test.
8. **Three tries.** After three failed attempts at one fix, stop and report. Do not loop.
9. **Infer the implicit requirement.** If a request leaves a gap the owner would plainly want filled, fill it and say so. Ask only about product or visual choices, never plumbing.
10. **Simple path, fewer user steps.** No over-engineering. Ask whether `ccusage` would need a prompt before adding one to first launch (SC-032).

## Cost and size

11. **Lightweight.** OpenUsage must not slow the computer. Respect the memory and CPU budget in SC-041.
12. **Token efficiency.** Short replies. Read narrowly with `graphify query` or `rg`, then line ranges. Do not re-read files you just edited. Re-run only the failing test, quietly. Run the full suite once before a milestone push.
13. **One word for each step.** Each step starts the next step in a new named thread by itself (owner rule, 2026-12-21). The agent takes the step from "Next step" in the [handoff](session-handoff.md#next-step). Each slice uses three threads: tests, review and build. The repository holds all context, so the owner never goes back to an old thread for it. One review round, no re-review after the fixes (owner rule, 2026-12-21). When a build check finds a product defect, record the reproducer and start the fix on the build branch. After the fix, start an independent check. A long thread hands off the same step automatically. Stop only for the conditions in the handoff.
14. **Routing from 22 December 2026.** Before every launch or continuation, read rule 14 on local main, including from worktrees. Until 05:32 IST on 22 December use only Codex Astra 6.3 medium and Antigravity Gemini Helium extra high. Run the two one-time steps below before resuming normal work. For normal work thereafter use Claude Opus 5.6 high for coordination, planning, acceptance-test writing and complex product fixes in separate threads. Astra independently reviews tests and any build containing Opus changes. Opus independently checks other builds. Keep Astra as fallback. Keep the current step on its existing model. Helium scouts competitor code and handles product builds and bounded implementation from an exact brief. Use only `antigravity` until the owner restores the other account. Report sources, licenses, changes, command results and remaining failures to Astra for diagnosis. After both reviews, route complex defects such as cross-module failures or recurring bugs to a fresh Opus product thread. Give it the reproducer and frozen baseline. Only the dedicated test owner may correct demonstrated test defects. Astra takes over if Helium is unavailable. Before the switch or if Claude cannot start, Astra leads and a dedicated Astra thread owns tests. Keep test owner, implementer and reviewer separate. Never review your own work. Preserve all frozen-test safeguards.

    **Owner override, 22 December.** Until 07:00 IST use only Claude and Astra. Claude leads both reviews in sequence at extra high, then starts a third Claude thread at high to resume the queued work. Reserve Astra medium for independent review, consultation and fallback while its budget is low. At or after 07:00 Helium extra high is eligible again for bounded work if available. Do not switch an active step.

    **One-time transition at 05:32 IST, 22 December 2026.** Finish active work at a safe handoff. Preserve the queued step, owner blocks and worktree state. The scheduled coordinator and every handoff must check the T3 launch keys and recorded results first. Use each key as `clientRequestId` for a fresh top-level `claudeAgent` / `claude-opus-5-6` thread with `effort: xhigh`. Pass the relevant brief below. Never start competing writers or treat a launch as completion.

    1. **OpenUsage · instruction overhaul** (`openusage-instructions-20261222`). Read the owner's primary goals, SRS, clarifications and recent engineering evidence. Before auditing or editing instructions, read relevant posts in full across Claude.dev, Anthropic’s official Opus 5.6 and Claude Code guides, Addy Osmani, Boris Cherny and other credible practitioners. Use https://claude.dev/blog/getting-the-most-out-of-opus-5-6/ as an example, not a mandatory checklist. Look for evidence on prompt steering, context, autonomy and verification. Carry a concise account of sources, gaps and applicable lessons into the existing handoff for the slice review. Distinguish measured findings from opinion. Audit applicable editable CLAUDE.md, AGENTS.md, MEMORY.md, skills and project or user-level Claude instructions for duplication, conflict, stale 5.5 advice and excessive steering. Rewrite the Claude guidance for 5.6 and simplify other instructions where justified. Preserve unrelated and cross-project rules, owner decisions, privacy, frozen tests, the normative SRS and this handoff. Leave provider-controlled prompts alone.

       Treat engineering practices as questions to examine. Do rules support root-cause fixes, meaningful comments, minimal files, clear acceptance criteria and evidence of completion? Where do they hinder autonomy, performance or usability? Inspect the repository for concrete effects. Consult a separate Astra 6.3 medium reviewer, resolve disagreements with evidence and verify changes. Fix demonstrated in-scope problems in isolated changes under the existing test and independent review process. Record sources, outcomes, remaining risks and the pending step in the handoff. Commit local project changes and launch step 2 only after verification.

    2. **OpenUsage · all slices review · 22 Dec** (`openusage-slices-review-20261222`). Include the first review’s source links in the second thread’s opening brief. During the OpenUsage audit, revisit relevant guidance directly from Claude.dev, Anthropic, Addy Osmani and Boris Cherny, including https://claude.dev/blog/getting-the-most-out-of-opus-5-6/ as an example. Check which ideas fit the repository evidence and owner requirements. Reassess slices 1–10, including accepted work, against original requirements, relevant authorized conversations, SRS, decisions, competitor evidence, code and checks. Identify gaps, regressions, dependencies and unnecessary work. Evaluate architecture, performance and usability. Keep functionality and working UX through Slice 9 and design polish in Slice 10. Update the queue and handoff with evidence and priorities. Preserve scope and owner blocks. Commit locally, mark both reviews complete and resume the eligible queued step exactly once under normal routing.

    If Claude cannot start, report the failure, preserve the unfinished review and let Astra coordinate available work with Helium. Do not mark either review complete or skip ahead. Resolve uncertainty through investigation, Astra consultation or targeted research before escalating material owner decisions. This routing overrides earlier role assignments only. A bounded brief specifies goal, files, commands, expected output and stop point. Follow the delegation checks in [AGENTS.md](../AGENTS.md).

## Delivery

15. **Local first.** Commit on local `main` in the owner's checkout. Push at milestones only (a working product or something important). Fix red CI without asking. Never discard the owner's local changes. Stage exact paths, because other agents may edit the same tree.
16. **GitHub writes** (pushes, PRs, releases) follow [AGENTS.md](../AGENTS.md): confirm the account is `Debrato2005`, push only the requested branch.
17. **Documents.** Update the owning doc in the same change. When an owner rule is new, add it here or to an SC entry.

## Explaining

18. **For beginners.** Explain a diagnosis and why the fix works in plain words. Use a Mermaid diagram when a flow or architecture is easier to see than to read.
19. **Prototype with the owner's real numbers**, labelled "Example" where data is stand-in. Show screenshots, not artifact links. Artifacts are public by the owner's wish, but the tool cannot set sharing, so point to the Share menu.

## Competitor code

21. **Learn from competitors first.** Before you invent a provider request, a response shape or a design, read how the competitors do it. Any agent may read any public competitor code for direction, whatever its license. Code under MIT, Apache or BSD may be copied: keep its copyright notice and name the source in the commit. Do not copy code from a GPL or unlicensed repository. Write it again in your own way (owner rule, 2026-12-21).
22. **Low-cost scout for competitor code.** When Opus or Astra needs to know how competitors solve a task, it first sends a scout task to Antigravity Gemini Helium at extra high. The scout reads the competitor repositories and reports the relevant files, links, licenses and a short summary of each. Opus or Astra then reads only those parts and does the work. Gemini Helium also takes small tasks with an exact spec and a full check. Opus and Astra are expensive, so they do only the work that needs a strong model (owner rule, 2026-12-21).

## Design bar

20. Matte noir. No gloss, glass, glow, gradients or green accent. Extend the 2026-11-29 baseline in place instead of redesigning. Motion must carry meaning. No taglines or helper text; one short context line per number (OU-DES-003, OU-DES-005).

```mermaid
flowchart LR
  A[Brief] --> B[Frozen tests]
  B --> C[Fix code]
  C --> D{Tests pass?}
  D -- no, under 3 tries --> C
  D -- yes --> E[Evidence + docs]
  E --> F[Local commit]
  F --> G[Milestone push]
```
