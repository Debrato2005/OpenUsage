# OpenUsage

Show what people have used and what they have left across AI coding tools.

## Start

- Check the executor, project root and Git status first. Use Linux commands. Preserve unrelated work.
- Read `docs/implementation-status.md` and named requirements. Update the owning doc from `docs/README.md` alongside the change. Records are history only.
- The owner controls execution and alone edits normative `docs/SRS.md`. Log conflicts in `docs/srs-clarifications.md`.
- Define one outcome, acceptance criteria and stopping point. Use one agent unless authorized independent work has separate ownership.
- When the owner writes `next`, do the step under "Next step" in `docs/session-handoff.md` on `main`. In a worktree, read it with `git show main:docs/session-handoff.md`. Update that section in your commit, then start the next step in a new thread as "Next step" describes.

## Build

- Follow SRS §2.3. Improve user, developer and agent experience without regressions. Fix layout. No taglines or helper text. One short context line per number (OU-DES-003, OU-DES-005).
- Rust owns secrets, provider sessions, processes, storage and exact arithmetic behind narrow typed IPC. Missing differs from zero. Email cannot verify identity. Time alone cannot confirm resets.
- Test with synthetic data in private temporary homes. Never inspect credential homes, browser cookies or other tools’ logs without explicit approval.
- Follow `docs/engineering-workflow.md`. Run `python3 scripts/engineering.py doctor` and `verify`. Use deadlines, targeted checks, one shared Cargo target and no automatic retries. Run milestone suites and mandatory native and security checks.
- Follow `docs/artifact-retention.md` using `scripts/storage.py`. Retain metadata by default. Protect source, history, active work, credentials, databases, backups and unique evidence. Remove only integrated clean worktrees after preserving unique work.

## Frozen acceptance tests

**Routing from 22 December 2026.** Before every launch or continuation, read rule 14 on local main, including from worktrees. Before 05:30 IST on 22 December use only Codex Astra 6.3 medium and Antigravity Gemini Helium extra high. From 05:30 IST prefer Claude Opus 5.6 high for coordination, planning, acceptance-test writing and complex product fixes in separate threads. Astra independently reviews tests and any build containing Opus changes. Opus independently checks other builds. Keep Astra as fallback. Keep the current step on its existing model. Follow [rule 14](docs/engineering-practices.md) for the one-time review and fallback test ownership.

Normally Claude writes the frozen acceptance tests. Astra 6.3 medium reviews them against the SRS before they freeze (SC-048). Implementation agents may run tests and change assigned product files only. Never add, edit, skip, weaken or delete tests (including inline tests), fixtures, clocks, evidence checks, test commands or CI. Report suspected test defects with the SRS ID and reproducer. Only the test owner can correct a demonstrated material test defect, in a separate change that Astra reviews. Before delegating, record the starting commit, repeat these boundaries in the task and use an isolated clean checkout. Before accepting work run `bash tests/check-frozen.sh BASE_SHA` there and review the full product diff for inline tests or bypasses.

## Token budget

Usage limits are tight. Save tokens by cutting waste, never by cutting tests or quality.

- One task per session, started from a short brief: goal, acceptance tests, files, ruled-out approaches. Don't resume long or idle sessions: after an hour the prompt cache is gone and the whole history is re-read. The three slice threads in `docs/session-handoff.md` are the exception while they stay short. Near the end of a session, write a handoff brief and stop.
- Choose model and effort at the start and keep them; switching rebuilds the cache. Routine work runs at medium effort.
- Read narrowly: `graphify query` or `rg` first, then line ranges. Don't re-read files you just edited.
- While fixing, re-run only what failed, with quiet output. Run the full suite once before the PR, and not again if nothing changed.
- No subagents, parallel sessions or polling loops unless asked. A subagent fits only high-volume reading where just the conclusion matters.
- After three failed attempts at the same fix, stop and report.

## Finish

Review staged paths, preserve secret checks and make an ordinary local commit. Report executed checks, platform, real or synthetic data and unverified work. Stop.

GitHub writes, PRs and releases require explicit owner approval. Push only a requested branch after `gh api user --jq .login` confirms `Debrato2005`. Never publish all refs or create publication mirrors.

## Owner rules and queue

- Working rules, tests-first practice and model routing: [docs/engineering-practices.md](docs/engineering-practices.md).
- Ordered work list and open owner decisions: [docs/task-queue.md](docs/task-queue.md).
- Requirement readings and owner decisions: [docs/srs-clarifications.md](docs/srs-clarifications.md) (newest entries first).
- Record any new owner rule in one of these files in the same change.

## Graphify

For `/graphify`, use the installed skill first. With `graphify-out/graph.json`, start codebase questions with `graphify query "<question>"` even when dirty. Skip only for graph defects or explicit opt-out. Use `graphify path` for relationships, `graphify explain` for concepts and `graphify-out/wiki/index.md` when available for navigation. Reserve `GRAPH_REPORT.md` for architecture reviews or insufficient results. After code changes run `graphify update .`.

<!-- local-research:start -->
## Research

For public web and paper research, read [the workspace guide](../LOCAL_RESEARCH.md). Prefer `local-research` and its MCP tools unless the user specifies another provider. Preserve source, privacy, authorization and validation rules. Tool access proves neither product support nor scientific qualification. Avoid universal access or superiority claims.
<!-- local-research:end -->
