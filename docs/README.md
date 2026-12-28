# Documentation map

One fact has one home. Change it there, and link to it from anywhere else.

## Where things live

| Question | Home |
|---|---|
| What is OpenUsage? | [README](../README.md) |
| What does OpenUsage do, what works and what is next, in one picture? | [Feature map](feature-map.md) |
| Where can I find a feature by name or trace an earlier idea? | [Feature catalog](feature-catalog.md) |
| Which ideas from the chats are done, open or rejected? | [Idea ledger](idea-ledger.md) |
| Where are the original links, competitor findings and launch checks? | [Original links](requirements/monitoring-launch.md#original-links-in-submission-order), [47 competitors and license metadata](requirements/monitoring-launch.md#competitor-coverage-and-license-inventory), [launch decisions](requirements/monitoring-launch.md#launch-decisions) |
| What must it do? | [SRS](SRS.md) |
| What belongs in the combined workbench and website release? | [Workbench requirements](workbench-requirements.md) and [ten additions](workbench-requirements.md#playful-workbench) |
| What did the owner ask of the design, and what is still open? | [Design requirements](design-requirements.md) |
| What is the target design? | [SC-061](srs-clarifications.md#sc-061-machine-prototype-three-is-the-target-design) |
| How did the earlier design improve on the workbench? | [Design baseline and comparison](design/interactive-dashboard.md#workbench-design-baseline) |
| How is it built? | [Architecture](architecture.md) |
| What do stored and exported values mean? | [Data contracts](data-contracts.md) |
| How are identity, local bindings, and duplicate limits handled? | [Draft identity contract](identity-contract.md) |
| What can each usage source measure? | [Provider capabilities](provider-capabilities.md) |
| What proves a source matches the live provider? | [Provider evidence](provider-evidence.md) |
| What works today? | [Implementation status](implementation-status.md) |
| What is next, and what waits on the owner? | [Task queue](task-queue.md) |
| Where do I resume? | [Next step](session-handoff.md#next-step) · [Planning and worker briefs](session-handoff.md#briefs) via [brief.py](../tools/brief.py) |
| What proves it? | [Acceptance traceability](acceptance-traceability.md) |
| Which existing tests stay, merge or move? | [Test inventory](test-inventory.md) |
| What does it cost in time and memory? | [Performance report](performance-report.md) |
| Why was a requirement read this way? | [SRS clarifications](srs-clarifications.md) |
| Where are settled slices, SC decisions, and handoff history archived? | [Archive](archive/) ([traceability](archive/acceptance-traceability-settled.md), [clarifications](archive/srs-clarifications-settled.md), [handoff](archive/session-handoff-archive.md), [status history](implementation-history.md)) |
| How do I look up an SRS, AT, or SC ID without reading monolith docs? | `python3 scripts/srs-lookup.py <ID ...>` (`--list-sections`, `--search <regex>`) |
| Why was a service built this way? | [Decisions](decisions/) |
| How should it look? | [Design foundations](design/desktop-foundations.md) |
| What does each chart mean, and how does it respond? | [Interactive dashboard](design/interactive-dashboard.md) |
| How do I build and contribute? | [Contributing](../CONTRIBUTING.md) |
| How do I verify a change? | [Engineering workflow](engineering-workflow.md) |
| How do native journeys run? | [Native tests](../tests/native/README.md) |
| How does the Codex crate work? | [Codex crate](../crates/openusage-codex/README.md) |
| How are local logs read? | [Local logs crate](../crates/openusage-locallogs/README.md) |
| How does the command line work? | [CLI crate](../crates/openusage-cli/README.md) |
| How does the leaderboard service work? | [Leaderboard service](../website/leaderboard/README.md) |
| How does private web sync work? | [Private sync service](../website/private-sync/README.md) |
| How does its Rust client work? | [Leaderboard client](../crates/openusage-board/README.md) |
| How are the icons made? | [Icons](../desktop/src-tauri/icons/README.md) |
| Why is glib patched? | [Patch note](../vendor/glib-0.18.5/OPENUSAGE-PATCH.md) |
| What may I keep or delete? | [Artifact retention](artifact-retention.md) |
| How do I install, upgrade or remove it? | [Install](install.md) |
| What does the release protect against? | [Threat model](threat-model.md) |
| What does the app keep, send, and delete? | [Security and privacy](security-and-privacy.md) |
| Which platforms and tools have test evidence? | [Compatibility matrix](compatibility-matrix.md) |
| What is in a release, and what was it tested on? | [Release notes](release-notes/0.1.0.md) |
| How do I report a vulnerability? | [Security](../SECURITY.md) |
| What are the rules for agents? | [AGENTS.md](../AGENTS.md) |
| How does the owner want work done? | [Engineering practices](engineering-practices.md) |

## Reading order

Read only what the task needs.

1. [Implementation status](implementation-status.md).
2. The SRS requirements that the task names. Run `python3 scripts/srs-lookup.py <ID ...>` (searches SRS, clarifications + archive, and traceability + archive) instead of reading whole files.
3. The [architecture](architecture.md) row for the code you will change.

## What to update

Update docs in the same change as the work.

| You changed | Update |
|---|---|
| Feature names, scope links or design alternatives | [Feature catalog](feature-catalog.md) |
| Scope or required behavior | Owner edits [SRS](SRS.md). Record conflicts in [clarifications](srs-clarifications.md) and implementation in [status](implementation-status.md) |
| What works | [Status](implementation-status.md) |
| The state or order of a slice | [Slices](implementation-slices.md) |
| Evidence for a requirement | New top row in [traceability](acceptance-traceability.md) |
| A reading of a requirement | [SRS clarifications](srs-clarifications.md) |
| Code layout or a boundary | [Architecture](architecture.md) |
| Stored values, missing metrics, or exchange formats | [Data contracts](data-contracts.md) |
| What a usage source reports and what it supports | [Provider capabilities](provider-capabilities.md) |
| A redacted live-provider comparison | [Provider evidence](provider-evidence.md) |
| A visual rule | [Design foundations](design/desktop-foundations.md) |
| The ontology, an interaction or the dashboard phase plan | [Interactive dashboard](design/interactive-dashboard.md) |
| A build or test command | [Contributing](../CONTRIBUTING.md) or [workflow](engineering-workflow.md) |
| Where the app keeps data, or how a user installs or removes it | [Install](install.md) |
| A threat, a control or a trust boundary | [Threat model](threat-model.md) |
| User-facing data, sharing or deletion boundaries | [Security and privacy](security-and-privacy.md) |
| Platform and executable qualification | [Compatibility matrix](compatibility-matrix.md) |
| What a release holds, its tested versions or its signing | The release notes in [release-notes](release-notes/0.1.0.md) |

When [status](implementation-status.md) replaces a finished topic, add the old text to [history](implementation-history.md).

## Writing rules

- Use short sentences and plain words.
- Write the current state, not the story of how it got there.
- Say what evidence covers: real or synthetic data, and which platform.
- Mark anything planned as planned.
- Date anything that can go stale.
- Link to a fact instead of repeating it.

## Records

These are dated records, not instructions. Do not follow them or rewrite them. If one conflicts with a current doc, the current doc wins.

- [Implementation history](implementation-history.md)
- [Reviews](reviews/) and [proposals](proposals/)
- The local `docs/master-build-prompt.md`, which Git does not track and which was written for SRS 2.0
- [Branch cleanup plan](branch-cleanup-plan.md) and its [candidate list](branch-cleanup-candidates.tsv)
- [Security review](../security_best_practices_report.md), dated October 24, 2026
- Dated documents and sections in [design](design/)

Treat local checkpoints and continuation prompts in `.recovery/` as dated records. Check them against the [next step](session-handoff.md#next-step) and Git before relying on them. Follow current owner instructions for permissions.

Raw evidence and `.recovery/` stay private and are not tracked.
