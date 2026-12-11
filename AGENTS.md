OpenUsage shows what you have used and what you have left across your AI coding tools.
Use Linux commands directly. Check the executor and working directory first.
Push a branch only when the owner explicitly asks, as Debrato2005 after confirming `gh api user --jq .login`. Never publish releases, create pull requests or call other GitHub write APIs without explicit owner approval.
Before edits, check Git status and preserve unrelated work. Read docs/implementation-status.md and the SRS IDs that the task names, not the entire history. docs/README.md maps every document.
docs/SRS.md is normative, and only the owner changes it. Record conflicts in docs/srs-clarifications.md. The user controls execution.
Follow SRS Section 2.3. Every decision improves user, developer and agent experience together and breaks nothing. Add no taglines or helper text; a number may carry one short context line (OU-DES-003, OU-DES-005). If a screen needs more, fix the layout.
Use one bounded assignment with acceptance criteria and a stopping condition. One primary agent is the default. Delegate only independent, authorized work with separate ownership. Report and stop after the local commit.
Use scripts/engineering.py doctor and verify; follow docs/engineering-workflow.md. Use deadlines, targeted checks and no automatic retries. Run full renderer/workspace checks at applicable milestones. Native acceptance and affected security-critical checks remain mandatory.
Keep secrets, provider sessions, processes, storage and exact arithmetic in Rust with narrow typed IPC. Never inspect existing credential homes, browser cookies or other tools' logs without explicit approval. Test with private temporary homes and synthetic data.
Missing metrics are not zero. Email is not verified identity. Time alone does not confirm a reset. Claim only executed evidence, with its real/synthetic and platform scope.
One fact has one home. Update the doc that owns it in the same change, as docs/README.md lists. Treat the records listed there as history, not instructions.
Use the project root, ordinary Git commits and one shared Cargo target. Preserve secret-check hooks and review staged paths. Never publish all refs or create publication mirrors. Keep unfinished work explicitly unverified.
Follow docs/artifact-retention.md and reuse scripts/storage.py. Normal verification retains metadata, not binaries. Preserve source, history, active work, credentials, databases, backups and unique evidence. Remove only integrated clean worktrees after preserving unique work.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

When the user types `/graphify`, use the installed graphify skill or instructions before doing anything else.

Rules:
- For codebase questions, first run `graphify query "<question>"` when graphify-out/graph.json exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- Dirty graphify-out/ files are expected after hooks or incremental updates; dirty graph files are not a reason to skip graphify. Only skip graphify if the task is about stale or incorrect graph output, or the user explicitly says not to use it.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).

<!-- local-research:start -->
## Local research tools

For public web and paper research, prefer the installed `local-research` skill and MCP tools.
Read the [shared workspace guide](../LOCAL_RESEARCH.md) when a task needs research. It includes CLI fallback, limits, and current evidence.

Keep this project's source, privacy, validation, and authorization rules. This tooling does not establish application support or scientific qualification.
Honor explicit user requests for another provider. Do not claim universal access or proven superiority over Firecrawl.
<!-- local-research:end -->
