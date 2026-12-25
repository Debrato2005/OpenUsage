> Public source copy: raw acceptance evidence remains private. Historical test statements keep their original scope and do not certify this source snapshot.

# Implementation history

These entries preserve earlier implementation and test scopes. See [implementation status](implementation-status.md) for current behavior and open issues.

## Archived status notes from December 12, 2026

Moved from the status page. Dates, instructions and claims below describe their original checkpoints.

### Rank before the coordinated build

- December 12, 2026, web Rank at `d641b59`. The [local integration check](acceptance-traceability.md#evidence-log) found that the React website rejects numeric leaderboard entries and an empty value distribution with listed rows. The standalone public standings page is a separate path.

- The December 11 native Rank journey stops at its initial Settings check. Its helper opens Rank, where [SC-035](srs-clarifications.md#sc-035-public-leaderboard-before-joining) permits a public standings request. The assertion still expects zero requests. The rest of the journey remains unverified.

### Earlier scanner and CI results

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

### Completed portions of open work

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

### Prior platform reports

- [Hosted CI for `0aa6707`](https://github.com/Debrato2005/OpenUsage/actions/runs/42934722842) passed the Linux and renderer jobs on November 11. The native oracle checks also passed in that Linux job. This certifies that commit's hosted scope. OU-NFR-012 still needs Windows and macOS, planned for S-15.
- Windows and macOS have never run. The owner has a real Windows PC and Mac for this.
- Windows and macOS need their own pinned Codex companion. Only Linux x86_64 is qualified.
- Sleep and wake, packaging, and the full reference performance gate remain unmeasured. Local Linux measurements are in the [performance report](performance-report.md).

### Earlier native and renderer results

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

### Earlier launch checkpoints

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

## Saved history audit before CLI quota audit, November 19, 2026

S-04e1 carried compact audit status through saved desktop quota and activity history.
The [record](reviews/2026-11-19-history-audit.md) owns scope and checks.
Hosted CI for `1e3e98f` passed both jobs in run 44428416637.
CLI quota audit remained open at that checkpoint.

## Current reading audit before history audit, November 19, 2026

S-04e0 carried compact audit status through current desktop quota and activity reads.
The [record](reviews/2026-11-19-current-reading-audit.md) owns scope and checks.
Hosted CI for `34b69f0` passed both jobs in run 44419323987.
Saved history audit remained open at that checkpoint.

## Selected exports before current reading audit, November 16, 2026

S-04d carried saved evidence into the latest-reading and both history exports.
The [record](reviews/2026-11-16-reading-evidence-exports.md) owns acceptance and limits.
Hosted CI for `597d2b4` passed both jobs in run 43809644782.
Current desktop reading status remained open at that checkpoint.

## Evidence details before selected exports, November 16, 2026

S-04c1 exposed complete evidence and historical gaps through the existing Overview panels.
The [record](reviews/2026-11-16-reading-evidence-details.md) owns scoped reads, permission correction, privacy, and synthetic Linux acceptance.
Hosted CI for `fcf5120` passed both jobs in run 43805348080.
Selected exports and the uniform status contract remained open at that checkpoint.

## Activity provenance before evidence access, November 16, 2026

S-04c0 corrected the four Overview activity details to use their saved activity observation.
The [record](reviews/2026-11-16-activity-provenance.md) owns renderer and native acceptance, including corrected capture scaling.
Hosted CI for `6b8edad` passed both jobs in run 43793461147.
Evidence access and selected exports remained open at that checkpoint.

## Durable evidence before the activity correction, November 16, 2026

S-04b accepted complete evidence for new method observations at schema 14.
The [record](reviews/2026-11-16-durable-reading-evidence.md) owns storage, compatibility, and ten synthetic Linux native journeys.
Historical compliance and the full evidence interface remained open.
Hosted CI for `17250a8` passed both jobs in run 43789660162.

## Response evidence producer before durable storage, November 16, 2026

S-04a prepared immutable metadata in the existing Codex parsers.
Its [record](reviews/2026-11-16-response-evidence-producer.md) owns producer acceptance and privacy limits.
Durable evidence, source context, display status, selected exports, and alerts remained open at that checkpoint.
Hosted CI for `af19f5e` passed both jobs.

## Connection suggestions before response evidence, November 16, 2026

S-23c completed consent-gated connection suggestions through the existing account manager.
The [record](reviews/2026-11-16-connection-suggestions.md) owns synthetic Linux acceptance and the corrected stale-response race.
Hosted CI for 1385e06 passed both jobs.
Reading status and evidence remained the next foundation assignment.

## Own-rank access before connection suggestions, November 16, 2026

Own-rank desktop access completed S-23b within its synthetic Linux scope.
The [record](reviews/2026-11-16-own-rank-client.md) owns exact values, owned reads, native Quit, and local acceptance.
Hosted CI for 704c3da passed both jobs.
Connection suggestions remained the next bounded assignment.

## Settings before own-rank access, November 16, 2026

L-5b completed Settings enrollment, retained upload review, public departure, recovery, and local forgetting in the private Linux app.
The [record](reviews/2026-11-15-settings-leaderboard.md) owns local acceptance.
Hosted CI for fb7c52e later passed both jobs.
Own-rank access remained the next bounded product assignment.

## Shared upload before Settings, November 15, 2026

L-5b0 moved the saved-data upload builder into Rust storage.
Read-write desktop connections and query-only CLI connections use one owned snapshot.
CLI output bytes and stable failures remain unchanged.
The [record](reviews/2026-11-15-shared-leaderboard-upload.md) owns local acceptance.
Settings authorization, sync, departure, and recovery were the next bounded assignment.

## Hosted activity failure before R-9 acceptance

The held-final-account activity test failed on `f4e492b`. Its hosted output
omitted child stderr. R-9 corrected a reproduced local configuration race.
Hosted CI for `a9a7773` later passed both jobs in
[run 43704301904](https://github.com/Debrato2005/OpenUsage/actions/runs/43704301904).
The exact earlier cause remains inferred. The [fixture record](reviews/2026-11-15-activity-fixture-publication.md)
owns the local reproduction and correction.

## November 15 integration before L-5a3

The integration at `f4e492b` covered L-1f11au scanner compatibility, L-5a2
credential storage, S-23a independent Overview summaries, and verification
interruption cleanup. Local renderer, Rust, scanner, and four synthetic Linux
native journeys passed. The commit was pushed after the identity check.
Its hosted renderer job later passed, but its Rust workspace step failed.
The [fixture record](reviews/2026-11-15-activity-fixture-publication.md) owns that
failure and the scoped correction.

## L-1f11as result before L-1f11at

Latest scanner result, November 13, 2026. L-1f11as refuses five malformed-peer
reports in a separate successor candidate. Eleven new checks cover 422 scanner
commands. Both formerly skipped raw Codex comparisons pass with the exact
synthetic producer receipt. Two legacy identity failures remain. The
[candidate record](reviews/2026-11-13-legacy-capture-candidate.md) owns executed
scope and remaining gates. Production pins and enabled tools stay unchanged.

## L-1f11ar result before L-1f11as

Latest scoped result, November 12, 2026. L-1f11ar corrects Claude JSON formatting
in a separate scanner candidate. Nine parent tests pass across 302 scanner
commands. The 47-report matrix fixes three whitespace cases and retains seven
qualification failures. Independent review corrected a metadata regression.
The [candidate record](reviews/2026-11-12-claude-json-candidate.md) owns exact
scope. Production pins and enabled tools stay unchanged.

## L-7e2 result before L-1f11ar

Latest scoped result, November 12, 2026. L-7e2 adds the source-backed
[draft identity contract](identity-contract.md). It describes provisional
attribution, association review, immutable history, and duplicate and scope
gates. The draft awaits owner approval. Verified combined totals remain
unavailable. Source, link, schema, prose, and selected documentation checks
passed. No runtime or normative requirement changed.

Hosted CI for `a1438a6` passed Linux checks and Renderer in
[run 43220415137](https://github.com/Debrato2005/OpenUsage/actions/runs/43220415137).
This includes qualification builds and native oracle tests. The identity
document needs its own hosted result.

## L-7e1 result before L-7e2

Latest scoped result, November 12, 2026. L-7e1 adds the source-backed
[data contract](data-contracts.md). It maps exact values, missing metrics,
provenance, all 42 record tables, exports, and format versions. Source checks
passed for 32 local references and 37 files. [SC-027](srs-clarifications.md#sc-027-section-17-and-current-dtos)
records the remaining DTO gap. No implementation or normative requirement changed.

Hosted CI for `9d9b113` passed Linux checks and Renderer in
[run 43210371418](https://github.com/Debrato2005/OpenUsage/actions/runs/43210371418).
This includes the qualification builds and native oracle tests. The new
documentation change needs its own hosted result.

## S-08a2 result before L-7e1

Latest scoped result, November 12, 2026. The app offers Archive History and
Delete History with explicit selected-profile consent. Rust binds each one-use
approval to the profile, home, choice, and storage revision. Private synthetic
Linux checks cover stale requests, selected work, retained homes, and unrelated
data. The [app record](reviews/2026-11-12-profile-removal-app.md) owns exact evidence
and limits. Full workspace and Chromium/WebKit renderer checks passed.
All 18 selected native variants and four independent guard mutations passed.

Hosted CI for the preceding storage source passed Linux checks and Renderer in
[run 43182109240](https://github.com/Debrato2005/OpenUsage/actions/runs/43182109240).
The [evidence log](acceptance-traceability.md#evidence-log) records the original
commit and its equivalent current tree. This app change needs its own hosted result.

## S-08a1 result before S-08a2

Latest scoped result, November 12, 2026. Rust storage now has separate archive
and delete-history operations with exact profile, home, and revision checks.
Ten public tests, three parent guard mutations, the full storage suite, and
full workspace tests and Clippy passed with private synthetic Linux data. The [record](reviews/2026-11-12-profile-history-storage.md)
owns exact evidence. App choices, cancellation, and native acceptance remain open.

Hosted CI for `8679dfb` passed Linux checks and Renderer in
[run 43176028536](https://github.com/Debrato2005/OpenUsage/actions/runs/43176028536).
This storage change needs its own hosted result. The [evidence log](acceptance-traceability.md#evidence-log)
records the earlier commit scopes.

## R-8 result before S-08a1

Latest scoped result, November 12, 2026. CLI text and statusline now keep known
connection failures visible with the last accepted time. Saved values, clock
freshness, and JSON stay intact. Seven status tests, two guard mutations,
affected project checks, and the enhanced native CLI journey passed on private
synthetic Linux data. The [record](reviews/2026-11-12-cli-connection-state-display.md)
owns exact scope and the remaining gates.

Hosted CI for `eebf9a7` passed Linux checks and Renderer. Native Codex commit
`1df1517` also passed both jobs, including the Codex qualification feature.
The [evidence log](acceptance-traceability.md#evidence-log) records each scope.
The current connection-display change needs its own hosted result.

## R-6 and R-7 result before R-8

Latest scoped result, November 12, 2026. The CLI now distinguishes an empty
selected range from absent source folders. Future quota observations show
Freshness unknown, and the exact ten-minute cutoff is Stale. Public-command
regressions, source mutations, affected project checks, and the enhanced native
CLI journey passed on private synthetic Linux data. The [record](reviews/2026-11-12-cli-absence-and-freshness.md)
owns executed evidence and limits.

Hosted CI for `f7f1af2` passed Linux checks and Renderer, including the existing
qualification and native oracle steps. The [evidence log](acceptance-traceability.md#evidence-log)
records that commit's scope. The native integration change needs its own hosted
result. The earlier `abb3b5a` run was canceled when a later push replaced it.

## L-1f11aq result before R-6 and R-7

Latest scoped result, November 12, 2026. The combined Codex candidate passed its
native application gate with private synthetic data. Nine native checks, the full
workspace milestone, and the full renderer suite passed. The [native record](reviews/2026-11-12-codex-native-qualification.md)
owns source, executable, persistence, and recovery evidence. The production
scanner pin and enabled catalog stay unchanged.

## L-1f11ap result before L-1f11aq

Latest scoped result, November 12, 2026. The Rust Codex snapshot consumer
preserves exact totals and nullable measurements. Eleven recorded cases,
fifteen public parser tests, and the affected crate checks pass on synthetic
Linux. The [consumer record](reviews/2026-11-12-codex-snapshot-consumer.md)
owns executed evidence and the next native gate. The production scanner and
enabled catalog stay unchanged.

Hosted CI for `b0422bf` passed Linux and Renderer, including the existing Pi
qualification and native oracle steps. The [evidence log](acceptance-traceability.md#evidence-log)
records its scope. Hosted checks for `abb3b5a` are in progress. The current
Rust consumer change needs its own hosted result.

## L-1f11ao result before L-1f11ap

Latest scoped result, November 12, 2026. The isolated Codex command derives
complete daily and session reports from one validated capture. Nine producer
cases and eight controlled source changes pass on synthetic Linux. The
[combined-capture record](reviews/2026-11-12-codex-combined-capture.md) owns
the exact scope and remaining application gates. The production scanner and
enabled catalog stay unchanged.

Hosted CI for `b0422bf` passed Linux and Renderer, including the existing Pi
qualification and native oracle steps. The [evidence log](acceptance-traceability.md#evidence-log)
records its scope. The current combined-capture change needs its own hosted result.

## L-1f11an result before L-1f11ao

Latest scoped result, November 12, 2026. The isolated Codex record candidate
preserves the full 12,650-token fork and refuses conflicting or incomplete input.
All eighteen captured report pairs meet independent expectations. The
[candidate record](reviews/2026-11-12-codex-record-identity-candidate.md) owns
the tested Linux boundary and remaining application gates. The production
scanner and Pi oracle retain their original pins.

Hosted CI for `6a42412` passed Linux and Renderer, including the existing Pi
qualification and native oracle steps. The [evidence log](acceptance-traceability.md#evidence-log)
records its scope. The current candidate change needs its own hosted result.

## L-1f11am result before L-1f11an

Latest scoped result, November 12, 2026. The pinned Codex producer exposes
explicit record identity and fork lineage. The full captured fork loses 1,150
tokens in both scanners. A valid prefix gives the correct 12,650 total. Later
missing-usage and zero turns trigger the loss. The
[producer record](reviews/2026-11-12-codex-producer-contract.md) holds the
executed boundary and isolated correction scope. No scanner pin changed.

Hosted CI for `b8cb3cc` passed Linux and Renderer, including the existing Pi
qualification and native oracle steps. The [evidence log](acceptance-traceability.md#evidence-log)
records its scope. The current producer-source change needs its own hosted result.

## L-1f11al result before L-1f11am

Latest scoped result, November 12, 2026. The shared candidate matches production
in 47 report comparisons and 188 repeated commands. Ten independent expectations
fail in both binaries. The [comparison record](reviews/2026-11-12-shared-scanner-compatibility.md)
separates compatibility from production qualification. Codex captured-event
identity is the next gate. No additional tool is enabled.


## L-1f11ak result before L-1f11al

Latest scoped result, November 12, 2026. The native Pi qualification build uses
consent, worker scans, grouped storage, and Overview. Copies count once. Growth
saves 137 tokens with the full candidate version. Refused input, withdrawal,
and a wrong binary digest preserve saved data. The ordinary build refuses Pi.
The [qualification record](reviews/2026-11-12-pi-native-qualification.md) holds
the executed Linux scope and remaining gates. No additional tool is enabled.


## L-1f11aj result before L-1f11ak

Latest scoped result, November 12, 2026. The additional-tool gate review maps
all sixteen disabled tools to their evidence records. Pi is the next candidate
for native application qualification. The
[review](reviews/2026-11-12-additional-tool-gates.md) records the selection and
missing application paths. No additional tool is enabled.


## L-1f11ai result before L-1f11aj

Latest scoped result, November 12, 2026. The pinned Antigravity scanner merges
conflicting 157-token and 160-token records into 177 tokens. Seventeen of
thirty-seven session outcomes match. The
[qualification record](reviews/2026-11-12-antigravity-qualification.md) separates
consumer-compatible inputs from the public SDK. Antigravity stays disabled.

## L-1f11ah result before L-1f11ai

Latest scoped result, November 12, 2026. The pinned Grok scanner accepts
conflicting IDs, incomplete usage, and malformed peers. Twenty of forty-six
session outcomes match. The
[qualification record](reviews/2026-11-12-grok-qualification.md) covers copies,
parent/child overlap, missing metrics, and the official source. Grok stays disabled.

## R-5 result before L-1f11ah

Latest scoped result, November 12, 2026. The leaderboard collects request
bodies in a fixed 64 KiB buffer and cancels overflow. Twenty-four service tests
passed with synthetic streams, SQLite, and a GitHub stub. The checks cover
byte boundaries, UTF-8, stream errors, and stalled cancellation. Hosted Workers
and D1 remain unverified.

## L-1f11ag result before R-5

Latest scoped result, November 12, 2026. The pinned Copilot scanner doubles
renamed copies, ignores token checkpoints, and accepts malformed peers.
Five of forty-eight cases match both reports. The
[qualification record](reviews/2026-11-12-copilot-qualification.md) separates
synthetic scanner results from source contracts. Copilot stays disabled.

## R-4 result before L-1f11ag

Latest scoped result, November 12, 2026. The leaderboard now enforces hourly
limits and the five-device cap in single SQL statements. Fourteen service tests
passed with synthetic SQLite and a GitHub stub. Controlled concurrent requests
failed the old guards. Hosted D1 and deployment remain unverified.

## R-3 result before R-4

Latest scoped result, November 12, 2026. Leaderboard aggregates now keep an
estimate unavailable when any included row lacks it. Token totals and measured
zero stay intact. Eight service tests passed with synthetic SQLite and a GitHub
stub. The [service contract](../website/leaderboard/README.md#api) defines the result.
Hosted D1 and deployment remain unverified.

## L-1f11af result before R-3

Latest scoped result, November 12, 2026. The pinned OpenClaw scanner loses
one of two distinct event IDs when time and counts match. Fourteen of
fifty-two cases match both reports. The
[qualification record](reviews/2026-11-12-openclaw-qualification.md) covers JSONL,
SQLite, migration overlap, unavailable metrics, and a committed WAL read.
OpenClaw stays disabled.

## L-1f11ae result before L-1f11af

Latest scoped result, November 11, 2026. The pinned Kimi scanner returns
287 tokens for an inherited 135-token record and 17 new tokens.
Nine of thirty-eight cases match both reports. The
[qualification record](reviews/2026-11-11-kimi-qualification.md) also records
missing request scopes and ambiguous new-format identities. Kimi stays disabled.

## L-1f11ad result before L-1f11ae

Latest scoped result, November 11, 2026. The pinned Qwen scanner merges two
distinct UUIDs with equal times and counters. It returns 120 tokens instead
of 240. Ten of thirty-four cases match both reports. The
[qualification record](reviews/2026-11-11-qwen-qualification.md) covers replay,
forks, counter overlap, missing observations, and capture. Qwen stays disabled.

## L-1f11ac result before L-1f11ad

Latest scoped result, November 11, 2026. The pinned Gemini scanner doubles a
copied chat from 125 to 250 tokens. Eleven of thirty-six cases match both
reports. The [qualification record](reviews/2026-11-11-gemini-qualification.md)
covers replay, source capture, missing counts, and the pinned producer format.
Gemini stays disabled.

## L-1f11ab result before L-1f11ac

Latest scoped result, November 11, 2026. The pinned Goose scanner reads a
synthetic database link outside the selected root. Five of twenty-two session
outcomes match. The [qualification record](reviews/2026-11-11-goose-qualification.md)
covers copies, counters, capture, and producer coverage. Goose stays disabled.

## L-1f11aa result before L-1f11ab

Latest scoped result, November 11, 2026. The pinned Hermes scanner matches
nine of twenty-eight session outcomes. Conflicting copies select the first
root's total. The [qualification record](reviews/2026-11-11-hermes-qualification.md)
covers mutable counters, missing observations, cost, and SQLite capture.
Hermes stays disabled.

## L-1f11z result before L-1f11aa

Latest scoped result, November 11, 2026. The pinned Droid scanner matches
eight of twenty-eight session outcomes. Conflicting equal-time snapshots return
190 or 173 tokens by path order. The [qualification record](reviews/2026-11-11-droid-qualification.md)
covers identity, missing observations, and unsupported usage dates.
Droid stays disabled.

## L-1f11y result before L-1f11z

Latest scoped result, November 11, 2026. The pinned Codebuff scanner matches
eight of thirty synthetic cases. A renamed copy doubles 162 tokens to 324.
The [qualification record](reviews/2026-11-11-codebuff-qualification.md) also
records partial reads, missing measurements, and the reviewed producer limits.
Codebuff stays disabled.

## L-1f11x result before L-1f11y

Latest scoped result, November 11, 2026. The experimental OpenCode v2 candidate
keeps all seventeen actual writer outcomes and refuses unsupported legacy or
mixed captures as a whole. All 166 adapter tests and fourteen independent CLI
tests passed. The [source boundary](reviews/2026-11-11-opencode-v2-boundary.md)
records the strict format and compatibility limits. Legacy fork accounting remains
unqualified. OpenCode stays disabled.

## L-1f11w result before L-1f11x

Latest scoped result, November 11, 2026. Actual OpenCode forks duplicate inherited
usage under new IDs without a stored origin in the tested format. The scanner
reports 346 tokens where 173 are required, and 363 after 17 new tokens where
190 are required. The [fork qualification](reviews/2026-11-11-opencode-fork-qualification.md)
records eight failures across eleven selections. OpenCode stays disabled.

## L-1f11v result before L-1f11w

Latest scoped result, November 11, 2026. The OpenCode validated record candidate
now matches all seventeen real-writer outcomes. Measured zero remains visible,
valid metadata preserves usage, and malformed records still refuse. The
[candidate record](reviews/2026-11-11-opencode-records-candidate.md) gives the
checks and limits. Fork, scale, and app qualification remain open. OpenCode
stays disabled.

## L-1f11u result before L-1f11v

Latest scoped result, November 11, 2026. The isolated OpenCode writer fixture
executes real publication, replay, projectors, and SQLite writes. Eleven of
seventeen required scanner outcomes match. Measured zero and five valid metadata
types still fail. The [runtime record](reviews/2026-11-11-opencode-runtime-qualification.md)
gives the exact scope. OpenCode stays disabled.

## L-1f11t result before L-1f11u

Latest scoped result, November 11, 2026. The OpenCode WAL reuse candidate
returns exact committed totals after ordinary checkpoints and rejects stale or
inconsistent captured boundaries on synthetic Linux input. The
[candidate record](reviews/2026-11-11-opencode-wal-reuse-candidate.md) gives its
limits. Producer-runtime execution and metadata mapping remain qualification
gaps. OpenCode stays disabled.

## L-1f11s result before L-1f11t

Latest scoped result, November 11, 2026. The OpenCode WAL candidate preserves
committed database usage and excludes uncommitted frames on synthetic Linux
input. The [candidate record](reviews/2026-11-11-opencode-wal-candidate.md)
gives its limits. Ordinary reused WAL tails and producer metadata remain
qualification gaps. OpenCode stays disabled.

## L-1f11r result before L-1f11s

Latest scoped result, November 11, 2026. The OpenCode capture candidate returns
the required total or refusal for all 26 synthetic cases on Linux. The
[candidate record](reviews/2026-11-11-opencode-capture-candidate.md) gives its
source limits and remaining gates. OpenCode stays disabled.

## L-1f11q result before L-1f11r

Latest scoped result, November 11, 2026. The OpenCode observation candidate preserves valid totals without model or provider labels and keeps explicit zero observations. It corrects three of the pinned scanner's fourteen failing cases. The [candidate record](reviews/2026-11-11-opencode-observation-candidate.md) gives the exact scope. OpenCode stays disabled.

## L-1f11p result before L-1f11q

November 11, 2026. Twenty-six synthetic OpenCode cases ran on Linux with the pinned scanner. Fourteen failed qualification because of conflicts, incomplete reads, missing evidence, or lost observations. The [qualification record](reviews/2026-11-11-opencode-qualification.md) gives the exact scope. OpenCode stayed disabled.

## L-1f11o result before L-1f11p

November 11, 2026. The release Pi candidate passed three synthetic 1 GiB captures and saves on Linux. The release desktop displayed enabled Claude Code history within 60 seconds in three native samples. The [performance report](performance-report.md#linux-release-local-history) records exact timing and reference-condition limits. Pi stayed disabled.

## L-1f11n result before L-1f11o

November 11, 2026. The bounded Pi debug prototype scanned and saved an exact 1 GiB synthetic history on Linux. The [performance report](performance-report.md#pi-bounded-capture-prototype) records the memory and time tradeoff. Pi stayed disabled.

## L-1f11m result before L-1f11n

November 11, 2026. The pinned Pi candidate refused a synthetic 1 GiB history on Linux. Separate reports lost the evidence needed to resolve copies and conflicts. The [design decision](decisions/2026-11-11-pi-large-history.md) selected one bounded capture for a prototype. Pi stayed disabled.

## L-1f11l result before L-1f11m

November 10, 2026. L-1f11l measured the pinned Pi candidate on five synthetic Linux workloads. The [performance report](performance-report.md#pi-candidate-on-linux) records exact totals, scan time, memory, and refusal at the tested bounds. Pi stayed disabled.

## L-1f11k result before L-1f11l

Latest scoped result, November 10, 2026. L-1f11k passed with the pinned Pi candidate and synthetic Linux input. The grouped Rust scanner saved one snapshot of daily and session totals in SQLCipher. See the [executed evidence](acceptance-traceability.md#evidence-log). Pi stays disabled.

## L-1f11j result before L-1f11k

Latest scoped result, November 10, 2026: L-1f11j distinguishes captured local records from producer completion under [SC-025](srs-clarifications.md#sc-025-captured-local-records-and-producer-completion). The two L-1f11i prefixes are valid captured observations, not proof that Pi finished writing. A separate completion protocol passed ten tests across 21 controlled cases. It remains a test-only experiment. The selected verification plan and native consent passed on synthetic Linux. The [decision](decisions/2026-11-10-pi-capture-boundary.md) records the corrected interpretation and remaining limits. Pi stays disabled. The production pin, Pi candidate, and Amp patch are unchanged.

## L-1f11i result before L-1f11j

Latest scoped result, November 10, 2026: L-1f11i runs the pinned Pi session writer with private synthetic input. Thirteen completed-producer cases match independent counts. Twelve writes during collection return unavailable. Two paused writes expose accepted incomplete prefixes, so Pi still fails completeness qualification and stays disabled. Twelve candidate Python tests, seven snapshot parser tests, and the saved-history regression passed. Full Python/Rust verification and rebuilt native consent passed on synthetic Linux. The [review](reviews/2026-11-10-pi-producer-qualification.md) records the failed gate and execution limits. The production pin, Pi candidate, and Amp patch are unchanged.

## L-1f11h result before L-1f11i

Latest scoped result, November 10, 2026: L-1f11h preserves reported Pi zero observations and rejects absent required usage, totals, or times. Seventy synthetic cases distinguish zero, empty input, and unavailable data. All 70 adapter tests, ten candidate Python tests, five snapshot parser tests, and the storage regression passed. Full Python/Rust verification and rebuilt native consent passed on private synthetic Linux data. The [review](reviews/2026-11-10-pi-observations-candidate.md) records source evidence and remaining gates. Pi stays disabled. The production pin and Amp patch are unchanged.

## L-1f11g result before L-1f11h

Latest scoped result, November 10, 2026: L-1f11g makes the local Pi candidate build daily and session reports from one captured entry set. OpenUsage rejects invalid envelopes and has no fallback to separate commands. All 67 Pi tests, 96 CLI parser tests, nine candidate Python tests, and 32 local-log unit tests passed. Full Python/Rust verification and rebuilt native consent passed on synthetic Linux data. The [review](reviews/2026-11-10-pi-snapshot-candidate.md) records controlled writes, failures, and remaining gates. Pi stays disabled. The production pin and Amp patch are unchanged.

## L-1f11f1 result before L-1f11g

Latest scoped result, November 10, 2026: L-1f11f1 adds bounded Linux reads to the separate Pi candidate. Missing or unreadable explicit roots, links, special files, changed inputs, and exceeded limits return unavailable. All 64 adapter tests and seven candidate Python tests passed. Sixteen new cases record 32 report outcomes. Full Python/Rust verification and rebuilt native consent passed on Linux. The [review](reviews/2026-11-10-pi-filesystem-candidate.md) records failures, limits, and unexecuted checks. Pi stays disabled. The production pin and Amp patch are unchanged.

## L-1f11f0 result before L-1f11f1

Latest scoped result, November 10, 2026: L-1f11f0 adds a separate Pi format correction. Reports use validated records, retain escaped JSON keys, and reject ambiguous objects or invalid present fields. Independent assistant totals stay outside missing token categories. All 50 adapter tests, six candidate Python tests, thirteen OpenUsage period tests, full Python/Rust verification, and rebuilt native consent passed on Linux. Nineteen new cases record five accepted outcomes and fourteen unavailable outcomes. The earlier identity matrix keeps its counts. The [review](reviews/2026-11-10-pi-format-candidate.md) records failures and remaining gates. Pi stays disabled. The production pin and Amp patch are unchanged.

## L-1f11e result before L-1f11f0

Latest scoped result, November 10, 2026: L-1f11e adds a separate Pi identity candidate. Source session and entry IDs count renamed copies once and retain equal-sized calls. Proven parent links cover inactive branches, full clones, and nested forks. Conflicts, missing identity, invalid trees, and unsupported legacy input return no successful partial report. Forty synthetic cases and 80 daily/session outcomes cover 25 accepted cases and 15 unavailable cases. All 42 adapter tests, five candidate Python tests, twelve OpenUsage period tests, full Python/Rust verification, and rebuilt native consent passed on Linux. The [review](reviews/2026-11-10-pi-identity-candidate.md) records failures, boundaries, and unexecuted checks. Pi stays disabled. The production pin and unpublished Amp patch are unchanged.

## L-1f11d result before L-1f11e

Latest scoped result, November 10, 2026: L-1f11d adds a separate local Pi scanner patch for summary and standalone usage. Compaction and branch-summary fixtures now total 211, and standalone usage fixtures total 179. A total without categories stays independent. All 38 adapter tests, candidate comparisons, full OpenUsage checks, and native consent passed with synthetic Linux data. Pi remains disabled because identity and completeness defects remain. The production pin and unpublished Amp patch are unchanged.

## L-1f11c result before L-1f11d

Latest scoped result, November 10, 2026: L-1f11c records 29 Pi cases against the pinned scanner and Pi's own session source. Copies can double counts, distinct calls can collapse, and some branched forks count twice. The scanner also omits summary and standalone usage. The Rust regression preserves unavailable fields and known activity times. Full Python/Rust checks and native consent passed with private synthetic data on Linux. Pi remains disabled. No production code or scanner pin changed.

## L-1f11b result before L-1f11c

Latest scoped result, November 10, 2026: L-1f11b removes ZCode's fallback project label from parsed sessions. Known paths and activity times stay available. Nineteen synthetic cases cover the usage ledger and its separate transcript records. Copies, replay, fork transcripts, and compaction count correctly in those cases. Conflicts and incomplete reads still prevent enablement. Full Python, Rust, renderer, and two native checks passed on Linux. ZCode remains disabled, and the production pin is unchanged.

## L-1f11a result before L-1f11b

Latest scoped result, November 10, 2026: L-1f11a records 16 Kilo cases against the pinned scanner and Kilo's own storage source. Legacy copies and forks double tokens. Conflicts depend on root order, and incomplete reads can appear successful. Replay and the tested compaction case count correctly. Kilo stays disabled. The regression checks preserve unavailable prices, details, and session metadata. Full selected checks and native consent passed with private synthetic data on Linux. AT-65 remains failed for Kilo.

## R-1 result before L-1f11a

Latest scoped result, November 10, 2026: R-1 fixes a race in synthetic executable creation. A captured process-spawn error, the fixture source, and Linux/Rust sources identify inherited writable handles as the cause of the reproduced failure. Test-only helpers wait for those handles to close, with a deadline. The focused regression, eight fixed stress samples, full Rust plan, and rebuilt native provider-lifecycle journey passed on Linux. The original cleanup failure's OS error was not captured. Its cause remains unconfirmed. L-1f11 qualification is next.

## L-1f10c result before R-1

Latest scoped result, November 10, 2026: L-1f10c connects the CLI to separate saved scopes and completes shared-read round trips. JSON version 2 preserves missing measurements and record times. CLI report scans each tool's detected roots together and saves nothing. Final Rust and six native journeys passed with synthetic data on Linux. [Traceability](acceptance-traceability.md) records a cleanup-test failure whose cause remains unconfirmed. The next task isolates the intermittent fixture startup failure, before L-1f11 qualification.

- L-1f10c, November 10, 2026: one full workspace run failed `synthetic_cleanup_fault_is_reported_after_reaping_the_child`. Its cause remains unconfirmed. An isolated run, the full Codex crate, 32 fixed concurrent samples, and the final workspace plan passed. Five additional full-crate diagnostic trials reproduced StartFailed once before the cleanup fault. Later spawn diagnostics did not reproduce it. The test now reports the actual error. Production cleanup logic did not change. [Traceability](acceptance-traceability.md) holds the evidence scope.

## L-1f10b result before L-1f10c

Latest scoped result, November 9, 2026: L-1f10b connects desktop and sharing views to the shared read results. Combined history stays unavailable when overlap or day boundaries lack proof. Separate folder and undated views preserve their values. Final renderer, Rust, and native checks passed with synthetic data on Linux. [Traceability](acceptance-traceability.md) records an earlier workspace failure whose cause remains unconfirmed. CLI integration follows in L-1f10c.

## L-1f10a result before L-1f10b

Latest scoped result, November 9, 2026: L-1f10a adds a shared Rust read contract. It keeps grouped dated data, unplaced data, and legacy source history separate. Four focused tests and the full Rust verification plan passed. The native read-only CLI regression passed against rebuilt binaries with private synthetic data on Linux. Desktop and CLI integration remain open. [Traceability](acceptance-traceability.md) records the scope.

## L-1f9 result before L-1f10a

Latest scoped result, November 9, 2026: L-1f9 adds grouped scans for the sixteen candidate tools, which remain disabled. Claude Code and Codex save all required reports in one transaction. Full Rust workspace tests, final Clippy, native database checks, the renderer build, and 56 IPC contracts passed. Four rebuilt native journeys passed with private synthetic data on Linux. [Traceability](acceptance-traceability.md) records the corrected failures and unexecuted gates.

## L-1f8 result before L-1f9

Latest scoped result, November 9, 2026: L-1f8 stores independent totals and nullable details at schema 13. The full verification plan and nine native journeys passed with synthetic data on Linux. [Traceability](acceptance-traceability.md) records the checks, corrected failures, and unexecuted gates.

## L-1f7 and earlier native results before L-1f8

Latest scoped result, November 9, 2026: L-1f7 passed seven period tests, full Rust workspace checks, 98 pinned-scanner comparisons, and the rebuilt native consent journey. All data was synthetic on Linux. The renderer build and all 56 IPC contracts passed. The full renderer suite did not run for this parser-only slice. [Traceability](acceptance-traceability.md) holds the exact scope.

- L-1g2, November 8, 2026: 24 journeys now expect schema 12. 14 journeys ran on the native-test build on a private display and passed: `local-log-consent`, `share-images`, `cli-status`, `backup`, `backup-inspection`, `restore-preview`, `restore-apply`, `restore-checkpoint`, `application-export`, `local-data-deletion`, `persistence`, `subscriptions`, `activity-persistence` and `account-signout`. These 12 did not run on this build: `activity-history`, `activity-history-export`, `alert-history`, `collection`, `companion-onboarding`, `device-login`, `first-account-read`, `monitoring`, `onboarding-discovery`, `operational-alerts`, `quota-read` and `reset-notifications`.

## L-1f4 and fixture results before L-1f7

Latest scoped result, November 8, 2026: the full Rust workspace verification plan passed after the fixture portability fix. The rebuilt app and CLI passed native consent and read-only status journeys with tracked synthetic input on Linux. The full renderer milestone passed after the countdown fixture fix. [Traceability](acceptance-traceability.md) holds the exact scope.

## Hosted CI state before the quota readiness fix

- Hosted CI for `b1b8d84` passed Linux lint, then failed the synthetic quota test at its temporary-path assertion. Native oracle checks were skipped. Renderer results remain pending. [Run 42483593712](https://github.com/Debrato2005/OpenUsage/actions/runs/42483593712) holds the hosted evidence. The full renderer milestone passed locally after the countdown fixture fix. The complete hosted gate remains unverified. OU-NFR-012 also needs Windows and macOS, planned for S-15.

## L-1f2 scoped result before L-1f4

Latest scoped result, November 8, 2026, after L-1f2: the full renderer suite, Rust workspace tests, formatting, and Clippy passed. The rebuilt native app passed the consent and read-only CLI journeys. These checks used private synthetic data on Linux. The exact evidence is in [traceability](acceptance-traceability.md).

## CI state before the November 8 push

- The Linux CI workflow first ran on GitHub on November 6, 2026 and failed at Test Git safety. The second run passed every code check, then hit the 90-minute job limit during the renderer tests because the runner's package mirror was slow. The split into two parallel jobs waits for the owner's push. OU-NFR-012 also needs Windows and macOS, planned for S-15.

## L-1f1 scoped result before L-1f2

Latest scoped result, November 8, 2026, after L-1f1: full Rust workspace tests, formatting, Clippy, and the native consent journey passed. The native SQLCipher check confirmed saved usage after restart and after refusal of a replaced root. The exact evidence is in [traceability](acceptance-traceability.md).

## Native journeys before S-02

As of November 2, 2026, on Linux:

- Failing: `profiles` and `restore-checkpoint`. Both failed with element not interactable, the same as before the redesign.
- Stale: `overview-workspace`, `quota-history`, `activity-history`, `application-export`, `smoke`, `restore-preview`, `restore-apply`, and `theme-select`.
- Needs a window manager: `heatmap-window`.
- Not run on that build: monitoring, collection, device login, and production fixture refusal.
- S-01 then moved Overview content, history snapshots, and heatmap values into the detail panel, renamed disclosures, removed the clock, and moved theme and display scale to Settings.

S-02 resolved these on November 3, 2026. The [handoff](reviews/2026-12-22-slice-evidence.md#green-baseline) holds the current list.

## Workspace redesign and comparison: renderer acceptance passed

The user requested a more intuitive and appealing interface. Overview now reads top-down: a four-tile summary, the searchable account list, then the selected account. Settings groups its rows into six topics with a section index. Usage uses flat cards. The three primary pages, DM Sans, both quota bars, same-page Refresh, the true-black dark theme and the blue heatmap remain.

A root `tabular-nums` setting caused the wide word gaps across the app. DM Sans `tnum` widens the space, comma, colon and period to about 0.6 em. Tabular figures now apply only to digit-only values. See the [design rule](design/desktop-foundations.md).

Overview now shows Longest task and Reset credits for the selected account. A connected-account summary covers plan breakdown, lowest remaining quota, the next expected reset and data freshness. Windows are never added, signed-out accounts do not lead the summary, and missing values stay Not available. Account search covers labels only, because profile tags do not exist. Usage adds Compare accounts for OU-UI-004. It aligns windows only when limit ID, role and duration match. No IPC, storage or provider behavior changed.

Verification ran on November 2, 2026 with synthetic renderer IPC. All 205 cases passed in Chromium and all 205 passed in WebKit: 410 in total, including 20 new cases per engine. The build, TypeScript and 55 contract checks passed. Screens were reviewed in both themes at desktop and 390-pixel widths. The first run caught invalid description-list markup, a missing test hook, a lost tabular reading and theme-change transitions, all corrected. Two prior failures were stale expectations from the unverified copy change, and those expectations were updated.

After that commit, the full Rust workspace passed 389 tests with one intentional child test ignored, including all 164 desktop tests and the glib iterator regression. Strict Clippy and formatting passed.

The owner then installed system WebKitGTK 2.54.2, WebKitWebDriver and Xvfb. Eleven native journeys passed on the final native-test build on a private X display, using synthetic data: persistence, backup, backup inspection, reset countdown, navigation, subscriptions, local data deletion, activity dashboard, account sign-out, reset notifications and alert history. Account sign-out ran with its verifier pin temporarily set to this host's rebuilt verifier hash. The committed pin is unchanged.

Native runs found defects the renderer cases missed, all corrected. The sticky header covered controls brought into view, which also risked hiding keyboard focus. Privacy details stayed mounted after leaving Settings. The narrower account list pushed controls out of reach. Input border transitions, an unflipped Codex connection chevron and an unrequested content width cap were also removed or fixed. The header defect now has a failing-first renderer regression, and the privacy check now inspects the DOM.

A comparison with the pre-redesign frontend in the same binary separated regressions from older failures. `profiles` and `restore-checkpoint` fail the same way before and after the redesign, with element not interactable. They remain failing.

Other journeys did not complete. `overview-workspace` passes provider approval, sign-in, collection, exact heatmap values, keyboard navigation and heatmap modes, then reaches its obsolete Combined section from before `199f618`. `activity-dashboard` covers the current views. The `quota-history`, `activity-history` and `application-export` seeders still assert a `/tmp` parent or schema 8. `smoke` is stale since `eeb565f`, `restore-preview` and `restore-apply` expect schema 6, and `theme-select` assumes an existing workspace. `heatmap-window` needs a window manager that Xvfb lacks. Monitoring, collection, device-login and production fixture refusal did not run this session. Windows and macOS did not run.

## Security repair: native qualification incomplete

The root Cargo patch selects a local glib 0.18.5 source backport for RUSTSEC-2024-0429. All original source files and the MIT license remain included. Only the two upstream pointer-mutability changes differ from the checksum-verified archive. The package version remains unchanged, and no advisory suppression is added.

An optimized synthetic Linux iterator probe aborted before the fix and passed afterward. The checked-in desktop regression covers all affected iterator entry points, bounds, empty values and Unicode. Cargo metadata confirms one glib resolution from the local source. Two existing Rust formatting defects were corrected.

The renderer build, 55 IPC checks, 26 Python tool tests, strict workspace Clippy, formatting and source/history scans passed within their stated scopes. The current report records the complete results. Browser/native acceptance, complete dependency audits and Git-hook behavior remain unverified because of environment restrictions. No production or other-platform qualification is claimed. The normative SRS remains unchanged.

See the [security review](../security_best_practices_report.md) and [backport provenance](../vendor/glib-0.18.5/OPENUSAGE-PATCH.md). The original sandbox exposed `.git` as read-only, so this repair stayed uncommitted until November 2, 2026. That later local commit rechecked Cargo resolution to the single vendored glib, formatting and the secret hook. The desktop crate and its iterator regression then passed on the same day; see the workspace redesign section above. No remote write occurred.

## Copy and layout refinement: acceptance incomplete

Overview, Usage and Settings no longer show page taglines. Settings pairs headings with controls and omits the redundant workspace-ready summary. Usage starts with its account selector. Empty states use one heading and an action. Redundant account and connection instructions and their unused styles were removed.

Data states, timestamps, coverage, source disclosures, consent, errors and accessible names remain. Theme errors stay visible after the startup panel closes. Native harnesses now wait for the current page heading. The storage harness expects schema 9 and current password text.

The renderer build, TypeScript and 55 IPC contract checks passed on Linux. The engineering milestone stopped before browser tests because Vite could not bind its local port: EPERM. A direct Chromium launch also failed with EPERM. The alternate Node executor failed before startup. The native build reached its 300-second deadline without completion. No screenshot review or native acceptance ran. This change remains unverified for rendering, native behavior and other platforms. The normative SRS is unchanged. Git staging failed because the sandbox exposes `.git` as read-only. No local commit occurred.

## Completed assignment: synchronized profile activity

The owner approved the narrow [selected-profile aggregation amendment](proposals/user-curated-profile-activity.md). Overview now has Individual, Profile sum and Verified combined views. One Rust response supplies the heatmap, observed total, contribution shares, exclusions and coverage for one selection and date range. Daily, ISO-week and cumulative projections reuse the existing calendar calculation.

Profile sums carry a visible Unverified label. Details explain overlapping accounts, unknown application scope and unknown day definitions. The calculation requires the same pinned provider contract and matching provider dates. Known scope differences and known duplicate identities are excluded. Verified totals still require distinct approved identity keys and verified compatible semantics. The current managed adapter supplies neither proof, so verified totals remain unavailable.

Rust uses checked exact integer arithmetic. Shares use the same observed denominator and deterministic basis-point rounding. Zero totals have no percentage shares. Missing contributions remain unknown. Each cell and the equivalent text table retain coverage. Quota percentages and provider lifetime summaries never enter these sums. Large values now show readable abbreviations, with grouped exact integers in tooltips and Values.

The actual native-test journey passed two isolated synthetic sign-ins, automatic saved readings, synchronized charts, custom date input events, all three modes, strict IPC refusal, the verified gate and genuine restart. Database, WAL and protected-key bytes stayed unchanged during read-only aggregation. This does not qualify real-provider identity or scope contracts, OAuth renewal or other platforms.

Verification: 164 desktop Rust tests, strict Clippy and 55 IPC checks passed. All 370 renderer cases passed across the milestone, remaining-engine and focused correction runs. The initial milestone hit its deadline. The clock assertion now checks an actual tick without assuming a zero-second startup. The final native harness waits for the enabled unlock form after restart.

Private evidence: activity-dashboard-native-final-ready. The normative SRS file, SQLCipher 4/WAL and schema 9 remain unchanged. No new dependency, provider endpoint or executable copy was added.

## Current recovery regression: schema 9

The backup-content and checkpoint-recovery native harnesses now expect schema 9. Both passed against production executable 6c6672bbcfe27df9e54aa828fc8b65b80c797f4056aaa8b79b28053f0d1bf708. The journeys used private synthetic workspaces on an isolated X11 display. The active desktop first failed its exact-window focus gate. No security or focus assertion was removed.

Confirmed archive restore, explicit checkpoint recovery, two genuine window closes, stale-preview refusal, four checkpoint checks and preserved original home mappings passed. Independent read-only SQLCipher checks verified encryption, WAL records, the protected key and selected semantic fields. They do not compare every column or prove power-loss durability. Both current-schema oracle tests and the owned-process interruption test passed. No real provider session or other-platform acceptance ran.

The artifact audit found 17 provenance receipts, no retained executables associated with them and no malformed receipts. It followed no links and deleted nothing. Source, history and recovery evidence remain preserved. Private evidence: recovery-goal-current-backup-isolated and recovery-goal-current-checkpoint. The normative SRS and application storage behavior are unchanged.

## Completed assignment: heatmap layout and Linux window controls

Usage opens a full-year calendar. Overview keeps its compact 90-day view. All seven weekday labels are visible. Neutral padding completes the first and last weeks without creating saved readings, zero counts or interactive dates. Missing days use solid cells and remain distinct from confirmed zero. The selected range and reported-day count stay visible.

Linux uses native GTK window controls. GTK retains dragging, resizing and accessible buttons. Windows and macOS keep their existing decorations. Test windows carry an explicit Test workspace title.

Build/type checks, 54 contracts, strict Clippy and the external-navigation rejection test passed. All 44 affected renderer cases passed across the recorded runs. Both browser engines then passed the new corner-padding regression. The actual Linux native-test window passed full-year layout, complete week columns, seven labels, exact saved dates, compact Overview and maximize/restore/close actions. Its rendered interface was inspected. Production compiled separately.

WSLg/Weston kept WM_STATE Normal after both the minimize button and a direct GDK iconify request. Host taskbar minimization remains unqualified. This is a recorded platform limitation, not a passing minimize check.

Combined totals remain unavailable. The current managed account interface does not establish distinct verified identities and compatible activity coverage. Presentation now explains this restriction compactly and links to individual activity. Provider operations, protected storage and aggregation safeguards are unchanged.

Private evidence: heatmap-window-native. No executable copies were retained. This bounded assignment stops after its local commit.

## Completed assignment: clock, time zones and heatmap

The header clock updates each second. Settings → Date and time saves a recognized IANA time zone, including India, UTC and system time. Overview, quota readings, history and alert timestamps use that choice with zone labels. Exact source timestamps remain UTC. Notification quiet hours keep their separate time-zone setting.

Overview and account details show live expected-reset countdowns. Elapsed time never restores quota or confirms a reset. The blue calendar heatmap now fills its available width with larger cells and smaller gaps. Native tooltips and keyboard details retain exact counts. Missing days stay distinct from confirmed zero. Provider-reported dates never shift when the display time zone changes.

SQLCipher 4/WAL and schema 9 remain unchanged. The existing encrypted settings field stores the choice. Authenticated backups accept recognized zones and preserve them through restore. Unknown zones and extra IPC fields are refused. No dependency or provider endpoint was added.

The Linux native-test journey passed clock ticks, both quota windows, selected-account isolation, India time, invalid-input refusal, backup/restore and genuine restart. It used approved synthetic-provider readings and a controlled renderer clock, not real-provider reset or OAuth acceptance. The actual rendered window was inspected. The production configuration compiled. All 153 storage tests and 11 workspace tests passed; strict Clippy and 54 contract checks passed. The renderer milestone passed 360 cases initially. Six failures exposed missing fixture support and a lost timestamp attribute. After those corrections, all 12 selected cases passed in Chromium and WebKit, covering all 366 cases across the recorded runs.

Private evidence: `time-zone-heatmap-native`. No executable copies were retained. This bounded assignment stops after its local commit.

## Completed assignment: manual subscriptions

Settings → Subscriptions now supports create, edit, archive, unarchive and confirmed delete for each account. User-confirmed terms stay separate from provider plans and payments. Rust stores exact nonnegative i64 minor units with ISO currency scales. Unknown prices remain null. Date-only terms remain date-only. Revision checks refuse stale and cross-account edits.

Schema 9 migrates transactionally and preserves subscription records through encrypted backups, restore, Undo and restart. The SRS, SQLCipher 4/WAL and authentication boundaries remain unchanged. Earlier saved drafts are now integrated.

The full Rust workspace passed 384 tests, with one intentional child test ignored. Strict Clippy, 53 contracts, 360 renderer cases and the current-schema oracle test passed. The final production Linux native journey passed GUI CRUD/archive, cancellation, invalid-input refusal, account isolation and genuine restart. Seven independent checks covered SQLCipher snapshots, exact large amounts and authenticated backup contents across 31 tables. Restore and Undo preserved subscription fields. Native recovery used typed IPC consent with synthetic profiles, not real-provider sessions. The subscription panel was inspected in the actual window.

Private evidence: `subscriptions-native`. Production SHA-256: `3a7eca31e890b5d0999462f9f43daf5b8e7f1df3f9e7e7c95bbebc5b155d4d95`. No executable copies were retained. Windows/macOS and broader billing features remain outside this assignment. Execution stops after the local commit.

## Engineering workflow optimization

The bounded tooling task adds offline environment diagnostics, changed-file verification plans and content-free trace analysis. Existing cleanup and Git secret checks remain. All 26 local Python tool tests passed. Documentation-only cycles stabilized at three logs totaling 2,112 bytes. No application build, provider session or native acceptance ran. Windows/macOS CI is configured but unexecuted. See the [commands and measured results](engineering-workflow.md).

At the tooling checkpoint, subscription drafts remained preserved and unintegrated in `6e11336`. The completed subscription assignment above supersedes that pending state.

## Current product

- Two authorized OpenAI profiles have completed official sign-in and saved quota/activity collection. The first profile's readings and connection stayed unchanged when the second connected. Genuine cache restart passed. The user also confirmed both saved accounts and readings in the redesigned production overview. See real-account evidence (private evidence omitted) and production overview review (private evidence omitted).
- The overview follows the supplied reference: selected account with quota/statistic tiles, account-share availability, combined-usage availability with explicitly selected-account activity, and a compact account list. DM Sans, accessible coss controls, both themes and persistent native display scaling are implemented. Unsupported data stays unavailable; no account-share totals or token quotas are invented.
- Add creates isolated default-named profiles, up to 10 active accounts. Prominent per-account Sign in, Cancel, Retry/Reconnect and automatic initial collection use the selected profile. Routine onboarding uses a bundled pinned official companion without a manual path. Credentials remain provider-managed in separate homes.
- Rust owns persistence, provider execution, authentication, scheduling, exact counts and IPC validation. SQLCipher 4/WAL protects application records. OS-backed database keys are used where available; the preserved WSL workspace uses its required fallback password because its session key store is unavailable. New Linux profiles can use protected provider storage. Real ChatGPT and other-platform qualification remain incomplete.
- Runtime monitoring, manual refresh cooldown, provider backoff, saved daily activity, current quota/reset assessments, saved reset-event history, opt-in quota threshold/reset, sign-in-required and repeated-failure notifications with quiet hours, saved activity-summary history, selected quota/activity history and current-reading CSV/JSON export, encrypted authenticated backups, confirmed restore and Undo are implemented within their recorded Linux scopes.

## Development storage and publication checks

The P0 cleanup reduced the measured workspace from 78.578 to 8.112 GiB while preserving Git history, dirty source, protected data and essential evidence. Obsolete executable copies, 94 clean worktrees, redundant bundles and verified staging/cache copies were retired. Their historical receipts do not qualify a newly rebuilt application. Source preservation refs retain uncommitted work without changing its real indexes.

Normal freezing now records provenance only; retained binaries are explicit and capped. Repository-private native fixtures clean setup failures and normal teardown. The storage command checks allocation and safely previews/applies bounded, marker-owned diagnostic cleanup. Seventeen storage tests passed on Linux, including measurement of existing runtime sockets without opening them. Cleanup still refuses special files. Two consecutive renderer builds retained identical 2,457,600-byte outputs; three synthetic private D-Bus fixture cycles left no additional workspace. Cross-platform CI is defined but has not run. No Rust rebuild was performed to recreate deleted caches. See [contributor instructions](../CONTRIBUTING.md) and [retention policy](artifact-retention.md).

The project root is now the normal reviewed working checkout on `main`. Independent checks matched all 338 reviewed files, their modes and the Git index. The original Git metadata, exact staged index and 47 replaced source files remain in private local backups. All 604 reviewed commits and 220 local branch tips survived the switch. No remote operation occurred. These counts describe the consolidation baseline, before later commits. Remote branch cleanup remains a separate task that requires permission to change the remote.

The Git workflow repair leaves one local main branch and one public main branch. One ancestry merge preserves all 607 prior commits without changing the source tree or rewriting an existing commit. The 219 merged local branches were retired and the redundant publication mirror was removed. Default pushes target only origin/main. Four hook tests passed with real Gitleaks, including synthetic-secret redaction, refused private artifacts and preservation checks for branch deletion. After the owner published main and approved cleanup, one atomic operation deleted only the 219 unchanged reviewed remote branches. A fresh read confirmed main and its hash stayed unchanged. No source commits were pushed by the agent. See the [completed cleanup record](branch-cleanup-plan.md).

## Publication security follow-up

A security policy records reporting boundaries, the glib advisory and release gaps. Exact SQLCipher and OpenSSL license texts accompany the source assets. Two native harnesses now use portable repository paths and an explicitly selected, pinned official executable. Discovery uses a private fixture home without reading an existing credential home. Syntax and six setup checks passed; these checks do not establish native sign-in acceptance. Review of the filtered source history completed. Later storage and ignore-policy commits passed targeted secret scans with credential verification disabled. Original private history and evidence remain local. Source review does not qualify a native release.

The native notice inventory now maps all 486 locked registry packages to 288 exact deduplicated texts. Original notices and explicitly paired standard bodies retain their source grants. Archive checksums, license expressions, text hashes and both source mirrors pass verification. This preparation does not qualify a linked binary or replace its platform/system-library and MPL compliance checks.

## Latest verified slice

New empty Linux profiles use strict OS credential storage when the validated desktop store is available. A private marker preserves that choice. Existing file-backed sessions remain intact. Protected profiles refuse an unavailable store instead of falling back to files. Confirmed deletion removes only exact matching provider entries, including archived and retained homes, without reading secrets.

The production native journey passed protected credential retrieval, restart, selected official logout, unavailable and duplicate-entry refusal, confirmed cleanup retry and unrelated-entry preservation. It used nonfunctional synthetic API-key credentials and the pinned official companion. It does not prove ChatGPT OAuth, token renewal, real revocation or provider usage through this backend.

The full workspace passed 374 Rust tests before the shutdown correction, with one intentional child test ignored. The final provider library passed 67 tests and the application provider module passed 32. Six focused credential cases, strict Clippy, 52 contracts, 342 renderer cases and the production build passed. Native verification exposed immediate termination leaving official helper symlinks. Bounded graceful EOF now permits cleanup before forced termination. Arbitrary links remain refused. Older remnants still require a successful authorized provider operation before deletion.

Private evidence: `provider-keyring-production-eof-native`, `provider-keyring-account-native-regression` and `provider-keyring-production-refusal`. The restored production executable refused all six synthetic providers before execution and returned with the same hash. The latter passed two synthetic ChatGPT-shaped sign-ins, automatic collection, sign-out, exact saved-record preservation and genuine restart through the file-backed path. Schema 8, SQLCipher 4/WAL, the normative SRS and dependency locks remain unchanged. Other platforms and real ChatGPT sessions through the protected backend remain unqualified.

Per-account Sign out uses the official account/logout method after explicit consent. Rust reserves only the selected profile, checks the approved source and held home, and waits outside the workspace lock. A strict empty acknowledgement and a signed-out account read precede the saved status change. Cached readings and history remain. Other profiles retain their authorization and records. OpenAI can attempt session revocation. OpenUsage does not promise that revocation succeeded.

The Linux native journey passed two synthetic account sign-ins, automatic collection, confirmed sign-out, failure refusal, restart, second-account refresh and selected-account reconnect. Six independent checks compared all 30 stored tables. Only the selected connection status and update time changed on sign-out. The confirmation dialog was inspected. Production refused all six synthetic providers before execution. Private evidence: account-signout-native-current and account-signout-production-refusal. Real OAuth revocation and other platforms remain unqualified.

Strict Clippy, 52 contracts and both final builds passed. All 342 renderer cases passed across the bounded broad run and final focused runs. The first run caught a dialog event bubbling defect. Cancel and Escape now leave the parent account panel open. The broad command reached its deadline. The remaining cases passed separately. All 368 Rust cases passed across the workspace and focused runs, with one intentional child test ignored. Two activity tests failed initially and passed in the focused run. Their intermittent cause remains unresolved.

The pinned Linux companion passed a separate local keyring probe with internet sockets blocked. Two fresh synthetic credentials stayed isolated across child restarts. Exact deletion preserved the second and unrelated entries. This proves local keyring feasibility only. Product provider storage still uses isolated provider-managed files. Protected provider storage, real token renewal and revocation remain open.

Settings exports all saved application records as JSON after explicit consent. One validated SQLCipher 4/WAL snapshot includes archived accounts, history, preferences, alerts and local references. Exact integers remain decimal strings. Null stays distinct from zero. Credentials, keys, provider-home files and device display calibration stay excluded. This plaintext export is separate from encrypted backup recovery.

All 362 Rust tests passed, with one intentional child test ignored. Strict Clippy, 52 contracts and the final build passed. All 330 renderer cases passed across the broad run and 36 final focused cases. The initial run caught narrow export wrapping and two activity-history failures. The final run used frozen source and passed.

The Linux native journey passed an empty workspace, two synthetic sign-ins, automatic collection, archived history and genuine restart. Five independent read-only checks compared all 30 table rowsets and every populated field. All 74 populated records matched. Database, WAL and wrapped-key bytes stayed unchanged. Export started no provider sessions. Private permissions, consent, exclusions and rejected arguments passed. The rendered receipt was inspected.

Private evidence: application-export-native and application-export-production-refusal. The production build refused all five synthetic providers. Schema 8 and the normative SRS stay unchanged. The storage crate now uses the existing locked JSON serializer. No dependency version changed. The 5 GiB and two-minute limits refuse incomplete output. Other platforms, live-account export and power-loss durability remain unqualified.

After confirmed deletion, OpenUsage checks the current credential store before presenting fresh setup. A store that became available during fallback use now permits setup without an app password. Nine focused deletion cases and strict Clippy passed after a regression first reproduced the old prompt. The default native Linux journey used a real private Secret Service. It confirmed deletion, setup without an app password, unrelated-key preservation and a genuine restart into the new OS-protected workspace. No provider session or existing credential home was used.

Private evidence: `deletion-fresh-key-store-production-native`. This follow-up changes fresh onboarding only. The prior complete deletion journey retains its original executable scope.

Settings offers confirmed deletion of managed OpenUsage account data. Rust stops owned provider work, clears grants, closes SQLCipher and removes managed homes and recovery files. It removes only the matching application key. A private marker binds each retry to the original database and wrapped-key file identities. Startup blocks new setup during incomplete deletion. Every retry requires confirmation. The instance lease, external exports, external backups, other Codex installations and device display scale remain.

All 354 workspace tests passed, with one intentional child test ignored. Strict Clippy, 51 contracts and 318 renderer cases passed. Twelve final renderer cases and the final build passed. The Linux native journey used fresh synthetic account homes and a real private Secret Service. It checked saved readings, unsafe-path refusal, confirmed deletion, pending restart, new setup, exact key removal and preservation of unrelated credentials and external files.

The test measured a WebDriver mouse coordinate error at 125% scale. Real keyboard actions completed the affected forms. No application authentication or security rule changed. Windows refuses deletion until equivalent ownership checks exist. macOS, live-account deletion, physical secure erasure and power-loss durability remain unqualified. Complete application export remains open.

The development profiles optimize SHA-2 in both workspaces. One measured hash of the pinned 296.9 MB companion decreased from 4,626 to 136 ms with an identical digest. All four approval checks remain. The default native build refused all five synthetic providers before execution.

Private evidence: `local-data-deletion-optimized-native` and `local-data-deletion-optimized-production-refusal`. The default executable returned byte-identically after the test. Schema 8, SQLCipher 4/WAL, the normative SRS and dependency locks remain unchanged.

## Earlier verified slices


Usage now exports saved activity history as CSV or JSON from the existing history panel. Each file keeps separate summary snapshots and daily accepted/prior values. It calculates no events, deltas or totals. One SQLCipher/WAL snapshot covers the selected profile, including archived profiles and earlier connections. Aliases are the default. Explicit consent permits local names and references, but never email or credentials.

All 341 Rust tests passed, with one intentional child test ignored. Four final storage cases, strict Clippy, build/type checks, 50 contracts and 306 renderer cases passed. A privacy test denies reads of email, plan and managed-home references. Closing an export panel now releases only its own busy state and ignores stale replies.

The explicit native-test build passed two synthetic sign-ins and automatic collection. CSV and JSON matched all 146 records from 22 summaries and seven retained daily observations. Four independent checks compared all 30 tables and unchanged database/WAL/key bytes. Consent, redaction, file permissions, invalid requests, account isolation, shared export routes and archived restart passed. The rendered receipt passed visual review. The first native run caught a receipt-text parsing error in the test; the corrected selector passed without application changes.

Private evidence: `activity-summary-history-export-native-receipt`. The production executable compiled and returned with the same hash after the test. Schema 8 and dependency locks remain unchanged. The existing 50,000-row/64 MiB limit refuses oversized exports without a partial file. Complete application export, local deletion, real-provider history and other platforms remain open.


Activity history opens on demand in Usage. Rust reads 20 saved summaries per page from one consistent SQLCipher/WAL snapshot. Exact counts, missing values, original connections and source details remain separate for each reading. The app infers no events or usage deltas. Archived accounts remain available after restart. Schema 8 remains unchanged.

All 337 Rust tests passed, with one intentional child test ignored. Strict Clippy, build/type checks, 49 contracts and 294 renderer cases passed. The explicit native-test build passed two synthetic sign-ins, automatic collection, 20/2 paging, exact values, cursor isolation and archived restart.

Four independent checks compared all 30 tables and unchanged database/WAL/key bytes. Browsing started no provider sessions. I inspected the rendered history. The first native run caught a missing command permission. The fix granted that command only to the local main window.

Private evidence: `activity-summary-history-native-acl`. Real-provider history, history export and other platforms remain separate.

Sign-in-required and repeated-collection-failure alerts now share the existing Notifications form, quiet hours and desktop delivery journal. All four alert types default to off and retain independent account overrides. Three accepted transient failures produce one alert. A fresh accepted live reading closes the incident in the same transaction.

Schema 8 keeps immutable failure evidence separate from quota proof. Current incident state and submission receipts survive archive restore, Undo and checkpoint recovery. Ordinary successful polls add no operational history. Cancellation, unsupported capabilities, malformed data and unavailable identity do not count as transient failures.

The workspace passed 330 Rust tests, with one intentional child-only test ignored. Strict Clippy, 48 IPC contracts, 282 renderer cases, both schema-oracle tests and 14 explicit test-feature storage cases passed. The final failure-proof representation also passed 21 focused provider tests and both authentication-race tests.

The default production build passed native authenticated backup-content, checkpoint recovery and fixture refusal. The explicit test build passed controlled supervised failures, actual retry delays, account isolation, quiet queues, two private desktop-service acknowledgements, genuine restart, archive restore and Undo. Five independent read-only checks covered all 30 tables without changing database, WAL or key bytes.

These results cover synthetic Linux journeys. They do not establish real-provider invalid-credential detection, desktop visibility, notification click routing or other platforms. A supported authentication-required response permits an actionable sign-in alert after a prior accepted reading. It does not prove invalid credentials. OU-ALERT-007 remains open under [SC-009](srs-clarifications.md#sc-009-authentication-required-evidence). Provider polling is unchanged.

Usage alerts at 80%, 90% and 100% now share one Notifications form. Reset alerts, quiet hours and independent account overrides use the same form. Rust accepts crossings only from fresh readings in a confirmed quota window. A first reading at 95% queues only 90% and consumes 80% as Covered. Later crossings remain separate.

Schema 7 stores crossing evidence separately from reset proof. Durable window anchors prevent replay after restore within an unchanged profile association. A new association does not inherit these records. Legacy orphan reset receipts keep an unknown anchor when their original proof is unavailable.

Verification passed: 309 Rust tests across the recorded workspace and two repaired legacy-fixture runs, with one intentional child-only test ignored. All 13 test-feature storage cases, strict workspace Clippy and 47 IPC contracts passed. The 280 renderer cases and two schema-oracle tests passed across the full and focused runs. The default Linux build refused synthetic notification queues and passed authenticated backup-content and native checkpoint recovery.

The explicit test build sent five acknowledged notifications to a private D-Bus service. It passed quiet hours, per-account crossings, genuine restart, confirmed archive restore and Undo. Six read-only encrypted-copy checks covered all 24 tables. They compared every field in the four alert-related tables. The replay checks retain the same controlled account association. They do not prove deduplication across a newly created association.

These checks do not qualify live-provider sessions, OS visibility, click routing, other platforms or power-loss durability. Provider polling is unchanged. The ten-second worker reads only the local queue.

Linux requires an actual service acknowledgement before recording submission. The [Freedesktop protocol](https://specifications.freedesktop.org/notification/latest/protocol.html) supplies that reply; [Tauri’s plugin implementation](https://raw.githubusercontent.com/tauri-apps/plugins-workspace/v2/plugins/notification/src/desktop.rs) returns before its OS send finishes. Windows/macOS use the same maintained native component as that plugin, with a bounded worker, and remain unqualified. The unchanged 486-package notice baseline plus the [24-package supplement](../desktop/public/licenses/notification-dependencies.json) covers all 510 locked registry packages with exact original text hashes. This is notice preparation, not native release qualification.

Overview, Usage and Settings now use a compact top navigation. The dashboard uses the full window width, with appearance and display scale in the header and privacy details in Settings. Build/type checks, 45 IPC contracts and all 268 renderer cases passed, including keyboard navigation, both themes and enlarged text. The current production-configuration Linux app passed the focused native navigation journey: four window widths from 360 to 1280 pixels, real keyboard actions, both themes, unchanged synthetic profiles and saved 125% native scaling after a genuine close/reopen. The rendered light, dark and narrow views were inspected. No provider requests or existing credential-home reads were used. This changes presentation only; Rust and storage behavior are unchanged.

Confirmed resets now create durable local events in the same transaction as the accepted quota reading. Schema 5 records only new confirmed generations, without replaying existing history during migration. Settings provides a bounded, read-only Alert history with exact source details and navigation to the event's account. These records do not send desktop notifications. All 283 Rust tests passed across the recorded workspace/storage runs, with one intentional child-only test ignored. Strict workspace Clippy, build/type checks, 45 contracts, 266 renderer cases and two current-schema oracle tests passed. The current production-configuration Linux build passed native alert history, populated alert-ledger archive restore/Undo/restart, backup-content refusal and GUI checkpoint recovery. The populated-ledger facet used confirmed typed native IPC; the checkpoint journey exercised GUI consent. All twelve alert columns, event IDs, protected key and source archives/checkpoints were preserved. These were private synthetic journeys, not live-provider, desktop-delivery, crash-durability or cross-platform qualification. Standalone verifier profiles now match the root's reduced-debug profiles to avoid a duplicate full-debug cache.

Composed controls now retain the shared Button wrapping and sizing rules when a primitive replaces its `data-slot`. A regression reproduced the export-trigger overflow at 360px and 200% text in both renderer engines before the fix. Build/type checks, 44 contracts and all 256 renderer cases passed afterward. A fresh default production-configuration Linux build passed native authenticated backup export and checkpoint restore/recovery across genuine window closes, including stale-preview refusal, corrupt-copy refusal, preserved profile homes and enlarged-text reflow. Source and executable integrity checks passed. These journeys used isolated synthetic records, not real provider sessions, and do not establish crash durability or other-platform acceptance. Verification used the shared build output directly and retained only a provenance receipt, not another executable copy.

Overview, Usage and Settings are the only primary pages. Account actions use a contextual dialog. Overview shows both reported quota windows together and keeps Refresh on the same page, with selected-account progress, visible cooldown and actionable errors. Settings retains account renaming, archiving and recovery. Dark appearance uses VS Code-inspired true-black colors. No plan-derived windows or aggregate values are invented.

The native three-view journey (private evidence omitted) passed selected synthetic sign-in/cancellation, automatic saved readings, both quota bars, same-page Refresh with another account unchanged, exact details, both themes, narrow reflow, genuine native zoom and saved readings/scale after restart. Both native configurations compiled. All 254 renderer cases passed across the recorded runs. Six final color/accessibility cases, build/type checks and 43 contracts passed. The prior 272 Rust tests and strict workspace Clippy passed; final UI refinements leave Rust unchanged. One Rust test remains ignored. Production refused all five synthetic sources before execution. The encrypted real-account workspace was preserved. Its prior process was absent after the executor restart.

The user requested this revision after rejecting the previous visual result. Owner acceptance of this revision remains open. Earlier reference captures retain their original artifact scope.

## Previous functional slice

Usage now exports every saved quota snapshot for its selected profile as CSV or JSON, including older pages, previous associations and archived profiles. One Rust-owned SQLCipher snapshot supplies all rows. Default exports use aliases; names and exact local references need explicit consent. Email and credentials are always omitted. Oversized selections fail without truncation. Existing current-reading exports remain available separately.

The native export journey (private evidence omitted) passed all-22-snapshot CSV/JSON parity, per-profile isolation, private files, archived restart, refused requests and unchanged database/WAL/key bytes. The earlier history paging journey (private evidence omitted) retains its scope. Both native configurations compiled. The existing user window was preserved.

Verification: build/type checks and 43 IPC contracts passed. The renderer milestone passed 237 cases initially; all five failed cases passed their focused rerun after fixing export wrapping and the saving-button test selector. The unrelated Overview navigation case also passed its rerun. 272 Rust tests passed, one ignored; strict workspace Clippy passed. A redundant cooldown assertion in a slow encrypted-backup test was removed; dedicated admission and exact-time boundary tests retain cooldown coverage. Production timing is unchanged.

## Restore and recovery checkpoint

Confirmed archive restore and checkpoint recovery are implemented. Earlier native journeys verified authenticated previews, explicit consent, reversible encrypted checkpoints, original protected keys/home mappings, process quiescence, stale-token refusal, restore/Undo/restart and current-schema backup content. Focused checks compare all columns in 16 tables. Rust tests cover rollback and owned-process interruption. These results do not establish power-loss durability or unexecuted platform acceptance. See [acceptance traceability](acceptance-traceability.md) for exact artifacts and limits.

## Still incomplete

The November 2, 2026 inventory searched the Rust, TypeScript and schema sources for each area. The earlier version of this list understated the gaps, because several SRS features have no code at all.

**Not implemented: no storage, IPC or interface exists**

- Promotions, discount periods and payment records: OU-BILL-003/004/010–012/019–024, including paid-spend and projection reports, the subscription calendar and trial history. Subscriptions are the only billing records.
- Receipt import and its protections: OU-BILL-006–008, OU-IMPORT-001–012. `crates/openusage-import` contains only the backup codec.
- Subscription and promotion deadline reminders: OU-ALERT-005/006/014/015. These depend on the billing records above.
- System tray: OU-UI-008/021, OU-MON-016.
- Browser-profile shortcuts: OU-ACCT-010, and the Open Browser action in OU-ACCT-012.
- WSL profile configuration: OU-ACCT-011, OU-ENV-006, AT-39. The type exists, but no approval or configuration path does.
- Per-profile Delete History: OU-ACCT-013. Archive and confirmed deletion of all local data exist.
- Profile tags: OU-ACCT-003. Search therefore covers labels only under OU-UI-005.
- Wake handling: OU-PROC-013, OU-MON-013, OU-ALERT-014.
- Demonstration mode is optional under OU-UI-020 and remains absent.

**Partial**

- Confirmed invalid-credential detection: OU-ALERT-007 under SC-009.
- Offline behavior: OU-MON-012, OU-STATE-009, OU-DATA-024.
- Locale formatting: OU-UI-010. Interface numbers use `en-US`.
- Identity conflict and verified duplicates: OU-ACCT-008, OU-ID-*. These stay gated on an approved identity contract, so verified totals remain unavailable by design.
- Screens required by OU-UI-001 are placed under the three pages in SC-007. Notification center delivery state, deadlines and the calendar remain gaps.

**Blocked outside this repository**

- Real credential renewal and revocation, SIWC compatibility with both usage operations, and live identity contract validation need authorized live accounts.
- Browser sign-in stays out of the working build until callback isolation is resolved. See SC-005.
- Windows and macOS execution, packaging, signing, notarization, sleep/wake and release-scale performance need those platforms and release infrastructure.
- CI runs only the storage policy workflow. OU-NFR-012 and OU-ENG-002–004 are not met.

**Documents and release artifacts**

SRS section 20 lists eight documents that do not exist: architecture, data contracts, identity contract, provider capabilities, threat model, security and privacy, compatibility matrix and performance report. No SBOM exists. Dependency notices are not a substitute.

Complete application export and selected quota/activity history have scoped Linux acceptance evidence. Local deletion still requires platform acceptance. History remains unlimited by default, without silent pruning.

The three-view Overview revision is locally verified within the recorded synthetic Linux scope. Deadline alerts and the remaining platform and live-provider journeys remain open. Real authorized-account verification remains separate from synthetic-provider evidence. Current file-level status and the exact working checkpoint are retained in the local `.recovery/active-checkpoint.json`; historical execution details remain in their linked evidence and local commits.

## Local results: October 22, 2026

The selected historical root trace contained 6,873 tool-call records, 87 exact repeats and 95,223,470 bytes of tool output. Heuristics found 211 calls mentioning broad tests and 494 mentioning core documentation reads. These counts describe stored records. They do not prove that each command ran or was redundant. Four recent agent traces also passed analysis. Two contained copied parent history, so their call counts cannot establish independent agent work.

The private summary retains exact cumulative token counters, including cached inputs. These metadata fields are not billing measurements. The utilities make no model calls. We claim no percentage reduction in model tokens.

The same 26 local tool tests passed through manual checks in 1.87 seconds and the new entry point in 1.81 seconds. That difference does not establish a test speedup. Two operator commands became one, with deterministic selection, deadlines and fail-fast behavior.

Five documentation-only fixture cycles took 14 to 16 ms each. Retention reached three runs and then stayed at 2,112 bytes. Tests also covered secret-output exclusion, token snapshot handling, unsafe-link refusal, tracked private artifacts and timeout cleanup of child processes. This tooling-only change needed no application build or native acceptance run.

A mid-task disk comparison measured 86,016 additional allocated bytes. The shared `.tools` allocation stayed unchanged. No build cache or executable copy was created. Existing storage cleanup remains the single cleanup implementation.

## Linux build observation

The observed build took 39 seconds and produced the same bytes as the native-tested default binary. This is one shared-host observation, not a performance benchmark. See the build record (private evidence omitted).

## November 15, 2026: client integration replaces foundation-only status

- Leaderboard enrollment format (L-5a3), November 15, 2026: the pure [codec](../crates/openusage-board/README.md#enrollment-credential-format) binds one configured origin and validates the saved device credential. Eight public API checks pass, and independent reviews close the buffer-handling findings. Online callers, the typed OS-store round trip, enrollment coordination, revocation, and hosted acceptance remain open.

- Leaderboard credential storage (L-5a2), November 15, 2026: the [separate vault](../crates/openusage-keys/README.md#leaderboard-credential-storage) passes the private Linux Secret Service journey. Synthetic credentials survive a daemon restart. Occupied, malformed, duplicate, locked, and unavailable entries refuse safely. Database-key isolation and expected-value removal pass. L-5a3 covers the payload schema. Online callers, hosted access, and other platforms remain open.

- Leaderboard transport (L-5a1), November 13, 2026: the shared [Rust client](../crates/openusage-board/README.md) supports bounded GitHub device authorization, join, exact-body sync, leave, and own rank. Ten local HTTP/TLS checks pass. Scoped Clippy and formatting pass. Missing build settings leave the client inert. CLI and Settings integration, enrollment persistence, and hosted acceptance remain open. L-5a2 covers the separate low-level vault.

- Offline board preview (L-5a0), November 13, 2026: the [CLI contract](../crates/openusage-cli/README.md#offline-leaderboard-preview) prints exact prospective upload bytes from one read-only snapshot. Seven command-entry checks use synthetic encrypted storage, and two process checks pass. The full Rust workspace and Clippy pass. Ambiguous or incomplete saved history refuses safely. Online join, sync, leave, credential storage, and exact real-upload comparison remain open.

## November 15, 2026: local enrollment erasure gap before correction

## SC-029: local deletion and public enrollment

Recorded November 15, 2026. Implementation gap, SRS unchanged.
OU-DATA-016 requires complete local data deletion.
OU-DATA-017 separates local deletion from Leaderboard Service records.
OU-BOARD-010 gives public departure its own effect.

The new CLI stores a public enrollment in a separate OS credential slot.
The current desktop deletion path removes the database key and provider sessions.
It does not yet remove this leaderboard slot.
The earlier native deletion evidence covers the earlier credential set.
It does not qualify deletion after leaderboard enrollment.

The next bounded correction must clear the local leaderboard credential under the same cross-process guard.
It must never call global leave as a side effect of local deletion.
Its confirmation must distinguish local erasure from public departure.
Private native acceptance must check joined and pending records, competing operations, unavailable stores, and resumable interruption.
Hosted recovery after all device credentials are lost remains a separate service gate.
No new normative requirement or deployment authority is added.

## November 15: enrollment erasure checkpoint before departure recovery

The current pass closes SC-029 within its synthetic Linux scope. An Astra agent at extra-high effort implemented the payload-independent credential eraser. Independent specification and standards reviewers found no remaining concrete source issue. The primary agent completed integration, the native app journey, visual inspection, and full regression checks. The OpenUsage Claude references continue to guide the existing matte layout and first-release priorities.

The next bounded correction is L-5a6: explicit public departure after local credential loss without consuming an enrollment slot. It must preserve unrelated local enrollment and use fresh GitHub authorization. The shared upload builder and Settings integration follow under L-5b. Own-rank client access and connection suggestions remain under S-23. Scanner activation keeps its separate qualification gates. Live service configuration and deployment remain under owner control.

## November 15: departure recovery checkpoint before Settings

The current pass completes L-5a6 within its synthetic Linux scope.
Fresh GitHub departure creates no enrollment slot and preserves unrelated local credentials.
Explicit local forgetting remains separate from public departure.
The [recovery record](reviews/2026-11-15-departure-recovery.md) owns account-isolation corrections, executed evidence, and remaining hosted gates.
The OpenUsage Claude references continue to guide the existing matte layout and first-release priorities.

The next bounded assignment shares the saved-data upload builder with Settings under L-5b.
Settings authorization, sync, departure, and recovery must keep secrets in Rust and use the shared credential guard.
Own-rank client access and connection suggestions remain under S-23.
Scanner activation keeps its separate qualification gates.
Live service configuration and deployment remain under owner control.

## Archived from implementation-status.md (2026-12-25)

Moved verbatim from [implementation-status.md](implementation-status.md) on 2026-12-25 (settled entries from December 24 Slice 5d through December 17 / Interface review). Zero entries were deleted.

## December 24 · Slice 5d accepted locally

Claude Opus 5.6 at `xhigh`, standing in for Astra, reviewed all product files of the build `99002da0` and accepted them. It wrote none of the tests or code. The merge on `main` is `ff1da798`, and the freeze commit is `bec32f55`. The first check rejected `0c3e4459` with six defects (R1 to R6). The review of the repair found a seventh (R7). All seven were fixed at the first attempt, and R1 to R6 have a [frozen case](acceptance-traceability.md#december-24--slice-5d-cases-for-the-build-findings-r1-to-r6).

Settings, Tools has a project switch for Claude Code, Pi and ZCode, off by default. With it on, Overview shows tokens, share, estimated value and Change for each project. Tokens that the logs cannot place go to Unknown project. People can rename, link and unlink projects without changing a count. Names enter a backup or export only when the person ticks "Include project names". A restore turns no switch on.

| Check on the merge `ff1da798`, Linux x86_64, synthetic data | Result |
|---|---|
| Trusted run `20261223T230240Z-ff1da79844ad` against `bec32f55`: `cli`, `catalog`, `workers`, `renderer` and all 19 `projects` cases | Pass |
| Launch job: `smoke`, `local-log-consent`, `tray-journey`, `leagues`, `limit-insights`, `weather-votes` in parallel | Pass |
| `backup`, `restore-apply`, `restore-preview`, `restore-checkpoint`, `local-data-deletion`, `token-rate`, `agent-activity`, `alert-history`, `reset-notifications` | Pass |
| Rust workspace in 44 processes | 773 tests: 770 pass, 0 fail, 3 ignored. Doc tests pass |
| Format, Clippy, Pi and Codex qualification, native oracles | Pass |
| Type check, build, contracts, tool tests, Git safety, dependency policy, Rank and private sync services | Pass |
| Page tests in Chromium and WebKit | 897 of 898 pass |
| Web workspace on laptop and phone in Chromium and WebKit | 60 of 60 pass |

R7 has no frozen case. When a project report failed once after the switch went on, the app did not read unchanged logs again. The builder forced that failure in a temporary build: the project stayed missing on `37ea9443` and appeared after the next pass on `99002da0`.

The failing page test is `activity-race.spec.ts:258`. It fails 5 of 10 Chromium runs on an idle computer and is not a CI step. The [Slice 5c record](#december-23--slice-5c-accepted-locally) has the same rate on older builds. `token-rate` (`partial-day`) failed once while 13 journeys ran together, and passed with less load. `subscriptions`, `quota-read`, `operational-alerts`, `application-export`, `share-images` and `daily-chart` stop at steps older than this slice. The [test owner notes](session-handoff.md#refresh-repairs) list them.

Reversible choices, recorded in [SC-060](srs-clarifications.md#sc-060-project-names-consent-and-links): when Change is "Not available", and which folder names count as evidence of a project.

Not verified: real logs, a custom `PI_AGENT_DIR` through the app, Windows and macOS. Presentation mode arrives with Slice 6b.

## December 23 · CI repair accepted locally

Claude Opus 5.6 at `xhigh`, standing in for Astra, accepted the repair. It wrote none of the tests or code. The product build `19278451` is on `main` in `7b0a2825`. The test corrections are `fc234e71` (R3) and `79b41576` (R4 and R5), and `79b41576` is the freeze commit.

- **Tray (OU-NFR-017).** Closing to the tray no longer leaves dead web view helpers behind. The restarted app collects the ones it inherits.
- **Rank (OU-BOARD-002).** "Join with GitHub" works while the public standings load. The sign-in waits in the same queue as the reads, and leaving the section drops it unsent.

Every CI step that can run on this computer passes, on Linux x86_64 with synthetic data. The [full table](acceptance-traceability.md#december-23--ci-repair-check-on-the-merge-7b0a2825) covers `7b0a2825`. On `79b41576`, these steps ran again:

| Step | Result |
|---|---|
| Rust workspace | 773 tests in 44 processes: 770 pass, 0 fail, 3 ignored. Doc tests pass |
| Format, Clippy, Pi and Codex qualification, test hygiene, whitespace | Pass |

The workspace tests ran from the binaries of the CI command, but split into separate processes. In one process they took 20 minutes under load, and split they took under 4.

Not verified: hosted CI, Windows, macOS, the scanner rebuild and the full renderer suite. The Git `bash` path on Windows and `sudo prlimit` on the Linux runner need the first hosted run.

## December 23 · Slice 5c accepted locally

Claude Opus 5.5 reviewed `a87c5220` against freeze `20e8b805`, standing in for Astra during its usage limit. It reviewed all 25 product files and wrote none of the tests or code. No blocking finding. After the [CI repair](#december-23--ci-repair-accepted-locally), it merged the build into `main` as `669e8a21`. The guard passes on the build against `20e8b805`, and on the merge against `06a9243b`.

| Check on the merge `669e8a21`, Linux x86_64, synthetic data | Result |
|---|---|
| `token-rate` and `agent-activity` (trusted run `20261223T180457Z-669e8a215d02`) | Pass |
| Launch job: `smoke`, `local-log-consent`, `tray-journey`, `leagues`, `limit-insights`, `weather-votes` in parallel | Pass |
| Type check, build, contracts, renderer startup, leagues and consent steps, web workspace on laptop and phone | Pass |
| Format, Clippy, Pi and Codex qualification | Pass |
| Rust workspace in 44 processes | 773 tests: 770 pass, 3 ignored. Doc tests pass |

Overview shows average tokens per minute beside the cache breakdown. It shows dates, coverage as "N of M days", a breakdown by type and Not available for a missing part. Settings has a "Claude Code activity" switch, off by default, that shows every added hook before Turn on. Overview then lists sessions and subagents with state and counts. Activity lives in private files beside the database and stays out of backups, exports and sync.

The checks ran on Linux x86_64 with synthetic data in private homes. The frozen guard passed. Trusted run `20261223T142809Z-a87c52204f54` passed every token-rate and agent-activity journey. In a review journey with Gemini, one of the 16 tools that one scan reads together, the average fell from 0.2 to 0.1 tokens per minute between the 12:00 and 18:00 scans. Those tools rescan on each pass, so their end time moves without an unchanged check. Weather votes, limit insights and smoke pass on the candidate. Local consent fails as on `main` (see T1). The tray journey could not run outside the checkout that built its fixture.

Reversible choices accepted:

- A rate above 0 and below 0.1 shows <0.1. Only tools with saved data in the range count, as in the cache breakdown.
- An unchanged check refreshes the open page and counts only for the scan it names.
- A permission notice leaves the session alone while a subagent awaits approval. A session seen only through its subagents shows Unknown.
- Removing the hooks by hand turns activity off and deletes it.
- "Delete all local data" now accepts `captured`, the activity folder and the two scanner files. Before this, the deletion refused any workspace that held the fingerprint cache or a capture.
- Settings that cannot change after a deletion leave hooks that write nothing.

For the test owner: `tests/renderer/activity-race.spec.ts:258` fails about half of 40 repeated Chromium runs under load on both `20e8b805` and the candidate (builder's evidence). One storage test missed its own 10-second deadline with 20 test threads and passes alone.

Not verified: a real Claude Code process, live accounts, WebKit page tests, macOS and Windows.

## December 23 · Slice 4 warning follow-up accepted

Astra accepted `49db4e95` against freeze `4a314a30` after reviewing all seven product files. [SC-058](srs-clarifications.md#answers-23-december) lets qualified past windows add a warning when more than half of their errors would exhaust the time left at today's pace. Compare keeps the measured rate, hides the conflicting projection and counts the account once. A measured Fast burn stays. History warnings require a live account, even when the result for that reading is cached.

Independent Linux x86_64 checks used synthetic data in private homes. The frozen guard and whitespace checks passed. Trusted run `20261223T113122Z-49db4e95c8b7` passed 58 storage cases, 50 Chromium and WebKit cases and four native journeys covering roster, weekly and historical pace and Weather votes. All 79 contracts and the separate native limit insights journey passed.

On `a6347a7a`, pausing one of two accounts left both in High burn. The same native check on `49db4e95` counted one. The paused reading had 42% used with 1,799 seconds left at 84 points per hour, giving 83.98% projected. Reconnecting through the synthetic adapter restored the range and Fast burn on the same reading. This check did not exercise a real provider login, hosted service, macOS or Windows.

## December 23 · Slice 4 insights accepted locally

Astra accepted product commit `6802e245` against `3f39a2db` for [SC-056 items 1–3](srs-clarifications.md#sc-056-personal-usage-weather-and-launch-usability). Left and Compare share pace samples and window-dependent periods. A pending earlier reset stays visible beside a prediction for a future deadline. Ghost Mode uses up to 30 windows. Weather checks consent and current answers after opening the credential store and sends due votes even when Left is closed.

On Linux x86_64 with synthetic data and private homes, the independent frozen run `20261223T040009Z-6802e245289d` passed 30 pace, 17 insight, 5 Weather and 46 Chromium and WebKit cases plus the Weather votes, roster pace and weekly pace journeys. The separate limit insights journey and 79 contract cases passed. The frozen guard passed before integration. Astra reviewed the test owner's separate correction `61ac1d1b` under SC-048. It permits the shared reset helper to go unused in the Weather target. Integrated formatting and workspace Clippy passed on Rust 1.99.1.

The integrated run `20261223T040640Z-0d6be3575924` checked merge `0d6be357` against corrected freeze `61ac1d1b`. The guard, 52 storage cases, 46 renderer cases and three native journeys passed again. Type checking, all 79 contract cases and the separate native limit insights journey also passed.

[Item 3a-1](#december-23--slice-4-warning-follow-up-accepted) later corrected Lasts until reset when qualified history predicts an earlier run-out. The owner changed that rule after the freeze. Live accounts, the hosted service, macOS and Windows were outside this check.

## December 23 · Page repairs accepted locally

Astra accepted `89b47d88` after reviewing the product diff and the test owner's separate correction `987c3f3a`. Compare keeps status and controls inside the native row header and uses the visible alias as its accessible name. The corrected filter journey checks one header, its exact name and the visible alias. The old assertion also counted the timestamp and button text. The frozen guard passed against `72430e02` before integration and against `987c3f3a` afterwards.

The bundled table now prices saved days and shows its date. Unknown components remain unpriced and scanner estimates sum exactly per currency (SC-053). Account and window links use each profile's tool. Compare retains the table during reloads and opening Left skips failed quota loads.

Linux x86_64 checks used synthetic data and private native homes.

- Type checking, frontend build, 79 contracts, four hygiene checks and 276 affected Chromium and WebKit cases passed. Direct checks confirmed menu access at 320 and 360 pixels and no reread of the failed quota.
- Trusted run `20261222T204217Z-89b47d88cd69` used the integrated commit for both revisions. All 18 pace tests, 22 roster and 14 renderer cases, 14 native cache and pricing cases and the native roster journey passed.
- Formatting, Clippy and 257 storage tests passed with four test threads, including the concurrent export case. The crash helper runs only through its parent. A shared target reused another worktree's binaries in the first run (30 pace tests instead of 18). These results come from a fresh export that rebuilt the candidate under the shared lock.

## December 23 · Codex refresh accepted locally

GPT-6.3 Astra reviewed the Opus 5.6 build through `2be50dc2` against [the frozen cases](acceptance-traceability.md#december-22--refresh-repair-tests-frozen-at-1c0efc17). The candidate passed `bash tests/check-frozen.sh be049cfc`. Review of all 17 product files found no inline test changes or bypasses. The merge retains the owner’s workflow update at `72430e02`.

Codex resumes eligible accounts after restart with a reviewed program. Pause and Start work with that permission. Enabling another tool leaves Codex alone. Each successful sign-in ends the previous reading’s live status and requests one new reading, even with matching provisional descriptions (OU-ID-008, SC-057). The first read can occur during a manual cooldown. It respects provider spacing and backoff and leaves that cooldown unchanged (OU-MON-002, OU-MON-005, SC-052). The automatic cycle is five minutes regardless of legacy settings (SC-055).

Independent checks on Linux x86_64 used synthetic data and private homes.

- `codex-refresh`, `interval`, `adapters`, `roster`, `log-parity` and `monitoring` passed. The last ran for 912 seconds including restart. Desktop Rust with `native-test` passed 218 tests with one ignored.
- Repeating sign-in made the old reading stale and produced a fresh run. A changed account entered review. The backoff probe waited 35 seconds. Pause and Start after restart and the unrelated tool toggle passed. Two connected Codex profiles each read once after restart, with quota requests 2.017 seconds apart.
- The [test owner notes](session-handoff.md#refresh-repairs) cover two independently reproduced failures outside these groups. The builder also reported older failures in `device-login`, `first-account-read`, `refresh-cooldown` and `quota-read` on both builds. Full CI, real accounts, macOS and Windows remain unverified. No publication.

## December 22 · Checkpoint restore repaired and baseline closed

Opus 5.6 at xhigh reviewed and accepted `787ae14b`, standing in for Astra in a thread that wrote neither the code nor the tests. A checkpoint now restores over a workspace that holds adapter settings, usage observations, prices or account amounts (OU-BACKUP-008). Those four tables have no profile parent, so no cascade cleared them, and the old rows collided with the restored ones. Restore now clears every table it copies, inside the same transaction.

Linux x86_64, synthetic data, private homes, pinned Rust 1.99.1:

- The frozen case fails on `523522cb` with `WriteFailed` and passes on `787ae14b`. The frozen guard, formatting, workspace Clippy, type check and contract tests pass. The Rust workspace gives 732 passes, no failure and three ignored cases (two child entries and the dispatch test). Both independent backup verifier tests pass.
- The native restore-preview, restore-checkpoint, restore-apply, backup and backup-inspection journeys pass on the built app. They ran from the Git checkout, because the trusted runner cannot run them ([open](reviews/2026-12-22-slice-evidence.md#green-baseline)).
- A private probe filled all 60 exportable tables. After a restore from an empty or a version 1 source, only settings, notification receipts, operational alert state and the Compare layout keep rows. Restoring the checkpoint brings the other records back. The planned exceptions are the sign-in state, stopped monitoring, suppressed queued notices, paused reserves and removed recovery watches. A forced write failure during the restore left every table unchanged.
- A source without these rows leaves them empty. That is a full replacement, like theme and time zone. Tools return to their default on or off state, monitoring stays stopped, and an empty price table falls back to the bundled prices.

**Baseline closed**, except for the [page repairs](session-handoff.md#page-repairs). The page suites did not run again. Their last result stands, because no file in `desktop/src` changed since `c38e81cd`. Not run: the dispatch test, the `pi_grouped` and `pi_scale` targets, macOS and Windows.

## December 22 · Baseline tests frozen at fc3415b5

The [test results and reproducers](acceptance-traceability.md#december-22--baseline-tests-frozen-at-fc3415b5) cover synthetic Linux x86_64 data on product `c38e81cd`. No product files changed outside test regions. Restoring the checkpoint over an existing workspace failed with `WriteFailed` at this freeze (OU-BACKUP-008, repaired above).

- Doctor, type check, all 79 contract cases, native script syntax, test hygiene, Python tools, renderer build and Rust formatting passed. Workspace Clippy passed with the pinned Rust 1.99.1. System 1.100.1 separately flagged `needless_bool` in monitoring.rs and `needless_range_loop` in provider.rs.
- Engineering verify against `c38e81cd` stopped at the storage tests. A focused storage run passed 49 library cases. Running all five default storage integration targets with pinned Rust gave 44 passes and the checkpoint failure. The remaining workspace packages on system Rust gave 475 passes and two ignored cases (dispatch and a child entry point). No full pinned workspace pass claimed.
- Chromium and WebKit passed 864 of 884 cases. Each browser reproduced the eight queued page failures and both added Compare regressions. Ledger line 219 and Explore line 196 passed under suite load. The earlier Chromium run also timed out on reassociation consent at activity-race line 258. It passed in the final run, so the cause remains open. WebKit required the bundled host libraries.
- The native-test build and CLI came from Cargo JSON paths on the shared target. Private Xvfb runs with synthetic homes passed all 11 adapter and 12 existing cache and cost cases. Both added cost cases failed as recorded. No live account, other platform or hosted checks.

## December 22 · Refresh repairs accepted locally

Astra accepted `7d353abb`, merged at `066c7e62`. Three older defects are fixed. Connected adapter accounts refresh by themselves again after an app restart, with one immediate read. Before, they got a schedule only at creation. While Codex is turned off, Refresh Now and Start monitoring no longer reach it and answer `provider_disabled`. The status no longer says "Monitoring paused" while only adapter accounts refresh. Settings that cannot be read count as off.

Linux x86_64, synthetic data: the desktop tests, Clippy, the dispatch test and the native monitoring, interval, connections, persistence and smoke journeys passed. The adapters journey fails only the seven known cases, and the contract tests only the six known ones. Private probes cover the restart with a key put back by hand. A restart with the system key store, live providers, macOS and Windows are not verified. Codex still needs a sign-in and Start monitoring after each restart ([next](session-handoff.md#refresh-repairs)).

## December 22 · Direct spacing accepted locally

Slice 2b. Astra accepted `aef369b4`, rebased as `621e25bf` and merged at `f358f958`. Two reads of one provider start at least 2 seconds apart, whatever starts them (OU-MON-002, OU-MON-003, OU-MON-005, SC-052). `provider/start_gate.rs` holds one gate for each provider, and the 2 seconds run from the moment the contact is certain. Waits and direct reads no longer hold the workspace lock. Turning a tool off, Pause, a revoked permission and a longer interval stop a read that has not contacted its provider. `clock.rs` gives all limits one clock that counts sleep, as most comparable open-source tools do.

Linux x86_64, synthetic data: `verify --base c800e01 --run`, the frozen guard, the isolated dispatch test and the native monitoring, interval and connections (two runs) journeys passed on `aef369b4`. The adapters journey fails only the seven known `evaluatedAtMs` cases. After the rebase the desktop tests, Clippy and the guard passed again. Sleep was simulated.

Changed for the user: Refresh Now for an adapter respects the 30-second cooldown, the retry time of the provider and the adapter floor. A slow answer delays only the next read of the same provider.

Open: the Copilot sign-in poll still waits for the network under the workspace lock. Codex connection checks and sign-outs are not spaced. A read that falls due during sleep can start up to 60 seconds after waking. The page contract refuses the answers `rate_limited`, `disabled` and `error` of a refresh (`desktop/src/contracts.ts:2152`). Real suspend, live providers, macOS and Windows are not verified.

## December 22 · Review of Slices 1 to 10

The [review](reviews/2026-12-22-all-slices-review.md) has a verdict for each slice. On local `main` at `3df4fd7`, type check, contract tests, Clippy, the Rust workspace tests and the page tests fail, so CI would refuse it. Most failures are old test expectations. Eight page cases show four small product defects. Slice 2b is not complete, because direct reads ignore the two-second spacing. The Slice 5b cost panel prices one day only and lists one scanner amount for each saved row. The [task queue](task-queue.md#priority-order) has the order of repair.

## December 21 · Slice 5b accepted locally

Merged `slice5b-build` at `50de352` into local main. The candidate passed all 25 cache-cost and log-parity journeys on synthetic Linux x86_64 data in UTC. SQLCipher and static renderer checks confirmed partial coverage for mixed and grouped-only usage, with superseded legacy usage excluded. [Verification details](reviews/2026-12-22-slice-evidence.md) include the existing formatting failures in slice3b_fixtures.rs, identity.rs and virtual_time.rs. The full engineering gate remains open.

## December 21 · Slice 5b grouped cost coverage

Product `45d90ce` addresses E1 (OU-COST-001). The desktop counts each selected grouped period once as unpriced and retains its scanner estimate. A private SQLCipher probe reproduced the missing 90 tokens at `1251a4b`. The corrected mixed result had 160 priced and 90 unpriced tokens, both scanner estimates (160 and 4321 USD micros), unknown channel and no savings. Grouped alone had 90 unpriced tokens. Replacing legacy Codex with 50 grouped tokens left 140 unpriced and only the OpenCode estimate.

Linux x86_64 synthetic UTC run `20261221T151930Z-d3e912f28d86` passed native build, 12 cache-cost and 13 log-parity journeys. Doctor, frozen guard against `cd24307`, hygiene, whitespace and staged secret checks passed. Engineering verify against `1251a4b` stopped at rustfmt in unchanged slice3b_fixtures.rs, identity.rs and virtual_time.rs. The E1 probe checked Rust summaries. The subsequent independent check confirmed static rendering of the coverage counts.

## December 21 · Slice 5b build

Candidate `347bbd4` addresses C1 and C2. Complete and missing-input scans compare each source, date and model with the higher saved total in the same transaction. Schema 28 lets a difference refer to a source with raw evidence only. Backup validation requires a corresponding day or observation. The existing detail list reads these differences. Only the requested parser signature changed in virtual time.

Linux x86_64 synthetic UTC run `20261221T144304Z-d0a8bea28692` passed native build, 12 cache-cost and 13 log-parity journeys. Private SQLCipher probes kept 100 after repeated scans of 40, recorded one difference, raised another day and recorded disappearing days once. Snapshots validated after each scan. The earlier build also passed mixed scan transitions, rollback and backup export. A synthetic SQLite migration preserved an existing difference. Native backup inspection passed after flattening the validation query to respect the SQL depth limit. Doctor, protected paths, whitespace, staged secret checks, hygiene and renderer build passed. Engineering verify stopped at workspace rustfmt. The remaining virtual time hunks predate the slice.

`2dd6011` and `f1c0f26` later corrected this verifier, and the three restore journeys passed with candidate `930aedb`. At this build OU-BACKUP-008 was unverified. Run the unchanged native restore-preview, restore-checkpoint and restore-apply journeys in the Git checkout with the candidate binaries and a short private fixture root. All reached checkpoint verifier line 98. The expected profiles from list_profiles include provider and authMode. The verifier builds five fields without either and requires exact equality. Independent confirmation needed. The acceptance archive lacks Git metadata required by these three scripts and backup inspection.

### Earlier candidate

Candidate `de4a243` addresses B1–B3 from the check of `5c2a8d1`. Rust computes the selected cache rate after combining tool counts. Last-only Codex copies share a key based on thread, timestamp, model and counters. Ordinary scans use the [pinned LiteLLM snapshot](https://github.com/BerriAI/litellm/commit/1046716b6d3d45f30d5efad42becbd440d6187ee) only for the recorded date of November 2, 2026. The commit date is evidence of the snapshot, with no verified price interval. Other dates retain scanner estimates and report unpriced tokens.

Linux x86_64 synthetic UTC run `20261221T142421Z-a6d3f0b9b9cf` passed native build, 12 cache-cost and 13 log-parity journeys. Separate private native probes returned 90% with a zero-input tool, 16 total and 6 output for the archived last-only copy, and 4,600 priced tokens on November 2 versus 4,600 unpriced on November 3. Both scans kept the estimate of 9,875 USD micros. Doctor, frozen paths, changed Rust formatting and staged secret checks passed. Verification passed whitespace, hygiene and renderer build before workspace formatting failed. TypeScript reported TS2322 in the frozen roster spec at line 346. Independent check pending.

### Earlier fixes

Candidate `9e97803` on `slice5b-build` addresses the independent check of `b3a6f57` for OU-CACHE-001–002, OU-COST-001 and OU-LOG-011. The base is `d26e7f4` and the freeze is `018819d2d615805ea1f0ac47804337395079e591`. Independent recheck pending.

Scan evidence now shares the source transaction and retains the higher day/model total. Selected sources include earlier saved days. The view computes records from days before combining weekly or monthly buckets. The scanner retains its original USD estimates. Ordinary scans use component rates from the pinned LiteLLM snapshot for five exact model identifiers with assumed model availability dates. Unknown models and writes without a known duration remain unpriced. Unresolved quantities count toward incomplete coverage. Arithmetic and restore reads reject out-of-range values.

Linux x86_64, synthetic UTC run `20261221T141553Z-a3082b1abeb0` passed native build, 12 cache-cost journeys and 13 log-parity journeys. Frozen paths, whitespace, staged secrets, formatting of the Rust files changed in this fix and 15 report tests passed. Separate storage probes retained 100 tokens at 10% after a 40-token rescan, reported 6 priced and 100 unpriced with missing reads, returned 100% for maximum reads and rejected MAX + 1. A copied missing-input fixture produced 16 tokens in the pinned scanner.

`engineering.py verify --base d26e7f4 --run` passed whitespace, test hygiene and renderer build, then stopped at workspace rustfmt differences including frozen tests. Desktop Clippy has four remaining diagnostics in unchanged code. Storage checks passed 22 of 23, with the existing missing `active_profiles_limit` trigger in `altered_schema_and_broken_record_invariants_are_rejected`. Live accounts, historical price effective dates, full renderer coverage and other platforms remain unverified.

### Initial build and checks at 1a4cc8e

- Added `crates/openusage-storage/src/schema_v27.sql` (`usage_observations`, `usage_prices`, `usage_account_amounts`) and `crates/openusage-storage/src/usage_evidence.rs` with exact `u128` normalization of inclusive/disjoint token counts, weighted input cache hit rate calculation with explicit unavailable reasons (`Incompatible scope`, `Overlap unknown`, `Cache reads exceed input`, `Input tokens missing`, `Cache reads missing`, `Cache writes missing`, `No input tokens`), and separated billing-channel API-equivalent value and cache savings calculation (no cross-currency totals, no subscription/balance/metered mixing, partial price coverage counts, dated bundled rates). Wired schema v27 validation and copy in `crates/openusage-storage/src/backup_validation.rs`.
- The revised Codex reader processes bounded JSONL lines under consent and cancellation checks. Serde skips unrelated fields. The scanner reconciles missing input against deduplicated cumulative deltas at model, agent, day and report boundaries. Incomplete inspection withholds the split.
- Added `inputCacheHitPercent`, optional `cacheHitReason`, and optional `cost` to `LocalUsageView` (`desktop/src-tauri/src/local_usage.rs`, `desktop/src-tauri/src/local_usage/scopes.rs`, `desktop/src/contracts.ts`), keeping older mock fixture shapes valid while rejecting unknown keys.
- Added the `native-test`-only `usageEvidence` operation in `desktop/src-tauri/src/workspace/monitoring/virtual_time.rs` feeding raw observations, dated bundled prices, and account amounts directly into production storage/normalization/pricing.
- Added `[data-usage-breakdown="cache"]` and `[data-usage-breakdown="cost"]` with labelled `data-cost-row` entries (`price`, `balance`, `metered`, `direct`, `subscription`, `bedrock`, `vertex`, `unknown`, `scanner`) in `desktop/src/report/token-types.tsx` and `desktop/src/report/token-types.css` (matte noir, no combined currency totals, no `paid` or `saved on subscription` wording).

Verification (Linux x86_64, synthetic, UTC):
- `OPENUSAGE_TRUSTED=/home/debrato/Projects/OpenUsage TZ=UTC bash tests/acceptance.sh --freeze 018819d2d615805ea1f0ac47804337395079e591 --candidate 1a4cc8e3ea5be6f133795166772a761385337e08 native=cache-cost`: `native-build` passed and all 12 journeys passed (`weighted-codex`, `weighted-claude`, `measured-zero`, `zero-input`, `missing-input`, `missing-reads`, `excess-reads`, `mixed-missing-reads`, `unknown-overlap`, `different-scopes`, `effective-prices`, `partial-price`). Evidence: `.recovery/acceptance/20261221T135855Z-9c944e6d6c71`.
- `OPENUSAGE_TRUSTED=/home/debrato/Projects/OpenUsage TZ=UTC bash tests/acceptance.sh --freeze 018819d2d615805ea1f0ac47804337395079e591 --candidate 1a4cc8e3ea5be6f133795166772a761385337e08 native=log-parity`: `native-build` passed and all 13 Slice 5a journeys passed. Evidence: `.recovery/acceptance/20261221T140534Z-9c944e6d6c71`.
- `cargo clippy --offline --locked -p openusage-storage --lib -- -D warnings`: passed (0 warnings).
- `cargo test --offline --locked -p openusage-storage --lib -- --test-threads=1 local_logs local_usage_read backup_validation`: 22 passed, 1 pre-existing failure (`altered_schema_and_broken_record_invariants_are_rejected`: `no such trigger: active_profiles_limit`).
- `node --test tests/contract/bootstrap.test.mjs`: 73 passed, 6 pre-existing failures (tests 18, 21, 31, 32, 33, 60; `load_local_usage` tests passed).
- `bash tests/check-frozen.sh 018819d2d615805ea1f0ac47804337395079e591`, `python3 scripts/engineering.py verify`, and `git diff --check 018819d2d615805ea1f0ac47804337395079e591..HEAD`: passed.
- Not verified here: live providers, user price overrides/FX (deferred under SC-050), other operating systems, full renderer suite, and `openusage-desktop` Clippy (compiled cleanly with 1 pre-existing dead-code warning on `scan_all_controlled` and 1 non-test dead-code warning on `save_complete_log_reports*`, retained because existing `workspace/local_logs/tests.rs` calls `save_complete_log_reports`).

## December 21 · Slice 5a accepted

Merged `slice5a-build` at `30978e0` into local main after independent review against `ddb226d`. Frozen paths and whitespace passed. Linux x86_64 synthetic UTC run `20261221T132519Z-5d61d06a3ff3` passed the native build and all 13 log-parity journeys. An independent check with an oversized conflicting archive header confirmed all 4,600 tokens stayed Unattributed in storage and Overview. Live provider identity and other platforms remain unverified.

The targeted Chromium and WebKit run passed 56 of 68 cases. All 12 failures reproduced on the build base, as did six contract failures and the TypeScript mismatch in `tests/renderer/roster.spec.ts:346` (AT-139). Frozen tests remain unchanged.

## December 21 · Slice 5a follow-up to 3b1f765

Fingerprint checks no longer open files to test readability. Missing markers do not expand the scan to the tool home. Flat Claude sources use only direct JSONL files. Incomplete Codex directory traversal or an unresolved JSONL header discards partial account mappings across the source. The review of 9dcfd60 reproduced a hidden conflict in an oversized header under a different archive path. Lower rescans keep the saved session and its attribution together. Overview allocations use the selected saved sources and session end times in the displayed zone, before the session list limit.

## December 21 · Slice 5a check fixes

Addressed all three findings from the independent check of `a20526d` across `aa03b61`, `8538470`, and `9c179b4` on `slice5a-build` (base `ddb226d`, frozen test files matching `165e5c8`).

1. **Shared production identity ingestion, `OU-ID-013`, and normal UI/IPC consumption.** Added `source_level` (`official` / `unofficial` / `provisional`) with SQL and Rust checks in `schema_v26.sql` and `crates/openusage-storage/src/identity.rs` so only `official` adapter account IDs qualify as verified identity keys. Removed the `provider_account_ids` join so unofficial adapter IDs (e.g. GitHub Copilot) never act as verified keys. Added `desktop/src-tauri/src/workspace/identity.rs` (`record_profile_identity`, `load_account_identities`, `provider_adapter_identity`) and routed `quota_storage.rs`, `activity_storage.rs`, `collection_storage.rs`, `connections.rs`, and `virtual_time.rs` through it (unavailable email/ID/activity stay null; `persist_quota` and non-activity saves preserve prior `activity_tokens`). Added normal Tauri command `load_account_identities` (with `permissions/roster.toml` and `capabilities/main-window.json` entries; no email, prompts, or paths in payloads), wired optional summary displays into `desktop/src/quota-compare.tsx` and `desktop/src/local-usage.tsx` (with profile labels from `overview.tsx`). `git grep -nE 'save_profile_identity\(|\.combined_accounts\(|\.log_allocations\('` now hits only `crates/openusage-storage/src/identity.rs` and `desktop/src-tauri/src/workspace/identity.rs`.
2. **Prompt consent and cancellation guards (`OU-LOG-001`).** Added `allow_open` checks before every path, `read_dir`, and `File::open` in `inspect_group_paths` (with `check_readable = false` for metadata-only `group_fingerprint`), and checked consent/cancellation before entering directories, opening JSONLs, and reading lines in `read_codex_session_meta` / `read_codex_session_accounts`. Withdrawal or cancellation aborts promptly without marking `incomplete` or saving partial allocations. Added `local_scan_sources_granted` so still-granted folders replaced by symlinks report `failed` without opening files inside the symlink target (fixing `folder-change`).
3. **Fail-closed `sessions/` vs `archived_sessions/` collisions (`OQ-1`).** Tracked `by_rel_key` alongside `by_session_id` in `read_codex_session_accounts`. Any relative-path collision between `sessions/` and `archived_sessions/` with differing `(session_id, creator_account_id)` (including missing/unreadable siblings) marks the key ambiguous and omits it so the session stays Unattributed.

Verification (Linux x86_64, synthetic, UTC):
- `OPENUSAGE_TRUSTED=/home/debrato/Projects/OpenUsage bash tests/acceptance.sh --freeze ddb226d --candidate 9c179b4 native=log-parity`: `native-build` passed (exit 0) and all 13 journeys passed (`daily-parity`, `copy`, `fork`, `replay`, `compaction`, `archived`, `unreadable`, `folder-change`, `verified-once`, `two-sources`, `same-email-distinct`, `same-email-provisional`, `log-attribution`). Evidence: `.recovery/acceptance/20261221T130531Z-1da8d2f67ef8`.
- `bash tests/check-frozen.sh ddb226d` and `git diff --check ddb226d..HEAD`: passed.
- `cargo clippy --offline --locked -p openusage-storage --lib -- -D warnings` and `cargo test --offline --locked -p openusage-storage --lib local_logs` (8/8): passed on the matching storage changes.
- Pre-existing/environment limits unchanged: `backup_validation` `active_profiles_limit` trigger test failure, `table_count == 49` assertions in `reading_evidence.rs:612` and `application_export.rs:317,536`, `rustfmt` unavailable in `1.97.1`, and no live provider / cross-OS verification.

## December 21 · Slice 5a build

Implemented Slice 5a on `slice5a-build` at `1d4d143` from build base `ddb226d` (whose frozen test files match freeze `165e5c8`; only `docs/acceptance-traceability.md` and `docs/session-handoff.md` changed between `165e5c8` and `ddb226d`).

- Added `crates/openusage-storage/src/schema_v26.sql` (`profile_identities`, `local_session_accounts`) and `crates/openusage-storage/src/identity.rs` with production verified-identity grouping, duplicate detection (same normalized email within a provider family without a shared verified provider account ID), and OQ-1 local-session attribution (exact `u128` totals; unmatched sessions stay Unattributed). Wired backup validation/copy for schema v26 in `crates/openusage-storage/src/backup_validation.rs`.
- Kept `local_usage_sessions.log_account_key` null so existing storage validation rules remain intact. Added `save_complete_local_scan_with_accounts` and `save_complete_log_reports_with_accounts`, reading only `session_meta.payload.{id, creator_account_id}` from consented Codex `.jsonl` files under `sessions/` and `archived_sessions/` (keyed to `ccusage` relative session IDs; conflicting IDs fail closed to unattributed; emails and prompts are never read).
- Added `inspect_group_paths` and worker `incomplete_tools` tracking in `desktop/src-tauri/src/local_logs.rs`, returning optional `incomplete` on `load_local_log_tool_status` when a consented log folder contains compressed archives (`.gz`, `.zst`, `.zstd`, `.xz`, `.bz2`, `.zip`, `.tar`, `.tgz`, `.lz4`, `.br`, `.7z`) or unreadable files/directories. Kept `Outcome::Scanned` unchanged for existing inline unit tests.
- Rendered ` · Incomplete` within the affected tool entry in `desktop/src/local-logs.tsx` (OU-LOG-027) and excluded `replacement` (Folder changed) tools from `usedTools` so old-folder 30-day totals are not shown beside `Folder changed`.
- Added optional `possibleDuplicate` on `ProfileRecord` (computed in Rust; raw email is not sent to Compare) and rendered `Duplicate?` on each affected row in `desktop/src/quota-compare.tsx` (AT-64). Updated `desktop/src/contracts.ts` validators with optional keys so existing mock shapes remain compatible.
- Extended `native_test_step` (`setup` / `settle`) in `desktop/src-tauri/src/workspace/monitoring/virtual_time.rs` to persist synthetic official identity metadata via `Storage::save_profile_identity` and return production `combined_accounts()` and `log_allocations()` outputs without grouping or allocating inside the adapter.

Verification (Linux x86_64, synthetic, UTC):
- `OPENUSAGE_TRUSTED=/home/debrato/Projects/OpenUsage bash tests/acceptance.sh --freeze ddb226d --candidate 1d4d143 native=log-parity`: passed native build and all 13 journeys (`daily-parity`, `copy`, `fork`, `replay`, `compaction`, `archived`, `unreadable`, `folder-change`, `verified-once`, `two-sources`, `same-email-distinct`, `same-email-provisional`, `log-attribution`). Evidence: `.recovery/acceptance/20261221T125211Z-aabb13699407`.
- `bash tests/check-frozen.sh ddb226d`: passed (protected paths and frozen Rust test regions unchanged from `ddb226d`; note `ddb226d` itself modified `docs/acceptance-traceability.md` relative to `165e5c8`).
- `cargo test --offline --locked -p openusage-storage --lib local_logs`: 8/8 passed.
- `cargo test --offline --locked -p openusage-storage --lib backup_validation`: 9 passed, 1 pre-existing failure (`altered_schema_and_broken_record_invariants_are_rejected`: `no such trigger: active_profiles_limit`, removed in schema v21).
- `cargo clippy --offline --locked -p openusage-storage --lib -- -D warnings`: passed (0 warnings).
- `python3 scripts/engineering.py verify`: clean-tree plan only (`whitespace`). `git diff --check ddb226d..HEAD` passed.
- Not run/unavailable here: `cargo fmt --check` (`rustfmt` is not installed for toolchain `1.97.1-x86_64-unknown-linux-gnu`), live providers, other OSes, and full suite. Existing test-owner notes: `table_count == 49` assertions remain in `crates/openusage-storage/tests/reading_evidence.rs:612` and `crates/openusage-storage/src/application_export.rs:317,536`.

## December 21 · Slice 4 accepted

Merged `slice4-build` at `3761eea` into local main after independent review. Linux x86_64 synthetic UTC run `20261221T122401Z-c2f10e71d050` passed 18 arithmetic cases, 18 Chromium and WebKit cases, the native build and the native roster journey. Frozen paths matched the build base `b2addcc`.

## December 21 · Slice 4 build

At `94b030f`, Compare expires cached pace and High burn membership together at reset and on resume. An isolated Chromium probe reproduced the stale marker, rate, forecast and count on `21fe812`. The correction retained the measured 1% left and awaited confirmation. The first correction `9c66955` failed native roster because workspace and webview dates differed. Rust now supplies the evaluation instant so Compare can translate deadlines once on receipt. Clocks and frozen tests are unchanged. Linux x86_64 synthetic UTC evidence on `94b030f` against `b2addcc` passed 18 arithmetic and 18 browser cases (`20261221T122148Z-f43a527927e6`) plus native build and roster (`20261221T122031Z-f43a527927e6`).

Astra corrected two AT-152 boundaries in `294b501`. Pace expires at the reset instant and when loading an already expired saved window. Fast burn uses the exact projection before rounding. A synthetic probe confirmed no marker or projection at reset, Fast burn at 100.0033…%, and On pace at and just below 100%. Linux x86_64 synthetic UTC evidence `20261221T120129Z-e1ac30a2fc5a` passed all 18 pace cases, 18 Chromium/WebKit cases, native build and native roster against `b2addcc`. Frozen paths and formatting passed.

Added exact basis-point pace arithmetic in `openusage_storage::pace::window_pace`, schema 25 `roster_layout` persistence, `load_roster_layout` and `save_roster_layout` IPC commands (with Tauri permissions and strict validation), optional `pace` serialization on `load_profile_quota` windows backed by generation-scoped storage points, and virtual-time `setup` support for `windowMins`, `resetAtMs`, and `{ usedPercent }` outcomes. `Compare accounts` now shows whole-roster category counts (`active`, `sign_in`, `missing`, `low`, `high_burn`, `nominal`) synced with the `Filter accounts` control, provider matching/total counts, separate state labels and actions (`Sign in`, `Reconnect`, `Retry`, `Paused`, `Stale`), observation times, pace state/mark/rate/uncapped projection apart from the capped meter, row reorder controls, `Reset filters` and `Reset layout`, and reuses `Overview`'s loaded `useAccountReadings` state to avoid duplicate quota reads.

On Linux x86_64 with synthetic data in UTC, candidate `8b0ee4e` passed `slice4-pace` (18/18), `slice4-roster` (18/18 across Chromium and WebKit), `native-build`, and `native-roster` (`PASS roster-pace`) against base `b2addcc`, whose frozen test files match freeze `452a3ca` (evidence `20261221T113609Z-1a4bd20699fe`). Protected paths are unchanged against `b2addcc` (`2137b28` edited `docs/engineering-practices.md` between `452a3ca` and `b2addcc` on `main`). `git diff b2addcc..HEAD` adds no inline tests or test bypasses. `cargo fmt --check` and `openusage-storage` clippy passed; `openusage-desktop` clippy reported only one pre-existing `needless_bool` in `workspace/monitoring.rs:253`. TypeScript reported no errors in changed files. Earlier `workspace-design.spec.ts` `quota comparison` (12/12) passed on `ade8cb1`, and `WB-09` passed in Chromium after restoring `Filter accounts`.

Notes for the test owner (Slice 4 check):
- `desktop/src-tauri/src/workspace/quota_tests.rs:348` asserts `window.as_object().unwrap().len() == 6`; `SavedQuotaWindow` now carries the Slice 4 `pace` field (7 keys).
- `tests/renderer/multi-provider-accounts.spec.ts:680-700` calls `window.__TAURI__.core.invoke('refresh_provider_quota', ...)` directly after `Overview` loads without bumping `readingRevision`, and line 700 asserts `getByRole('rowheader').toHaveText(['Oak'])` while Slice 4 adds `Move` controls and observation time inside the row header (and `workspace-design.spec.ts:358` asserts exact `getByRole('cell')` count).

## December 21 · Slice 3 accepted

The test owner accepted `slice3-build` at `5307d07` against freeze `c5cf7a4` and merged it into local `main`. Every Slice 3 group passed on Linux x86_64 with synthetic data in UTC (evidence `20261221T102201Z-30184addc8e0`). The merge formats six product files and fixes four clippy errors. Clippy passes. Seven old tests fail before and after Slice 3 and stay with the test owner (see the handoff). Open item: the Copilot device poll makes a blocking request while the worker holds the workspace lock. Live Copilot access stays unverified under OU-AUD-006.

## December 21 · Slice 3 production scheduling

Key creation queues the first read. The production worker reserves an adapter slot and records the start before dispatching a read outside the workspace lock. It checks the request, profile and home before saving the result. Device polls now contribute to the worker wake time.

On Linux x86_64, synthetic data, UTC, candidate `792adcf` passed the frozen guard, dispatch regression, both CLI groups, native builds, capabilities and ten adapter journeys against `c5cf7a4` (evidence `20261221T095630Z-23f242873043`). R1 covered repeated DeepSeek and OpenRouter reads, provider spacing and balance persistence. Candidate `72535bf` passed the same groups with the existing OpenUsage GitHub OAuth client ID and JSON requests on the production transport (evidence `20261221T101839Z-335612927277`). Copilot requests no additional scopes. The synthetic response grants `read:user`. Live device authorization, quota access and subsequent leaderboard and sync sign-in remain unverified under OU-AUD-006.

## December 21 · Slice 3 second build pass

The main window has four explicit adapter permissions. Accounts receives the roster after profile creation. Capability labels and their descriptions have separate words. Schema 24 uses an integer primary key for adapter changes so SQLite does not add an internal sequence table to application exports.

Linux x86_64, synthetic data, UTC, freeze `4f07e7d`. The CLI contract suites passed 12 cases on `72c6118` (evidence `20261221T092651Z-9508b97fa670`). On `a75cf3e`, both native builds, Settings capabilities and the fleet passed (evidence `20261221T092834Z-0fdc9a6d14b8`). Seven journeys stopped before a second profile could run under OU-MON-002. GitHub Copilot and Antigravity reached AT-62 where the test scanner itself opens watched files. Awaiting test-owner review.

Live scheduling remains a separate concern. Device polling and periodic adapter dispatch appear only in the virtual scheduler. The GitHub client ID is a literal with no registration evidence. These synthetic runs do not qualify real provider access.

## December 21 · Slice 2

Schema 21 removes the active profile triggers in the existing transactional migration. Creation, reactivation, comparison, export and restore use the full roster. Accounts can search archived aliases. The frozen reference for this slice is `0b3c476`.

Settings stores the collection interval in schema 22. The scheduler uses two collection slots, per-provider spacing and per-profile deadlines. Native builds with the `native-test` feature and an isolated fixture home can step the scheduler with synthetic adapters.

Overview offers provider selection and suggests connections for enabled tools without creating profiles. On narrow screens, removing a profile closes the inspector and returns focus to the adjacent active row, or to Add account if none remain.

On Linux x86_64 with synthetic data in UTC, `e6ef131` passed 36 Chromium and WebKit cases, the roster and legacy checks (including interrupted migration), three installed-wrapper tests and the native interval and connections journeys. The profiles journey stopped after active deletion because the open inspector blocked the archive list at 720 px. With the focus fix in `b33661d`, the profiles journey passed, including the exact remaining homes after active deletion and after archived deletion and restart. Evidence under `.recovery/acceptance/` is in `20261221T004421Z-cf32b0a5d6a2` and `20261221T004904Z-5a2a099ce15f`.

Claude checked the build at `5b4f5f7` and merged it into local `main` by fast-forward. `bash tests/check-frozen.sh 0b3c476` passed. One trusted run of `slice2a slice2c hook native=profiles,interval,connections` passed every group on Linux x86_64 with synthetic data (evidence `20261221T005200Z-2cd7fca257ab`). The product diff adds no inline tests. The `native-test` feature gates the fixture providers and the clock step, and release builds refuse fixture profiles. Slice 2 is done.

## December 20 monitoring review

Compare supports alias search and provider filtering together with account selection, saved observation times, used or remaining values, low and unavailable filters, and sign-in needs. It retains rows without saved windows. Selection and filters last for the current view. Unknown durations stay in separate account columns. See the [original links and findings](requirements/monitoring-launch.md#original-links-in-submission-order). The Linux synthetic change plan passed the two affected renderer suites, desktop build, launch and persistence. No new provider sign-in has been qualified.

**Release blocked.** Slice 2a later removed the ten-account limit. AT-137–152 are [new acceptance obligations](requirements/monitoring-launch.md), including project opt-in, account scale and independent verification. The widget-only workflow and high-burn counts remain unqualified. Multipart sync remains open. No passing result is claimed for the new baseline.

## December 20 follow-up

When none of a tool’s granted folders match detection, Settings offers **Use new folder**. The app rechecks the folder selection before switching grants in one transaction. Automatic scans of unchanged logs keep the saved observation time and refresh status without reloading usage totals.

Linux detects suspend with the boot clock so clock corrections do not trigger catch-up. The wake pass counts up to 20 claimed notifications, including failed or uncertain deliveries. An uncertain receipt still prevents replay. Website settings include League standings in the summary when all sharing options are on.

The scanner and sync changes from the parallel checkouts are consolidated on local main. Scan results appear as groups finish. Pricing changes invalidate affected cached scans. Linux checks scanner resident memory against a 1 GiB limit. A CLI quota response cannot enter the Codex save path for a different provider.

Private sync negotiates browser presence with the service. With no open browser it checks presence periodically instead of claiming refresh requests. Older services still use linked browser state. Registration rolls back when alarm scheduling fails. Web Rank reloads after leaving Leagues and selects the newest available standings. Website sharing settings now expose the existing Leagues exclusion. Turning it off excludes standings from subsequent snapshots without changing account or tool choices.

Settings and discovery save each batch of log choices in one transaction. Only explicit withdrawals turn a tool off. An unrelated save leaves existing grants and their folders alone. New tools default on. An earlier development build could mistake a tool missing from the screen for an opt-out. The owner confirmed there is no earlier workspace to migrate for this build.

CLI quota refresh reuses matching provisional bindings and ignores exact duplicate captures. Claude checks sign-in in the selected hook folder before reading a capture. CLI output and process exit share a deadline. [Provider evidence](provider-evidence.md) describes the schema change.

## December 19 follow-up

The [original findings](#requirement-checks-of-december-19) predate these changes. At `2987ca1`, 14 targeted Chromium and WebKit checks passed for Settings consent during discovery, measured zero, calendar dates, attribution and diagnostics. Both engines also passed the ambiguous-history journey. These renderer checks use synthetic IPC.

Local changes through `718350c` restored Claude hook exit handling and settings preservation, added CLI version reporting, raised the Rust sync request allowance, implemented Rank inactivity cleanup and private snapshot expiry by revision age, and recognized catalog folder overrides. On Linux, all 107 local Worker checks passed, all six CLI acceptance cases passed and all 31 default and 31 override discovery cases passed. The built Privacy and Terms pages displayed the owner-provided email in Chromium. Website deployment and hosted migration remain pending. Legacy Rank accounts without an upload timestamp start their inactivity period at the first sweep after migration.

At `77454e3`, `bash tests/acceptance.sh cli hook catalog workers renderer` passed all 32 targeted checks on Linux with synthetic inputs (6 CLI, 3 installed wrappers, 2 catalog matrices, 7 Worker cases and 14 renderer executions).

Ten synthetic cached accounts passed the idle setup check. The instrumented release soak stopped before producing its result. AT-125 remains open. See [case map](acceptance-traceability.md#srs-35-case-map) for the remaining independent checks.

## Since December 17

December 19, 2026 (multi-provider & performance pass). Local `main` now includes Antigravity canonical field-19 placeholder resolution (`5e1fbdd`, rebuilt `openusage-ccusage` `86d6ccf6...`, zero `model_placeholder_*` across all 6 real tools), multi-provider isolated CLI runners/removal/backup-hygiene tests (`bf833fe`), unified `Add account` UI with provider badges and isolated per-provider comparisons (`5788f32`), release binary tuning and 98% smaller logo (`ac50687`), `60 s` monitoring cadence + compact Tokio runtime + HTTP/2 connection reuse (`0f88941`), scanner metadata fingerprint skip + binary digest cache (`4bd5ee6`, `81bd3a5`), single-CPU Linux `sched_setaffinity` pinning beside `nice 19` (`d6a96f4`), lazy-loaded `Rank` + dropped 15 s polling + StrictMode-safe dedup fixes + aligned renderer tests (`6095917`, `86a096a`), and CI `scripts/perf-gate.mjs` (`ef5d4c7`). All 806 renderer tests pass (765 initial + 41 re-verified); see [2026-12-19-performance.md](reviews/2026-12-19-performance.md) and [2026-12-19-verification.md](reviews/2026-12-19-verification.md).

December 19, 2026 (earlier). Local `main` includes reset-due/Weather/midnight-range fixes and toolbar hairline polish (`a312f66`), multi-provider web snapshots and schema v19 `provider`/`auth_mode` (`6f57aac`, `a559803`, `fdd360a`), Codex browser sign-in with port 1455 serialization (`4d54d3c`), `openusage capture claude` (`fdd360a`), Antigravity offline pricing overrides (`4d54d3c`), provider Add selector (`4d54d3c`, `bbaaf1a`), cloud retention and DO/upload churn cuts (`1beb005`), leaderboard hardening and caching (`f85f6f5`), GitHub star links (`10a69d7`–`0a85de1`), read-only web Leagues sync and UI (`5579b6d`, `464683c`), Share PNG/lock/cache/layout/escaping hardening (`b083d35`), `.limits-lead` dynamic height (`9328573`), `ccusage` MIT/patches attribution in desktop Privacy details and web footer (`bbaaf1a`), `WebKitWebProcess` destroy cleanup for close-to-tray on WebKitGTK 2.54 (`bbaaf1a`), `doctor` catalog tool labels (`bbaaf1a`), CI `rust-cache`/parallel Launch journeys/dispatch-pass wait (`0c7bca1`, `4d54d3c`, `8b4b107`), and release/deploy configs (`e96536f`). See the [2026-12-19 verification matrix](reviews/2026-12-19-verification.md) for measured checks, `ccusage` parity, and open owner-gated items.

December 18, 2026. The Codex consent fix (PR 21) and the deterministic journey and test hygiene rules (PR 22) merged. Tests derive tool state from the catalog, and `verify` and CI run the hygiene rules. Evidence is synthetic Linux data.

## Interface review

December 14, 2026. One [Share Story](design/interactive-dashboard.md) action on Overview opens the customizable Cool Grid portrait directly. Unfiltered Fingerprint periods keep their matching preview. WebKit checks cover keyboard and pointer access, explicit saving and focus return using synthetic IPC. Native file output still needs rechecking.

December 13, 2026. [Left and Rank](design/interactive-dashboard.md) use a solid black canvas in dark mode, separate tool colours and keyboard-accessible comparisons. The Workbench adds Ghost, Planner, Replay and Review to Left. The linked website shows saved capacity, without the desktop comparison history. The [acceptance matrix](acceptance-traceability.md#coordinated-build-matrix) separates renderer checks from end-to-end acceptance. Repeat use and preference over the earlier design remain unmeasured.
