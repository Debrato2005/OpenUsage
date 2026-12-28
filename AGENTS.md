# OpenUsage

A desktop app, command-line tool and website that show what people have used and have left across AI coding tools. It observes. It never switches accounts or routes work.

## Where things are

- [docs/SRS.md](docs/SRS.md): requirements. Only the owner edits it. Log a conflict or an owner decision in [docs/srs-clarifications.md](docs/srs-clarifications.md), newest first.
- [docs/session-handoff.md](docs/session-handoff.md#next-step): the live step. When the owner writes `next`, do that step. In a worktree, read it with `git show main:docs/session-handoff.md`.
- [docs/engineering-practices.md](docs/engineering-practices.md): the owner's working rules, and [which model does what](docs/engineering-practices.md#routing). Whoever launches a thread takes its model from the routing on local `main`.
- [docs/task-queue.md](docs/task-queue.md): slices, order and open owner decisions. [docs/README.md](docs/README.md) lists the owner of every other document. Dated records are history.
- [docs/engineering-workflow.md](docs/engineering-workflow.md): commands. `python3 scripts/engineering.py doctor` checks the setup and `verify` picks the checks for a change.

Update the owning document in the same commit as the change. Put a new owner rule in the practices or clarifications file, and replace or shorten an old one instead of adding beside it. Write no Markdown file that nobody asked for.

## Product rules the code can't tell you

- Rust owns secrets, provider sessions, processes, storage and exact arithmetic, behind narrow typed IPC.
- A missing value is not zero. An email address never proves which account it is. Time passing never confirms a reset.
- Improve the experience for users, developers and agents without regressions (SRS §2.3). Screens carry no taglines or helper text, and one short context line per number (OU-DES-003, OU-DES-005).
- Use synthetic data in private temporary homes. Never open credential homes, browser cookies or other tools' logs without the owner's approval. One approval stands (12 December): design prototypes may use token counts and limits from local logs, never message text.

## Frozen acceptance tests

The test owner writes the acceptance tests and Astra reviews them against the SRS before they freeze (SC-048). Nobody reviews their own work.

If you implement, change only the assigned product files. Never add, edit, skip, weaken or delete a test (inline tests included), fixture, clock, evidence check, test command or CI file. If a test looks wrong, report the SRS ID and a reproducer and move on. Only the test owner may correct a demonstrated defect, in a separate change that Astra reviews.

Before delegating, record the starting commit, use an isolated clean checkout and repeat these limits in the task. Before accepting, run `bash tests/check-frozen.sh BASE_SHA` there and read the whole product diff for inline tests or bypasses.

## Working here

- Don't bury yourself in rules (owner, 29 December). They serve the result: read what the job needs, use your judgment and get it done. What the owner asks for directly comes before any limit on threads, models or order. Only publishing, privacy, frozen tests and steps that can't be undone always hold.
- Usage limits are tight. Quality comes first, then tokens ([Rule 12](docs/engineering-practices.md#cost-and-size)): one thread for one outcome, started from a brief that carries the job. Each slice or repair uses three threads: tests, review and build ([steps](docs/session-handoff.md#steps-for-each-slice)). The thread that finishes a step starts the next one. Otherwise no subagents, parallel sessions or polling unless asked.
- Find code, callers and references with `rg`, then read the line ranges you need.
- Use one Cargo command at a time on the shared target, with deadlines and no automatic retries. Make at most one heavy-lock request per thread (chain commands inside it) and leave none queued when the turn ends.
- Commit finished work locally without asking: on `main`, or on the build branch in a worktree. Stage exact paths, because other agents may edit this tree. Preserve secret checks, and never discard changes you didn't make.
- Fix the cause at the point every affected path shares, not only the path the last review named. After three failed attempts across threads and branches, report directly to the owner once and pause retries on that defect under Rule 8. Keep unrelated work moving.
- [docs/artifact-retention.md](docs/artifact-retention.md) and `scripts/storage.py` govern cleanup. Protect source, history, active work, credentials, databases, backups and unique evidence. Remove a worktree only when it is clean and integrated and its unique work is preserved.

## Publishing

- When a slice is complete, push `main` without asking (owner, 22 December). Complete means every part is accepted and merged into `main` and its checks pass. First, `gh api user --jq .login` must print `Debrato2005`.
- The repository is public. Never commit real usage data, names or account details, also not in a commit message or test sample. Use synthetic data in screenshots and records (owner, 22 December).
- The unpushed history was rewritten on 22 December to remove such data. Never merge a branch that starts from the old history: rebase it onto the matching new commit first. Before each push on this computer, `git merge-base --is-ancestor 4fc0de2 main; echo $?` must print exactly `1`.
- Pull requests, releases, deployments and any other branch still need explicit owner approval. Never force-push, publish all refs or create a mirror.
