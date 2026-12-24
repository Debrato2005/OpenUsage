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

14. **Which model does what** (updated 24 December 2026 after Opus 5.6 consultation). Read this rule on local `main` before every launch or continuation, including from worktrees. Keep an active step on its model unless that model hits a limit or fails.

    **Dual-pool cross-vendor routing (`claudeAgent` + `antigravity_3`).** Split work across the **Claude pool** (UI lane + reviews of Gemini work) and the **Antigravity Gemini pool** (non-UI lane + orchestration + reviews of Opus work) so neither 5-hour/weekly quota hits a wall and every slice gets a cross-vendor check. Make `xhigh` an exception rather than a default. Once `codex` (`gpt-6.3-astra` `medium`) returns (28 Dec, or earlier if `codex_2` is enabled), it resumes primary reviews; once `antigravity_2` (26 Dec, 06:00) and `antigravity` (27 Dec, 19:30) reset, move Helium work there first to keep `antigravity_3` dedicated to Neon.

    | Work / Slice Step | Primary | Escalation (only after fail / high risk) | Stand-in (if pool hits limit) |
    |---|---|---|---|
    | Coordination, planning, orchestration | `antigravity_3` · `gemini-4-neon` (`thought_level: high`) | `gemini-4-neon` (`thought_level: xhigh`, cross-slice architecture; `claude-opus-5-6` `xhigh` checks major plan changes) | `gemini-helium` (`thought_level: high`) |
    | Hourly chain check & zero-rebuild disk hygiene | `claudeAgent` · `claude-opus-5-6` (`effort: medium`, owner rule 25 Dec) | `gemini-helium` (`thought_level: high`) | `antigravity_3` · `gemini-4-hydrogen` (`thought_level: medium`) |
    | Routine doc edits | `antigravity_3` · `gemini-4-hydrogen` (`thought_level: medium`) | `gemini-helium` (`thought_level: high`) | `claude-sonnet-5-6` (`effort: medium`) |
    | Bounded search scouts & log triage (must meet 4-point threshold below) | `antigravity_3` · `gemini-helium` (`thought_level: high`; move to `antigravity_2`/`antigravity` when back) | `gemini-helium` (`thought_level: xhigh`, multi-file hunts only) or `gemini-4-neon` (`thought_level: high`) | `claude-sonnet-5-6` (`effort: medium`) |
    | Step 1 & Step 3: Non-UI acceptance tests & review fixes (8a, 6c, Rest of 7, 8 backend, CI) | `antigravity_3` · `gemini-4-neon` (`thought_level: high`) | `gemini-4-neon` (`thought_level: xhigh`, Slice 8 sync & privacy) | `claude-opus-5-6` (`effort: medium`) |
    | Step 1 & Step 3: UI acceptance tests & review fixes (10a, 6b, Slice 8 web) | `claudeAgent` · `claude-opus-5-6` (`effort: high` for Slice 10a; `effort: medium` for 6b & 8 web) | `claude-opus-5-6` (`effort: xhigh`) | `antigravity_3` · `claude-opus-5-5` (`thought_level: medium`) |
    | Step 4a: Scoped non-UI builds (8a, 6c, CI repairs) | `antigravity_3` · `gemini-helium` (`thought_level: high`; `antigravity_2`/`antigravity` when back) | `gemini-4-neon` (`thought_level: high`, after one failed check) | `claude-sonnet-5-6` (`effort: medium`) |
    | Step 4b: Complex non-UI builds (Rest of 7, Slice 8 backend) | `antigravity_3` · `gemini-4-neon` (`thought_level: high`) | `claude-opus-5-6` (`effort: high`, after a second failed fix / Rule 8) | `claude-opus-5-6` (`effort: medium`) |
    | Step 4c: All UI / UX builds (Slice 10a Prototype 4 conversion, 6b widgets, Slice 8 web) | `claudeAgent` · `claude-opus-5-6` (**`effort: xhigh` for ALL Slice 10a builds** — owner rule, 25 Dec; `effort: high` for 6b & 8 web) | `claude-opus-5-6` (`effort: xhigh`) | **No Gemini UI edits** (owner hard rule, 24 Dec); hold UI and run non-UI queue items |
    | Step 2 & Step 5: Independent review of Gemini work | `claudeAgent` · `claude-opus-5-6` (`effort: medium` for 8a/6c/CI; `effort: high` for Rest of 7 & Slice 8) | `claude-opus-5-6` (`effort: xhigh`, disputed findings or high-risk security/IPC/concurrency) | `antigravity_3` · `claude-opus-5-5` (`thought_level: medium`, diff & quiet summaries only) |
    | Step 2 & Step 5: Independent review of Opus work (read-only) | `antigravity_3` · `gemini-4-neon` (`thought_level: high`, read-only) | `gemini-4-neon` (`thought_level: xhigh`, 10a part 2 & Slice 8) | Fresh `antigravity_3` · `claude-opus-5-5` (`thought_level: medium`) |
    | Slice 9 release qualification | Fresh `antigravity_3` · `gemini-4-neon` (`thought_level: high`) runs it; `claude-opus-5-6` (`effort: high`) checks evidence; owner tests | — | — |

    Efficiency, UI & scout guardrails:
    - **Hard UI/UX rule (owner, 24 December 2026):** `gemini-4-neon` (and Helium/Hydrogen) must **never** build, edit or style UI/UX or judge visual aesthetics. Slice 10a prototype conversion is strictly `claude-opus-5-6` (`claudeAgent`), reading `.tools/machine-prototypes/source-*` directly (never the 570–780 KB bundled HTML). Neon may review Opus UI builds **read-only** for spec compliance, frozen paths, IPC/state bugs, keyboard/focus, reduced motion and frame times — reporting `file:line` + reproducer only; Opus fixes and the owner judges look and feel.
    - **No `claude-sonnet-5-6` `high`/`xhigh` (or `claude-sonnet-5-5` `high`):** jump straight to `claude-opus-5-6` `medium` (or `claude-opus-5-5` `medium`), which shares the same pool with better accuracy per token.
    - **Step 3 stays in Step 1's tests thread:** do not switch models mid-thread (breaks prompt caching and the three-thread rule).
    - **Cross-vendor rule:** if a stand-in from the opposite vendor writes tests or code, the reviewer switches vendor too. Nobody reviews their own work.
    - **Scout threshold (Rule 22 + bounded search):** launch a Helium scout only when **all four** hold: (1) raw material > ~40,000 tokens (a fresh thread loads ~18,000 tokens of docs alone), (2) the needed answer fits in ~1,500 tokens of `file:line` facts, (3) the receiver won't need to reopen most of that material, and (4) the target files aren't already known. Most valuable when feeding **Opus** (moves reads off the Claude pool); skip for 8a (known files), reviews, and 10a.
    - **Pacing:** do not start a new step on a pool above 80% of its 5-hour window. Keep `antigravity_3`'s small `claude-opus-5-5` fallback bucket strictly to short diff/summary reviews.

    - **Two parallel lanes approved (owner, 24 December 2026; nothing postponed):** a **Claude UI lane** (`Slice 10a → 6b → 8 web → 10b`) and a **Gemini non-UI lane** (`8a → Rest of 7 → 6c → 8 backend`) may run at the same time. Keep concurrent edits in separate worktrees (only one lane merges to `main` at a time), serialize heavy builds/tests under `.tools/heavy.lock`, and give parallel Playwright/Xvfb runs separate ports, `--output` directories and `xvfb-run -n` display numbers. Full scope stays in — no feature or Slice 8 part is postponed.
    - **Each slice and each repair uses three threads: tests, review and build** (owner, 23 December). The review thread reviews the tests and later checks the build, so one model does both. Nobody reviews their own work.
    - Both `antigravity` and `antigravity_2` are approved for Helium (owner, 24 December). Move Helium there first once they reset on 26–27 Dec so `antigravity_3` stays free for Neon.
    - Use the existing independent review for verification. Routine measurements need no extra review round.
    - The owner leads the design in the Design thread, and Slice 10a builds it (SC-061). Agents do not message that thread. Keep functional UX checks in every slice.
    - A complex defect, such as a cross-module failure or a recurring bug (Rule 8), goes to a fresh high-reasoning product thread with the reproducer and the frozen baseline.
    - **When a model is unavailable, the work goes on with its stand-in.** This always applies: a usage limit, a failed start or a model the owner says is out. Do not wait for the model to return (except the hard UI rule banning Gemini UI edits). The stand-in always works in a thread that did not write the tests or code it reviews (or continues an interrupted non-review thread from its committed and uncommitted work after switching models). With that separation, its review counts wherever AGENTS.md, an SC entry or the handoff names the missing model. Record which model reviewed. After each launch or resume, check once that the thread started.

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

20. Machine prototype four (superseding three) is the target design, with its movement and button feel ([SC-061](srs-clarifications.md#sc-061-machine-prototype-three-is-the-target-design), owner, 24–25 December). Never cut sharpness, keys or charts for speed. Motion must carry meaning. No taglines or helper text; one short context line per number (OU-DES-003, OU-DES-005). **Exact-source parity (owner, 25 December):** Slice 10a builds (`claude-opus-5-6` `effort: xhigh`) must lift exact CSS measurements, gradients, bevels, glows, textures, key/LED/dial geometry and motion physics directly from `.tools/machine-prototypes/source-4/*` (never approximate by eye), build every shared hardware piece once in 10a-2 and reuse it everywhere, and inspect side-by-side synthetic screenshots against Prototype 4 before handing off to review.

## Competitor code

21. **Learn from competitors first.** Before you invent a provider request, a response shape or a design, read how the competitors do it. Any agent may read any public competitor code for direction, whatever its license. Code under MIT, Apache or BSD may be copied: keep its copyright notice and name the source in the commit. Do not copy code from a GPL or unlicensed repository. Write it again in your own way (owner rule, 2026-12-21).
22. **Low-cost scout for competitor code.** Before Opus or Astra studies how competitors solve a task, a Helium scout reads the competitor repositories and reports the relevant files, links, licenses and a short summary of each. Opus or Astra then reads only those parts. Helium also takes small tasks with an exact spec and a full check, because Opus and Astra are expensive (owner rule, 2026-12-21).
