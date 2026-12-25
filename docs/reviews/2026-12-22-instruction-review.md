# Instruction review, 22 December 2026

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

- Of 205 commits since 20 December, 108 changed only documents, and 97 touched the [session handoff](../session-handoff.md). It had grown to 105 KB, with finished evidence inside "Next step". An agent had to read past it to find the live step.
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
| [Engineering practices](../engineering-practices.md) | Rule 14 is the one home of the routing. Rule 7 asks for every path to the same requirement. Rule 8 questions the design after a second failed fix and counts attempts across threads. Rule 13 asks a build check for all paths in one list. Rule 17 joins the work and its documents in one commit, except in frozen builds. |
| [Engineering workflow](../engineering-workflow.md) | Affected renderer specs run while fixing, and the full suite runs at the milestone, as rule 4 says. |
| Session handoff | Holds the live step and standing steps. Finished evidence moved to the [record](2026-12-22-slice-evidence.md). |

**Open points for the owner**

- **Push permission.** Answered on 22 December: agents push `main` when a slice is complete ([SC-054](../srs-clarifications.md#sc-054-when-agents-push)).
- **History cleanup, 22 December.** Names, account handles, real usage data and two real screenshots were removed from the unpushed commits, so those commits have new IDs. The old history stays on this computer as `refs/archive/before-name-removal`, and `.recovery/first-push/commit-map.tsv` maps the IDs.

**Checked.** Instruction text that loads in every OpenUsage session fell from 20.3 KB to about 11 KB, and the starting context of a fresh Claude session from about 55,800 to 45,900 tokens. That session, asked from its loaded context alone, gave the right answers about pushes, a second failed fix, web tools and the live step, and named the remaining conflicts, which are now fixed. Every line of the old handoff was in the new handoff, the record or rule 14, and links resolve.

**Independent check.** Astra 6.3 medium read the difference once and raised six points. We took five: the stop rule counts attempts per defect, frozen builds commit product files only, the shared admission check for spacing is a question to test and not a finding, two GitHub identity details came back, and `AGENTS.md` no longer repeats the evidence rule. We kept TinyFish as the web default, because the owner chose it on 17 December, after the older guide. It agreed with the renderer wording and with rule 14.

**Risks.** No before-and-after test measured the effect on real work. If an agent repeats a mistake that a removed line prevented, add that one line back. The originals are in Git and in the owner's local backup.
