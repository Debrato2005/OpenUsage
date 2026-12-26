# Test inventory

T0 inventory, 20 December 2026, at `1806864`. It lists each test file with its slice part and a disposition. The [case map](acceptance-traceability.md#srs-35-case-map) owns the acceptance cases. This file owns the plan for the existing tests.

## Rules

- **Keep.** The file stays. A slice session can still tighten it, for example with roles and labels in place of CSS classes.
- **Merge.** The cases move into the named target. **Retire.** The file goes. Do either only after the [fault set](session-handoff.md#brief-for-the-test-sessions) shows equal or stronger detection without the file. T0 deletes no test.
- **Move.** An inline Rust test module that carries acceptance weight moves to a protected file. Done means moved in T0. A slice name means the slice session moves it.
- **Helper.** Shared journey code. It is not a test.
- **Protected locations.** Property and bounded checks go in `crates/<crate>/tests/properties/main.rs`. Kani proofs go in `crates/<crate>/tests/proofs/main.rs` under `#[cfg(kani)]`, and `cargo kani --tests` checks them. Proptest saves failing seeds under `proptest-regressions/`. All three locations are in [`tests/protected-paths`](../tests/protected-paths).
- Flags: `clock` reads the wall clock, `sleep` waits for real time, `css` locates by CSS class or test ID. Each flag is a cue to check, not a verdict. A deadline that bounds a wait is not a fixture clock.

## Core journeys

No existing file tests a feature that baseline 3.5 retires, so T0 proposes no retirement. The 46 merges shrink the suite. Astra proposed 12 to 18 core journeys. The inventory supports 16. Each journey merges the files named in its row below. Later slices add journeys for projects, cache and cost, speed, MCP, widgets and sync when their behavior exists.

| Journey | Slice | Native file |
|---|---|---|
| J1 Launch and encrypted storage | 7 | persistence |
| J2 Accounts without a cap | 2a | profiles |
| J3 Sign-in and sign-out | 2c | device-login |
| J4 Collection on the interval | 2b | monitoring |
| J5 Quota reading and reset | 3a | quota-read |
| J6 Alerts and notifications | 7 | reset-notifications |
| J7 Roster, pace and comparison | 4 | limit-insights, weather-votes |
| J8 Usage history | 4 | activity-history |
| J9 Local logs and consent | 5a | local-log-consent |
| J10 Backup and restore | 7 | backup-inspection, restore-apply |
| J11 Export and deletion | 6c | application-export, local-data-deletion |
| J12 Tray and background | 6b, 7a | tray-journey, background |
| J13 CLI and bar surfaces | 6a | cli-status |
| J14 Rank and sharing | 8 | leaderboard, share-images |
| J15 Shutdown and single instance | 7 | owned-shutdown, single-instance |
| J16 Screens, themes and scale | 10 | visual |

## Native journeys

72 files. Slice 2 added connections, interval and slice-fixture.

| File | Tests | Slice | Disposition | Note | Flags |
|---|---|---|---|---|---|
| [tests/native/account-signout.mjs](../tests/native/account-signout.mjs) | — | 2c | Merge | into J3 |  |
| [tests/native/activity-dashboard.mjs](../tests/native/activity-dashboard.mjs) | — | 4 | Merge | into J8 (AT-08, AT-14) | clock |
| [tests/native/activity-history-export.mjs](../tests/native/activity-history-export.mjs) | — | 6c | Merge | into J11 |  |
| [tests/native/activity-history.mjs](../tests/native/activity-history.mjs) | — | 4 | Keep | J8 |  |
| [tests/native/activity-persistence.mjs](../tests/native/activity-persistence.mjs) | — | 4 | Merge | into J8 (AT-09) | clock |
| [tests/native/alert-history.mjs](../tests/native/alert-history.mjs) | — | 7 | Merge | into J6 (AT-120) | clock |
| [tests/native/alert-levels.mjs](../tests/native/alert-levels.mjs) | — | 7 | Keep | J6. The two levels of the alerts: stored, sent, kept after a restart, a restore and an undo (SP-40). Red until Rust has them | clock |
| [tests/native/application-export.mjs](../tests/native/application-export.mjs) | — | 6c | Keep | J11 |  |
| [tests/native/backup-inspection.mjs](../tests/native/backup-inspection.mjs) | — | 7 | Keep | J10 | clock |
| [tests/native/backup.mjs](../tests/native/backup.mjs) | — | 7 | Merge | into J10 | clock sleep |
| [tests/native/board-cli.mjs](../tests/native/board-cli.mjs) | — | 8 | Merge | into J14 | clock |
| [tests/native/board-vault.mjs](../tests/native/board-vault.mjs) | — | 8 | Merge | into J14 | clock |
| [tests/native/browser-login.mjs](../tests/native/browser-login.mjs) | — | 2c | Merge | into J3 (AT-05) | clock |
| [tests/native/cli-status.mjs](../tests/native/cli-status.mjs) | — | 6a | Keep | J13 | clock |
| [tests/native/clipboard.mjs](../tests/native/clipboard.mjs) | — | — | Helper |  | sleep |
| [tests/native/codex-qualification.mjs](../tests/native/codex-qualification.mjs) | — | 5a | Keep | Scanner qualification, outside the core suite | clock |
| [tests/native/collection.mjs](../tests/native/collection.mjs) | — | 2b | Merge | into J4 | clock |
| [tests/native/companion-onboarding.mjs](../tests/native/companion-onboarding.mjs) | — | 7 | Keep | Verified Codex download (OU-DIST-003) | clock |
| [tests/native/background.mjs](../tests/native/background.mjs) | — | 7a | Keep | J12. No web view while closed, reads, log scans and captures while closed, repeated memory warning, 30 days with restore points, the undo after closed previews, and how each start ended (AT-125, AT-117). Added in Slice 7a | one five-minute read in real time |
| [tests/native/connections.mjs](../tests/native/connections.mjs) | — | 2c | Keep | J3. AT-118 and AT-119. Added in Slice 2c. The test observes files, export, decrypted backup entries, Secret Service, app output and a local server |  |
| [tests/native/daily-chart.mjs](../tests/native/daily-chart.mjs) | — | 4 | Merge | into J8 | clock |
| [tests/native/deletion-key-store-recovery.mjs](../tests/native/deletion-key-store-recovery.mjs) | — | 7 | Merge | into J1 (AT-33) |  |
| [tests/native/device-login-timeout.mjs](../tests/native/device-login-timeout.mjs) | — | 2c | Merge | into J3. Needs a fixed monotonic clock. It runs for about 1000 s | clock sleep |
| [tests/native/device-login.mjs](../tests/native/device-login.mjs) | — | 2c | Keep | J3 | clock |
| [tests/native/first-account-read.mjs](../tests/native/first-account-read.mjs) | — | 2b | Merge | into J4 | clock |
| [tests/native/heatmap-window.mjs](../tests/native/heatmap-window.mjs) | — | 4 | Merge | into J8 |  |
| [tests/native/idle-budget.mjs](../tests/native/idle-budget.mjs) | — | 7 | Keep | Soak of the stock release build, outside the 2-minute suite (AT-52, AT-125). [Baseline](../tests/native/idle-baseline.json) |  |
| [tests/native/interval.mjs](../tests/native/interval.mjs) | — | 2b | Keep | J4. AT-138 scheduler on the native clock. Added in Slice 2b |  |
| [tests/native/codex-refresh.mjs](../tests/native/codex-refresh.mjs) | — | 2b | Keep | J4. Codex turned off, after a sign-in and after a restart (SC-057) | real time, waits for events |
| [tests/native/leaderboard.mjs](../tests/native/leaderboard.mjs) | — | 8 | Keep | J14 | clock |
| [tests/native/leagues.mjs](../tests/native/leagues.mjs) | — | 8 | Merge | into J14 | clock |
| [tests/native/limit-insights.mjs](../tests/native/limit-insights.mjs) | — | 4 | Keep | J7 (AT-84, AT-121) | clock |
| [tests/native/weather-votes.mjs](../tests/native/weather-votes.mjs) | — | 4 | Keep | J7. Weather votes for each group and three-hour block on the native clock (OU-INS-005, OU-INS-006). Added for Slice 4 insights |  |
| [tests/native/weather-board.mjs](../tests/native/weather-board.mjs) | — | 4 | Helper | The leaderboard Worker behind local HTTPS for the two Weather journeys |  |
| [tests/native/local-data-deletion.mjs](../tests/native/local-data-deletion.mjs) | — | 6c | Keep | J11 | clock |
| [tests/native/local-log-consent.mjs](../tests/native/local-log-consent.mjs) | — | 5a | Keep | J9 | clock |
| [tests/native/local-log-performance.mjs](../tests/native/local-log-performance.mjs) | — | 5a | Keep | Soak outside the 2-minute suite (AT-116 size part) | clock |
| [tests/native/login-verifier.mjs](../tests/native/login-verifier.mjs) | — | — | Helper |  |  |
| [tests/native/monitoring.mjs](../tests/native/monitoring.mjs) | — | 2b | Keep | J4. Replace sleeps with a fixed clock | clock sleep |
| [tests/native/navigation.mjs](../tests/native/navigation.mjs) | — | 10 | Merge | into J16 | clock |
| [tests/native/official-provider.mjs](../tests/native/official-provider.mjs) | — | 3a | Merge | into J5 | clock |
| [tests/native/onboarding-discovery.mjs](../tests/native/onboarding-discovery.mjs) | — | 5a | Merge | into J9 (AT-97) | clock |
| [tests/native/operational-alerts.mjs](../tests/native/operational-alerts.mjs) | — | 7 | Merge | into J6 | clock |
| [tests/native/overview-workspace.mjs](../tests/native/overview-workspace.mjs) | — | 4 | Merge | into J7 |  |
| [tests/native/owned-shutdown.mjs](../tests/native/owned-shutdown.mjs) | — | 7 | Keep | J15 | clock sleep |
| [tests/native/persistence.mjs](../tests/native/persistence.mjs) | — | 7 | Keep | J1 | clock |
| [tests/native/pi-qualification.mjs](../tests/native/pi-qualification.mjs) | — | 5a | Keep | Scanner qualification, outside the core suite | clock |
| [tests/native/private-fixture.mjs](../tests/native/private-fixture.mjs) | — | — | Helper |  |  |
| [tests/native/profile-options.mjs](../tests/native/profile-options.mjs) | — | 2a | Merge | into J2 | clock |
| [tests/native/profiles.mjs](../tests/native/profiles.mjs) | — | 2a | Keep | J2. AT-03 replaces historical refusal at a2a4285. OU-CAP-008 with granted Claude Code logs | clock |
| [tests/native/provider-backoff.mjs](../tests/native/provider-backoff.mjs) | — | 2b | Merge | into J4 (AT-29) | clock |
| [tests/native/provider-discovery.mjs](../tests/native/provider-discovery.mjs) | — | 3a | Merge | into J5 (AT-46) | clock |
| [tests/native/provider-keyring.mjs](../tests/native/provider-keyring.mjs) | — | 2c | Merge | into J3 |  |
| [tests/native/provider-lifecycle.mjs](../tests/native/provider-lifecycle.mjs) | — | 3a | Merge | into J5 (AT-06, AT-29) | clock |
| [tests/native/provider-source-gate.mjs](../tests/native/provider-source-gate.mjs) | — | 3a | Merge | into J5 (AT-37) | clock |
| [tests/native/quota-chart.mjs](../tests/native/quota-chart.mjs) | — | 4 | Merge | into J7 |  |
| [tests/native/quota-history.mjs](../tests/native/quota-history.mjs) | — | 4 | Merge | into J8 |  |
| [tests/native/quota-read.mjs](../tests/native/quota-read.mjs) | — | 3a | Keep | J5. Needs a fixed clock. It runs for about 750 s | clock |
| [tests/native/reference-visual.mjs](../tests/native/reference-visual.mjs) | — | 10 | Merge | into J16 | clock |
| [tests/native/refresh-cooldown.mjs](../tests/native/refresh-cooldown.mjs) | — | 2b | Merge | into J4 | clock |
| [tests/native/reset-countdown.mjs](../tests/native/reset-countdown.mjs) | — | 3a | Merge | into J5 (AT-12) |  |
| [tests/native/reset-notifications.mjs](../tests/native/reset-notifications.mjs) | — | 7 | Keep | J6 | clock |
| [tests/native/restore-apply.mjs](../tests/native/restore-apply.mjs) | — | 7 | Keep | J10 | clock |
| [tests/native/restore-checkpoint.mjs](../tests/native/restore-checkpoint.mjs) | — | 7 | Merge | into J10 | clock |
| [tests/native/restore-preview.mjs](../tests/native/restore-preview.mjs) | — | 7 | Merge | into J10 (AT-51) | clock |
| [tests/native/schema.mjs](../tests/native/schema.mjs) | — | — | Helper |  |  |
| [tests/native/secret-service.mjs](../tests/native/secret-service.mjs) | — | — | Helper |  | sleep |
| [tests/native/share-images.mjs](../tests/native/share-images.mjs) | — | 8 | Keep | J14 (AT-82) | clock |
| [tests/native/slice-fixture.mjs](../tests/native/slice-fixture.mjs) | — | — | Helper | Slice 2 journeys, native clock steps and named deadlines |  |
| [tests/native/wayland-hybrid.mjs](../tests/native/wayland-hybrid.mjs) | — | Linux | Keep | AT-127, OU-PLAT-011. [Renderer choice and tray recovery](../tests/native/wayland-hybrid.md) |  |
| [tests/native/single-instance.mjs](../tests/native/single-instance.mjs) | — | 7a | Keep | J15. One process with and without a tray, with a long socket path, with no runtime folder, at the same time, while the window closes, with a Quit at the moment of each hand-over, and after a crash (AT-127). Added in Slice 7a |  |
| [tests/native/smoke.mjs](../tests/native/smoke.mjs) | — | 7 | Merge | into J1 | clock |
| [tests/native/subscriptions.mjs](../tests/native/subscriptions.mjs) | — | 4 | Keep | Subscriptions through restart |  |
| [tests/native/summary-details.mjs](../tests/native/summary-details.mjs) | — | 4 | Merge | into J7 |  |
| [tests/native/theme-select.mjs](../tests/native/theme-select.mjs) | — | 10 | Merge | into J16 | clock |
| [tests/native/tray-journey.mjs](../tests/native/tray-journey.mjs) | — | 6b | Keep | J12. Replace sleeps with a fixed clock | clock sleep |
| [tests/native/viewport.mjs](../tests/native/viewport.mjs) | — | — | Helper |  |  |
| [tests/native/visual.mjs](../tests/native/visual.mjs) | — | 10 | Keep | J16 | clock |
| [tests/native/webdriver.mjs](../tests/native/webdriver.mjs) | — | — | Helper |  | clock sleep |

## Renderer specs

40 files, 386 test cases by a source count.

| File | Tests | Slice | Disposition | Note | Flags |
|---|---|---|---|---|---|
| [tests/renderer/account-connect.spec.ts](../tests/renderer/account-connect.spec.ts) | 1 | 2c | Merge | into account-signin | css |
| [tests/renderer/account-signin.spec.ts](../tests/renderer/account-signin.spec.ts) | 1 | 2c | Keep |  |  |
| [tests/renderer/account-signout.spec.ts](../tests/renderer/account-signout.spec.ts) | 8 | 2c | Merge | into account-signin | css |
| [tests/renderer/accounts.spec.ts](../tests/renderer/accounts.spec.ts) | 4 | 4 | Keep | Fixed clock added in T0 | clock css |
| [tests/renderer/activity-history.spec.ts](../tests/renderer/activity-history.spec.ts) | 13 | 4 | Keep |  | css |
| [tests/renderer/activity-race.spec.ts](../tests/renderer/activity-race.spec.ts) | 19 | 4 | Merge | into a bounded check of stale-reply fencing (reordered snapshots) | css |
| [tests/renderer/alert-history.spec.ts](../tests/renderer/alert-history.spec.ts) | 9 | 7 | Keep |  | css |
| [tests/renderer/alert-levels.spec.ts](../tests/renderer/alert-levels.spec.ts) | 14 | 7 | Keep | SP-40. Passes only together with native alert-levels |  |
| [tests/renderer/application-export.spec.ts](../tests/renderer/application-export.spec.ts) | 6 | 6c | Keep |  |  |
| [tests/renderer/art.spec.ts](../tests/renderer/art.spec.ts) | 2 | 8 | Keep | Share art |  |
| [tests/renderer/catalog-consent.spec.ts](../tests/renderer/catalog-consent.spec.ts) | 2 | 5a | Keep | Frozen 3.3 (AT-112, AT-113, AT-131) |  |
| [tests/renderer/collection-race.spec.ts](../tests/renderer/collection-race.spec.ts) | 22 | 2b | Merge | into a bounded check of stale-reply fencing | css |
| [tests/renderer/consent-refresh.spec.ts](../tests/renderer/consent-refresh.spec.ts) | 1 | 5a | Keep | Frozen 3.3 (AT-112). Fixed clock added in T0 | clock |
| [tests/renderer/data-export.spec.ts](../tests/renderer/data-export.spec.ts) | 7 | 6c | Merge | into application-export (AT-31) | css |
| [tests/renderer/diagnostics.spec.ts](../tests/renderer/diagnostics.spec.ts) | 2 | 9 | Keep | Frozen 3.3 (AT-136) |  |
| [tests/renderer/explore.spec.ts](../tests/renderer/explore.spec.ts) | 12 | 5a | Keep | Fixture uses a fixed clock from T0 | css |
| [tests/renderer/interactive-dashboard.spec.ts](../tests/renderer/interactive-dashboard.spec.ts) | 7 | 4 | Keep | AT-83 |  |
| [tests/renderer/leaderboard.spec.ts](../tests/renderer/leaderboard.spec.ts) | 31 | 8 | Keep |  | css |
| [tests/renderer/leagues.spec.ts](../tests/renderer/leagues.spec.ts) | 3 | 8 | Keep | AT-123 | css |
| [tests/renderer/ledger.spec.ts](../tests/renderer/ledger.spec.ts) | 15 | 5c | Keep |  | css |
| [tests/renderer/local-data-deletion.spec.ts](../tests/renderer/local-data-deletion.spec.ts) | 7 | 6c | Keep |  | css |
| [tests/renderer/local-logs.spec.ts](../tests/renderer/local-logs.spec.ts) | 15 | 5a | Keep |  | css |
| [tests/renderer/local-usage.spec.ts](../tests/renderer/local-usage.spec.ts) | 17 | 5a | Keep |  | css |
| [tests/renderer/login-race.spec.ts](../tests/renderer/login-race.spec.ts) | 15 | 2c | Merge | into a bounded check of stale-reply fencing | css |
| [tests/renderer/machine-accounts.spec.ts](../tests/renderer/machine-accounts.spec.ts) | 36 | 10 | Keep | Slice 10a-3, SC-061, AT-44, OU-UI-013. Helper: `pages-fixture.ts` | css |
| [tests/renderer/machine-foundation.spec.ts](../tests/renderer/machine-foundation.spec.ts) | 47 | 10 | Keep | Slice 10a-1, SC-061, AT-85 | css |
| [tests/renderer/machine-missing.spec.ts](../tests/renderer/machine-missing.spec.ts) | 6 | 10 | Keep | Slice 10a-3, OU-STATE-002, AT-14 | css |
| [tests/renderer/machine-overview.spec.ts](../tests/renderer/machine-overview.spec.ts) | 57 | 10 | Keep | Slice 10a-2, SC-061, AT-44, AT-85. Helpers: `board-watch.ts`, `machine-checks.ts`, `workbench-fixture.ts` | css |
| [tests/renderer/machine-rank.spec.ts](../tests/renderer/machine-rank.spec.ts) | 15 | 10 | Keep | Slice 10a-3, OU-BOARD-011, OU-SEC-023 | css |
| [tests/renderer/machine-settings.spec.ts](../tests/renderer/machine-settings.spec.ts) | 40 | 10 | Keep | Slice 10a-3, OU-SEC-023, AT-133, AT-148, AT-31, AT-85 | css |
| [tests/renderer/multi-provider-accounts.spec.ts](../tests/renderer/multi-provider-accounts.spec.ts) | 7 | 2a | Keep | CP-01 now requires eleven. Historical refusal at a2a4285. AT-118 cases for 2c | css |
| [tests/renderer/overview-value.spec.ts](../tests/renderer/overview-value.spec.ts) | 5 | 5b | Keep |  | css |
| [tests/renderer/overview.spec.ts](../tests/renderer/overview.spec.ts) | 26 | 4 | Keep |  | css |
| [tests/renderer/quota-history.spec.ts](../tests/renderer/quota-history.spec.ts) | 6 | 4 | Keep |  |  |
| [tests/renderer/quota-race.spec.ts](../tests/renderer/quota-race.spec.ts) | 21 | 3a | Merge | into a bounded check of stale-reply fencing. Keep the null-is-not-zero case as a journey | css |
| [tests/renderer/report-charts.spec.ts](../tests/renderer/report-charts.spec.ts) | 6 | 5a | Keep |  | css |
| [tests/renderer/report-shell.spec.ts](../tests/renderer/report-shell.spec.ts) | 8 | 10 | Merge | into stage | css |
| [tests/renderer/report-summary.spec.ts](../tests/renderer/report-summary.spec.ts) | 5 | 5b | Keep | AT-144 cache share | css |
| [tests/renderer/repository-star.spec.ts](../tests/renderer/repository-star.spec.ts) | 1 | 10 | Merge | into startup |  |
| [tests/renderer/reset-notifications.spec.ts](../tests/renderer/reset-notifications.spec.ts) | 6 | 7 | Keep | AT-27 |  |
| [tests/renderer/settings-p4-parity.spec.ts](../tests/renderer/settings-p4-parity.spec.ts) | 105 | 10 | Keep | Settings against Prototype 4 (SC-061), with settings-p4-fixture.ts |  |
| [tests/renderer/share.spec.ts](../tests/renderer/share.spec.ts) | 9 | 8 | Keep | AT-82, AT-106 | css |
| [tests/renderer/stage.spec.ts](../tests/renderer/stage.spec.ts) | 17 | 10 | Keep |  | css |
| [tests/renderer/startup.spec.ts](../tests/renderer/startup.spec.ts) | 8 | 7 | Keep | AT-128 | css |
| [tests/renderer/subscriptions.spec.ts](../tests/renderer/subscriptions.spec.ts) | 9 | 4 | Keep |  |  |
| [tests/renderer/website.spec.ts](../tests/renderer/website.spec.ts) | 2 | 8 | Keep | AT-98 | css |
| [tests/renderer/workbench.spec.ts](../tests/renderer/workbench.spec.ts) | 7 | 4 | Keep | Fixed clock added in T0 | clock css |
| [tests/renderer/workspace-design.spec.ts](../tests/renderer/workspace-design.spec.ts) | 24 | 10 | Keep | AT-85 screen rules | css |

## Protected Rust tests

48 files, 314 test cases by a source count.

| File | Tests | Slice | Disposition | Note | Flags |
|---|---|---|---|---|---|
| [crates/board/src/tests.rs](../crates/openusage-board/src/tests.rs) | 14 | 8 | Keep |  | sleep clock |
| [crates/board/tests/enrollment.rs](../crates/openusage-board/tests/enrollment.rs) | 8 | 8 | Keep |  |  |
| [crates/board/tests/local_erasure_fixture.rs](../crates/openusage-board/tests/local_erasure_fixture.rs) | 1 | 8 | Keep |  |  |
| [crates/cli/src/board/tests.rs](../crates/openusage-cli/src/board/tests.rs) | 10 | 8 | Keep |  |  |
| [crates/cli/tests/acceptance_33.rs](../crates/openusage-cli/tests/acceptance_33.rs) | 6 | 9 | Keep |  |  |
| [crates/cli/tests/board_native.rs](../crates/openusage-cli/tests/board_native.rs) | 1 | 8 | Keep |  | sleep clock |
| [crates/cli/tests/cli.rs](../crates/openusage-cli/tests/cli.rs) | 2 | 6a | Keep |  |  |
| [crates/codex/tests/boundary.rs](../crates/openusage-codex/tests/boundary.rs) | 8 | 3b | Keep |  |  |
| [crates/codex/tests/quota.rs](../crates/openusage-codex/tests/quota.rs) | 14 | 3a | Keep |  |  |
| [crates/codex/tests/response_evidence.rs](../crates/openusage-codex/tests/response_evidence.rs) | 13 | 3a | Keep |  |  |
| [crates/keys/tests/board_guard.rs](../crates/openusage-keys/tests/board_guard.rs) | 6 | 8 | Keep |  | sleep clock |
| [crates/keys/tests/board_vault.rs](../crates/openusage-keys/tests/board_vault.rs) | 1 | 8 | Keep |  |  |
| [crates/locallogs/src/grouped/tests.rs](../crates/openusage-locallogs/src/grouped/tests.rs) | 3 | 5a | Keep |  |  |
| [crates/locallogs/tests/agent_periods.rs](../crates/openusage-locallogs/tests/agent_periods.rs) | 15 | 5c | Keep |  |  |
| [crates/locallogs/tests/cancellation.rs](../crates/openusage-locallogs/tests/cancellation.rs) | 1 | 5a | Keep |  | sleep clock |
| [crates/locallogs/tests/catalog_discovery.rs](../crates/openusage-locallogs/tests/catalog_discovery.rs) | 2 | 5a | Keep |  |  |
| [crates/locallogs/tests/codex_snapshot.rs](../crates/openusage-locallogs/tests/codex_snapshot.rs) | 15 | 5a | Keep |  |  |
| [crates/locallogs/tests/pinned_binary.rs](../crates/openusage-locallogs/tests/pinned_binary.rs) | 2 | 5a | Keep |  |  |
| [crates/storage/src/alert_tests.rs](../crates/openusage-storage/src/alert_tests.rs) | 5 | 7 | Keep |  |  |
| [crates/storage/src/leaderboard/tests.rs](../crates/openusage-storage/src/leaderboard/tests.rs) | 5 | 8 | Keep |  |  |
| [crates/storage/src/local_periods/tests.rs](../crates/openusage-storage/src/local_periods/tests.rs) | 14 | 5a | Keep |  |  |
| [crates/storage/src/local_usage_read/tests.rs](../crates/openusage-storage/src/local_usage_read/tests.rs) | 5 | 5a | Keep |  |  |
| [crates/storage/src/operational_alert_tests.rs](../crates/openusage-storage/src/operational_alert_tests.rs) | 14 | 7 | Keep |  |  |
| [crates/storage/src/private_sync/stored/tests.rs](../crates/openusage-storage/src/private_sync/stored/tests.rs) | 4 | 8 | Keep |  |  |
| [crates/storage/src/private_sync_tests.rs](../crates/openusage-storage/src/private_sync_tests.rs) | 4 | 8 | Keep |  |  |
| [crates/storage/src/quota_migration_tests.rs](../crates/openusage-storage/src/quota_migration_tests.rs) | 3 | 7 | Keep |  |  |
| [crates/storage/src/quota_reset_tests.rs](../crates/openusage-storage/src/quota_reset_tests.rs) | 8 | 3a | Keep |  |  |
| [crates/storage/src/quota_tests.rs](../crates/openusage-storage/src/quota_tests.rs) | 11 | 3a | Keep |  |  |
| [crates/storage/src/read_only_tests.rs](../crates/openusage-storage/src/read_only_tests.rs) | 2 | 7 | Keep |  |  |
| [crates/storage/src/reset_notification_tests.rs](../crates/openusage-storage/src/reset_notification_tests.rs) | 9 | 7 | Keep |  |  |
| [crates/storage/src/threshold_alert_tests.rs](../crates/openusage-storage/src/threshold_alert_tests.rs) | 13 | 7 | Keep |  |  |
| [crates/storage/src/workbench/tests.rs](../crates/openusage-storage/src/workbench/tests.rs) | 3 | 4 | Keep |  |  |
| [crates/storage/tests/forecast_protocol.rs](../crates/openusage-storage/tests/forecast_protocol.rs) | 2 | 4 | Keep |  |  |
| [crates/storage/tests/measured_details.rs](../crates/openusage-storage/tests/measured_details.rs) | 1 | 4 | Keep |  |  |
| [crates/storage/tests/pi_grouped.rs](../crates/openusage-storage/tests/pi_grouped.rs) | 1 | 5a | Keep |  |  |
| [crates/storage/tests/pi_scale.rs](../crates/openusage-storage/tests/pi_scale.rs) | 1 | 5a | Keep |  | clock |
| [crates/storage/tests/profile_removal.rs](../crates/openusage-storage/tests/profile_removal.rs) | 10 | 2a | Keep |  |  |
| [crates/storage/tests/reading_evidence.rs](../crates/openusage-storage/tests/reading_evidence.rs) | 14 | 3a | Keep |  |  |
| [crates/sync/src/tests.rs](../crates/openusage-sync/src/tests.rs) | 3 | 8 | Keep |  | sleep clock |
| [desktop/…/local_usage/scopes/tests.rs](../desktop/src-tauri/src/local_usage/scopes/tests.rs) | 6 | 5a | Keep |  |  |
| [desktop/…/provider/tests/status_line.rs](../desktop/src-tauri/src/provider/tests/status_line.rs) | 3 | 2c | Keep |  |  |
| [desktop/…/workspace/activity_tests.rs](../desktop/src-tauri/src/workspace/activity_tests.rs) | 11 | 4 | Keep |  | sleep clock |
| [desktop/…/workspace/collection_tests.rs](../desktop/src-tauri/src/workspace/collection_tests.rs) | 7 | 2b | Keep |  |  |
| [desktop/…/workspace/login_tests.rs](../desktop/src-tauri/src/workspace/login_tests.rs) | 9 | 2c | Keep |  | sleep clock |
| [desktop/…/workspace/monitoring_tests.rs](../desktop/src-tauri/src/workspace/monitoring_tests.rs) | 12 | 2b | Keep |  | sleep clock |
| [desktop/…/workspace/quota_tests.rs](../desktop/src-tauri/src/workspace/quota_tests.rs) | 9 | 3a | Keep |  | sleep clock |
| [desktop/…/workspace/tests/consent_restart.rs](../desktop/src-tauri/src/workspace/tests/consent_restart.rs) | 2 | 5a | Keep |  |  |
| [desktop/src-tauri/tests/glib_variant.rs](../desktop/src-tauri/tests/glib_variant.rs) | 1 | 7 | Keep |  |  |

## Inline Rust tests

84 files, 397 test cases by a source count.

| File | Tests | Slice | Disposition | Note | Flags |
|---|---|---|---|---|---|
| [crates/board/src/session.rs](../crates/openusage-board/src/session.rs) | 1 | — | Keep | Developer check, not acceptance evidence |  |
| [crates/board/src/transport.rs](../crates/openusage-board/src/transport.rs) | 6 | 8 | Move | In Slice 8 |  |
| [crates/board/src/weather.rs](../crates/openusage-board/src/weather.rs) | 3 | 8 | Move | In Slice 8 |  |
| [crates/cli/src/app.rs](../crates/openusage-cli/src/app.rs) | 1 | — | Keep | Developer check, not acceptance evidence | sleep clock |
| [crates/cli/src/board/online.rs](../crates/openusage-cli/src/board/online.rs) | 1 | — | Keep | Developer check, not acceptance evidence | sleep clock |
| [crates/cli/src/board/recovery.rs](../crates/openusage-cli/src/board/recovery.rs) | 1 | — | Keep | Developer check, not acceptance evidence |  |
| [crates/cli/src/capture.rs](../crates/openusage-cli/src/capture.rs) | 1 | — | Keep | Developer check, not acceptance evidence |  |
| [crates/cli/src/doctor.rs](../crates/openusage-cli/src/doctor.rs) | 1 | — | Keep | Developer check, not acceptance evidence |  |
| [crates/cli/src/local_status.rs](../crates/openusage-cli/src/local_status.rs) | 1 | — | Keep | Developer check, not acceptance evidence |  |
| [crates/cli/src/main.rs](../crates/openusage-cli/src/main.rs) | 1 | — | Keep | Developer check, not acceptance evidence |  |
| [crates/cli/src/report.rs](../crates/openusage-cli/src/report.rs) | 1 | — | Keep | Developer check, not acceptance evidence |  |
| [crates/cli/src/status.rs](../crates/openusage-cli/src/status.rs) | 7 | 6a | Move | In Slice 6a |  |
| [crates/cli/src/uninstall.rs](../crates/openusage-cli/src/uninstall.rs) | 1 | 9 | Move | In Slice 9 |  |
| [crates/codex/src/credential_bus.rs](../crates/openusage-codex/src/credential_bus.rs) | 1 | — | Keep | Developer check, not acceptance evidence |  |
| [crates/codex/src/session.rs](../crates/openusage-codex/src/session.rs) | 8 | 3b | Move | In Slice 3b | sleep clock |
| [crates/codex/src/supervisor.rs](../crates/openusage-codex/src/supervisor.rs) | 40 | 3b | Move | In Slice 3b | sleep clock |
| [crates/codex/src/test_executable.rs](../crates/openusage-codex/src/test_executable.rs) | 1 | — | Keep | Developer check, not acceptance evidence | sleep clock |
| [crates/import/src/lib.rs](../crates/openusage-import/src/lib.rs) | 4 | — | Keep | Developer check, not acceptance evidence |  |
| [crates/keys/src/board.rs](../crates/openusage-keys/src/board.rs) | 3 | 2c | Move | In Slice 2c |  |
| [crates/keys/src/board_guard.rs](../crates/openusage-keys/src/board_guard.rs) | 3 | 2c | Move | In Slice 2c | clock |
| [crates/keys/src/fixture.rs](../crates/openusage-keys/src/fixture.rs) | 4 | 2c | Move | In Slice 2c | clock |
| [crates/keys/src/lib.rs](../crates/openusage-keys/src/lib.rs) | 3 | 2c | Move | In Slice 2c |  |
| [crates/locallogs/src/agent_report.rs](../crates/openusage-locallogs/src/agent_report.rs) | 8 | 5c | Move | In Slice 5c |  |
| [crates/locallogs/src/agent_snapshot.rs](../crates/openusage-locallogs/src/agent_snapshot.rs) | 7 | 5c | Move | In Slice 5c |  |
| [crates/locallogs/src/detect.rs](../crates/openusage-locallogs/src/detect.rs) | 3 | 5a | Move | In Slice 5a |  |
| [crates/locallogs/src/hours.rs](../crates/openusage-locallogs/src/hours.rs) | 3 | 5a | Move | In Slice 5a |  |
| [crates/locallogs/src/report.rs](../crates/openusage-locallogs/src/report.rs) | 7 | 5a | Move | In Slice 5a |  |
| [crates/locallogs/src/runner.rs](../crates/openusage-locallogs/src/runner.rs) | 2 | — | Keep | Developer check, not acceptance evidence | sleep clock |
| [crates/locallogs/src/session.rs](../crates/openusage-locallogs/src/session.rs) | 6 | 5a | Move | In Slice 5a |  |
| [crates/locallogs/src/tools.rs](../crates/openusage-locallogs/src/tools.rs) | 1 | — | Keep | Developer check, not acceptance evidence |  |
| [crates/storage/src/activity.rs](../crates/openusage-storage/src/activity.rs) | 11 | 4 | Move | Done in T0 |  |
| [crates/storage/src/activity_history.rs](../crates/openusage-storage/src/activity_history.rs) | 6 | 4 | Move | In Slice 4 |  |
| [crates/storage/src/application_export.rs](../crates/openusage-storage/src/application_export.rs) | 5 | 6c | Move | In Slice 6c | clock |
| [crates/storage/src/backup_validation.rs](../crates/openusage-storage/src/backup_validation.rs) | 7 | 7 | Move | In Slice 7 | clock |
| [crates/storage/src/checkpoint.rs](../crates/openusage-storage/src/checkpoint.rs) | 8 | 7 | Move | In Slice 7 | clock |
| [crates/storage/src/collection.rs](../crates/openusage-storage/src/collection.rs) | 4 | 2b | Move | In Slice 2b |  |
| [crates/storage/src/keywrap.rs](../crates/openusage-storage/src/keywrap.rs) | 3 | 7 | Move | In Slice 7 |  |
| [crates/storage/src/lib.rs](../crates/openusage-storage/src/lib.rs) | 5 | 7 | Move | In Slice 7 |  |
| [crates/storage/src/local_logs.rs](../crates/openusage-storage/src/local_logs.rs) | 7 | 5a | Move | Done in T0 |  |
| [crates/storage/src/private_sync.rs](../crates/openusage-storage/src/private_sync.rs) | 2 | 8 | Move | In Slice 8 |  |
| [crates/storage/src/private_sync/build.rs](../crates/openusage-storage/src/private_sync/build.rs) | 6 | 8 | Move | In Slice 8 |  |
| [crates/storage/src/profiles.rs](../crates/openusage-storage/src/profiles.rs) | 7 | 2a | Move | In Slice 2a |  |
| [crates/storage/src/quota_history.rs](../crates/openusage-storage/src/quota_history.rs) | 3 | 4 | Move | In Slice 4 |  |
| [crates/storage/src/reading_views.rs](../crates/openusage-storage/src/reading_views.rs) | 1 | — | Keep | Developer check, not acceptance evidence |  |
| [crates/storage/src/readings_export.rs](../crates/openusage-storage/src/readings_export.rs) | 12 | 6c | Move | In Slice 6c |  |
| [crates/storage/src/reset_notifications.rs](../crates/openusage-storage/src/reset_notifications.rs) | 1 | 7 | Move | In Slice 7 |  |
| [crates/storage/src/restore_apply.rs](../crates/openusage-storage/src/restore_apply.rs) | 6 | 7 | Move | In Slice 7 |  |
| [crates/storage/src/restore_crash.rs](../crates/openusage-storage/src/restore_crash.rs) | 2 | 7 | Move | In Slice 7 | sleep clock |
| [crates/storage/src/restore_state.rs](../crates/openusage-storage/src/restore_state.rs) | 3 | 7 | Move | In Slice 7 |  |
| [crates/storage/src/subscriptions.rs](../crates/openusage-storage/src/subscriptions.rs) | 8 | 4 | Move | In Slice 4 |  |
| [crates/storage/src/time_zone.rs](../crates/openusage-storage/src/time_zone.rs) | 1 | — | Keep | Developer check, not acceptance evidence |  |
| [crates/storage/src/workbench/history.rs](../crates/openusage-storage/src/workbench/history.rs) | 6 | 4 | Move | In Slice 4 |  |
| [desktop/…/backup.rs](../desktop/src-tauri/src/backup.rs) | 3 | 7 | Move | In Slice 7 |  |
| [desktop/…/backup_inspection.rs](../desktop/src-tauri/src/backup_inspection.rs) | 5 | 7 | Move | In Slice 7 |  |
| [desktop/…/display_scale.rs](../desktop/src-tauri/src/display_scale.rs) | 4 | 9 | Move | In Slice 9 |  |
| [desktop/…/instance.rs](../desktop/src-tauri/src/instance.rs) | 1 | 7 | Move | In Slice 7 |  |
| [desktop/…/leaderboard.rs](../desktop/src-tauri/src/leaderboard.rs) | 9 | 8 | Move | In Slice 8 | sleep clock |
| [desktop/…/leagues.rs](../desktop/src-tauri/src/leagues.rs) | 1 | — | Keep | Developer check, not acceptance evidence |  |
| [desktop/…/local_logs.rs](../desktop/src-tauri/src/local_logs.rs) | 5 | — | Keep | Developer check, not acceptance evidence | sleep clock |
| [desktop/…/local_logs/codex_qualification.rs](../desktop/src-tauri/src/local_logs/codex_qualification.rs) | 1 | — | Keep | Developer check, not acceptance evidence |  |
| [desktop/…/main.rs](../desktop/src-tauri/src/main.rs) | 9 | 7 | Move | In Slice 7 | sleep clock |
| [desktop/…/notifications.rs](../desktop/src-tauri/src/notifications.rs) | 4 | 7 | Move | In Slice 7 |  |
| [desktop/…/private_sync.rs](../desktop/src-tauri/src/private_sync.rs) | 5 | 8 | Move | In Slice 8 | clock |
| [desktop/…/provider.rs](../desktop/src-tauri/src/provider.rs) | 24 | 2c | Move | In Slice 2c | sleep clock |
| [desktop/…/provider/companion.rs](../desktop/src-tauri/src/provider/companion.rs) | 2 | — | Keep | Developer check, not acceptance evidence |  |
| [desktop/…/provider/credentials.rs](../desktop/src-tauri/src/provider/credentials.rs) | 1 | 2c | Move | In Slice 2c |  |
| [desktop/…/provider/discovery.rs](../desktop/src-tauri/src/provider/discovery.rs) | 7 | 3a | Move | In Slice 3a |  |
| [desktop/…/provider/multi.rs](../desktop/src-tauri/src/provider/multi.rs) | 4 | 2c | Move | In Slice 2c | sleep clock |
| [desktop/…/provider_credentials.rs](../desktop/src-tauri/src/provider_credentials.rs) | 2 | 2c | Move | In Slice 2c |  |
| [desktop/…/readings_export.rs](../desktop/src-tauri/src/readings_export.rs) | 6 | 6c | Move | In Slice 6c | clock |
| [desktop/…/restore.rs](../desktop/src-tauri/src/restore.rs) | 13 | 7 | Move | In Slice 7 |  |
| [desktop/…/tray.rs](../desktop/src-tauri/src/tray.rs) | 3 | 6b | Move | In Slice 6b | sleep |
| [desktop/…/workspace.rs](../desktop/src-tauri/src/workspace.rs) | 11 | 5a | Move | Done in T0 |  |
| [desktop/…/workspace/activity_storage.rs](../desktop/src-tauri/src/workspace/activity_storage.rs) | 1 | — | Keep | Developer check, not acceptance evidence | clock |
| [desktop/…/workspace/activity_storage/heatmap.rs](../desktop/src-tauri/src/workspace/activity_storage/heatmap.rs) | 3 | 4 | Move | In Slice 4 | clock |
| [desktop/…/workspace/activity_storage/heatmap/aggregation.rs](../desktop/src-tauri/src/workspace/activity_storage/heatmap/aggregation.rs) | 3 | 5a | Move | Done in T0 |  |
| [desktop/…/workspace/activity_storage/history.rs](../desktop/src-tauri/src/workspace/activity_storage/history.rs) | 1 | — | Keep | Developer check, not acceptance evidence |  |
| [desktop/…/workspace/local_deletion.rs](../desktop/src-tauri/src/workspace/local_deletion.rs) | 11 | 6c | Move | In Slice 6c |  |
| [desktop/…/workspace/local_logs.rs](../desktop/src-tauri/src/workspace/local_logs.rs) | 4 | 5a | Move | Done in T0 |  |
| [desktop/…/workspace/profile_plan.rs](../desktop/src-tauri/src/workspace/profile_plan.rs) | 1 | — | Keep | Developer check, not acceptance evidence |  |
| [desktop/…/workspace/profile_removal.rs](../desktop/src-tauri/src/workspace/profile_removal.rs) | 6 | 2a | Move | In Slice 2a |  |
| [desktop/…/workspace/quota_history.rs](../desktop/src-tauri/src/workspace/quota_history.rs) | 1 | — | Keep | Developer check, not acceptance evidence |  |
| [desktop/…/workspace/reading_evidence.rs](../desktop/src-tauri/src/workspace/reading_evidence.rs) | 1 | — | Keep | Developer check, not acceptance evidence |  |
| [desktop/…/workspace/reset_notifications.rs](../desktop/src-tauri/src/workspace/reset_notifications.rs) | 1 | 7 | Move | In Slice 7 | clock |

## Website and Worker tests

3 files, 13 test cases by a source count.

| File | Tests | Slice | Disposition | Note | Flags |
|---|---|---|---|---|---|
| [apps/web/test/disclosures.spec.mjs](../apps/web/test/disclosures.spec.mjs) | 1 | 8 | Keep |  |  |
| [apps/web/test/snapshot-providers.test.mjs](../apps/web/test/snapshot-providers.test.mjs) | 3 | 8 | Keep |  |  |
| [apps/web/test/workspace.spec.mjs](../apps/web/test/workspace.spec.mjs) | 9 | 8 | Keep |  | clock css |

## Rank Worker tests

5 files, 89 test cases by a source count.

| File | Tests | Slice | Disposition | Note | Flags |
|---|---|---|---|---|---|
| [website/leaderboard/test/account-lifecycle.test.mjs](../website/leaderboard/test/account-lifecycle.test.mjs) | 3 | 8 | Keep | Fixed UTC instants |  |
| [website/leaderboard/test/leagues.test.mjs](../website/leaderboard/test/leagues.test.mjs) | 10 | 8 | Keep | Fixed UTC instants |  |
| [website/leaderboard/test/retention.test.mjs](../website/leaderboard/test/retention.test.mjs) | 2 | 8 | Keep | Fixed UTC instants |  |
| [website/leaderboard/test/weather.test.mjs](../website/leaderboard/test/weather.test.mjs) | 5 | 8 | Keep | Fixed UTC instants |  |
| [website/leaderboard/test/worker.test.mjs](../website/leaderboard/test/worker.test.mjs) | 69 | 8 | Keep | Fixed UTC instants |  |

## Private sync Worker tests

3 files, 23 test cases by a source count.

| File | Tests | Slice | Disposition | Note | Flags |
|---|---|---|---|---|---|
| [website/private-sync/test/retention.test.mjs](../website/private-sync/test/retention.test.mjs) | 1 | 8 | Keep | Fixed UTC instants |  |
| [website/private-sync/test/snapshots.test.mjs](../website/private-sync/test/snapshots.test.mjs) | 8 | 8 | Keep | Fixed UTC instants |  |
| [website/private-sync/test/worker.test.mjs](../website/private-sync/test/worker.test.mjs) | 14 | 8 | Keep | Fixed UTC instants |  |

## Tooling tests

57 files, 344 test cases by a source count.

| File | Tests | Slice | Disposition | Note | Flags |
|---|---|---|---|---|---|
| [tests/contract/bootstrap.test.mjs](../tests/contract/bootstrap.test.mjs) | 71 | — | Keep | Engineering tooling |  |
| [tests/tools/git-safety.test.mjs](../tests/tools/git-safety.test.mjs) | 4 | — | Keep | Engineering tooling |  |
| [tests/tools/native-driver-stop.test.mjs](../tests/tools/native-driver-stop.test.mjs) | 1 | — | Keep | Engineering tooling |  |
| [tests/tools/test-hygiene.test.mjs](../tests/tools/test-hygiene.test.mjs) | 5 | — | Keep | Engineering tooling | sleep |
| [tests/tools/first-open.mjs](../tests/tools/first-open.mjs) | — | 10 | Keep | Speed check, SC-061. `--views` compares the ten view changes |  |
| [tests/tools/test_build_ccusage.py](../tests/tools/test_build_ccusage.py) | 6 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_amp_candidate.py](../tests/tools/test_ccusage_amp_candidate.py) | 5 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_antigravity.py](../tests/tools/test_ccusage_antigravity.py) | 2 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_claude_capture.py](../tests/tools/test_ccusage_claude_capture.py) | 11 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_claude_json.py](../tests/tools/test_ccusage_claude_json.py) | 9 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_codebuff.py](../tests/tools/test_ccusage_codebuff.py) | 1 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_codex_candidate.py](../tests/tools/test_ccusage_codex_candidate.py) | 20 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_codex_legacy_identity.py](../tests/tools/test_ccusage_codex_legacy_identity.py) | 14 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_codex_legacy_snapshot.py](../tests/tools/test_ccusage_codex_legacy_snapshot.py) | 12 | 5a | Keep | Scanner build and candidate checks | sleep |
| [tests/tools/test_ccusage_codex_snapshot.py](../tests/tools/test_ccusage_codex_snapshot.py) | 13 | 5a | Keep | Scanner build and candidate checks | sleep |
| [tests/tools/test_ccusage_codex_thread_identity.py](../tests/tools/test_ccusage_codex_thread_identity.py) | 9 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_copilot.py](../tests/tools/test_ccusage_copilot.py) | 1 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_droid.py](../tests/tools/test_ccusage_droid.py) | 1 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_formats.py](../tests/tools/test_ccusage_formats.py) | 4 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_gemini.py](../tests/tools/test_ccusage_gemini.py) | 1 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_goose.py](../tests/tools/test_ccusage_goose.py) | 3 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_grok.py](../tests/tools/test_ccusage_grok.py) | 1 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_hermes.py](../tests/tools/test_ccusage_hermes.py) | 2 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_kilo.py](../tests/tools/test_ccusage_kilo.py) | 1 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_kimi.py](../tests/tools/test_ccusage_kimi.py) | 1 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_openclaw.py](../tests/tools/test_ccusage_openclaw.py) | 2 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_opencode.py](../tests/tools/test_ccusage_opencode.py) | 1 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_opencode_candidate.py](../tests/tools/test_ccusage_opencode_candidate.py) | 2 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_opencode_capture.py](../tests/tools/test_ccusage_opencode_capture.py) | 6 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_opencode_forks.py](../tests/tools/test_ccusage_opencode_forks.py) | 3 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_opencode_records.py](../tests/tools/test_ccusage_opencode_records.py) | 4 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_opencode_runtime.py](../tests/tools/test_ccusage_opencode_runtime.py) | 3 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_opencode_v2.py](../tests/tools/test_ccusage_opencode_v2.py) | 6 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_opencode_wal.py](../tests/tools/test_ccusage_opencode_wal.py) | 5 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_opencode_wal_reuse.py](../tests/tools/test_ccusage_opencode_wal_reuse.py) | 3 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_pi.py](../tests/tools/test_ccusage_pi.py) | 1 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_pi_candidate.py](../tests/tools/test_ccusage_pi_candidate.py) | 3 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_pi_filesystem.py](../tests/tools/test_ccusage_pi_filesystem.py) | 1 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_pi_format.py](../tests/tools/test_ccusage_pi_format.py) | 2 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_pi_identity.py](../tests/tools/test_ccusage_pi_identity.py) | 3 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_pi_observations.py](../tests/tools/test_ccusage_pi_observations.py) | 1 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_pi_producer.py](../tests/tools/test_ccusage_pi_producer.py) | 2 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_pi_snapshot.py](../tests/tools/test_ccusage_pi_snapshot.py) | 2 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_qwen.py](../tests/tools/test_ccusage_qwen.py) | 1 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_shared_candidate.py](../tests/tools/test_ccusage_shared_candidate.py) | 8 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_ccusage_zcode.py](../tests/tools/test_ccusage_zcode.py) | 1 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_codex_producer.py](../tests/tools/test_codex_producer.py) | 11 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_codex_snapshot_fixture.py](../tests/tools/test_codex_snapshot_fixture.py) | 2 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_dependency_policy.py](../tests/tools/test_dependency_policy.py) | 7 | 9 | Keep | Release checks (AT-43, AT-80, AT-81) |  |
| [tests/tools/test_engineering.py](../tests/tools/test_engineering.py) | 21 | — | Keep | Engineering tooling | sleep |
| [tests/tools/test_native_verifier_pin.py](../tests/tools/test_native_verifier_pin.py) | 5 | — | Keep | Engineering tooling |  |
| [tests/tools/test_package_npm.py](../tests/tools/test_package_npm.py) | 3 | 9 | Keep | Release checks (AT-43, AT-80, AT-81) |  |
| [tests/tools/test_pi_publication.py](../tests/tools/test_pi_publication.py) | 10 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_preview_scanner.py](../tests/tools/test_preview_scanner.py) | 1 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_preview_sidecars.py](../tests/tools/test_preview_sidecars.py) | 5 | 5a | Keep | Scanner build and candidate checks |  |
| [tests/tools/test_provider_readiness.py](../tests/tools/test_provider_readiness.py) | 1 | — | Keep | Engineering tooling | sleep |
| [tests/tools/test_sbom.py](../tests/tools/test_sbom.py) | 3 | 9 | Keep | Release checks (AT-43, AT-80, AT-81) |  |
| [tests/tools/test_storage.py](../tests/tools/test_storage.py) | 17 | — | Keep | Engineering tooling |  |
