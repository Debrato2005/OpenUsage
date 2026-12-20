# Monitoring for the first public release

The first screen should answer three questions. What have I used? What is left? Which account needs me? Keep provider setup, permissions and troubleshooting in the app. Show the source and calculation on demand. Never make someone learn a scanner command to understand a number.

[SRS 3.4 §0.10](../SRS.md#010-owner-decisions-11-to-19-december-2026) sets one release including the desktop, CLI, workbench, private sync, website, public Rank, Friends, Leagues, Weather and predictions. The order below is for engineering. The [release rule](../SRS.md#24-final-release-rule) applies to the combined product. No separate launch is proposed.

## Original links in submission order

On 20 December 2026 all four short links returned HTTP 301 to the repositories below. Keep the direct links for routine use. The first table preserves the submission even if a redirect changes.

| Order | Submitted URL | GitHub repository | Acceptance focus |
|---|---|---|---|
| 1 | [icz3ciQ0sP](https://t.co/icz3ciQ0sP) | [CodeZeno/Claude-Code-Usage-Monitor](https://github.com/CodeZeno/Claude-Code-Usage-Monitor) | Change quota direction without changing risk or alerts (AT-139) |
| 2 | [TkDu2z7fwe](https://t.co/TkDu2z7fwe) | [vinzdg/codenotch](https://github.com/vinzdg/codenotch) | Distinguish balances from usage across devices (AT-141, AT-147) |
| 3 | [hVhqrVp7p5](https://t.co/hVhqrVp7p5) | [Javis603/token-monitor](https://github.com/Javis603/token-monitor) | Reconcile cache, cost and session measurements (AT-144–146) |
| 4 | [4bhfjvBGPJ](https://t.co/4bhfjvBGPJ) | [nicedreamzapp/claude-code-local](https://github.com/nicedreamzapp/claude-code-local) | Find another available account without redirecting a running session (AT-139–140) |
| 5 | [Quotio](https://github.com/nguyenphutrong/quotio) | nguyenphutrong/quotio | Compare desktop and CLI readings (AT-147) |
| 6 | [AI Quota Monitor](https://github.com/insistgang/ai-quota-monitor) | insistgang/ai-quota-monitor | Distinguish observation time, refresh and reset (AT-139, AT-150) |
| 7 | [lcost](https://github.com/brfid/lcost) | brfid/lcost | Reconcile project totals and costs after replay (AT-142–145) |

The supplied image is independent evidence of the requested workflow. Its 12 visible rows and 14 accounts illustrate why users need both the matching count and the total. The image does not establish why two rows are absent. An account can need sign-in and retain an old low reading. Count it once in the active roster, flag sign-in, and exclude the old reading from fresh low counts. Never subtract overlapping category counts to derive a healthy count. A countdown reaching zero means confirmation is due.

## Reference review

These are the maintainers’ descriptions, not hands-on compatibility results. The screenshot is a separate functional reference.

| Reference in supplied order | What the user can do | OpenUsage decision or gap |
|---|---|---|
| [1. Claude Code Usage Monitor](https://github.com/CodeZeno/Claude-Code-Usage-Monitor#features) | Switch used and remaining, check several accounts from a taskbar, choose providers, startup and layout | Compare now switches direction. Keep tray and panel preferences. Use host placement and monitor recovery under OU-PORT-006. A free-form theme editor is outside the current requirement. |
| [2. Codenotch](https://github.com/vinzdg/codenotch#what-it-reads) | Check phone and desktop readings, distinguish local activity, paid balances and provider limits | Use the linked private website for phones. Keep balances, local counts and reported limits separate. Its use of other apps’ saved credentials conflicts with OU-SRC-007. Local runtime memory and model control are outside the current reading contract. |
| [3. Token Monitor](https://github.com/Javis603/token-monitor#features) | Explore sessions, cache, cost, quotas, history, trends, subscriptions and exports | Reuse Usage, history, subscription and export views. Live generation rate, custom pricing, currency conversion and automatic exports require separate evidence. Do not collect prompt text for a usage breakdown. |
| [4. Claude Code Local](https://github.com/nicedreamzapp/claude-code-local) | Continue work on a local model after reaching a hosted limit | Surface available alternatives. Downloading weights and executing inference would add a runtime and change the product's resource and trust boundaries. No automatic switch. |
| [5. Quotio](https://github.com/nguyenphutrong/quotio) | Check quota from a menu, app or CLI, manage accounts, route requests and configure agents | Keep read-only CLI status and account comparison. Proxy operation, writing other tools’ settings and serving a local REST API are separate decisions. |
| Supplied account roster | Find depleted accounts, check several windows, inspect pace and spot revoked sign-ins | Filter saved readings, select accounts, inspect observed times and find sign-in needs. Keep pace subject to OU-INS-001–003. Do not adopt the sample’s five-second poll, 14 accounts or QR authentication by inference. |

## Launch decisions

The owner requires one production launch, multiple providers and accounts, project analysis by permission and customizable monitoring without opening the dashboard. The following rules translate those outcomes into checks. They describe required behavior. [Implementation status](../implementation-status.md) records what actually works.

| Need or reference | Launch behavior and boundary | Check |
|---|---|---|
| Widget, tray, bar or icon alone | Start and manage monitoring from any supported compact surface. Use separate per-monitor settings and a shared collector. Recover when the host disappears. A status icon can open a compact menu. No forced overlay or dashboard. | AT-90, 120, 125, 127, 129, 151 |
| Screenshot roster | Group account rows by provider. Show visible and total counts, high burn, nominal, sign-in and missing states. Offer 12 or 16 rows, one or two columns and paused cycling. These are layout choices, never account caps. | AT-139, 151–152 |
| Screenshot pace and recovery | Show observed rate, fixed-window even pace and conditional projection separately. Five seconds on the sample does not authorize faster collection. Reconnect through the provider. No reusable login QR. | AT-121, 139, 152 |
| Personalization | Preview and reset appearance, icon content, ordering, metrics and scope per surface. Respect system contrast, placement and reduced motion. No scripting engine or required template editor. | AT-129, 151 |
| Token Monitor, AI Quota Monitor and lcost | User-triggered redacted CSV and JSON, with preview and cancellation. No scheduled CSV, automatic HTML or GitHub Pages publication, or live iCloud database copy. Explicit demonstration data under OU-UI-020 is optional and never production evidence. | AT-31, 142, 151 |
| Integrations and controls | Versioned adapters, read-only stdio and isolated future launches are defined. Bundled editor extensions, embedded terminals, local models, REST routing, auto-failover and remote commands stay outside authorized operations pending [SC-047](../srs-clarifications.md#sc-047-independent-monitoring-and-control-scope). | AT-140–141, 148 |
| Billing and storage | Permitted channel evidence does not authorize pasted keys or provider billing imports. Optional local rates are manual. Keep project attribution out of default backups and restored grants off. Cap disposable files separately from accepted history. | AT-125, 142, 145 |

The workspace research dossier points to [CodexBar](https://github.com/steipete/CodexBar), [T3 Code](https://github.com/pingdotgg/t3code), [ARIA interaction patterns](https://www.w3.org/WAI/ARIA/apg/) and [WCAG checks](https://www.w3.org/WAI/WCAG22/quickref/). Use these for panel behavior, host integration questions, keyboard operation and contrast. [KodexBar](https://github.com/tylxr59/KodexBar) documents a Plasma launch-path mismatch. Verify first use from the graphical session without relying on an interactive shell environment.

## Capability boundaries

The [tool catalog](../../crates/openusage-locallogs/sources/tools.json) lists Claude, Codex, OpenCode, Amp, Droid, Codebuff, Hermes, Pi, Goose, Kilo, Copilot, Gemini, Antigravity, Kimi, Qwen, OpenClaw, Grok and ZCode. A catalog entry describes activity support. It does not establish real-log parity or a quota integration.

| Account type | What the app can read | What remains to qualify |
|---|---|---|
| Codex | Account quota via app-server | Live browser and device sign-in, expiry and reconnection |
| Claude Code | Opt-in status line capture | Live capture, chaining and restoration |
| Antigravity | CLI usage when available | Real output, versions and account separation |
| Gemini CLI | Local activity | No supported noninteractive quota in this adapter. Retain the account and show unavailable. |

Additional quota candidates from the references include Cursor, Copilot, OpenCode Go, Grok, Mistral, OpenRouter, GLM and Kimi. For each, establish an allowed sign-in and source, supported fields, identity scope, documented windows, limits, failure states and terms. Apply OU-SRC-002–008, OU-AUD-006 and §21. Test missing, expired, stale and cross-account responses before enabling. Never derive a provider allowance from a token count. A missing source cannot hide a working account.

## Work order and exit checks

1. **Connect and compare.** Add several accounts, preserve aliases, isolate readings and handle expiry. In Overview → Left → Compare, search aliases, narrow by provider, choose accounts, switch Used or Remaining and filter by sign-in, missing readings or any window with at most 25% left. This is a view of saved readings. A low value can be stale. Check the mark and observed time before acting. Reset filters restores the roster. Preferences here last for the mounted view. OU-ACCT, OU-UI-004, WB-09 and AT-65 govern different parts of this flow.
2. **Reconcile usage.** Check grants, changed folders, duplicate imports, cached restarts, account attribution, model totals, missing prices, subscription scope and exact export round trips. Compare Claude Code, Codex and Gemini CLI with approved real sources. Preserve the unknown account group and distinguish estimates from bills. Follow §§5A–9.
3. **Monitor in the background.** Check tray-only alerts, startup, wake, offline operation, rate limits and reset confirmation. Validate predictions on comparable histories. A prediction cannot choose accounts or trigger a notification. Measure the ten-profile memory and latency budgets under §15. Treat ten as a benchmark. Qualify larger rosters under AT-137–138.
4. **Exercise sharing and recovery.** Verify backup, restore, revocation, opt-in sync, phone refresh, private groups, public exclusions and deletion. Check a running update and uninstall on supported platforms. Use §§11–18, the [workbench matrix](../acceptance-traceability.md#coordinated-build-matrix) and [implicit requirements queue](../task-queue.md#implicit-requirements-tasks-2026-12-19). The SRS appendix maps implicit requirements to their current IDs. This document does not certify those rows.
5. **Qualify one build.** Reconcile every mandatory §19 case with evidence for that build. Close native, security, real-account, hosted, platform and CI gates. Record unsupported measurements explicitly. Publishing requires separate approval.

## Verification decisions

Keep fixed synthetic journeys independent of implementation changes. Run the affected checks against the broken case, fix the product, rerun the failure and independently check the full diff and integration gates. Use one controlled clock for observations, boundaries and restarts. Preserve native timing tests for actual scheduling. Reject manufactured zeros, duplicated totals, wrong-account readings, consent violations and false reset alerts.

The existing [reset regression](../../crates/openusage-storage/src/quota_reset_tests.rs) varies ten faults against real storage. It is a useful baseline for an exhaustive bounded check of the [transition](../../crates/openusage-storage/src/quota_resets.rs). No mathematical proof is claimed. Before removing any test, demonstrate identical detection of relevant injected faults and preserve distinct native or platform coverage. Measure time on the same machine with a warm build. Treat 30 seconds for a focused fix and two minutes for the core regression set as proposed targets.

## Expanded reference review, 20 December 2026

The owner supplied the references and the product goals. The [normative requirements](../SRS.md#10b-account-and-usage-analysis-for-the-first-release) define what to ship. All new acceptance cases remain open until executed. Repository links describe capabilities at review time. No external app was installed, signed in, audited or copied. Star counts, provider counts and broad platform claims are unsuitable acceptance criteria.

### Directly supplied additions and priority comparisons

| Source inspected | Relevant finding | Product consequence |
|---|---|---|
| [AI Quota Monitor](https://github.com/insistgang/ai-quota-monitor/blob/HEAD/README_EN.md) | Short and weekly windows, a terminal table and scheduled dashboards across accounts. Some collection depends on external account managers. | Keep shared pools once, distinguish refresh from observation and avoid publishing a private roster. This does not establish the origin of the supplied screenshot. |
| [lcost](https://github.com/brfid/lcost) | Local ledger, project and model comparisons, query cost and token views, active-hours heatmap | Preserve a stable usage ledger. Drill down only to the granularity a source actually records. An inferred task boundary is not an observed request. |
| [CodexBar](https://github.com/steipete/CodexBar) and its [Linux integration](https://github.com/steipete/CodexBar/tree/HEAD/Integrations/Linux) | Provider-specific readings and a Linux desktop surface with notifications and spending views | Test each metric and login route separately. Keep a single collector feeding each display. |
| [Cockpit Tools](https://github.com/jlcodes99/cockpit-tools/blob/HEAD/README.en.md) | Multi-account switching, launch and a T3 Code account overview | Preserve default selection per tool and isolate future launches. Do not rewrite an active T3 Code thread or treat another app's credentials as a source. |
| [Tokscale](https://github.com/junhoyeo/tokscale) | Hourly, model, session and project views, cache splits, reasoning and input hit rate | Define one exact input denominator and reconcile each drill-down with the same scope. |
| [onWatch](https://github.com/onllm-dev/onWatch) | Historical cycles, shared pools, several provider accounts and tray monitoring | Keep per-account generations, recovery and history. Do not introduce a second polling daemon. |
| [Tidemark](https://github.com/zbndev/tidemark) | Separate account cards, provider plugins, JSON and Waybar | Make the adapter contract extensible. All surfaces consume the same accepted reading. |
| [CAAM](https://github.com/Dicklesworthstone/coding_agent_account_manager) and [Athena](https://github.com/luckeyfaraday/athena-usage-tracker) | Named profiles and isolated sources. Athena assigns separate Codex homes. | Use a stable managed home per account. Never change a shared home underneath a running process. Conversation history stays with its original tool. |
| [Robin Ebers’ OpenUsage](https://github.com/robinebers/openusage) | Several accounts can share a card with individual limits | Group for display while retaining independent readings and resets. |
| [ccusage](https://github.com/ccusage/ccusage) | The existing scanner family used by OpenUsage | Keep pinned offline inputs and parity controls. Use the [local capability record](../provider-capabilities.md) for actual field availability. |

### Other named references

The following links are matching projects whose README descriptions informed the review. The last column records our requirement, not a claim that every linked project implements it.

| User need | Relevant references | Verification |
|---|---|---|
| Find capacity and switch attention between tools | [AIUsage by sylearn](https://github.com/sylearn/AIUsage), [Quosparr](https://github.com/Licoy/Quosparr), [TokenBar](https://github.com/lwh0630/TokenBar), [OpenQuota](https://github.com/deviffyy/OpenQuota), [ZeroLimit](https://github.com/0xtbug/zero-limit), [AI Quota Tracker](https://github.com/WongYC19/ai-quota-tracker) | AT-139–141. Include credit and duration constraints, keep unsupported states visible. |
| Understand runway and recent activity | [TokensLeft](https://github.com/tokensleft/tokensleft), [Runway](https://github.com/s3ntin3l8/runway-ai-usage-tracker), [Quota Desk](https://github.com/isanchez-aguilar/quota-desk), [UsageAtlas](https://github.com/SRX9/UsageAtlas), [UsageDeck candidate](https://github.com/CallMeLewis/UsageDeck) | AT-121, AT-139. Distinguish observed, calculated and predicted. The UsageDeck candidate describes Windows. Cross-platform support is unconfirmed. |
| Inspect costs and activity without leaving the terminal | [Codeburn](https://github.com/getagentseal/codeburn), [AIUsage by juliantanx](https://github.com/juliantanx/aiusage), [OpenUsage by Janek Baraniewski](https://github.com/janekbaraniewski/openusage), [cclimits](https://github.com/cruzanstx/cclimits) | AT-143–147. Separate sessions, projects and costs from provider quota. |
| Keep history while changing accounts | [Clausona](https://github.com/larcane97/clausona) | AT-140. Preserve the original session. Shared transcripts would violate the current content boundary. |
| Know which agent needs attention | [Agent HUD candidate](https://github.com/jazzenchen/agent-hud-open), [CCDeck](https://github.com/BarganConstantin/ccdeck) | AT-146. Observe approved status metadata and open the originating tool. Never transfer command or approval authority. |
| Use existing panels and clients | [KodexBar](https://github.com/tylxr59/KodexBar), [Quota by Pink Pixel](https://github.com/pinkpixel-dev/quota), [Coding Agent Usage Tracker](https://github.com/Dicklesworthstone/coding_agent_usage_tracker), [OpenLimiter candidate](https://github.com/lucaswebsystems/openlimiter) | AT-147–148. Provide documented clients for the same saved readings. No independent collection or exposed local server. |

Several names have more than one match. The owner supplied the following use cases. Candidate links are discovery leads only. Identity and feature parity remain unverified.

- [VibeBar](https://github.com/yelog/vibebar) and [AgentMonitor](https://github.com/davisbuilds/agentmonitor) suggest cache, speed, first-token latency and session state. See AT-144 and AT-146.
- [Codex Account Manager](https://github.com/jojo23333/Codex-Account-Manager), [Codex Auth](https://github.com/Loongphy/codex-auth), [ccswap](https://github.com/errhythm/ccswap) and [AIQ on PyPI](https://pypi.org/project/aiq-monitor/) suggest persistent, independent logins. See AT-140. No cross-tool token import.
- [AI Usage Bar](https://github.com/jaypopat/ai-usage-bar), [AI Quota Tray](https://github.com/opas-tr/AI-Quota-Tray) and [OpenCode Quota](https://github.com/slkiser/opencode-quota) suggest panel and editor access. See AT-147–148. The linked extension describes multiple OpenCode interfaces. The supplied name alone does not establish a unique match.

### Additional source checks

The 45 previously linked repositories returned default-branch READMEs. Two further matches bring the inventory to 47 GitHub repositories. These are moving references. Retrieval confirms availability, not a code audit or a compatibility test.

- The [AIQ package](https://pypi.org/project/aiq-monitor/) identifies [elyase/aiq](https://github.com/elyase/aiq). Its account selection uses available headroom. In OpenUsage a user chooses the destination. A fresh high percentage in a different pool cannot establish that the requested model is available. Test changing the default while another account is busy.
- [OpenCode Quota](https://github.com/slkiser/opencode-quota) puts information inside the working tool. For AT-148, show only the granted subset and preserve its observation time. A denied account and an unknown identifier must not expose the rest of the roster. Revocation must take effect without restarting the client.
- [Codex Auth](https://github.com/Loongphy/codex-auth) describes restarting the client after switching. For an existing T3 Code thread, distinguish the running session from a future launch. If the host cannot select an isolated home, leave that launch unavailable. Never imply the thread changed account.
- [AI Usage Bar](https://github.com/jaypopat/ai-usage-bar) and [AI Quota Tray](https://github.com/opas-tr/AI-Quota-Tray) illustrate a quick panel check. Exercise panel-only monitoring with the dashboard closed. Opening a second surface must not double polling or deliver another notification for the same crossing.

## Competitor coverage and license inventory

All 47 distinct names in the supplied lists have a repository entry below. Repeated recommendations count once. The two OpenUsage projects and two AIUsage projects are separate. The middle column specifies the OpenUsage check inspired by the reference. It makes no promise of identical behavior. The seven submitted URLs above are exact. For name-only entries the repository is a match by name and described purpose. In particular, UsageDeck describes Windows, and the screenshot's author and code remain unconfirmed.

License links point to the GitHub repository metadata checked on 20 December 2026. Read the `license.spdx_id` field. “Unidentified” means GitHub returned no license object. NOASSERTION means it did not identify a standard license. AIQ's [earlier address](https://github.com/elyase/aiq) resolves to the repository listed below.

| Reference | User outcome to verify in OpenUsage | Acceptance | GitHub license metadata |
|---|---|---|---|
| [Agent HUD](https://github.com/jazzenchen/agent-hud-open) | Surface pending approvals without granting them | AT-146 | [Apache-2.0](https://api.github.com/repos/jazzenchen/agent-hud-open) |
| [AgentMonitor](https://github.com/davisbuilds/agentmonitor) | Distinguish observed telemetry from stalled sessions | AT-146 | [MIT](https://api.github.com/repos/davisbuilds/agentmonitor) |
| [AI Quota Monitor](https://github.com/insistgang/ai-quota-monitor) | Show several windows and the last successful refresh | AT-139 | [MIT](https://api.github.com/repos/insistgang/ai-quota-monitor) |
| [AI Quota Tracker](https://github.com/WongYC19/ai-quota-tracker) | Check Google and Codex attribution separately | AT-141 | [Unidentified](https://api.github.com/repos/WongYC19/ai-quota-tracker) |
| [AI Quota Tray](https://github.com/opas-tr/AI-Quota-Tray) | Check Linux desktop indicator behavior | AT-147 | [Unidentified](https://api.github.com/repos/opas-tr/AI-Quota-Tray) |
| [AI Usage Bar](https://github.com/jaypopat/ai-usage-bar) | Check Plasma tray access with the window closed | AT-147 | [Unidentified](https://api.github.com/repos/jaypopat/ai-usage-bar) |
| [AIQ](https://github.com/elyase/aiq-monitor) | Compare headroom before a user chooses an account | AT-140 | [MIT](https://api.github.com/repos/elyase/aiq-monitor) |
| [AIUsage · juliantanx](https://github.com/juliantanx/aiusage) | Reconcile requests, tools and session totals | AT-146 | [MIT](https://api.github.com/repos/juliantanx/aiusage) |
| [AIUsage · sylearn](https://github.com/sylearn/AIUsage) | Distinguish account quotas, subscriptions and costs | AT-145 | [Apache-2.0](https://api.github.com/repos/sylearn/AIUsage) |
| [Athena Usage Tracker](https://github.com/luckeyfaraday/athena-usage-tracker) | Keep Codex homes separate during comparison | AT-140 | [Unidentified](https://api.github.com/repos/luckeyfaraday/athena-usage-tracker) |
| [CCDeck](https://github.com/BarganConstantin/ccdeck) | Identify the session waiting for attention | AT-146 | [AGPL-3.0](https://api.github.com/repos/BarganConstantin/ccdeck) |
| [cclimits](https://github.com/cruzanstx/cclimits) | Make compact terminal output agree with desktop | AT-147 | [MIT](https://api.github.com/repos/cruzanstx/cclimits) |
| [ccswap](https://github.com/errhythm/ccswap) | Keep Claude and Codex choices independent | AT-140 | [MIT](https://api.github.com/repos/errhythm/ccswap) |
| [ccusage](https://github.com/ccusage/ccusage) | Verify offline parser totals and pricing coverage | AT-65 | [MIT](https://api.github.com/repos/ccusage/ccusage) |
| [Claude Code Local](https://github.com/nicedreamzapp/claude-code-local) | Find alternatives at exhaustion without automatic execution | AT-140 | [MIT](https://api.github.com/repos/nicedreamzapp/claude-code-local) |
| [Claude Code Usage Monitor](https://github.com/CodeZeno/Claude-Code-Usage-Monitor) | Choose taskbar accounts and display direction | AT-139 | [MIT](https://api.github.com/repos/CodeZeno/Claude-Code-Usage-Monitor) |
| [Clausona](https://github.com/larcane97/clausona) | Isolate profiles without sharing transcripts | AT-140 | [MIT](https://api.github.com/repos/larcane97/clausona) |
| [Cockpit Tools](https://github.com/jlcodes99/cockpit-tools) | Run isolated instances and preserve active threads | AT-140 | [Unidentified](https://api.github.com/repos/jlcodes99/cockpit-tools) |
| [Codeburn](https://github.com/getagentseal/codeburn) | Compare model and task costs at supported granularity | AT-145 | [MIT](https://api.github.com/repos/getagentseal/codeburn) |
| [Codenotch](https://github.com/vinzdg/codenotch) | Compare phone and desktop balances and limits | AT-147 | [MIT](https://api.github.com/repos/vinzdg/codenotch) |
| [Codex Account Manager](https://github.com/jojo23333/Codex-Account-Manager) | Reconnect without losing local history | AT-140 | [MIT](https://api.github.com/repos/jojo23333/Codex-Account-Manager) |
| [Codex Auth](https://github.com/Loongphy/codex-auth) | Distinguish future login selection from a running client | AT-140 | [MIT](https://api.github.com/repos/Loongphy/codex-auth) |
| [CodexBar](https://github.com/steipete/CodexBar) | Qualify each provider capability independently | AT-141 | [MIT](https://api.github.com/repos/steipete/CodexBar) |
| [Coding Agent Account Manager (CAAM)](https://github.com/Dicklesworthstone/coding_agent_account_manager) | Keep authentication isolated across simultaneous profiles | AT-140 | [NOASSERTION](https://api.github.com/repos/Dicklesworthstone/coding_agent_account_manager) |
| [Coding Agent Usage Tracker](https://github.com/Dicklesworthstone/coding_agent_usage_tracker) | Expose only authorized saved readings to clients | AT-148 | [NOASSERTION](https://api.github.com/repos/Dicklesworthstone/coding_agent_usage_tracker) |
| [KodexBar Suite](https://github.com/tylxr59/KodexBar) | Verify Plasma panel and Waybar parity | AT-147 | [MIT](https://api.github.com/repos/tylxr59/KodexBar) |
| [lcost](https://github.com/brfid/lcost) | Break down local cost by project and model | AT-143–145 | [MIT](https://api.github.com/repos/brfid/lcost) |
| [onWatch](https://github.com/onllm-dev/onWatch) | Keep shared pools and cycle history consistent | AT-139, AT-150 | [GPL-3.0](https://api.github.com/repos/onllm-dev/onWatch) |
| [OpenCode Quota](https://github.com/slkiser/opencode-quota) | Read status in context with restricted access | AT-148 | [MIT](https://api.github.com/repos/slkiser/opencode-quota) |
| [OpenLimiter](https://github.com/lucaswebsystems/openlimiter) | Share selected threshold information without enforcing it | AT-148 | [Apache-2.0](https://api.github.com/repos/lucaswebsystems/openlimiter) |
| [OpenQuota](https://github.com/deviffyy/OpenQuota) | Keep estimated spend distinct from balances | AT-145 | [MIT](https://api.github.com/repos/deviffyy/OpenQuota) |
| [OpenUsage · Janek Baraniewski](https://github.com/janekbaraniewski/openusage) | Use saved readings in tmux | AT-147 | [MIT](https://api.github.com/repos/janekbaraniewski/openusage) |
| [OpenUsage · Robin Ebers](https://github.com/robinebers/openusage) | Group accounts without merging independent limits | AT-139 | [MIT](https://api.github.com/repos/robinebers/openusage) |
| [Quosparr](https://github.com/Licoy/Quosparr) | Compare provider accounts across platforms | AT-141 | [AGPL-3.0](https://api.github.com/repos/Licoy/Quosparr) |
| [Quota Desk](https://github.com/isanchez-aguilar/quota-desk) | Inspect sessions without collecting work content | AT-146 | [Apache-2.0](https://api.github.com/repos/isanchez-aguilar/quota-desk) |
| [Quota · Pink Pixel](https://github.com/pinkpixel-dev/quota) | Expose the same readings to approved external clients | AT-148 | [Apache-2.0](https://api.github.com/repos/pinkpixel-dev/quota) |
| [Quotio](https://github.com/nguyenphutrong/quotio) | Inspect accounts without routing traffic | AT-141 | [MIT](https://api.github.com/repos/nguyenphutrong/quotio) |
| [Runway](https://github.com/s3ntin3l8/runway-ai-usage-tracker) | Check forecasts against completed windows | AT-121 | [NOASSERTION](https://api.github.com/repos/s3ntin3l8/runway-ai-usage-tracker) |
| [Tidemark](https://github.com/zbndev/tidemark) | Keep adapter failures isolated and bar output consistent | AT-141, AT-147 | [MIT](https://api.github.com/repos/zbndev/tidemark) |
| [Token Monitor](https://github.com/Javis603/token-monitor) | Reconcile cache and costs across sessions | AT-144–145 | [MIT](https://api.github.com/repos/Javis603/token-monitor) |
| [TokenBar](https://github.com/lwh0630/TokenBar) | Check mobile access against the same saved readings | AT-147 | [MIT](https://api.github.com/repos/lwh0630/TokenBar) |
| [TokensLeft](https://github.com/tokensleft/tokensleft) | Suppress unreliable run-out predictions | AT-121 | [MIT](https://api.github.com/repos/tokensleft/tokensleft) |
| [Tokscale](https://github.com/junhoyeo/tokscale) | Compare hourly usage and weighted input cache hits | AT-144 | [MIT](https://api.github.com/repos/junhoyeo/tokscale) |
| [UsageAtlas](https://github.com/SRX9/UsageAtlas) | Keep limits distinct from combined tool activity | AT-141 | [MIT](https://api.github.com/repos/SRX9/UsageAtlas) |
| [UsageDeck](https://github.com/CallMeLewis/UsageDeck) | Separate reset and incident notifications by provider | AT-139 | [Unidentified](https://api.github.com/repos/CallMeLewis/UsageDeck) |
| [VibeBar](https://github.com/yelog/vibebar) | Separate cache, generation speed and first-token latency | AT-144, AT-146 | [MIT](https://api.github.com/repos/yelog/vibebar) |
| [ZeroLimit](https://github.com/0xtbug/zero-limit) | Monitor accounts without assuming a proxy is installed | AT-141 | [MIT](https://api.github.com/repos/0xtbug/zero-limit) |

This review used documentation and metadata. No competitor implementation was imported. Before reusing code, assets or packages, pin the revision and check its actual license files, file headers, dependencies, notices and distribution terms against [OpenUsage’s Apache-2.0 license](../../LICENSE). Review GPL and AGPL components separately, including any hosted use. Leave unidentified terms unresolved until verified. Existing bundled ccusage has its own attribution and patch history. A repository label alone does not clear redistribution.

## What must change before production

**Account capacity.** No reviewed README proves unlimited throughput. The current ten-account ceiling is enforced in [account controls](../../desktop/src/accounts/accounts.tsx), [IPC validation](../../desktop/src/contracts.ts), [workspace](../../desktop/src-tauri/src/workspace.rs), [profile operations](../../crates/openusage-storage/src/profiles.rs), [SQL triggers](../../crates/openusage-storage/src/schema.sql), [backup validation](../../crates/openusage-storage/src/backup_validation.rs) and [restore](../../crates/openusage-storage/src/restore_state.rs). The frozen CP-01 journey still expects the eleventh account to be blocked. Preserve its baseline result. Replace that expectation independently under the revised AT-03 before changing the implementation. Test old installations as well as empty ones.

With two concurrent reads and a 300-second nominal cycle, the ideal capacity at 10 seconds per read is 60 reads per cycle. A hundred such profiles need at least 500 seconds for a pass. This is a scheduling calculation, not a measured throughput guarantee. Keep user registration independent of this bound. Measure queue age, first and last completion, peak memory and interface latency at 10, 14, 50 and 100 accounts. Reject starvation, silent truncation and stale readings presented as fresh.

**Project evidence.** The catalog declares unavailable project fields for 12 of 16 general adapters. Qwen and Grok declare reported fields. Pi and ZCode have tool-specific policies. Claude and Codex use separate parser paths. [Session parsing](../../crates/openusage-locallogs/src/session.rs) and the [capability notes](../provider-capabilities.md) identify Claude folder data and the Codex gap. A session total without project evidence belongs in Unknown. Consent cannot create absent attribution. Current grant and project storage behaviour needs a separate consent and migration review before AT-142.

**Release boundaries that need a decision.** The references also cover local inference, proxy gateways, remote control, automatic credential rotation, shared conversations, native phone apps, executable editor extensions, browser sessions and pasted keys. These mechanisms conflict with the observer, privacy or distribution boundaries in §§1.3–1.4 and 5A. The amendment covers their monitoring outcomes via isolated launches, linked web, local status and approved metadata. It does not authorize changing another tool's login, reading an external credential store or directing user workloads. We have no evidence that the screenshot's reauthentication QR is a supported provider flow. Use a provider-approved flow only.

**Evidence still required.** The new requirements do not establish live support. Keep a versioned record for each tool, platform, plan, source, authorization path, available fields, rate limit, freshness and failure outcome. Record each distinct provider-to-tool relationship. A service accessed through Cursor is not automatically the same pool as a direct subscription. Review license and distribution obligations before reusing any third-party implementation.
