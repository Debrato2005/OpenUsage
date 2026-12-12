# Implementation status

December 12, 2026. Unreleased, [SRS 3.2](SRS.md). Evidence is synthetic Linux unless stated otherwise. Older tests cover their recorded builds only. Raw evidence stays private.

## Current assignment

The owner authorized a [coordinated build](implementation-slices.md#workbench-priorities-for-review) on December 12. The [requirement matrix](acceptance-traceability.md#coordinated-build-matrix) tracks implementation and remaining gates. [SC-039](srs-clarifications.md#sc-039-playful-workbench-and-community-scope) still applies. No release decision.

## What works

| Area | Current scope |
|---|---|
| Desktop | Linux development builds. [Overview, Accounts, Rank and Settings](design/interactive-dashboard.md) in light and dark themes. Days includes Fingerprint and Records. Layout checks used synthetic IPC. |
| Storage | SQLCipher 4, WAL, schema 15. OS key store or [workspace key file](../crates/openusage-keys/README.md#workspace-key-file). Export, encrypted backup, restore, checkpoints and local deletion. |
| Codex | Up to ten profiles, device sign-in, sign-out, archive and deletion. Quota windows, reset confirmation, history, daily activity and heatmaps. Compare matching limit ID, role and duration only. |
| Local logs | [18 enabled tools](provider-capabilities.md#source-matrix). Dated daily rows and a separate undated total. Duplicate counting and AT-65 qualification remain open. |
| Alerts and plans | Threshold, reset, failure and sign-in alerts, quiet hours, history and user-entered subscriptions. |
| CLI and sharing | [Reports, status, diagnostics and leaderboard commands](../crates/openusage-cli/README.md). Local share images including Fingerprint, period summaries and personal records. |
| Public service | Local [standings and opt-in profiles](../website/leaderboard/README.md). Desktop Rank supports public reads under SC-035. Uploads omit unavailable token types and undated totals under SC-037. Hosted deployment remains open. |
| Private website | Local [Overview, Accounts and Rank](../website/private-sync/README.md). A linked browser decrypts snapshots, compares source periods, displays Fingerprint and Records, and receives revision signals. The [native client](../crates/openusage-sync/README.md) connects locally. Enrollment and one queued packet survive restart. See [Rank checks](#rank-checks). |

## Not built

New in baseline 3.2:

- Desktop linking, source selection, background uploads, public profile controls and website Refresh remain open under L-8. See the [local website and service results](#what-works) and [SC-033](srs-clarifications.md#sc-033-website-workspace-in-the-first-release).

New in baseline 3.1:

- Optional subscription-price comparisons: OU-SHARE-009. See [current features](#what-works).

New in baseline 3.0:

- Source adapters (5A), complete audit support (5B), and duplicates (5D).
- Customizable dashboard, Start at login, and graphs: OU-UI-026, OU-UI-027, OU-MON-017.
- Session quota movement (L-1g4, OU-LOG-018). [Scanner qualification](provider-capabilities.md#source-matrix) remains incomplete for enabled tools.

Kept from baseline 2.0:

- System tray: OU-UI-008, OU-UI-021, OU-UI-024, OU-MON-016.
- One renewal alert: OU-ALERT-005, OU-ALERT-014, OU-ALERT-015.
- WSL profile configuration: OU-ACCT-011, OU-ENV-006, AT-39.
- Wake handling: OU-PROC-013, OU-MON-013.

## Partial

- S-04 records evidence for new readings, history, exports and CLI status. `openusage doctor --audit-history` checks gaps. [SC-031](srs-clarifications.md#sc-031-evidence-for-historical-readings) requires original observations for recovery.
- Verified combined totals remain unavailable pending the [identity contract](identity-contract.md). Local account attribution and session quota movement depend on OQ-1.
- Simplicity (S-01, Section 2.3): every screen has been reviewed. One exception to OU-DES-007 remains: quota numbers in Manage accounts open their reading through View usage in the row, not through the detail panel. See SC-012 for unknown freshness.
- Confirmed invalid-credential detection: OU-ALERT-007, under SC-009.
- Offline behavior: OU-MON-012, OU-STATE-009, OU-DATA-024.
- Locale formatting: OU-UI-010. Interface numbers use `en-US`.
- Identity conflict and verified duplicates: OU-ACCT-008, OU-ID-*. These wait for an approved identity contract.
- Notification center delivery state: OU-ALERT-016.

## Blocked

- Real credential renewal and revocation, and live identity validation, need authorized live accounts.
- Browser sign-in stays out of the working build until callback isolation is resolved. See SC-005.

## Not yet run

- Formal real-account AT-60 remains open. Two authorized Codex accounts saved readings on an earlier Linux build.
- Hosted Windows and macOS preview checks cover specific CLI, compilation and scanner paths. See the [compatibility matrix](compatibility-matrix.md) for remaining companion, packaging and real-machine gates.
- Current full native acceptance, sleep and wake, hosted services and [reference performance](performance-report.md) remain open.

## Rank checks

The React website now accepts safe numeric v1 entries and keeps unpriced rows on the Board. See [WB-16](acceptance-traceability.md#coordinated-build-matrix) for test scope and open gates.

## Release documents and evidence

See the [evidence log](acceptance-traceability.md#evidence-log), [earlier results](implementation-history.md#archived-status-notes-from-december-12-2026), [provider evidence](provider-evidence.md) and [draft release notes](release-notes/0.1.0.md). The [documentation map](README.md) identifies each owner.

## Open items

[SRS Section 0.7](SRS.md#07-open-items) tracks log assignment by account, the npm name and scope, provider interfaces and terms, and qualification of scanner changes and the remaining tools.

The [build checklist](implementation-slices.md#build-checklist) owns launch work. Live service configuration, deployment and release remain under owner control. The optional local checkpoint is `.recovery/active-checkpoint.json`.
