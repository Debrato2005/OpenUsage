# Security and privacy

Updated: December 12, 2026. OpenUsage is unreleased. This reference describes current boundaries and their limits.
[SRS Section 14](SRS.md#14-security-and-privacy) is normative.
The [threat model](threat-model.md) owns threats, controls, and open gaps. [Traceability](acceptance-traceability.md) owns executed evidence.

## Data and access

| Data or action | Current boundary | Canonical reference |
|---|---|---|
| Provider sign-in | Separate managed homes for profiles. Rust owns sessions and child processes. Browser sign-in remains blocked | [Codex contract](../crates/openusage-codex/README.md), [status](implementation-status.md#blocked) |
| Database and keys | SQLCipher with WAL. The OS credential store holds the database key. Without one, a private key file next to the database holds it (SC-032) | [Data contracts](data-contracts.md), [keys contract](../crates/openusage-keys/README.md) |
| Local log access | At first launch the desktop enables detected tools from the [catalog](provider-capabilities.md#source-matrix). Settings can turn off individual tools. `openusage report` asks on each run or accepts `--yes` and saves nothing | [Local logs contract](../crates/openusage-locallogs/README.md), [CLI reference](../crates/openusage-cli/README.md#commands) |
| Retained local usage | Counts, dates, tools, models, estimates, session identifiers/times, and Claude Code project folders. No prompts, responses, code, or tool output | [Local records](data-contracts.md#local-usage-and-subscriptions) |
| Reading evidence | Versioned redacted hashes, checks, and observation context. Historical gaps remain explicit | [Evidence contract](data-contracts.md#reading-evidence) |
| Export and backup | Explicit user actions. Selected exports control identifying fields. Backups use authenticated encryption | [Export contract](data-contracts.md#exports-backups-and-privacy), [backup codec](../crates/openusage-import/src/lib.rs) |
| Sharing and leaderboard | Share images omit account and project identifiers. Public participation uses explicit enrollment and approved upload content | [Share contract](data-contracts.md#local-share-images), [service contract](../website/leaderboard/README.md) |

Provider credential storage remains incomplete. The database key store does not establish complete provider renewal, revocation, or OS session storage.
[Implementation status](implementation-status.md) lists these remaining gates.

## Renderer and process boundary

Rust owns secrets, persistence, exact arithmetic, provider processes, and scanner processes.
The renderer receives narrow typed results through [registered commands](../desktop/src-tauri/capabilities/main-window.json).
The [content security policy](../desktop/src-tauri/tauri.conf.json) blocks remote scripts and remote page content.
Neither provider pages nor log text become commands or rendered markup.

The bundled `ccusage` runs with your user rights and is not sandboxed.
It can read any file that you can read. Its checked digest, fixed offline arguments, private home, and limits do not create a sandbox.
[SECURITY.md](../SECURITY.md#bundled-ccusage) owns this required disclosure.

OpenUsage has no telemetry endpoint. Provider collection uses the approved companion.
The opt-in leaderboard client uses Rust transport with declared service configuration.
Offline arguments and source review do not replace a runtime network trace.
Live GitHub, hosted service acceptance, and deployment remain open.
Private sync and the responsive website are [first-release requirements](SRS.md#14b-private-sync) without implemented support. The planned private sync is end-to-end encrypted, so the service never receives the key (OU-SYNC-018).

## Recovery and deletion

[Install](install.md) owns data locations, removal steps, and retained exports and backups.
Uninstalling keeps user data. Profile history deletion, complete local deletion, and public leaderboard departure are separate actions.
Local deletion does not delete provider records or public leaderboard records.
Earlier exports and backups remain until their owner removes them.
Logical deletion makes no physical secure-erasure promise.

A lost encryption key or password can make stored data unrecoverable.
An attacker with full control of an unlocked OS account remains outside the threat model.
Linux synthetic tests qualify only their recorded boundaries. Windows/macOS, live accounts, and full release acceptance remain open.
Report vulnerabilities through the [security policy](../SECURITY.md#report-a-concern). Keep raw captures and secrets private.

## Workbench privacy for review

Proposed boundaries for [WB-01 through WB-19](workbench-requirements.md). Existing product behavior is described above.

- Keep personal reserves, watches, bookmarks, local project breakdowns and experimental results inside the encrypted local workspace. Exclude them from public profiles, Rank, private snapshot v1, shared images, diagnostics and telemetry. No task text, editor contents, clipboard history or keystroke stream is needed.
- Use an OS shortcut registration only after opt-in. A collision must leave existing bindings intact. Remove the registration when disabled or on Quit.
- Deliver a generic notification on a locked screen or when lock state is unknown. Resolve the event to its current record after unlock. Presentation mode also suppresses identifying content in visible surfaces and queued deliveries. No claim of protection against OS-level recording.
- Local monitoring, launch at login, browser linking and publishing remain separate choices. Revoking a browser cannot delete local history. A user must be able to clear workbench rules and watches without deleting provider readings. Profile deletion removes associated local settings, derived records and queued alerts.
- Keep experimental evaluation local and explicitly enabled. Use synthetic fixtures by default. Any real-account comparison needs separate authorization. Do not upload examples to train a service.

## Community and sharing for review

Proposed controls for the [combined release](workbench-requirements.md#optional-community-features). [SC-039](srs-clarifications.md#sc-039-playful-workbench-and-community-scope) records the required owner decisions. No existing permission grants these new data flows.

| Choice | What the user controls | Required boundary |
|---|---|---|
| Usage Fingerprint and records | Preview a period, exclude branding, explicitly save locally | Use OU-SHARE-001–005. Omit names, paths, private labels, device IDs and embedded metadata. A recognizable pattern can reveal habits. Show exactly what will be shared. |
| Friends and Leagues | Accept a scoped invitation, inspect the audience and fields, leave or block | No contact import or automatic public enrollment. Restrict standings and history to authorized members. Expire invitations. Recheck access on every read, including cached views. Stop visibility on departure. |
| Capacity Weather | View personal history without contributing. Independently opt in to contributing a coarse report and revoke participation | No raw quota history, timestamps precise enough to identify sessions, public handles, activity logs, credentials or private sync identifiers. Review the proposed report before first submission. Reject contributions outside the approved schema. |
| Linked website | Select the desktop and permitted summaries, inspect last sync and revoke a browser | Use the encrypted snapshot contract. Public profiles, league participation and community reports confer no private access. |

The community design must define retention, erasure, rate limits, abuse reporting and small-group protections before any service is built. Test each permission alone and in combination. With every option off, all personal features remain usable within their source limits.


### Local website calculations

The website compares civil days from one decrypted source on one selected device. The [Overview policy](../website/private-sync/src/worker.mjs) permits only same-origin scripts plus [WebAssembly compilation](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/script-src) for the bundled Rust calculator. No JavaScript eval, remote scripts, new snapshot fields or network calls are needed for comparisons. Link, Accounts and Rank keep their original policy. Each calculation uses a fresh instance with no external imports.
