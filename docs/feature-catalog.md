# OpenUsage feature catalog

This is the scope map for one coordinated desktop, CLI and website release. Use it to find a feature by name. [SRS 3.2](SRS.md) owns baseline behavior. [Workbench requirements](workbench-requirements.md) cover WB-01–29. [Implementation status](implementation-status.md) distinguishes working software from proposals. The [idea ledger](idea-ledger.md) lists every idea from the chats as done, open or rejected. An entry here does not establish support.

## Product scope

| User need | Features to account for | Source |
|---|---|---|
| Get started and stay local | Install, automatic tool detection, local history without sign-in, per-tool controls, offline access, updates and removal | [Install](install.md), [distribution](SRS.md#16a-distribution) |
| Manage subscriptions and accounts | Multiple profiles, sign-in and reconnection, identity checks, plans and renewals, archive and deletion, environment isolation and WSL | [Profiles](SRS.md#4-profile-identity-and-authentication), [subscriptions](SRS.md#9-subscriptions) |
| Trust every reading | Provider adapters, local scanning, evidence, duplicates, missing metrics, retained totals, resets and credits | [Source matrix](provider-capabilities.md#source-matrix), [audit](SRS.md#5b-audit), [duplicates](SRS.md#5d-duplicates), [quotas](SRS.md#6-quota-reset-and-credit-data) |
| Explore usage | Interactive blocks, tool and model breakdowns, projects, sessions, heatmaps, account comparisons, filters, graphs, exact tables and customizable layout | [Dashboard](design/interactive-dashboard.md), [interface requirements](SRS.md#11-user-interface-and-accessibility) |
| Work without opening the dashboard | Background collection while running, manual refresh, retry limits, quiet hours, alerts, CLI reports, status line and diagnostics | [Monitoring](SRS.md#10-monitoring-refresh-and-alerts), [CLI](../crates/openusage-cli/README.md) |
| Control personal data | Encrypted storage, key handling, export, backup, restore, checkpoints, consent and removal | [Security and privacy](security-and-privacy.md), [data contracts](data-contracts.md) |
| Use other devices | Desktop enrollment, QR or link pairing, encrypted snapshots, updates, device selection, stale states, remote refresh and revocation | [Private sync](SRS.md#14b-private-sync), [website](SRS.md#14c-website-companion) |
| Share by choice | Wrapped summaries, heatmap images, README badge, period receipts, public standings, own rank, [head-to-head token and dollar comparisons](design/interactive-dashboard.md#web-rank), public profiles, upload preview, moderation and departure | [Sharing](SRS.md#8a-sharing), [Rank](../website/leaderboard/README.md) |

## Workbench features by name

Each ID links to its owning section. The first nineteen requirements are part of the same scope as the ten named additions.

| ID | Feature | User action |
|---|---|---|
| [WB-01](workbench-requirements.md#local-monitor) | Widgets, tray and background monitoring | [Required compact modes](SRS.md#10b4-interfaces-and-defaults) include widget, panel and icon-only use. Configure, inspect, export or quit without opening the dashboard. |
| [WB-02](workbench-requirements.md#local-monitor) | Global shortcut | Check the tightest limit without leaving the editor. |
| [WB-03](workbench-requirements.md#local-monitor) | Monitoring health | See why a reading stopped updating and recover the affected source. |
| [WB-04](workbench-requirements.md#local-monitor) | Presentation mode | Hide sensitive details while screen sharing. |
| [WB-05](workbench-requirements.md#capacity) | Personal quota reserve | Set a margin separately for each limit. |
| [WB-06](workbench-requirements.md#capacity) | Reserve alerts | Receive one warning when the margin is reached. |
| [WB-07](workbench-requirements.md#capacity) | Recovery watch | Get notified once all watched limits have recovered. |
| [WB-08](workbench-requirements.md#capacity) | Pre-task capacity check | Inspect the limits and scheduled resets for a planned work block. |
| [WB-09](workbench-requirements.md#capacity) | Account comparison | Compare compatible alternatives and decide which to use. |
| [WB-10](workbench-requirements.md#review) | Work bookmarks | Mark a work period and inspect the observed quota movement. |
| [WB-11](workbench-requirements.md#review) | Changes since last visit | Separate consumption, confirmed resets and gaps. |
| [WB-12](workbench-requirements.md#review) | Usage spike investigation | Trace a jump to the tool, model, project or session where supported. |
| [WB-13](workbench-requirements.md#review) | Renewal review | Inspect usage and entered terms before renewal. |
| [WB-14](workbench-requirements.md#review) | Weekly capacity report | Review crossings, recoveries and missing samples. |
| [WB-15](workbench-requirements.md#web) | Private dashboard | Link devices and refresh permitted summaries from a phone or laptop. |
| [WB-16](workbench-requirements.md#web) | Public leaderboard and profiles | Browse independently of participation and control publication. |
| [WB-17](workbench-requirements.md#web) | Period comparison | Compare equivalent intervals with their coverage. |
| [WB-18](workbench-requirements.md#historical-comparisons-and-forecasts) | Historical task feasibility | See how often comparable work blocks stayed above a reserve. |
| [WB-19](workbench-requirements.md#historical-comparisons-and-forecasts) | Predictive quota exhaustion | See when a limit runs out: a pace line, then a range once it beats pace. |
| [WB-20](workbench-requirements.md#use-it-every-day) | Live Workbench | Follow measured changes through linked particle views. |
| [WB-21](workbench-requirements.md#use-it-every-day) | Ghost Mode | Compare current capacity with the same point in prior windows. |
| [WB-22](workbench-requirements.md#use-it-every-day) | Personal Replay | Scrub saved observations, pause and open their evidence. |
| [WB-23](workbench-requirements.md#use-it-every-day) | Capacity Planner | Drag a work interval across the reset timeline. |
| [WB-24](workbench-requirements.md#decide-what-to-keep) | Subscription Coverage | Temporarily hide one plan to see where it alone cleared the margin. |
| [WB-25](workbench-requirements.md#decide-what-to-keep) | Subscription Review | Inspect an entire billing period and open a finding in Replay. |
| [WB-26](workbench-requirements.md#make-progress-personal) | Personal Records | Revisit milestones and the days behind them. |
| [WB-27](workbench-requirements.md#make-progress-personal) | Usage Fingerprint | Unfold a radial picture into daily history or preview it for sharing. |
| [WB-28](workbench-requirements.md#optional-community-features) | Friends and Leagues | Join an invited group, compare standings and explore a shared activity mosaic. |
| [WB-29](workbench-requirements.md#optional-community-features) | Capacity Weather | See whether comparable opted-in people also see unusual drain. |

## Where the other recommendations went

These are design alternatives from the discussion. The WB entries above define the proposed deliverables. The alternatives below preserve the reasoning behind them without adding extra mandatory controls.

| Idea from the discussion | Decision |
|---|---|
| Ghost Lap, personal pacer and ambient motion | Combined in WB-20/21. Keep measured numbers readable beside the moving marks. |
| Last Call, expiring allowance and reset calendar | Use scheduled markers in WB-08/23. Avoid nudges to spend unused quota. A scheduled reset cannot refill the display. |
| Horizon scrubber, burst fitting and historical burn ranges | Use WB-18/23 for observed comparisons. Test forecast accuracy separately under WB-19. |
| Morning Call, daily workload labels and forecast scoring | Preserve as an optional experiment. No required daily check-in, inferred task text or automatic upload of training data. |
| Relay, account recommendations and session-start checks | Surface comparable limits through WB-02/07/09 and the existing CLI. The user chooses. No agent routing or automatic account changes. |
| Subscription Replay, continuity ledger and coverage receipt | Combined in WB-24/25. Highlight observed differences. Never claim hours saved, payment history or a guaranteed financial benefit. |
| Daily card, private milestones and shareable generative identity | Combined in WB-26/27 and existing share images. No automatic publication or permanent identity derived from artwork. |
| Peer pulse check and provider reliability map | WB-29 needs separate consent, minimum group sizes and statistical validation. Reports cannot prove a provider changed a limit. |

## Completion

Check the [build checklist](implementation-slices.md#build-checklist), [combined build](implementation-slices.md#workbench-priorities-for-review), [baseline acceptance tests](SRS.md#19-acceptance-tests), [all WB cases](acceptance-traceability.md#workbench-acceptance-proposal), [design comparison](design/interactive-dashboard.md#how-to-judge-an-improvement) and [release rule](SRS.md#24-final-release-rule). Preserve open decisions under [SC-039](srs-clarifications.md#sc-039-playful-workbench-and-community-scope). Count a feature complete only with evidence at its claimed scope.
