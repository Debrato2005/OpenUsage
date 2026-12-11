> Public source copy: raw acceptance evidence remains private. Historical test statements keep their original scope and do not certify this source snapshot.

# Implementation status

Updated: December 12, 2026. This page holds the current state only. [History](implementation-history.md) holds past work, and [traceability](acceptance-traceability.md) holds exact evidence.

OpenUsage is in development against [SRS baseline 3.2](SRS.md), authorized on November 26, 2026. There is no release. [Not built](#not-built) lists what is missing, and [Current assignment](#current-assignment) gives the launch state. The new website and private-sync requirements do not establish implemented support.

The [workbench requirements](workbench-requirements.md) now describe one proposed release for WB-01–29. The [ten additions](workbench-requirements.md#playful-workbench) and their acceptance cases are documented only. [SC-039](srs-clarifications.md#sc-039-playful-workbench-and-community-scope) records open scope decisions. Implementation awaits the owner’s start signal.

## What works

The app runs on Linux only. Results below use synthetic data unless they say otherwise.

| Area | State |
|---|---|
| Storage | SQLCipher 4 with WAL at schema 15. The OS key store holds the key, or a [workspace key file](../crates/openusage-keys/README.md#workspace-key-file) when no key store exists. Desktop restart and CLI reads use that file directly (SC-032) |
| Accounts | Up to 10 Codex profiles, device-code sign-in, sign-out, Archive History, and Delete History |
| Quotas | Reported windows, reset countdowns, conservative reset confirmation, and history |
| Token activity | Provider daily buckets, heatmaps, and Individual and Profile sum views |
| Comparison | Windows align only when limit ID, role, and duration match |
| Alerts | Threshold, reset, failure, and sign-in alerts, with quiet hours and history |
| Subscriptions | User-entered records |
| Data safety | CSV and JSON export, application export, encrypted backup, restore, checkpoints, and local deletion |
| Local tools | All 18 catalog tools are on ([SC-036](srs-clarifications.md#sc-036-all-scanner-tools-on-before-at-65)), and each gives daily rows. Records that the scanner dates with no time stay in one undated total. A leaderboard upload sends the total and the estimate for every tool, without the token types that a tool does not report ([SC-037](srs-clarifications.md#sc-037-dollars-on-overview-uploads-for-every-tool-and-the-rank-field)). The undated total stays out. Synthetic fixtures and local SQLite only. The hosted Worker is not deployed |
| Interface | A rail with Overview, Accounts, Rank, and Settings in light and dark themes, in the [matte noir](design/desktop-foundations.md#matte-noir--november-13-2026) colours. Overview is one stage of squares, and session marks are round. A Tokens and Estimated value switch redraws the priced views in dollars. Rank opens on a Field of all people and has a Board with active days and last active day. Accounts holds the account list, the inspector, and the account activity. Rank shows the ranked board before and after joining (SC-035). Settings is a list of eight sections beside one open pane. The [design record](design/interactive-dashboard.md) owns the detail. The December 11 changes passed renderer checks with synthetic IPC only. |

Verified combined totals stay unavailable, because no approved identity contract exists.

Real accounts: two authorized Codex accounts signed in and saved readings on Linux on an earlier build. The formal real-account test, AT-60, has not run.

Historical scanner candidate, November 15, 2026. The isolated L-1f11au candidate
preserves ordinary report routing and selectors. Its two strict reports share
one captured event set. The [review](reviews/2026-11-15-legacy-snapshot-compatibility.md)
records twenty-five passing tests and 314 scanner commands on private synthetic
Linux input. Ordinary count defects, strict compatibility limits, legacy
producer qualification, and saved-session migration remain open. Production pins
and enabled tools stay unchanged.

Hosted CI for current-reading commit `34b69f0` passed both jobs in
[run 44419323987](https://github.com/Debrato2005/OpenUsage/actions/runs/44419323987).
Hosted CI for history-audit commit `1e3e98f` passed both jobs in
[run 44428416637](https://github.com/Debrato2005/OpenUsage/actions/runs/44428416637).

The wider native results below are from L-1g2 and earlier. They do not certify the current build. These ran on Linux with synthetic data and the real pinned `ccusage` 20.0.48:

- 426 workspace tests passed, with 1 intentional ignore. The verify plan and Clippy passed.
- 14 native journeys passed at schema 12 on a private display. [History](implementation-history.md#l-1f7-and-earlier-native-results-before-l-1f8) lists the executed and unexecuted journeys.
- The full Chromium and WebKit renderer suite passed after the countdown fixture fix on November 8.
- The last run of all native journeys was on November 4, after S-03b: 46 of 48 passed.

## Not built

New in baseline 3.2:

- Desktop linking, source selection, background uploads, public profile controls and website Refresh remain open under L-8. See the [local website and service results](#current-assignment) and [SC-033](srs-clarifications.md#sc-033-website-workspace-in-the-first-release).

New in baseline 3.1:

- Optional subscription-price comparisons: OU-SHARE-009. Independent local summaries, joined rank, and period receipts have the scoped results below.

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

- Historical evidence check (S-04f1), November 19, 2026. `openusage doctor --audit-history` validates and counts saved quota and activity evidence, including archived profiles. The [record](reviews/2026-11-19-historical-evidence-check.md) owns the checks and recovery boundary.

- Saved CLI quota audit (S-04e2) on November 19, 2026. `status --json` uses the saved audit record and keeps schema version 2. The [record](reviews/2026-11-19-cli-quota-audit.md) owns the contract, checks, and native scope.

- Saved history audit (S-04e1) on November 19, 2026. Quota and activity snapshots show the saved reading status and source level in their details. The [record](reviews/2026-11-19-history-audit.md) owns checks and limits.

- Current reading audit (S-04e0) on November 19, 2026. Saved desktop quota and activity carry status and source level from stored evidence. Each retained activity day keeps its own provenance. The [record](reviews/2026-11-19-current-reading-audit.md) owns checks and limits.

- Selected reading evidence exports (S-04d), November 16, 2026: latest readings, quota history, and activity history carry saved audit metadata in CSV and schema-2 JSON. Complete, historical-gap, and absent-reading states stay distinct. The [record](reviews/2026-11-16-reading-evidence-exports.md) owns source review, exact values, privacy, checks, and native scope.

- Reading evidence details (S-04c1), November 16, 2026: existing Overview activity and quota panels read evidence only on demand. One profile, method, and run target controls access. Complete records, historical gaps, unavailable records, and read errors preserve saved values. The [record](reviews/2026-11-16-reading-evidence-details.md) owns checks, permission correction, privacy, and native scope.

- Activity provenance (S-04c0), November 16, 2026: Lifetime, Peak day, Streak, and Longest task details use the saved activity observation. Missing activity never borrows quota metadata. Quota details retain their own provenance. The [record](reviews/2026-11-16-activity-provenance.md) owns regressions, layout checks, and native scope.

- Durable reading evidence (S-04b), November 16, 2026: every new Codex method acceptance requires evidence in the existing transaction. Schema 14 preserves historical values with explicit evidence-gap markers. The [record](reviews/2026-11-16-durable-reading-evidence.md) owns corrections, checks, and native scope. Historical compliance under SC-031, uniform status, and all-status alerts remain open.

- Connection suggestions (S-23c), November 16, 2026: detected, consented Codex offers the existing OpenAI flow through one Overview control. The [record](reviews/2026-11-16-connection-suggestions.md) owns consent, withdrawal, unsupported quota, unchanged profiles, the corrected stale-response race, and scoped checks.

- Own-rank desktop access (S-23b), November 16, 2026: Overview opens the existing detail panel for authenticated rank reads. Periods, metrics, snapshot context, exact counts, unavailable entries, and null estimates retain their service scope. All 518 renderer cases, 591 workspace tests, and both Clippy modes pass. Two workspace tests are ignored. The compiled native journey passes thirteen groups, and the separate deletion journey passes. The [record](reviews/2026-11-16-own-rank-client.md) owns corrections, source review, checks, and limits. Live GitHub, hosted D1, real histories, and other platforms remain open.

- Settings leaderboard integration (L-5b), November 15, 2026: explicit join, reconnect, retained upload review, global departure, fresh GitHub departure, and local forgetting work in the private Linux app. Eleven native journey groups pass. The separate deletion journey, 508 full renderer cases, 591 workspace tests, and both Clippy modes pass. The [record](reviews/2026-11-15-settings-leaderboard.md) owns ordering, corrected blockers, checks, and remaining gates. Live GitHub, hosted acceptance, and other platforms remain open.

- Departure recovery (L-5a6), November 15, 2026: explicit fresh GitHub authorization removes public account data without another enrollment slot. The exact token witness preserves unrelated and unverified local enrollment. Private Linux CLI recovery and local forgetting pass with synthetic HTTPS, GNOME Secret Service, and SQLCipher. The [record](reviews/2026-11-15-departure-recovery.md) owns checks and limits. Hosted D1, schedule, live GitHub, Settings, and other platforms remain open.

- Local enrollment erasure (L-5a5), November 15, 2026: the desktop clears active, pending, malformed, and duplicate items in the selected leaderboard slot. Private Linux app and credential journeys pass. The shared guard, durable intent, competing-process refusal, and explicit resume preserve the deletion boundary. Password-protected Linux workspaces also need a usable credential store. Full renderer/workspace checks and native-feature Clippy pass. The [record](reviews/2026-11-15-local-enrollment-erasure.md) owns scope and limits. Public departure remains separate.

- Online leaderboard CLI (L-5a), November 15, 2026: join, sync, reconnect, and leave pass the private Linux journey. Real sync matches the exact dry-run bytes from saved SQLCipher totals. Stable-device recovery, competing processes, daemon restart, and credential removal pass. The ordinary unconfigured build ignores native endpoint settings and makes no request. Full Rust workspace checks and native-feature Clippy pass. The [review](reviews/2026-11-15-online-cli-enrollment.md) records scope and corrected boundaries. Settings, hosted GitHub and Cloudflare acceptance, and other platforms remain open.

- Independent Overview summaries (S-23a), November 15, 2026: one local-summary component survives first account creation. Renderer checks cover provider failure, local failure, empty history, and exact detail panels. The native consent journey preserves 14,950 local tokens and their incomplete estimate beside the first signed-out account. Provider and local totals retain separate scopes. S-23b and S-23c supply rank and connection suggestions.

- Verification interruption, November 15, 2026: the [runner](engineering-workflow.md) records completed checks and stops owned child groups on SIGINT or SIGTERM. Synthetic process regressions and the full Python tool suite pass. The original interrupted milestone remains incomplete, and its signal sender remains unknown. Separate workspace tests and Clippy pass on the corrected source.

- Owned scanner shutdown (S-06a), November 13, 2026: [native Linux acceptance](reviews/2026-11-13-owned-scanner-shutdown.md) stops concurrent scanner and provider work on Quit. All 42 encrypted tables and the protected key remain unchanged. Unrelated processes survive. The normal build rejects the test-only scanner path. Tray, Start at login, wake handling, and other platforms remain open.

- Period receipts (L-3c), November 13, 2026: Wrapped offers seven days, thirty days, and the current calendar month. Rust owns date selection and exact totals. The native share journey passes with synthetic logs and encrypted storage on Linux. Both renderer engines, full workspace tests, and Clippy pass within the combined checks. Annual Heatmap and Badge behavior remains. Real histories, other platforms, public profiles, and subscription comparisons remain open.

- Own rank (L-4c), November 13, 2026: the [service API](../website/leaderboard/README.md#api) returns authenticated ranks beyond the public top 100. Thirty-three Worker integration tests pass against synthetic SQLite and a GitHub stub. Shared ordering, missing estimates, revocation, date bounds, and safe integer limits pass. Hosted D1, deployment, and client views remain unverified.

- Profile removal, S-08a2, November 12, 2026: the
  [app record](reviews/2026-11-12-profile-removal-app.md) owns synthetic Linux scope.
  Real accounts and other platforms remain unverified. WSL removal stays unavailable.

- Local logs (5C), L-1f9, November 9, 2026: the [grouped runner](../crates/openusage-locallogs/README.md#grouped-scans) checks report policies, root modes, consent, resolved paths, and pinned zones. It saves each complete result once. The pinned copied-root fixtures expose limits in Pi and Amp. Kilo counts its copied fixture once. Consumer integration is complete within the L-1f10 scope. Full tool qualification remains open. No additional tool is enabled.

- Local logs (5C), L-1f7, November 9, 2026: independent period reports preserve reported totals and unavailable details for all sixteen disabled tools. The four dated candidates use strict daily reports. The other twelve use full session reports for one unplaced period. The [crate contract](../crates/openusage-locallogs/README.md#additional-period-reports) owns the parser rules. Grouped storage, the scanner path, and consumer integration are complete within their recorded scopes. Tool qualification remains open.

- Quota fixture readiness, November 9, 2026: the fixture saves its runtime path before it exposes its PID. The controlled regression and original Rust cancellation test passed. The full workspace checks passed, with Clippy completed separately after the verification runner ended with signal 15. [Traceability](acceptance-traceability.md) holds the execution limits. The production code is unchanged.

- Local logs (5C), L-1f6, November 8, 2026: a local ccusage patch fixes equal stable-ID Amp copies and rejects conflicting or incomplete scans. All 28 adapter tests and 210 scanner comparisons passed on Linux with synthetic input. The [candidate record](reviews/2026-11-08-amp-dedup-design.md#local-candidate-after-review) holds exact scope. The production pin is unchanged, Amp stays disabled, and the patch remains unpublished.

- Codex fixture portability: the Rust fixture test and two native journeys now copy tracked synthetic input into private homes. They no longer depend on an ignored `.codex` directory in the checkout. Secret exclusions and hooks stay intact.

- Local logs (5C), L-1f5, November 8, 2026: the common session parser reads recorded reports for all sixteen disabled tools. It keeps independent totals and unavailable metrics under [SC-022](srs-clarifications.md#sc-022-incomplete-metrics-from-the-other-local-tools). It rejects malformed shapes, metadata, counts, and inconsistent totals. See the current assignment for remaining integration. No additional tool is enabled.

- Local logs (5C), L-1f4, November 8, 2026: The parsers require real calendar days, including leap-year rules. Session and hourly timestamps must be ASCII before byte slicing. Malformed Unicode returns a report error instead of a panic. The full Rust checks and rebuilt native consent journey passed with synthetic logs on Linux.

- Local logs (5C), L-1f3, November 8, 2026: record daily and session outputs for synthetic inputs from all 16 remaining tools. Three tests ran the real pinned binary 98 times. Reports repeated exactly, empty roots returned no rows, and source files stayed unchanged. A copied Amp thread doubled 162 tokens to 324. This is a known AT-65 failure, not completed tool support. See [SC-023](srs-clarifications.md#sc-023-copied-amp-usage-in-the-pinned-scanner).

- Local logs (5C), L-1f2, November 8, 2026: one catalog now defines all 18 tools for Rust, the CLI, and the renderer. At that date only Claude Code and Codex were enabled. Consent and every report runner reject disabled entries. The owner approved reliable totals with unavailable fields under [SC-022](srs-clarifications.md#sc-022-incomplete-metrics-from-the-other-local-tools). The remaining adapters, storage changes, and fixtures are not complete.

- Local logs (5C), L-1f1, November 8, 2026: the runner rejects commas, trailing whitespace, non-UTF-8 paths, and roots that no longer equal the resolved path saved with consent. The regression first reproduced a read of synthetic decoy logs through a comma in an empty root's name. After the fix, invalid paths never start the scanner. The native journey passed with spaces and Unicode in its home path. A saved root replaced with a link to an unselected folder then failed safely and preserved saved usage. The other 16 tools remain unfinished.

- Local logs (5C), L-1f0, November 8, 2026: every report now uses `--mode calculate` with the existing pinned offline prices. Zero and large stored charges no longer make the strict parser reject the report or replace its API-price estimate. Unknown models keep their tokens and no estimate. The pinned-binary regression and native consent journey passed on Linux with synthetic logs. This change adds no tool and makes no account association.

- Distribution (16A), L-6b, November 8, 2026: `scripts/package-npm.py` assembles `openusage`, which holds only a launcher, and `@openusage/linux-x64`, which holds the CLI, the desktop app, the pinned `ccusage`, the pinned Codex companion and their notices. It checks both pins, packs both with `npm pack`, and writes `SHA256SUMS`. Neither package has an install script. Nothing is published: the npm name, provenance and a build attestation wait for the owner and for L-6c.

- Release documents, L-7d, November 8, 2026: the draft [release notes](release-notes/0.1.0.md) state the signing of each package, the Linux dependencies, and the exact tested versions: CachyOS on Linux 7.3.1 x86_64, WebKitGTK 2.54.2, GTK 3.24.52, Codex 0.163.0 and `ccusage` 20.0.48. They say that Ubuntu 24.04, Windows and macOS are not tested yet.

- Release documents, L-7c, November 8, 2026: `scripts/sbom.py` writes a CycloneDX 1.5 SBOM of the Linux release from `cargo tree`, `Cargo.lock`, `bun.lock` and the two pin records, with no download. Crates that only run at build time get the scope `excluded`. Two runs gave the same bytes. `package-npm.py --sbom` publishes it beside the packages in `SHA256SUMS`. No schema validator ran, because none is on this host.

- Release documents, L-7a, November 8, 2026: [Install](install.md) gives the steps to install, upgrade, uninstall and delete data. It also tells what an unsigned build does. [Security](../SECURITY.md#bundled-ccusage) states that `ccusage` runs with the user's rights and is not sandboxed. A private-home run on Linux confirmed the Linux folders. The macOS and Windows steps come from the code and were not run on a real machine.

- Distribution (16A), L-6a, November 8, 2026: the production Tauri config now bundles `ccusage` beside the Codex companion, with both notices and package metadata. The Debian package puts the app, the companion and `ccusage` in `/usr/bin` and depends on `libwebkit2gtk-4.1-0` and `libgtk-3-0`. It was built and inspected on Linux but not installed, because this host has no `dpkg`. No RPM or AppImage is built.

- Leaderboard (14A), L-4a, November 8, 2026: the Cloudflare Worker and D1 schema in `website/leaderboard` join with GitHub, sync strict rows, leave, and rank over 7 days, 30 days and all time under the title Self-reported. Its [moderation policy](../website/leaderboard/MODERATION.md) sits beside the source (L-4b). The service is not deployed, `wrangler.toml` has not run with wrangler, and no client calls it yet.

- Sharing (8A), L-3a, November 8, 2026: Share on This device previews a Wrapped card and a year heatmap from saved local totals, and saves each as PNG or SVG in Downloads/OpenUsage only on an explicit save. Rust builds the SVG with escaped text and checks the PNG. The images show no email, account label, project, path or device name, a day with no saved usage is an outline, the estimate says Estimated, and the OpenUsage name and address can be removed.

- Sharing (8A), L-3b, November 8, 2026: Share also makes a README badge with the 365-day total, as SVG only. Usage, This device, shows three personal records for the chosen dates: active days, the longest streak and the busiest day, each with its detail panel. The badge has not run in a real GitHub README (OU-SHARE-006).

- Command line (11A), L-2a, November 8, 2026: the `openusage` binary in `crates/openusage-cli` has `report`, `doctor` and `app`. Each command has help, stable error codes and documented exit codes. `report` asks once for consent or takes `--yes`, runs the pinned `ccusage` once for each detected folder, prints exact totals as text or versioned JSON, and saves nothing. No package installs the CLI yet.

- Command line (11A), L-2b, November 8, 2026: `openusage`, `status --json` and `statusline` read the saved quotas and today's local usage from a read-only database open, with the key from the OS credential store. They never prompt: a password workspace or a locked key store gives `locked` with exit code 7. The key store code moved from the desktop app into `crates/openusage-keys`, which both use.

- Local logs (5C), L-1a, November 7, 2026: the official `ccusage` 20.0.48 Linux x86_64 binary is pinned and provisioned, and `crates/openusage-locallogs` runs it with checked digest, fixed offline arguments, an empty environment and limits, then parses its report strictly. On Linux the real binary read synthetic Claude Code and Codex logs twice with identical exact totals. This executes the arguments and the offline mode of OQ-4. L-1c ran it once for each folder.

- Local logs (5C), L-1b, November 8, 2026: schema 10 stores consented log sources, daily totals and differences (SRS Section 13). A scan can raise a saved total but never lowers it, and a lower result is saved as a difference. The first saved scan pins the zone of each source. Backup, checkpoint, restore and application export carry the new tables. [SC-017](srs-clarifications.md#sc-017-local-usage-store) records how the store reads these rules.

- Local logs (5C), L-1c, November 8, 2026: the desktop app detects the Claude Code and Codex folders by existence only, saves the consent per tool, and scans each granted folder after start, after consent and every 10 minutes. Each run gets an empty private `HOME` and only the folder variable of its tool, so `ccusage` cannot see a tool that the user did not choose. Runs happen outside the workspace lock, and a failed run keeps the saved totals. `load_local_logs` and `save_local_log_consent` are the IPC commands. At that date the other 16 tools were not scanned.

- Local logs (5C), L-1d, November 8, 2026, changed November 21 by SC-032: launch creates the workspace and grants every detected tool with no screen. The Local logs dialog appears only when that automatic save fails. Settings, Privacy and data, changes the choice and shows a failed scan. Privacy details state that the bundled `ccusage` is not sandboxed.

- Local logs (5C), L-1e, November 8, 2026: Usage has one source control, Provider or This device (OU-LOG-016). This device shows the saved totals for 7, 30 or 90 days or a year, grouped by day, week or month: a card for each tool, stacked bars and a model table. Each total opens the detail panel with the token types, the estimate at public API prices, the source, the day zone, and any saved difference (OU-LOG-011). Overview shows the last 30 days in a This device section, also with no account, so first launch reaches local history with no sign-in (OU-UI-025). Rust sums the exact counts. The L-1g1 entry covers the rest of OU-LOG-017.

- Local logs (5C), L-1g1, November 8, 2026: each scan also runs the `ccusage` session report of the granted tool, and schema 11 saves each session in `local_usage_sessions` (SC-021). A Claude Code session keeps its project folder and its start and end times. A Codex session keeps its end time and its reasoning count, a part of output. A lower scan keeps the saved counts. This device shows a Projects table and a Sessions table, and a count that a tool does not report shows as Not available. Share images read no session. Since L-1g3, a Custom chip sets any range of at most 366 days that ends by today, and Rust checks it again. Since L-1g2, each scan of Claude Code also saves its UTC hours from `ccusage blocks` at schema 12, and an Hourly grouping shows them for ranges of up to 7 days, at their local start times. Codex reports no hours, so the chart key shows it as Not available. Session quota movement (L-1g4) waits for OQ-1.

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

- [Hosted CI for `0aa6707`](https://github.com/Debrato2005/OpenUsage/actions/runs/42934722842) passed the Linux and renderer jobs on November 11. The native oracle checks also passed in that Linux job. This certifies that commit's hosted scope. OU-NFR-012 still needs Windows and macOS, planned for S-15.
- Windows and macOS have never run. The owner has a real Windows PC and Mac for this.
- Windows and macOS need their own pinned Codex companion. Only Linux x86_64 is qualified.
- Sleep and wake, packaging, and the full reference performance gate remain unmeasured. Local Linux measurements are in the [performance report](performance-report.md).

## Failing or stale tests

- December 12, 2026, web Rank at `d641b59`. The [local integration check](acceptance-traceability.md#evidence-log) found that the React website rejects numeric leaderboard entries and an empty value distribution with listed rows. The standalone public standings page is a separate path.

- The December 11 native Rank journey stops at its initial Settings check. Its helper opens Rank, where [SC-035](srs-clarifications.md#sc-035-public-leaderboard-before-joining) permits a public standings request. The assertion still expects zero requests. The rest of the journey remains unverified.

- No app password, November 21, 2026 (SC-032): Rust, CLI, verifier and all 548 renderer checks pass, and six native journeys pass, listed in [traceability](acceptance-traceability.md#evidence-log). The 56 native journeys that used the password now expect a key file workspace and an automatic first launch. Only the native results listed there are verified. The other rewritten journeys did not run.

- Matte noir, November 15, 2026: the current source passes all 490 Chromium and WebKit renderer cases through the project runtime. All 32 focused local-usage cases pass after screenshots disable color transitions. Visual checks cover light and dark themes at 720 pixels. The native consent and persistence journeys pass on the current Linux build. Other native journeys retain their own recorded scopes.

- R-2, November 10, 2026: desktop synthetic fixtures now reuse the bounded executable writer from R-1. The deterministic inherited-writer test, 22 provider tests, full Rust checks, and native provider-lifecycle passed. The earlier cooldown failure returned ProviderUnavailable but did not expose its underlying cause. Focused diagnostics did not reproduce it. The [review](reviews/2026-11-10-desktop-fixture-writes.md) keeps that distinction explicit. The later Pi filesystem verification passed; its evidence remains separate.

- R-1, November 10, 2026: a captured ETXTBSY startup error now has a bounded test-fixture fix. Full Rust checks and the native provider-lifecycle journey passed. The original cleanup failure did not capture its OS error, so its cause remains unconfirmed. See the [investigation](reviews/2026-11-10-executable-fixture-race.md) for the distinction and diagnostic results.

- L-1f8, November 9, 2026: 24 native journeys now expect schema 13. Nine passed on the final native-test build: `local-log-consent`, `backup`, `backup-inspection`, `restore-preview`, `restore-apply`, `restore-checkpoint`, `application-export`, `local-data-deletion`, and `persistence`. The other native journeys did not run for this slice. The full renderer suite, hosted CI, real accounts, Windows, and macOS also remain unexecuted for this source scope.
- S-03d, November 6, 2026: the slice updated the 19 journeys that touch Overview and ran them on a private display. 17 passed, 16 on the native-test build and `provider-keyring` on the companion build. `reference-visual` passes every Overview check and keeps its recorded digit-width reason on Usage. `heatmap-window` keeps its window-manager reason. The other journeys did not run on this build.

As of November 3, 2026, on Linux. 43 journeys ran on the native-test build and 4 on the production build. No failure names an app defect.

- `heatmap-window`: its calendar checks pass. The title-bar checks need an X11 window manager, and this host has none.
- `reference-visual`: every layout check passes. This host's font hinting rounds each glyph to whole pixels, so a tabular `0` is 1 pixel wider than other digits at 20 pixels. The journey records it as a violation.
- `companion-onboarding` did not run. It requests a real OpenAI device code, so it waits for owner approval.
- `activity-read` was removed. It checked unsaved previews, and every completed read has been saved since October 18. `activity-persistence` and `collection` cover saved reads.

## Release documents and evidence

The [documentation map](README.md) links all Section 20 references. The
[identity contract](identity-contract.md) is a draft and awaits owner approval.
[Provider evidence](provider-evidence.md) has the redacted summary format and
lists the pending AT-60 comparisons. The [performance report](performance-report.md)
has scoped Linux measurements. The release reference measurements remain open.
`scripts/sbom.py` writes the SBOM. The draft [release notes](release-notes/0.1.0.md)
track packages and tested versions.

## Open items

[SRS Section 0.7](SRS.md#07-open-items) tracks log assignment by account, the npm name and scope, provider interfaces and terms, and qualification of scanner changes and the remaining tools.

## Current assignment

The public standings page is available locally. Visitors can choose a period and rank by tokens or estimated value. Hosted routing remains open. [Leaderboard service](../website/leaderboard/README.md#api)

The leaderboard Worker now serves opt-in public profiles locally. The desktop control and hosted routing remain open. [Public profiles](../website/leaderboard/README.md#public-profiles)

The private web workspace serves Overview, Accounts, and the public Rank Field and Board. A linked browser decrypts the selected desktop's snapshot and opens newer revisions when the Worker signals a change. Phone and laptop fixture checks pass on synthetic Linux. [Rank integration fails](#failing-or-stale-tests). Desktop linking and upload controls, website Refresh, full desktop parity, and hosted acceptance remain open. [Private sync service](../website/private-sync/README.md)

The native private sync client connects to the local Worker. The encrypted workspace keeps enrollment and one pending packet across restart. Desktop controls and the background worker remain open. [Desktop state](data-contracts.md#desktop-private-sync-state)

The owner resumed autonomous implementation on November 15, 2026. Work continues through verified local commits and periodic pushes. Each push checks the GitHub login and includes only the reviewed branch. No release, deployment, or pull request is authorized. The latest instruction replaces the November 13 stop condition. Baseline 3.2 sets the product scope.

On November 26, 2026 the owner moved the web workspace into the first public release. The [architecture clarification](srs-clarifications.md#sc-034-private-sync-architecture) records the approved design.

S-04e2 covers saved audit metadata in CLI quota status.
The [record](reviews/2026-11-19-cli-quota-audit.md) owns acceptance and limits.
S-04f1 provides a read-only check for the historical evidence gate. Recovery needs evidence from the original observations.
L-7e3 adds the release references. The [preview archive check](reviews/2026-11-19-preview-archive-check.md) records verified source archives for L-6c.
L-6c1 passed the hosted [preview CLI process checks](reviews/2026-11-19-preview-cli-process.md) on Windows x64 and both Mac architectures.
L-6c2 passed the hosted [desktop Rust checks](reviews/2026-11-19-preview-desktop-compile.md) on the same three targets.
L-6c3 passed [preview sidecar staging](acceptance-traceability.md#evidence-log) on Linux and on all three preview runners.
L-6c4 passed [direct scanner checks](acceptance-traceability.md#evidence-log) with synthetic logs on the same runners. Windows Codex account operations still need native process supervision and profile isolation.
The current [Linux package check](reviews/2026-11-19-linux-package-acceptance.md) passed offline npm installation, packaged app startup, and Debian archive inspection.
Preview builds, companion qualification, release measurements, real-account comparisons, and publication remain open.
S-04 remains open. The owner requires complete evidence for historical readings. Recovery and release acceptance remain open. See [SC-031](srs-clarifications.md#sc-031-evidence-for-historical-readings).
Identity proof and new adapters keep their separate gates.
Scanner qualification and private website sync keep their separate gates.
Live service configuration, deployment, and release remain under owner control.

The repository inventory covers 980 tracked files at base `34b69f0`. Graphify maps the application, storage, provider, CLI, service, and test boundaries. The source review follows the current assignment. Real-provider, real-machine, and production scanner gates remain open.

L-1f11as is complete within its separate legacy capture candidate scope.
The [candidate record](reviews/2026-11-13-legacy-capture-candidate.md) lists executed
checks, corrected regressions, and remaining gates. Production activation and
additional tools remain unqualified.

S-08a1 storage checks passed within their synthetic Linux scope. L-1f11aq's native Codex qualification
remains separate from production activation. The [gate review](reviews/2026-11-12-additional-tool-gates.md)
links the additional-tool records and their remaining source and capture gaps.

L-1f0 through L-1f10 are complete within their recorded scope. [SC-036](srs-clarifications.md#sc-036-all-scanner-tools-on-before-at-65) supersedes the earlier two-tool restriction. The Amp patch is a local candidate, and the production scanner pin is unchanged.

The [build checklist](implementation-slices.md#build-checklist) defines L-1f11 and the remaining launch work. [SC-022](srs-clarifications.md#sc-022-incomplete-metrics-from-the-other-local-tools) governs missing metrics. The [storage proposal](reviews/2026-11-08-incomplete-local-metrics.md) remains design input. The implemented storage boundary is in [architecture](architecture.md). [SC-023](srs-clarifications.md#sc-023-copied-amp-usage-in-the-pinned-scanner) holds the Amp qualification limits. OQ-1 and the owner release gates remain open.

The exact working checkpoint, if one exists, is in the local `.recovery/active-checkpoint.json`.
