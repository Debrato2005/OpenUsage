> Public source copy: raw acceptance evidence remains private. Historical test statements keep their original scope and do not certify this source snapshot.

# SRS clarification record

This is the record of how requirements were read. Entries keep their original date and wording, so "the normative SRS" in an entry means the baseline at that date. [Baseline 3.5](SRS.md) is current.

> **Settled archive:** 57 archived SC entries live verbatim in [archive/srs-clarifications-settled.md](archive/srs-clarifications-settled.md). Append new SC entries newest first below. Look up any ID with `python3 scripts/srs-lookup.py SC-###`.

## Active and standing rules

| ID | Topic | Status |
|---|---|---|
| [SC-073](#sc-073-launch-before-31-december-and-the-largest-history) | Launch before 31 December, and the largest history | Owner decision, 29 December |
| [SC-072](#sc-072-release-evidence-and-platforms) | Private real-log checks and cross-platform performance | Owner direction, 27 December |
| [SC-071](#sc-071-account-and-project-token-breakdowns) | Account and project token breakdowns | Owner priority, 26 December. Live proof pending |
| [SC-025](#sc-025-captured-local-records-and-producer-completion) | Captured local records and producer completion | Implementation reading recorded; SRS unchanged |
| [SC-032](#sc-032-no-app-password-and-no-first-launch-screen) | No app password and no first-launch screen | Owner decision. Adopted in baseline 3.2. OQ-5 covers OU-SRC-008 |
| [SC-041](#sc-041-launch-scope-and-limit-insights) | Launch scope and limit insights | Owner decisions. Adopted in baseline 3.3 |
| [SC-048](#sc-048-observe-only-scope-provider-access-and-test-ownership) | Observe-only scope, provider access and test ownership | Owner decision. Adopted in baseline 3.5. |
| [SC-049](#sc-049-competitive-analysis-and-the-antigravity-rule) | Competitive analysis and the Antigravity rule | Decided by Claude and Astra for the owner, with owner changes. Slices 3b, 4, 5c, 6a, 6b and 8. |
| [SC-052](#sc-052-which-reads-start-the-manual-cooldown) | Which reads start the manual cooldown | SRS reading for review, 22 December 2026 |
| [SC-061](#sc-061-machine-prototype-three-is-the-target-design) | Machine prototype four (superseding three) is the target design | Owner decision, 24 December 2026 (upgraded to Prototype 4 for additional screens). SRS text unchanged and in conflict on Light and System (OU-UI-007). Slices 10a, 6b, 8 and 10b |
| [SC-062](#sc-062-launch-is-tested-with-10-accounts) | Launch is tested with 10 accounts | Owner decision, 24 December 2026. SRS text unchanged and in conflict on the runs at 14, 50 and 100 (AT-137, AT-138, §15). Slice 7 |
| [SC-066](#sc-066-verified-codex-download-offline-freshness-linux-sleepwake-expired-sign-in-10-account-capacity-and-linux-environment) | Verified Codex download, offline freshness, Linux sleep/wake, expired sign-in, 10-account capacity and Linux environment | Test-owner reading, 25 December 2026. Reversible. Slice 7b |
| [SC-067](#sc-067-widgets-tray-panel-icon-only-snooze-test-notification-presentation-mode-and-overview-cards) | Widgets, tray panel, icon-only, snooze, test notification, presentation mode and Overview cards | Test-owner reading, 25 December 2026. Reversible. Slice 6b |
| [SC-068](#sc-068-slice-8-web-acceptance) | Website routes, privacy, periods and Weather | Reversible test-owner readings, 25 December 2026 |
| [SC-069](#sc-069-slice-10b-screen-review) | Final screen review and public preview | Reversible test-owner readings, 25 December 2026 |
| [SC-070](#sc-070-refresh-proof-unpriced-models-and-a-failed-presentation-read) | Refresh proof, unpriced models and a failed presentation read | Reversible test-owner readings, 26 December 2026 |

### Archived SC index

<a id="sc-001-reset-confirmation-with-rapid-new-window-use"></a>[SC-001](archive/srs-clarifications-settled.md#sc-001-reset-confirmation-with-rapid-new-window-use) · <a id="sc-002-interruption-after-restore-commit-and-before-acknowledgment"></a>[SC-002](archive/srs-clarifications-settled.md#sc-002-interruption-after-restore-commit-and-before-acknowledgment) · <a id="sc-003-transient-device-code-challenge-display"></a>[SC-003](archive/srs-clarifications-settled.md#sc-003-transient-device-code-challenge-display) · <a id="sc-004-trusted-companion-preparation-through-add"></a>[SC-004](archive/srs-clarifications-settled.md#sc-004-trusted-companion-preparation-through-add) · <a id="sc-005-browser-callback-isolation-remains-unresolved"></a>[SC-005](archive/srs-clarifications-settled.md#sc-005-browser-callback-isolation-remains-unresolved) · <a id="sc-006-initial-account-snapshot-before-measurements"></a>[SC-006](archive/srs-clarifications-settled.md#sc-006-initial-account-snapshot-before-measurements) · <a id="sc-007-three-primary-pages-with-contextual-account-management"></a>[SC-007](archive/srs-clarifications-settled.md#sc-007-three-primary-pages-with-contextual-account-management) · <a id="sc-008-consumed-lower-thresholds-and-desktop-delivery"></a>[SC-008](archive/srs-clarifications-settled.md#sc-008-consumed-lower-thresholds-and-desktop-delivery) · <a id="sc-009-authentication-required-evidence"></a>[SC-009](archive/srs-clarifications-settled.md#sc-009-authentication-required-evidence) · <a id="sc-010-approved-unverified-selected-profile-activity"></a>[SC-010](archive/srs-clarifications-settled.md#sc-010-approved-unverified-selected-profile-activity) · <a id="sc-011-baseline-30-replaces-baseline-20"></a>[SC-011](archive/srs-clarifications-settled.md#sc-011-baseline-30-replaces-baseline-20) · <a id="sc-012-unknown-freshness-in-summary-marks"></a>[SC-012](archive/srs-clarifications-settled.md#sc-012-unknown-freshness-in-summary-marks) · <a id="sc-013-rich-dashboard-under-section-23"></a>[SC-013](archive/srs-clarifications-settled.md#sc-013-rich-dashboard-under-section-23) · <a id="sc-014-oauth-in-place-of-the-app-password"></a>[SC-014](archive/srs-clarifications-settled.md#sc-014-oauth-in-place-of-the-app-password) · <a id="sc-015-all-accounts-as-overviews-opening-view"></a>[SC-015](archive/srs-clarifications-settled.md#sc-015-all-accounts-as-overviews-opening-view) · <a id="sc-016-leaderboard-and-platforms-in-the-first-release"></a>[SC-016](archive/srs-clarifications-settled.md#sc-016-leaderboard-and-platforms-in-the-first-release) · <a id="sc-017-local-usage-store"></a>[SC-017](archive/srs-clarifications-settled.md#sc-017-local-usage-store) · <a id="sc-018-one-consent-screen-for-local-logs"></a>[SC-018](archive/srs-clarifications-settled.md#sc-018-one-consent-screen-for-local-logs) · <a id="sc-019-local-log-totals-in-cli-json"></a>[SC-019](archive/srs-clarifications-settled.md#sc-019-local-log-totals-in-cli-json) · <a id="sc-020-a-read-only-cli-and-the-wal-index"></a>[SC-020](archive/srs-clarifications-settled.md#sc-020-a-read-only-cli-and-the-wal-index) · <a id="sc-021-sessions-projects-hours-and-reasoning-from-the-pinned-ccusage"></a>[SC-021](archive/srs-clarifications-settled.md#sc-021-sessions-projects-hours-and-reasoning-from-the-pinned-ccusage) · <a id="sc-022-incomplete-metrics-from-the-other-local-tools"></a>[SC-022](archive/srs-clarifications-settled.md#sc-022-incomplete-metrics-from-the-other-local-tools) · <a id="sc-023-copied-amp-usage-in-the-pinned-scanner"></a>[SC-023](archive/srs-clarifications-settled.md#sc-023-copied-amp-usage-in-the-pinned-scanner) · <a id="sc-024-legacy-local-usage-during-grouped-migration"></a>[SC-024](archive/srs-clarifications-settled.md#sc-024-legacy-local-usage-during-grouped-migration) · <a id="sc-026-profile-removal-and-retained-delivery-controls"></a>[SC-026](archive/srs-clarifications-settled.md#sc-026-profile-removal-and-retained-delivery-controls) · <a id="sc-027-section-17-and-current-dtos"></a>[SC-027](archive/srs-clarifications-settled.md#sc-027-section-17-and-current-dtos) · <a id="sc-028-desktop-and-private-website-companion"></a>[SC-028](archive/srs-clarifications-settled.md#sc-028-desktop-and-private-website-companion) · <a id="sc-029-local-deletion-and-public-enrollment"></a>[SC-029](archive/srs-clarifications-settled.md#sc-029-local-deletion-and-public-enrollment) · <a id="sc-030-explicit-public-departure-after-credential-loss"></a>[SC-030](archive/srs-clarifications-settled.md#sc-030-explicit-public-departure-after-credential-loss) · <a id="sc-031-evidence-for-historical-readings"></a>[SC-031](archive/srs-clarifications-settled.md#sc-031-evidence-for-historical-readings) · <a id="sc-033-website-workspace-in-the-first-release"></a>[SC-033](archive/srs-clarifications-settled.md#sc-033-website-workspace-in-the-first-release) · <a id="sc-034-private-sync-architecture"></a>[SC-034](archive/srs-clarifications-settled.md#sc-034-private-sync-architecture) · <a id="sc-035-public-leaderboard-before-joining"></a>[SC-035](archive/srs-clarifications-settled.md#sc-035-public-leaderboard-before-joining) · <a id="sc-036-all-scanner-tools-on-before-at-65"></a>[SC-036](archive/srs-clarifications-settled.md#sc-036-all-scanner-tools-on-before-at-65) · <a id="sc-037-dollars-on-overview-uploads-for-every-tool-and-the-rank-field"></a>[SC-037](archive/srs-clarifications-settled.md#sc-037-dollars-on-overview-uploads-for-every-tool-and-the-rank-field) · <a id="sc-038-workbench-and-website-scope"></a>[SC-038](archive/srs-clarifications-settled.md#sc-038-workbench-and-website-scope) · <a id="sc-039-playful-workbench-and-community-scope"></a>[SC-039](archive/srs-clarifications-settled.md#sc-039-playful-workbench-and-community-scope) · <a id="sc-040-predicted-usage-a-print-for-each-feature-and-a-simpler-overview"></a>[SC-040](archive/srs-clarifications-settled.md#sc-040-predicted-usage-a-print-for-each-feature-and-a-simpler-overview) · <a id="sc-042-several-accounts-per-tool-and-how-tools-sign-in"></a>[SC-042](archive/srs-clarifications-settled.md#sc-042-several-accounts-per-tool-and-how-tools-sign-in) · <a id="sc-043-handoff-complete-documentation"></a>[SC-043](archive/srs-clarifications-settled.md#sc-043-handoff-complete-documentation) · <a id="sc-044-one-requirement-set-in-the-srs"></a>[SC-044](archive/srs-clarifications-settled.md#sc-044-one-requirement-set-in-the-srs) · <a id="sc-045-claude-statusline-hook-default-target"></a>[SC-045](archive/srs-clarifications-settled.md#sc-045-claude-statusline-hook-default-target) · <a id="sc-046-account-capacity-and-monitoring-scope"></a>[SC-046](archive/srs-clarifications-settled.md#sc-046-account-capacity-and-monitoring-scope) · <a id="sc-047-independent-monitoring-and-control-scope"></a>[SC-047](archive/srs-clarifications-settled.md#sc-047-independent-monitoring-and-control-scope) · <a id="sc-050-first-release-deferrals-and-the-competitor-floor"></a>[SC-050](archive/srs-clarifications-settled.md#sc-050-first-release-deferrals-and-the-competitor-floor) · <a id="sc-051-slice-3b-provider-evidence-qwen-route-and-copilot-client"></a><a id="sc-051"></a>[SC-051](archive/srs-clarifications-settled.md#sc-051-slice-3b-provider-evidence-qwen-route-and-copilot-client) · <a id="sc-053-which-days-the-bundled-price-table-covers"></a>[SC-053](archive/srs-clarifications-settled.md#sc-053-which-days-the-bundled-price-table-covers) · <a id="sc-054-when-agents-push"></a>[SC-054](archive/srs-clarifications-settled.md#sc-054-when-agents-push) · <a id="sc-055-automatic-refresh-is-fixed-at-5-minutes"></a>[SC-055](archive/srs-clarifications-settled.md#sc-055-automatic-refresh-is-fixed-at-5-minutes) · <a id="sc-056-personal-usage-weather-and-launch-usability"></a>[SC-056](archive/srs-clarifications-settled.md#sc-056-personal-usage-weather-and-launch-usability) · <a id="sc-057-codex-refreshes-by-itself-after-a-sign-in-and-after-a-restart"></a>[SC-057](archive/srs-clarifications-settled.md#sc-057-codex-refreshes-by-itself-after-a-sign-in-and-after-a-restart) · <a id="sc-058-pace-period-one-prediction-and-weather-votes"></a>[SC-058](archive/srs-clarifications-settled.md#sc-058-pace-period-one-prediction-and-weather-votes) · <a id="sc-059-tokens-per-minute-and-claude-code-activity"></a>[SC-059](archive/srs-clarifications-settled.md#sc-059-tokens-per-minute-and-claude-code-activity) · <a id="sc-060-project-names-consent-and-links"></a>[SC-060](archive/srs-clarifications-settled.md#sc-060-project-names-consent-and-links) · <a id="sc-063-the-background-process-one-instance-and-the-storage-cap"></a>[SC-063](archive/srs-clarifications-settled.md#sc-063-the-background-process-one-instance-and-the-storage-cap) · <a id="sc-064-bar-and-terminal-surfaces-pace-and-scoped-instances"></a>[SC-064](archive/srs-clarifications-settled.md#sc-064-bar-and-terminal-surfaces-pace-and-scoped-instances) · <a id="sc-065-baseline-gaps-compare-layout-restore-export-receipt-count-gitless-runner-and-persistent-pause"></a>[SC-065](archive/srs-clarifications-settled.md#sc-065-baseline-gaps-compare-layout-restore-export-receipt-count-gitless-runner-and-persistent-pause)

Archived sub-anchors: <a id="answers-23-december"></a>[Answers 23 Dec](archive/srs-clarifications-settled.md#answers-23-december) · <a id="december-20-2026--consent-and-evidence-compatibility"></a>[Dec 20 consent](archive/srs-clarifications-settled.md#december-20-2026--consent-and-evidence-compatibility) · <a id="desktop-navigation-and-usage"></a>[Desktop nav](archive/srs-clarifications-settled.md#desktop-navigation-and-usage) · <a id="execution-note"></a>[Execution note](archive/srs-clarifications-settled.md#execution-note).

## SC-073. Launch before 31 December, and the largest history

**Owner decision, 29 December 2026.** OpenUsage launches before 31 December, with no loss of quality or function. This replaces the dates of 27 and 28 December.

**The largest history.** The check with 2.1 million separate readings (about two years of ten accounts, read every five minutes) is not needed for the first launch. AT-53 stands on the run with 2,100,000 limits that passed at `7069a8f4`. Known limit: a check of a backup stops after 60 seconds. By projection from smaller runs, not by a test, ten accounts could reach that within the first year, and three accounts after roughly one to two years. It is work for after the launch.

## SC-072. Release evidence and platforms

**Owner direction, 27 December 2026.** Use real local usage logs to find issues synthetic cases miss. Keep the checks offline, read-only and limited to usage evidence. Do not inspect messages, credentials, cookies or account homes beyond approved log sources. Keep all private data and totals out of Git, reports, screenshots and uploads. Retain synthetic regression coverage. For OU-LOG-024/026 and AT-114/115 compare identical input snapshots, time zones, token types, models and pricing coverage. Distinguish changes during a live scan from mismatches on stable data. Real logs alone cannot establish payer identity or substitute for OU-AUD-006.

Optimize shared code for Linux, Windows and macOS without dropping fidelity or accuracy. Apply §16.1 and OU-NFR-001/002/017/018/021 to matched release workloads on each supported platform. Record OS, architecture, web view, input workload, interaction and startup percentiles, frame stalls, scan overlap, idle CPU, memory measurement method and installed size. Use native measures and disclose differences where PSS is unavailable. Retain keyboard, motion and notification checks. Linux results do not certify WebView2 or macOS WebKit. Keep Windows and macOS labelled previews until real-machine acceptance. The Sunday target changes no acceptance or publication gate.

## SC-071. Account and project token breakdowns

**Owner decision, 26 December 2026.** Build explicitly labelled device estimates by recorded session account, including opted-in projects. OU-LOG-015 and §21 permit local grouping. OU-ID-013 and OQ-1 still forbid using those clues as verified identity or assigning them to connected profiles without proof. Always distinguish estimates and incomplete coverage. No changes to provider sign-in, switching or quota collection. See [account and project breakdowns](identity-contract.md#account-and-project-breakdowns).

Owner priority, 26 December. Monitor multiple connected accounts without switching accounts, routing requests or pooling allowances. Show each account’s reported limits separately from its measured token usage. For an opted-in project, show contributing accounts and their tokens for the selected period, with the reverse project breakdown per account. Count distinct verified accounts and disclose incomplete coverage. Keep unmatched usage visible without guessing. OQ-1, OU-ID-001–013, OU-PROJ-001–004 and SC-048 still apply. Provider terms and live identity evidence are required before enabling a verified claim. See the [identity contract](identity-contract.md#account-and-project-breakdowns).

## SC-070. Refresh proof, unpriced models and a failed presentation read

26 December 2026. Reversible test-owner readings for the [post-10b paths](acceptance-traceability.md#december-26--post-10b-repair-path-table). SRS text unchanged. No owner decision.

1. **Refresh proof (OU-SYNC-017, OU-SYNC-018, AT-108).** The browser seals the request time with the key of its link. The proof is `nonce (12) || AES-256-GCM ciphertext (8) || tag (16)`, as 48 base64url characters without padding.
   - The plaintext is the request time in Unix milliseconds as a big-endian `u64`. The nonce is random for each request.
   - The associated data is `"OURR" || 0x01 || key epoch (big-endian u64) || desktop ID (16 bytes)`. The label keeps it apart from a snapshot, which starts with `OUSN`. The desktop is the scope: a website request always covers all its due accounts and one log scan.
   - `POST /api/desktops/<id>/refresh` takes exactly `{ "proof": "…" }`. As on every other JSON route, a request without `application/json` gets `415` and any other body gets `400`. Both leave the allowance of the minute. `POST …/refresh/claim` returns `{ "requested": true, "proof": "…" }` once, or `{ "requested": false }`. The service checks the form only and cannot check the proof.
   - The desktop runs a request only when its current key opens the proof, the time is recent, and it did not run that proof before, also after a restart. Tests accept 6.5 minutes of age and a clock one minute ahead, and refuse one hour either way. Ten minutes either way fits. A refused request runs nothing, scans nothing and is never reported as `ran`.
   - The existing AEAD in `openusage-storage` and Web Crypto are enough. The change needs no new dependency.
   - **SC-048 corrections.** Four frozen callers sent a refresh without a proof, against OU-SYNC-018: `worker.test.mjs`, `slice8-multipart.test.mjs`, `crates/openusage-sync/src/tests.rs` and `slice8-sync.mjs`. They now send one. No other expectation of these cases changed.
   - A browser can keep an old key beside a new one after a revocation and a new link. It proves with the key of its current session and epoch.
   - A browser that linked before this change holds a key that can only decrypt. It needs a new link. Nothing is hosted yet, so no user is affected.
2. **Unpriced models (OU-STATE-002, OU-COST-001, AT-115).** The queue names `OU-DAT-*`, which the SRS does not have. A sum with no price in it is Not available. A sum with some prices shows the priced part, and the chart says Incomplete. A measured zero stays `$0.00`. Other follows the same rule, so it stays in the list when only unpriced models are in it.
3. **Presentation mode (OU-PROJ-003, SC-067 item 6).** The queue names OU-UI-026, which covers the Overview cards. One failed read of the mode shows no private name in any frame. After a longer failure the names go when the read works again and the person opens another page. What shows during a lasting failure stays open, because the renderer fixtures of earlier slices never answer `load_surfaces` and expect names.

## SC-069. Slice 10b screen review

25 December 2026. Reversible test-owner readings for the [10b paths](acceptance-traceability.md#december-25--slice-10b-path-table). No new owner decision.

- AT-85 covers displayed measures, including preview totals. Dates, version identifiers and controls are labels or inputs. The existing 48-character short-line check extends to account, standing and preview facts. Escape from a measure returns to that measure without changing consent. The Shown list includes active days.
- Prototype 4’s profile picture needs daily data. The current Rust preview sums upload rows and discards the breakdown. Supply `preview.days` and `preview.windowEnd` together or omit both. The inclusive axis runs from 29 calendar days before windowEnd through windowEnd, the UTC date of the Rust snapshot, independent of lastActive and the renderer clock. Aggregate identical upload dates without shifting pinned local dates. If some dates fall outside the axis, omit both fields and keep the full aggregate. Each day has exactly `{ date, totalTokens }` as ISO date and unsigned decimal strings, distinct and ascending. Counts sum to the preview total, `activeDays` matches the positive-token day count while `preview.days` retains every measured zero row (so `activeDays` may be smaller than `preview.days.length`; reconciled 26 Dec 2026 in Audit Wave 2 so zero-only users stay out of public/own Rank where frozen clients require `activeDays >= 1` while leagues and profiles show `activeDays: 0`), and the final date matches lastActive. Preserve exact counts, including zero. Show missing dates as Not available in an accessible chronological table (ISO date text or a time element). Without the array, keep the aggregate preview without a chart. This is a local IPC extension, with no extra upload or provider read. The build must supply real aggregates and validate the contract. The renderer fixture alone cannot prove that integration.
- SC-048 correction for re-freeze review. The frozen Slice 8 native field list rejected any daily breakdown. Keep its exact allow-list with the two new fields and verify both commands against the seeded 5,000 and 7,500 tokens. No website or upload fields change.
- Versions uses the candidate commit (at least seven hex digits), the patched version from the scanner manifest and the schema of the running workspace. Keep this separately runnable for Slice 9, which owns the final build comparison. SC-061 dark-only launch and owner visual review stand.

## SC-068. Slice 8 web acceptance

December 25, 2026. Reversible test-owner readings for [the web paths](acceptance-traceability.md#december-25--slice-8-web-path-table).

- Keep the existing page URLs. Use the Accounts view for Weather and keyboard-operable provider, plan and window selectors. Reading a public group needs no voting grant. Friends use the private Leagues view. Website pace visibility is local to this browser, with independent checkboxes for state, even-pace mark and projection.
- AT-134 has two existing comparisons. Use Today and 7 days for the desktop and card fixture. Keep the Monday-through-today comparison in the native journey. A reset time alone leaves the last percentage stale and suppresses live pace.
- Public usage counts and opted-in GitHub logins are public. Credentials, private aliases and raw account identifiers are not. The published service contact is distinct from a user's email. Check retention and deletion in Privacy, service scope and moderation in Terms and both links on public pages.
- SC-061 visual judgment stays with the owner. These checks cover behavior, content, keyboard and fit. No landing-page choice or new sign-in flow is implied.

## SC-067. Widgets, tray panel, icon-only, snooze, test notification, presentation mode and Overview cards

**Test-owner reading, 25 December 2026.** Slice 6b covers the remaining compact-surface, widget, tray, icon-only, notification snooze/test, presentation-mode and Overview card-layout rules (`OU-PORT-003`–`006`, `OU-UI-024`, `OU-UI-026`, `OU-PROJ-001`–`004`, `OU-FLEET-003`, `OU-ALERT-010`, `OU-ALERT-020`–`021`, `OU-ACC-006`–`007`, `SC-049`, `SC-050` items 6–8, and `AT-151` widget/tray/icon parts; Slice 6a bar tests stay untouched). The owner did not choose these test-level details, and each stays reversible.

1. **First-release compact-surface rules (`OU-PORT-005`, `SC-050` item 8).**
   - Tray menu (`Rendered::menu()` and D-Bus `com.canonical.dbusmenu`): keeps `Open panel`, limit reading lines, `Open dashboard`, monitoring status line, and `Quit OpenUsage`. Contains **no** `Refresh now` item and **no** account controls (sign-in, add, remove, switch, pause, resume).
   - Tray panel (`desktop/panel.html`) and floating widget (`desktop/panel.html?surface=widget&instance=<ID>`): readings only — **no** `Refresh now` button and **no** account controls. Footer keeps `Open dashboard` so sign-in, offline recovery, folder permissions, and exports remain reachable without a shell.
   - `desktop/src-tauri/capabilities/` must grant an **exact read-only allow-list** for every capability covering `"panel"` or `"widget"` (no account, login, mutation, or refresh commands): `allow-load-tray`, `allow-load-surfaces`, `allow-tray-action` (with `refresh` refused/removed for compact surfaces), `allow-load-surface-preview`.
   - **Pre-existing conflict reconciled in Step 3 (`SC-048`, `SC-050` item 8):** `tests/native/tray-journey.mjs:109` is updated in its own separate commit (pending reviewer sign-off before re-freezing) to assert `Refresh now` is absent while keeping the rest of that line.
2. **Floating standalone widget, tray panel, icon-only mode and window placement (`OU-PORT-003`, `OU-PORT-004`, `OU-PORT-006`, `OU-UI-024`, `AT-151`).**
   - Launch flags: `openusage-desktop --widget` (default widget instance) and `openusage-desktop --widget --instance <ID>` (`[a-z0-9][a-z0-9_-]{0,31}`), `openusage-desktop --panel`, and `openusage-desktop --background`. Starting any surface opens no forced dashboard and starts no second collector (`instance.lock`). If `--instance <ID>` is missing or fails `[a-z0-9][a-z0-9_-]{0,31}` (for example `../x`), `Request::from_args` ignores the invalid id and falls back to the default `--widget` request (equal to `--widget`, never creating an instance for that id and never forcing the dashboard open). `save_surface_preferences` rejects invalid ids with an error.
   - Neither the tray panel nor the floating widget sets `always_on_top(true)` (`SRS §0.10`, `OU-PORT-004`). The floating widget is **resizable** (`resizable(true)`), titled `OpenUsage widget` (or `OpenUsage widget — <name>`), and recovers off-screen saved bounds into the visible monitor work area when a display shrinks or unplugs.
   - Icon-only mode (`tray.preferences.label = false`) clears `XAyatanaLabel` (`""`) while keeping the grayscale-distinct ring icon (`>= 50%` solid arc, `20..50%` bottom tick, `< 20%` centre dot, marked dashed arc) and default summary/actions in the menu.
   - Closing any surface destroys its web view helper cleanly. Losing the tray host leaves a reachable fallback (`openusage-desktop` opens the dashboard, no stranded hidden process); reconnecting recovers the tray. `Quit OpenUsage` stops monitoring and exits `0`.
3. **Per-surface configuration (`surfaces.v1.json`), IPC and `tray.v1.json` compatibility (`OU-PORT-003`, `OU-PORT-006`, `SC-049`).**
   - `tray.v1.json` remains unchanged and compatible with Slice 6a. Rich compact-surface settings live in private `surfaces.v1.json` (mode `0o600`, `O_NOFOLLOW` symlink refusal, UID check, max 64 KiB, atomic rename).
   - Each surface (`"panel"` plus zero or more `"widget"` instances) stores: `id`, `kind`, `name`, `enabled`, `scope` (`profiles`, `providers`, `limits`), `metrics` (`showPercent`, `showReset`, `showTools`, `showAge`), `order`, `hidden`, `direction` (`"remaining" | "used"` — low thresholds always evaluate remaining quota), `density` (`"compact" | "comfortable"`), `view` (`"compact" | "expanded"`), `columns` (`1 | 2`), `pageSize` (includes `4`, `6`, `8`, `12`, `16`), `cycleEnabled`, `cycleSeconds` (`5..=300`, default `15`), `paceState`, `paceMark`, `paceProjection` (each default `true`), `accent` (`"neutral" | "amber"` — matte amber, no gloss, no green), `monitor`, and `bounds`.
   - **Panel `order`/`hidden` precedence and `tray.v1.json` carry-over (consistent with `tests/native/tray-journey.mjs:121-144`):** `tray.v1.json` is the single authoritative store for the `"panel"` surface's `order` and `hidden` limits (as well as `enabled`, `icon`, `label`, `tools`, and `refreshSeconds`). When `surfaces.v1.json` has no saved `"panel"` entry (including upgrades from existing `tray.v1.json` files), `load_surfaces` projects `tray.v1.json`'s `order` and `hidden` into `"panel"`. Changes saved via `save_tray_preferences` take effect immediately in the panel and appear in `load_surfaces`; changes saved via `save_surface_preferences` for `id: "panel"` write `order` and `hidden` through to `tray.v1.json` while keeping panel-only fields in `surfaces.v1.json`; `reset_surface_preferences({ id: "panel" })` resets `tools` to `true` and clears `order` and `hidden` in `tray.v1.json` while keeping `enabled`, `icon`, `label`, and `refreshSeconds` (reconciled 26 Dec 2026 in Audit Wave 2; frozen `slice6b-surfaces.mjs` remains green). Standalone `"widget"` instances keep independent `order` and `hidden` in `surfaces.v1.json` and never modify `tray.v1.json`.
   - **Open owner question — `OU-PORT-003` `period` and `thresholds` (test-owner reading, reversible):** `OU-PORT-003` asks to let users select `period` and `thresholds` from `OU-ALERT-001` as well as metrics, density, order, and direction, and `SC-050` does not defer them. Slice 6b does not duplicate those fields inside `surfaces.v1.json`: `OU-ALERT-001` thresholds (`80%`, `90%`, `100%` used) are configured globally with per-profile overrides in `Settings → Notifications` (`NotificationPreferences.usage`), and quota surfaces show live provider windows (`5h`, `7d`, etc.) selected via `scope.limits` (historical reporting periods live on Overview/Usage; compact `tray.tools` shows today's tokens only). Confirm whether `period` and per-surface visual alert thresholds should stay there or move into `surfaces.v1.json`.
   - **Open owner question — `OU-PORT-006` "Hide private identifiers from public panel text by default" (test-owner reading, reversible):** Slice 6b treats the local desktop tray menu, tray panel, and desktop widget as private local surfaces that display account labels by default (consistent with frozen `tests/native/tray-journey.mjs:107-108` and `slice6b-surfaces.mjs` step 3), while **public** panel/shared text (leaderboard, share cards, published snapshots) hides private identifiers by default. On local compact surfaces and notifications, email/path/credential-shaped account labels, consented project names, and compact amounts are hidden whenever presentation mode (`set_presentation_mode`) is on (item 6). Confirm if local tray/widget panels should also mask those identifiers with presentation mode off (which would require reconciling `tray-journey.mjs` and `slice6b-surfaces.mjs`).
   - **Dark-only rule (`SC-061` item 5):** Settings shows no Light/System theme switcher at launch and leaves any saved `theme` value untouched.
   - IPC commands: `load_surfaces`, `save_surface_preferences`, `remove_surface_instance` (refuses `"panel"`, preserves accounts/history/permissions/other instances), `reset_surface_preferences` (resets only that surface's layout, preserving history/consent/provider settings/other instances), `load_surface_preview` (`state: "low" | "stale" | "missing" | "sign_in_needed"`, synthetic `sample: true`, zero real data or DB access), `set_presentation_mode`, `load_overview_layout`, `save_overview_layout`.
   - **Compact roster and page cycling (`OU-FLEET-003`, `SC-050` item 7, `SC-062`):** provider groups (`[data-surface-provider]`), separate limit rows (`[data-surface-row]`, one per visible limit so 9 accounts × 2 limits = 18 rows exercises page sizes `12` and `16` without exceeding `SC-062`'s 10-account ceiling), visible **matching and total** counts (`[data-surface-count]`, e.g., `18 of 18` unfiltered and `10 of 18` filtered), reflow between compact/expanded and 1/2 columns without losing rows (union across all pages equals full matching roster with zero duplicates), and automatic page cycling paused on focus, interaction, hidden window (`document.hidden` and `document.visibilityState`), `prefers-reduced-motion: reduce`, and active sign-in.
   - **Surface preview (`SC-049`):** inside `[data-surface-preview]`, renders sample row(s) marked `[data-preview-row]` (separate from the `[data-preview-state]` selector buttons) for `low` (`8%`), `stale` (`[data-mark="stale"]` with `Stale`), `missing` (`Not available`, never `0%`), and `sign_in_needed` (`Sign-in needed`), labeled `"Sample preview"` without real account or log data (even when real accounts exist in the workspace).
   - **Pace (`SC-049`, `OU-FLEET-003`):** both `load_tray` and `load_surfaces` carry `pace: { state, evenPaceBp, rateBpPerHour, projectedUsedBp }` from `openusage_storage::pace::window_pace` (`Fast burn`, `On pace`, `Idle`; omitted when `not_available`). Independent `paceState`, `paceMark`, and `paceProjection` toggles control each element. Predictions never drive alerts.
4. **Plasma 6 desktop and panel widget (`OU-PORT-001`, `OU-PORT-004`–`006`, `SC-049`, `SC-050`).**
   - Packaged at `packaging/plasma/app.openusage.widget/` (`metadata.json` with `KPlugin.Id: "app.openusage.widget"`, `X-Plasma-API-Minimum-Version: "6.0"`, `KPackageStructure: "Plasma/Applet"`, `contents/ui/main.qml`, `contents/ui/configGeneral.qml`, `contents/config/main.xml`, `contents/config/config.qml`).
   - Provides `compactRepresentation` (panel) and `fullRepresentation` (desktop/popup); reads `openusage status --json` read-only with no network, credentials, writes, account controls, or refresh button; configures scope, direction, density, columns, page size (including `12` and `16`), cycling, pace toggles, refresh interval, and presentation mode; respects `Kirigami.Theme` contrast, scaling, and reduced motion. `docs/install.md` documents install/remove while preserving unrelated Plasma settings.
5. **Notification snooze and test button (`SC-049`, `OU-ALERT-010`, `OU-ALERT-020`, `OU-ALERT-021`).**
   - IPC: `load_notification_snooze` → `{ snoozeUntilUtc: string | null }`, `set_notification_snooze({ duration: "30m" | "1h" | "2h" | "4h" | "morning" | "off" })`, `send_test_notification` → `{ outcome: "accepted" | "unavailable" | "rejected" | "uncertain" }`.
   - `morning` resolves to the next `quietEnd` in `reset.timeZone` when quiet hours are enabled, or next `08:00` local time when quiet hours are disabled (persisted across restart). `[data-snooze-status]` renders **only** the active snooze state (the local expiry time when `snoozeUntilUtc` is non-null, and empty text `""` when snooze is `off`/inactive), separate from the quiet-hours range dial.
   - Alerts evaluated/queued while `now < snoozeUntilUtc` are recorded as `suppressed`, never sent to D-Bus, and **never** replayed after snooze expires. New alerts after expiry dispatch normally. Quiet hours remain independent (`OU-ALERT-010`). Surfaces always show current live state during snooze.
   - `"Send test notification"` (`[data-send-test-notification]`) submits through `NotificationSink` (bypassing snooze/quiet hours as an explicit user check) and reports the actual OS outcome without stalling when the notification service is unavailable or claiming the user saw it.
6. **Projects presentation mode (`OU-PROJ-001`–`004`, `WB-04`, `AT-142`, `AT-151`).**
   - Toggled via `set_presentation_mode` (`[data-presentation-mode]`). When on, consented project aliases are masked (e.g., `Hidden project` / `Project 1`) across Overview (`[data-side="projects"]`, Projects table, charts, labels, `aria-label`, `title`, sr-only tables) while exact totals, shares, estimates, `Unknown project`, and `projects + Unknown == total` stay unchanged (`OU-PROJ-004`).
   - Compact surfaces (tray menu, tray panel, floating widget, Plasma widget), previews, and notifications (`OU-PROJ-003`, `WB-04`) hide consented project names, email/path/credential-shaped account labels, **and dollar/token amounts** (such as today's tool token counts and cost strings) when presentation mode is on. Turning it on never alters consent switches or deletes saved names; turning it off restores aliases immediately.
   - **Open owner question (reversible):** `WB-04` (draft) hides amounts on widgets, panel, tray, previews, and notifications, while `OU-PROJ-004` keeps totals on Overview. Slice 6b takes the stricter reading (hiding amounts on compact surfaces, previews, and notifications while keeping Overview totals intact). The owner may choose to keep compact-surface amounts visible during presentation mode later.
7. **Overview card layout (`OU-UI-026`).**
   - `"Customize layout"` (`[data-overview-layout-open]`) lets the user reorder, hide, and reset Overview summary cards (`tokens`, `value`, `model`, `days`, `streak`, `busiest`, `cache`, `left`) and side cards (`models`, `projects`, `left`), persisted across reload via `load_overview_layout` / `save_overview_layout`. Reset preserves saved usage, accounts, and consent. Marks (`Stale`, `Incomplete`, `Reset due`), `Not available`, and errors remain visible on every shown card.
8. **Export cross-reference (`AT-151`, `SC-050` item 8).**
   - Compact surfaces carry no export controls; local CSV/JSON export and cancel-leaves-no-file live in the dashboard reachable via `Open dashboard`, covered by Slice 6c (`crates/openusage-cli/tests/slice6c_export_mcp.rs`, `tests/native/export-mcp.mjs`).

## SC-066. Verified Codex download, offline freshness, Linux sleep/wake, expired sign-in, 10-account capacity and Linux environment

**Test-owner reading, 25 December 2026.** Slice 7b covers the remaining non-UI parts of Slice 7 on Linux without UI or styling edits (`AT-44`, `AT-29`, `AT-30`, `AT-81`, `AT-137` at 10→11 profiles per [SC-062](#sc-062-launch-is-tested-with-10-accounts), and the remaining parts of `AT-127`; Windows and macOS suspend clocks stay deferred per [SC-050](archive/srs-clarifications-settled.md#sc-050-first-release-deferrals-and-the-competitor-floor) #11, and `AT-52` / `AT-125` release budgets remain covered by `idle-budget.mjs` and `background.mjs`). The owner did not choose these test-level details, and each stays reversible.

1. **Verified Codex companion download (`OU-DIST-003`, `OU-PROTO-004`, `OU-PROTO-005`, `OU-PLAT-008`, `OU-NFR-002`, `AT-81`).**
   - Resolution order: bundled `openusage-codex` beside the desktop binary (covered by existing tests), then a qualified installed `codex` on `PATH` (used directly with zero download requests, binary untouched, nothing written under `XDG_DATA_HOME`), then verified download of the pinned `.tar.gz` into private `0o700` directories under `XDG_DATA_HOME`.
   - Only a person's explicit connect action (`prepare_provider_connection`) may download; `prepare_saved_connections` at launch never downloads. Under `native-test`, when `OPENUSAGE_NATIVE_CODEX_RELEASE_URL` is unset, `prepare_provider_connection` sends zero HTTP or proxy `CONNECT` requests and fails immediately (so CI journeys that add a Codex account never contact GitHub).
   - The downloader follows the release URL's `302` redirect to the asset host (HTTPS GitHub release hosts only in production; same loopback host under `native-test`), handles archives up to the manifest byte limit (tested with a ≥8 MiB incompressible `.tar.gz`), and does not hold the workspace lock during network I/O so `list_profiles` and `load_tray` remain responsive mid-download.
   - Both the downloaded `.tar.gz` archive SHA-256 and the extracted executable (`codex-x86_64-unknown-linux-musl`) SHA-256 are verified independently before installation. No-network, 302→404/503, interrupted/truncated stream, corrupt archive digest, mismatched executable digest, and symlink archive member failures all fail cleanly, leave zero partial/temp files in `XDG_DATA_HOME`, never execute or modify an unverified `codex` decoy on `PATH`, and offer `Retry connection` in the Accounts UI.
   - Retrying once the pinned release is available downloads once (one archive delivery), installs atomically (no leftover `.tmp`/`.part`), completes sign-in and quota collection, and reuses the installed companion across restart with zero second delivery. If the installed companion is later tampered with on disk, it is never executed and `prepare_provider_connection` replaces it with one fresh verified download.
   - `native-test` test interface (ignored in production builds without `native-test`): `OPENUSAGE_NATIVE_CODEX_RELEASE_URL` (loopback `http://127.0.0.1:` only), `OPENUSAGE_NATIVE_CODEX_ARCHIVE_SHA256`, and `OPENUSAGE_NATIVE_CODEX_EXECUTABLE_SHA256` (64 lowercase hex characters). `ExecutableApproval.sourceUrl` keeps the official HTTPS release URL so `desktop/src/contracts.ts` stays strict without weakening `isProviderSource`.
2. **Offline freshness and backoff (`OU-DATA-024`, `OU-STATE-009`, `OU-MON-012`, `OU-NFR-006`, `AT-44`).**
   - When a scheduled HTTP adapter fails with a transport/network error (not `TooLarge` or `InvalidTarget`), the profile transitions to `ProfileConnectionState::Offline`, retains prior accepted quota and balance (`observedAtUtc` and `entries`) unchanged, and enters backoff suppressing immediate manual retries.
   - While a profile is `Offline`, any valid saved reading (`observed_at_utc <= now`) is labeled `Stale` (`"stale"`) regardless of age (both in-session and after restart) across desktop IPC (`load_profile_quota`, `load_profile_activity` summary and daily buckets), desktop UI, tray (`load_tray`), and every CLI surface (`status --json`, `status`, `statusline`, `widget`, `widget --waybar`), suppressing live pace (`state: "not_available"`, `projectedUsedBp: null`). Clock-skew future timestamps (`observed_at_utc > now`) stay `"unknown"`.
   - **Open gaps for `OU-DATA-024`:** Codex, Claude and Gemini accounts currently become `Stale` by elapsed age only (never transitioning to `Offline` on network loss), because their provider CLIs/app-server do not report a separate network-offline error today. In addition, the "Reported balance" card on Overview does not yet show a `Stale` label (belongs to the UI lane).
   - Marking non-offline connection failures (`auth`, `unauthorized`, `unsupported`, `error`) as `"stale"` applies to MCP (`mcp.rs`) and desktop tray/surfaces (`tray_summary.rs`), whereas frozen CLI `status`/`statusline`/`widget` tests (`status.rs`, `slice6a_bars.rs`) keep `quota.state == "current"` for non-offline connection failures (reconciled 26 Dec 2026 in Audit Wave 2).
- `Offline` accounts remain scheduled across app restart so coming back online transitions them back to `Connected` and `fresh`/`current`.
   - Older frozen tests `crates/openusage-cli/src/status.rs::offline_commands_show_connection_and_last_observation_without_writes` and `crates/openusage-cli/tests/slice6a_bars.rs::history_warned_pace_agrees_with_desktop_sc058` are updated to enforce this `OU-DATA-024` rule (`slice6a_bars.rs` preserves its non-live `On pace` + connection-label check on `ProfileConnectionState::Error` and adds a third `Offline` profile asserting `stale` + `not_available`).
   - Under `native-test`, `load_tray`, `create_subscription`, `load_profile_activity`, and notification dispatch evaluate against `Workspace::wall_time()` rather than host wall clock.
3. **Sleep and wake on Linux (`AT-44`, `OU-MON-013`, `OU-MON-014`, `OU-PROC-013`, `OU-NFR-005`, `OU-ALERT-014`, `OU-ALERT-015`).**
   - After a 3-hour sleep gap (36 missed 5-minute intervals), the scheduler triggers at most 1 catch-up read per eligible connected account, 0 for paused/archived/expired accounts, respects ≥2-second same-provider spacing, sends zero replay burst before the next 5-minute cycle, and dispatches an overdue subscription renewal reminder once on wake.
   - A subsequent offline wake keeps saved readings intact and `Stale` without repeating the renewal reminder (`OU-ALERT-015`); a later online restart reads once per eligible account and does not repeat the reminder (`OU-ALERT-013`).
4. **Expired sign-in (`OU-MON-011`, `OU-ALERT-007`, `OU-ALERT-013`, `OU-NFR-006`, `AT-29`, `AT-30`).**
   - A 401/expired-auth response transitions the profile to `authentication_required`, pauses polling (`issue: "sign_in_required"`, `nextReadInSeconds: null`), keeps prior accepted quota intact, records one `authentication_required` alert in `load_alert_history`, and delivers one D-Bus notification when authentication alerts are enabled.
   - Repeated intervals, manual refresh, and app restart send zero requests for the expired account and do not duplicate the alert while healthy accounts continue polling normally. Reconnecting replaces the expired credential cleanly (including in Linux Secret Service), returns to `connected` / `running`, saves a fresh reading, and resumes 5-minute polling.
5. **Remaining AT-127 Linux environment rules (`OU-PLAT-011`, `OU-PLAT-012`, `OU-REL-010`) and 10→11 account capacity and speed (`AT-137`, `OU-CAP-001`–`007`, `OU-NFR-002`, `OU-NFR-019`, `SC-062`).**
   - Desktop and CLI writes land strictly under `XDG_DATA_HOME` / `XDG_CONFIG_HOME` with zero OpenUsage files in an isolated `HOME`, and neither OpenUsage nor its local-log scanner holds any D-Bus (`ScreenSaver`, `PowerManagement.Inhibit`, `SessionManager`) or `systemd-inhibit` sleep inhibitor.
   - Under `native-test`, `OPENUSAGE_NATIVE_GPU_ROOT` redirects Linux Wayland GPU/DRI detection (`dev/nvidia0`, `sys/module/nvidia`, `sys/class/drm/*/device/vendor`, `dev/dri/renderD*`) so real-binary runs verify NVIDIA without positive import evidence and missing/broken DMA-BUF render nodes automatically set `WEBKIT_DISABLE_DMABUF_RENDERER=1` on `WebKitWebProcess` while rendering content cleanly, healthy non-NVIDIA DRI leaves it unset, and an explicit `WEBKIT_DISABLE_DMABUF_RENDERER=0` override is respected.
   - [Wayland repair, 26 December](../tests/native/wayland-hybrid.md). A successful import on the usable active device leaves WebKit defaults intact, including NVIDIA alone. Failed import on any GPU forces fallback. Preserve explicit choices and reconsider automatic fallback when reopening. The 2 s probe bound, unknown-vendor fallback and relative timing margin are reversible engineering choices pending production evidence.
   - Ten active accounts across two plans add an 11th (never exceeding 11 per `SC-062`), display no "maximum 10" text on Overview, Accounts or Settings, survive archive/reactivate and backup/restore/restart reaching the 11th in Compare and Accounts, switch across 100 real `[data-account-row]` selections in ≤200 ms p95 (`OU-NFR-002`, timed until that account's inspector is the sole visible inspector showing its saved percentage), and complete 100 CLI `statusline` runs in ≤200 ms p95 (`OU-NFR-019`).

## SC-062. Launch is tested with 10 accounts

**Owner decision, 24 December 2026.** Before launch, account capacity and speed are tested with 10 accounts. The runs with 14, 50 and 100 accounts in AT-137, AT-138 and §15 move to a later update, because they take long.

- The app still has no account limit (OU-CAP-001 to OU-CAP-006). Adding the eleventh account works, and nothing in the app or its texts names a maximum.
- Existing tests stay as they are, also the ones that already use more accounts. Write no new ones above 11 accounts.
- Until the later runs pass, do not claim a tested number above 10 in the app, the website or the release notes.

## SC-061. Machine prototype three is the target design

### Prototype 4 screen acceptance

**Owner decision, 29 December 2026.** The owner does not approve each screen. The design thread judges it against Prototype 4 with the same real data, and uses its own taste where the prototype has nothing ([how](design-requirements.md#how-a-screen-is-judged)). This replaces every sentence below that waits for the owner's approval of a screen. Publishing still needs the owner.

**Owner decision, 26 December 2026.** Port the implementation from private `.tools/machine-prototypes/source-4` using `machine-prototype-4.html` as the rendered reference. Reuse the CSS, board drawing, key scales, colours, labels, spacing and motion with real app integrations. Keep all original files, personal totals and captures out of Git and uploads. Never redraw from screenshots. This order supersedes earlier builder choices and the audit numbering.

1. Settings opens on General. Switches apply immediately without Save buttons. Include low and very-low alert sliders and live tray, panel and widget previews.
2. Share Story includes all 24 designs, Customize, themes, colours and Shuffle. The rose window card below follows this port.
3. Days uses the reference 10M key scale and colours. A day opens its 24 hours.
4. Left uses full-size boards without the extra strip.
5. Accounts uses thick limit bars with pace marks and switches in place of links and folds.
6. Rank and leagues show the user's row in tool colours, Everyone and Week so far charts.
7. Clock, Week and Year include Models alongside tools and tokens.
8. Cover every dialog and state behind New screens through its real entry point.
9. Website home opens with the reference headline, large board and leaderboard.

Work on one screen at a time. At 1440×900, 1280×800 and 390×844, capture both versions side by side locally with identical synthetic data and state. Check presses, transitions and arrow keys. Record every visual difference and fix it unless a named SRS requirement mandates it. No extra badges, tabs, buttons or text. Preserve sharpness, keys and charts. Show the owner the pairs and wait for explicit approval before completion or advancing. On any frozen conflict, report the SRS ID and reproducer to the test owner under SC-048. Leave frozen tests untouched.

**Owner decision, 27 December 2026: the rose window card.** Add this card to Share Story after the Prototype 4 port of that screen. The app and prototypes one to five do not have it yet. The reference is `.tools/machine-prototypes/share-cards/rose-window`: finished pictures in `cards`, and the source in `src/plates`, where `node rig.mjs rose 200 '' '{"days":30,"light":"gold"}'` draws one. Its numbers match real usage, so never commit or upload the folder or its pictures.

- Reversible reading: it replaces the Relic art, which the owner rejected, and keeps that neutral name. The count stays at 24.
- Each window light is one day, or one week in the 90-day and 365-day views. Idle days are walled up in stone. Missing days need their own look (OU-SHARE-004).
- People can change the period, the light (gold, moonlight or ember), the facts, and the OpenUsage name and link.
- Open: one card takes 6 to 11 seconds on the owner's graphics card. The build needs a way to draw it on the low-end target below, and the owner compares the result with the reference.
- The owner approves each further themed card separately.

**Owner performance target, 26 December 2026.** Design for 4 GB of total system RAM, an older low-end laptop CPU (roughly seventh-generation Intel class as an example), and no dedicated GPU. Exercise integrated graphics and a separate software-rendered path with hardware acceleration unavailable. Preserve Prototype 4 motion, fidelity and functionality. Keep the existing SRS performance and resource budgets. Compare like workloads on the release desktop and laptop web, and independently check mobile web on slower Android and iPhone devices. Record hardware, rendering backend, memory pressure, input latency, frame stalls and time to usable content. Label simulated results. An app-only memory cap cannot certify a 4 GB system. This is a design target pending real-device evidence. Prioritize up to 10 accounts on that laptop. Target smooth 60 FPS with full Prototype 4 motion on a 60 Hz display. Record frame-time percentiles, missed frames and worst stalls during startup, navigation and refresh. Minimize open-idle memory toward 100 MB across the whole process tree, including web views, as a stretch goal. Keep the 200 MiB peak PSS ceiling, 30 MiB tray ceiling and separate 14/50/100-account scale checks. Measure active peaks separately.

**Owner correction, 26 December 2026.** Prototype 4 HTML is the baseline for every screen, interaction, animation and response time. The owner rejected the delivered Settings experience and reported wider mismatches. The reversible Slice 10a builder choices below do not establish acceptance. Settings opens to General with section navigation as in Prototype 4 (`source-4/pages.js`, `set2.js`). Preserve useful search and required actions without substituting a tile landing page. Check the full screen inventory including additional screens, Days and exported share cards against the rendered reference. Record any concrete conflict with an SRS requirement or frozen test for the test owner and independent reviewer. Only the owner approves visual parity.

**Owner decision, 24 December 2026 (upgraded to Prototype 4 on 24 December, 21:47 IST).** Machine prototype four (superseding prototype three, adding the additional new screens) becomes the look and feel of the desktop app and the website, until the owner says otherwise. It replaces the matte noir rule, the 29 November baseline, the 1 December Rank reference and the colours in the design documents. Functions, data rules, privacy and required words stay with the SRS. The owner approved the order after a consultation with Opus 5.5, which stood in for Astra.

**Reference.** `.tools/machine-prototypes/machine-prototype-4.html`, SHA-256 `b9b271c2fe126401e6337387a93db8d069c7b2f7b8deb8649adfe2656eeb08c4`, with its modular source in `.tools/machine-prototypes/source-4` (read `source-4/*` directly, never the 780 KB bundled HTML). Supersedes `machine-prototype-3.html` (`0896a63f2c0da380323475f592ffb73231f300776ac4e5868e0246d05df0c8c1`, `source-3`). These files exist only on the owner's computer. Their 30-day totals match real usage, so never commit or upload the files, their sources or screenshots of them. A copy for comparisons uses synthetic numbers. When the owner approves a newer copy, add its hash here. Share cards change separately and do not hold up a slice.

1. **Same look and feel.** Match the colours, textures, glow, dark keys, fonts, spacing, key movement, the wipe between views, the press of every button and key, and the desktop and phone layouts. A control that the prototype lacks uses its parts and feels at least as good. Accepted differences are the numbers and small differences in text between systems. Entries that Waybar, tmux, GNOME or Plasma draw can only come close.
2. **Its features count too.** Options that only the prototype has, such as Forecast, are part of the page that shows them. They use the accepted data rules, for example one prediction (SC-056, SC-058). An account's lifetime tokens, peak day and streak appear only when its provider reports them.
3. **One set of parts, built once in 3 steps (owner, 25 December).** Desktop and website use the same components, colours and drawing code. Slice 10a runs in **three steps** on **`claude-opus-5-6` (`effort: xhigh`)**: (1) 10a-1 shared tokens, textures, key-style buttons/tabs/displays, dialogs, shared states and faster start; (2) 10a-2 **all shared Prototype 4 hardware pieces built once** (framed metal key board with rivets/ticks/unlit dark keys/glowing keycaps/press & wipe motion, segmented LED bars, rotary dials, dark amber displays, play button & coloured year scrubber, recessed panels) plus complete Overview (all 10 views, motion, desktop + phone); (3) 10a-3 Accounts, Rank, Settings, sign-in and restore assembled directly from those shared pieces. Every 10a build lifts exact CSS measurements, gradients, bevels, glows, textures and motion directly from `.tools/machine-prototypes/source-4/*` and checks side-by-side synthetic screenshots against Prototype 4 before handing off to review.
4. **Fast without cuts.** Full sharpness, every key and every chart stay, also on a weak phone. Code and pages that nobody has opened yet may load later.
5. **Dark only at launch (OU-UI-007).** Light and System come after launch. Show no Appearance choice until Light exists, and leave a saved choice untouched. Give colours, textures and shadows names, so that Light can be added without rebuilding a screen.
6. **Accessibility stays.** Text contrast, keyboard use, visible focus, reduced motion and exact values beside the canvas follow the SRS.
7. **Additional screens — no "New screens" demo button (owner, 25 December).** Prototype 4 includes designs for the additional screens below inside its sidebar `"New screens"` demo showcase button. **Never copy the `"New screens"` button or showcase drawer into the real desktop app or website.** Those screens are real product screens and must live in their natural places and states (e.g., Add account / Archived / Expired in Accounts; Leagues / Head-to-head / GitHub join in Rank; Backup / Restore / Export / Alert history / QR link / Stop all sharing in Settings; Fingerprint / Records / Compare / Plans / Weather / Work blocks / Projects in Overview; Starting / Loading / First run / Error / Recovery triggered automatically by real app state). For any screen still lacking a Prototype 4 design, keep its present layout with the new shared parts and name it in the reply to the owner. This never stops the chain.

**Screens without a design, in the order needed.** Compared with the prototype source on 24 December. Where the prototype only shows a short message, the step counts as missing.

| Part | Screens |
|---|---|
| Shared | Starting, loading and failed start. Marks for Stale, Incomplete, Unverified and the other states. Errors that stay. First run without accounts. Recovery. Questions before remove, sign out, unlink, leave and delete. |
| Overview | Fingerprint and Records. Limit history and replay. Compare. Plans and Weekly Review. Weather vote. Agent activity. Work blocks. Project page with rename, link and search (SC-060). |
| Accounts | Sign-in steps: code, waiting, done, failed. Archived accounts. Expired sign-in, offline and failed read. Earned reset credits. Details of a reading. 10 or more accounts. |
| Rank | Leagues with private groups. Head-to-head. Joining with GitHub and the upload preview. Public profile controls and Stop all sharing. |
| Settings | Alert history. Backup and restore: password, preview and undo. Codex download states. Project name switches (SC-060). Export choices. QR code for linking. Presentation mode (WB-04, Slice 6b). |
| Website (Slice 8) | Linking and waiting for a desktop. Two periods. Public profile. Community Weather. Home page. |

**How a part is accepted.** Give the app and the prototype the same synthetic numbers. Compare pictures and movement side by side at desktop, narrow and phone sizes. The owner approves each part. No pixel tests. Behaviour tests stay. The test owner changes only cases that assert the old look or the Light theme, such as `tests/renderer/stage.spec.ts:278` and its Light cases, and adds that every key lies inside the board, no keys overlap and the keys add up to the exact total.

**Speed checks.** Compare a production build with the build of the last commit before Slice 10a, in one run on the same computer: 390 by 844 pixels at 3x, processor slowed 4 times, all ten views.

- A view change has no higher 95th percentile frame time and no more frames above 34 ms than before. The target for the longest task is 50 ms.
- The first Overview takes at most half the time it took before.
- CI checks counts, not milliseconds: no drawing at rest or while hidden, no hidden page built before the first Overview, and no larger compressed script.
- OU-NFR-002, 017, 018 and 021 still apply. A real weak phone and an iPhone are checked in Slice 9.

**Measured on 24 December**, simulated phone at 4x with other tests running, so about 25% noise. The app changed views at 60 frames a second with at most one slow frame, and needed about 1.2 s for the first Overview. The prototype had up to eight slow frames, mostly from painting. Three quarters of the elements that the app builds at the start belong to the hidden Accounts and Settings pages (`desktop/src/main.tsx:363`).

**Notes for the builder.** Keep the `Picture` format and hit testing of `desktop/src/stage/field.ts`. Take the movement, key matching, wipe and press from `board.js`. Draw keys and glow from cached images. Keep the dark keys on their own canvas and repaint it only when the view or size changes. Build Accounts and Settings after the first Overview, which needs the profile list in the shell. Split the script by page. Painting the dark keys strip by strip was tried and was slower.

### SC-061, Slice 10a-2: what the tests fix

**Test-owner reading, 25 December 2026.** The [Slice 10a-2 tests](acceptance-traceability.md#december-25--slice-10a-2-tests-key-board-and-overview) need names and a few rules that Prototype 4 leaves open. The owner did not choose them, and each can change later. The look itself has no test.

**Names that stay.** `[data-scene]` buttons with `aria-pressed` in the group "Views". `[data-stage]` with its table for screen readers and the lit canvas `canvas[role=img]`, drawn by `Field` in CSS pixels. `.stage-caption`, `[data-stage-label]`, and `.stage-options` with the group "Show as". The groups "Measure", "Period", "Tool" and "Columns". The eight `[data-overview-strip]` cells, `[data-year-strip="first:last"]`, `[data-side-row]`, `[data-side-window]`, `[data-leading-window]`, `[data-prediction]`, `[data-detail-panel]` and `[data-scan-logs]`.

**The board.**

- `Picture` gets `bed`, a list of places `{x, y, s, rot}` for the dark keys (`rot` only on a ring). Each lit key lies on one. The dark keys have their own canvas in `[data-stage]`, painted again only when the view or the size changes.
- Parts, Days and Map say "One key, 20M tokens" in the caption. Each part is rounded to whole keys, and a part with tokens keeps at least one. The table for screen readers has one row for each part with its exact tokens, so the rows add up to the exact total.
- Total is different. Its keys write the short total, such as 6.9B, and the caption gives the exact one. Race compares two periods, so its rows do not add up to one total.
- `data-stage-squares` counts the lit keys (`targets`), not the dark places. The tests count places from `bed`: 365 on Calendar and 400 on Now with four limits. Two groupings of Parts can differ by one key for each part, because each part is rounded.
- No key lies on another key on the Prototype 4 pictures. The app's own Timeline, Tokens and Duration place sessions freely and can overlap. A long name on the board may end in an ellipsis, because the table holds it in full.

**Pictures of each view**, in this order:

| View | Pictures |
|---|---|
| Parts | Models, Tools, Projects, Token types, Weekdays, Race |
| Days | Columns, Ring, Fingerprint |
| Sessions | Days, One day, Agents, Blocks |
| Map | Models, Projects |
| Week | Hours, Review |
| Year | Calendar, Records |
| Left | Now, Forecast, History, Compare, Weather, Plans |

- Pictures that only the app has (Tools on Map, Waffle, Sunburst, Bars, the other Records, Timeline, Tokens, Duration, Average, Months) come after them. The planner can sit under Forecast. No picture is lost.
- The group "Color by" offers Tools and Models on Days, and Tools and Tokens on Clock, Week and Year. The saved hours name no model, so Clock cannot show Models as Prototype 4 does.
- Blocks has "Start block", "End block" and "Running". One day has "Day before" and "Day after". Agents says "Activity is off" until the person turns activity on.
- History has the group "Time" with Day and Week, and says "No reading" for a hole. Weather says "Weather is off" with "Turn on", and "Not enough reports yet" for a plan without a result. Plans has "Add plan", and writes the price and the renewal short, as "$20" and "Jan 1".
- Subscription Coverage (Compare plan, Hide and the checks) moves from History to Plans on the Overview.
- Review opens on the week, Monday to Sunday, that holds the last shown day. Prototype 4 opens the week before.
- Map keeps Columns by Weekday, Week and Month. Week goes away on 1 year, where its columns would be too narrow.

**Racks, year and replay.**

- The regions Models, Projects and Left and the eight numbers show on every view. Each limit in Left is a button with a dial, named like "Work, Five-hour, 62% left, resets in 2h 10m", which opens the details.
- The year strip has the sliders "First day" and "Last day". An arrow moves one day, and Page Up and Page Down move seven. The value read aloud is the date. A press on the strip centres the shown days there and keeps their number. Escape brings the chosen period back. A range chosen on Left opens Days. Table stays, and its rows cover the new range.
- The group "Records" has "Busiest day", "Longest streak" and "Busiest seven days", and each selects its days.
- "Replay" becomes "Stop replay". Escape, P, the key itself and another page stop it. On Left it plays the saved readings of History.
- "Dates" opens a dialog with "First day", "Last day" and "Apply".

**Phone.** The navigation "Main" stays at the bottom. The head has the heading "Overview", Scan logs and "Menu", a dialog with Find, Share Story, Dates and Star on GitHub. The measure key is named "Tokens, switch to estimated value" or "Estimated value, switch to tokens". The period key opens the dialog "Period".

**States.**

- An Offline account keeps its reading in the numbers with the mark "Stale", stays in "Least left now" and shows "Offline" in the Left rack. Its details give the last accepted time. It never says "Disconnected" or "Sign in". The filter "Sign-in needed" of Compare stays and counts nobody. An account that must sign in again keeps its reading but does not lead.
- The error bar sits between the view controls and the board, with "Details". A first run keeps the dark board and a list "Tools" with "Not found". Loading shows the dark board in the place where the first picture then appears.
- A limit without a reserve never says "0%", and a model without a token count has the rank "Not available" (audit of 25 December).
- The desktop Overview fits one screen at 1280 by 800. Table heads stay in view while the rows scroll.

**Speed.** The build of Slice 10a-2 must reach the limit of half the time for the first Overview, because it replaces the first picture and Slice 10a-3 does not. After three failed attempts, report the measured share and what takes the time. The limit then stays due at the end of Slice 10a.

### SC-061, Slice 10a-2: what the build decided

**Builder reading, 25 December 2026.** Reversible. These points are not in the prototype or the tests.

- **Shared hardware** lives only in `desktop/src/machine/` and the board in `desktop/src/stage/field.ts`. Slices 10a-3, 6b and 8 reuse them.
- **Phone head.** Share stays as a key beside Scan logs and Menu, because an earlier frozen test opens it from there. The state of monitoring is a small line under the page name, so the page does not move when the state arrives.
- **Keys in flight** are one plain colour with a shadow and get their shading at rest. The board draws at most two pixels for each screen pixel. Both keep a view change as smooth as in the build before Slice 10a.
- **First picture first.** The first Overview waits only for local usage and accounts. Limits, records and the daily bars of the projects follow right after the first picture. Until then a project shows a plain bar.
- **Usual level of Ghost Mode** is an outline in pale blue, so it never looks like an amount that is left.
- **Fingerprint** has one arm of equal width for each day, also for days without usage.
- **A pointer that rests** does not light a row that the page moves under it.
- **Charts.** The app no longer imports `recharts`. Its entry in `package.json` is a protected file and goes in a separate change.

**Conflict to settle by the test owner.** `tests/renderer/stage.spec.ts:66` expects more than 100 lit keys on Total too. The rule above says that `data-stage-squares` counts the lit keys and that Total writes its short total with them. In the Prototype 4 figures, "6.9B" has 54. (Settled in `434ca3aa`.)

### SC-061, Slice 10a-3: what the tests fix

**Test-owner reading, 25 December 2026.** The [Slice 10a-3 tests](acceptance-traceability.md#december-25--slice-10a-3-tests-accounts-rank-and-settings) need names and a few rules that Prototype 4 or the SRS leaves open. The owner did not choose them, and each can change later. The look itself has no test. Every name of an earlier frozen test stays.

**Where each part lives.**

- **Sharing is a section of Settings** (`[data-settings-pane="sharing"]`), because OU-SEC-023 says so. Rank keeps joining, membership and the public profile.
- **MCP access** is a region in the Connection section. Prototype 4 has no screen for it, so it uses the shared parts.
- **Export usage** is a button and a dialog in Backups and exports.

**Accounts.**

- An Offline row and its details keep the reading and say "Offline" and "Stale". The details offer "Try again". Neither offers "Sign in" or "Reconnect". A signed-out account still does.
- A window that gets narrow or wide never drops the focus and never leaves it in a part that is closed. A row that had the focus may keep it, or the details may open and take it. Details that open on a phone take the focus, and Escape gives it back to the row. A name that is being typed stays.
- A reset time that passed says "Reset due" and keeps the saved percentages.
- The details have the group "Account view" with Over time, Plan, Coverage and Credits. The third column is "Limits".
- The sign-in code has "Copy code". A code that ran out says "The code expired" and offers "Get a new code".
- Escape closes Add account and gives the focus back to its key.

**Rank.** A person who joined has the key "Public profile". Its dialog has a switch, the preview (login, tokens, estimated value, active days), the list "Never shown" and "Copy link". Nothing is sent before the switch. The link is closed while the profile is off. A refused change keeps the saved state.

**Sharing.**

- One row for each service, `[data-sharing="rank|public_profile|private_sync|leagues|weather"]`, named Rank, Public profile, Your website, Leagues and Weather. Each row has one word for its state, the host it sends to and "Last sent" with the time, or "Not yet".
- A state that Rust does not know is "Not available", never "Off", and "Stop all sharing" stays open for it. The key in the list of sections counts "3 of 5 on".
- "Stop all sharing" asks once, names what stops, and sends one request. When a service could not be stopped, an alert names it and its row stays "On". "Nothing is shared" shows only when that is known.
- Weather has a switch in its row. It sends the choice for each account.

**MCP access.** It is off, with nothing chosen, until "Allow access". That needs an account with a handle and at least one field: Status, Limits, Reading times, Source states or Budget warnings. A handle never starts as an email address or an account ID. "Stop access" takes everything back at once, without a question. The region shows the command `openusage mcp`.

**Export usage.** The dialog shows the days, the columns, the number of rows, what is left out, the folder and file name, and that the file is not encrypted. It uses the saved preview of Rust. Save writes the previewed file name. A file that is already there, or that appears later, needs "Replace file".

**Backup and restore.** A damaged file and a wrong password are two errors. When the records changed after the preview, the error says that nothing was restored, and the old comparison goes away.

**Words (OU-DES-003, OU-DES-008).** A sentence that explains a screen fails. Errors, live results, questions and facts for consent stay: what a backup, an upload or a linked website holds, what a restore ends, what a removal deletes and keeps, and where the key is.

**Small estimates.** An estimate above zero and below half a cent shows as "<$0.01", and the details keep every digit. A measured zero stays "$0.00".

### SC-061, Slice 10a-3: what the build decided

**Builder reading, 25 December 2026.** Reversible. These points are not in the tests, or they differ from Prototype 4 for the reason given.

- **Accounts.** The strip at the bottom is gone, because the rows and the rail already say the same. A tool has its own heading only when there is more than one tool. Credits is a view of Codex accounts only. Coverage compares every account that has a saved plan. Plan keeps the working planner in the new look.
- **Rank.** Join and Membership are keys in the rack. The board has no split by tool on a person's own row, the leagues have no "Week so far" chart and a duel has no result for each day, because the service does not send those numbers. "Active days" and "Last active" show on wide windows only.
- **Settings.** The front page with all sections and the search stays, because earlier frozen tests open it. For the same reason each section key keeps its small lit picture beside the icon, so the list is 248 pixels wide and not 236. Website stays a section of its own.
- **Left out.** "Appearance" and "Hide names" of Prototype 4 are not requirements and have no code behind them.
- **Sharing.** Only Weather has a switch in its row. Rank, Public profile, Your website and Leagues have "Open", because joining and linking each ask for their own consent.
- **MCP access.** Handles start empty. A handle has up to 32 characters: a to z, 0 to 9, - and _.
- **Public profile.** While the saved state is not known, the dialog says "Not available" and has no switch.
- **Restore** keeps its preview in the page, so the list of changes can be long.
- **Settings, Tools** keeps the picture of 100 squares for the tokens of each tool, and not a light bar in each row.

## SC-052. Which reads start the manual cooldown

OU-MON-002 applies OU-MON-005 to Refresh Now and provider updates. It explicitly restarts the scheduled interval after any read. OU-MON-005 calls the separate 30-second limit a per-profile manual-refresh cooldown without naming its starting event.

At `b45886d`, the Slice 2b [interval journey](../tests/native/interval.mjs#L148) starts scheduled work at zero, rejects both early triggers at 29,999 ms and admits them at 30,000 ms through `request_early`. The [live monitoring journey](../tests/native/monitoring.mjs#L601) requires the same profile to start a manual read less than 30 seconds after a scheduled start. The provider tests also expect no manual delay after scheduled success or typed authentication and identity failures. Commit `4162f0f` records every start in both paths.

**Reading for independent review, 22 December.** The owner asked to follow the SRS and competitor practice. OU-MON-005 names a manual cooldown. OU-MON-002 extends it to provider updates and explicitly applies the scheduled interval to every read. A scheduled start therefore resets the interval alone. A started Refresh Now or provider update resets both timers for that profile, even on failure. Rejected requests reset neither. Active requests, provider retry times, transient backoff, adapter floors and two-second same-provider spacing still apply.

The competitor review found that [OpenUsage for macOS](https://github.com/robinebers/openusage/blob/164413960885dbe7e240ab17a36aa8e605247061/Sources/OpenUsage/Stores/RefreshBackoff.swift#L16-L22) distinguishes forced refreshes while retaining provider-requested waits. [CodexBar](https://github.com/steipete/CodexBar/blob/ef89323e28c36716a57b18d836d0760cacbda5dc/Sources/CodexBar/Providers/Claude/ClaudeOAuthUsageRateLimitGate.swift#L32-L43) also distinguishes user interaction. Its provider-limit exception does not apply here. Neither source defines the OpenUsage 30-second duration.

The interval journey checks both trigger orders, rejection at 29,999 ms and admission at 30,000 ms from an early start, plus the new scheduled deadline. The live journey retains its under-30-second admission check.

## SC-049. Competitive analysis and the Antigravity rule

December 20, 2026. The owner asked Claude and Astra (GPT-6.3 Astra, medium) to analyze a competitive analysis of 47 projects and decide what OpenUsage takes. Each read it separately. This entry records the merged result. The analysis is an Antigravity session file outside this repository. It is evidence, not a requirement.

**Antigravity rule.** This rule replaces the Antigravity row of the SC-048 route table.

- OpenUsage never schedules `agy`. Google support ([antigravity-cli issue 2053](https://github.com/google-antigravity/antigravity-cli/issues/2053)) gives no safe polling interval and prefers passive collection. A person starts each Antigravity refresh.
- The code runs `agy -p /usage --output-format json` in the profile's own home (`desktop/src-tauri/src/provider/multi.rs:1952`). Google support states that this command makes no model turn and spends no model quota. SRS line 666 and SC-042 write `agy usage --json`. The code spelling is correct. The SRS spelling is a conflict for the owner.
- Owner decision: build for a fixed agy. [Issue 1884](https://github.com/google-antigravity/antigravity-cli/issues/1884) is an upstream bug in agy 1.5.17 to 1.5.21. OpenUsage adds no version list or concurrency gate for it, because such a gate blocks refresh after Google fixes the bug.
- Passive capture through an agy status line is permitted with consent, as for Claude Code.
- Unattended polling needs written provider approval. Never call the Antigravity internal language server.

**Launch additions.** Claude writes the frozen tests and Astra reviews them (SC-048).

| Slice | Addition |
|---|---|
| 3b | The Antigravity rule above. Tests: no schedule starts agy, a manual refresh runs only the command above in the profile's own home, and the reading lands on that profile. |
| 5c | Extends OU-AGENT-001. Show how long a session waits for approval only when the tool supplies reliable timestamps. Otherwise show the state without a time. |
| 6b | Notification snooze for 30 min, 1 h, 2 h, 4 h or until morning. Morning is the end of quiet hours, or 08:00 local time without quiet hours. The app does not send suppressed alerts after the snooze. Surfaces still show the current state. Quiet hours keep their meaning (OU-ALERT-010). A test button shows whether the system delivered a notification. |
| 6b | Extends OU-PORT-006. The surface preview can show sample low, stale, missing and sign-in-needed states without real data. |

Items from the analysis that no SRS ID or this table names stay out of the slices. Examples are secret entry from standard input, a two-step failure check, model aliases, legend folding and decoding of unsupported archives. Unsupported archives keep the Incomplete mark (OU-LOG-027). The [idea ledger](idea-ledger.md#competitive-analysis-december-20) lists the post-launch and rejected ideas.

**Owner questions decided.**

- Name: keep OpenUsage (SC-048). Before release, Slice 9 checks the AUR, crates.io and npm names and the installed binary name. `janekbaraniewski/openusage` also installs a binary named `openusage`. Only the owner approves a name claim.
- Pace words: use the SRS words Idle, On pace, Fast burn and Not available (OU-FLEET-003). Sign-in needed is a separate state, not a pace. Use sentence case and no LCARS theme.
- Accent: OU-PORT-006 already allows accessible accents. A matte amber accent is permitted, with no gloss and no green. Slice 10 makes the choice.
- Cost per branch or pull request: post-launch, and only when attribution separates estimated cost from actual spend.
- Pace on every surface (owner, 20 December): the desktop shows each pace state (Idle, On pace, Fast burn, Not available), the even-pace mark and the projection under OU-FLEET-003. The tray panel, widgets, bar text, tmux and the website show the same values where space permits. One Rust calculation feeds every surface. Each surface's settings under OU-PORT-006 let the user show or hide the pace state, the mark and the projection. Slice 4 builds the desktop view, Slices 6a and 6b the compact surfaces and settings, and Slice 8 the website.
- Prediction never drives an alert (OU-FLEET-003). This applies to every idea in the analysis.

**Corrections.** The analysis gives about 100 MiB RSS for the tray. The [19 December review](reviews/2026-12-19-performance.md) measured 53.43 MiB RSS and 41.78 MiB PSS at 600 s, with an average PSS of 59.66 MiB. The analysis also promises zero bans. OpenUsage claims an observe-only scope, not zero risk. Implementation status said schema 19. The code has 20 migrations.

**Evidence.** Claude checked the ten-account limit (`restore_state.rs:101`), Codex-only Refresh all (`profiles.tsx:359`), the 300 s cycle (`monitoring.rs:8`), the 18 tool entries and both GitHub issues. Astra checked the SRS lines and the migration count. Nobody installed a competitor, ran agy or used a live account.

## SC-048. Observe-only scope, provider access and test ownership

20 December 2026. The owner answered three rounds of questions and authorized baseline 3.5.

**Observe only.** OpenUsage reads quota, balance and activity. It does not switch accounts, select a default account, launch or wake a tool, rotate credentials, route traffic or send commands to agents. The owner gave the reason: these actions can break provider terms and cause bans. OU-FLEET-004 and AT-140 are retired. The competitor rows for AT-140 in the [launch research](requirements/monitoring-launch.md) are history.

**Provider access.** The owner requires the competitor feature set as the baseline. The [CodexBar README](https://github.com/steipete/CodexBar) lists five access routes: OAuth, device flow, API keys, browser cookies and local files. Baseline 3.5 permits sign-in inside OpenUsage (including device flow), a key that the user creates for OpenUsage, the provider's own CLI output and local files. Cookies and the saved credentials of another tool stay prohibited. They carry the same terms and ban risk as the rejected controls. For the OU-FLEET-005 review this gives:

| Route | Providers to assess for launch |
|---|---|
| Sign-in inside OpenUsage | Codex, GitHub Copilot (device flow; level under OU-SRC-003–005) |
| Status line hook | Claude Code |
| Provider CLI | Antigravity (`agy -p /usage`, manual only under SC-049), Kiro |
| User key | OpenRouter, GLM (z.ai), DeepSeek, Kimi (Moonshot API balance), MiniMax, Cline, Qwen (Alibaba Coding Plan key) |
| None permitted | Cursor and Grok, OpenCode, Mistral, Droid (cookie only), Gemini CLI quota (borrowed CLI credentials). Show Not available with the reason. |

Windsurf and Muse need a source review. This table comes from the competitor README only. The OU-FLEET-005 record still needs evidence for each capability. OpenAI Platform API usage stays excluded under §1.3.

**Refresh interval.** The user selects 1 to 60 minutes. The default is 5 minutes. A rate-limit or backoff response extends the interval. Refresh Now keeps its 30-second cooldown.

**Compact surfaces.** Waybar, tmux, a Plasma 6 widget, a GNOME panel entry, a floating desktop widget, the tray and icon-only use. OU-PORT-004 already required them. Baseline 3.5 names tmux there.

**Resource limits.** The owner asked for a very small, fast app and set no number. Evidence on Linux, 20 December, synthetic home: the `openusage` CLI peaked at 11.8 MiB resident memory with SQLCipher. The tray used 100 MiB on 19 December because the web view stays alive. The bundled Codex CLI is 297 MB. Decision: closed to the tray, no web view process and at most 30 MiB PSS. Window open, at most 200 MiB PSS. OpenUsage's own installed files at most 48 MiB. The current desktop, CLI and scanner binaries total 38.71 MiB. The 19 December review measured 41.78 MiB PSS for the tray process with no web view, so the 30 MiB limit needs a separate small background process without the GTK web view libraries. OpenUsage uses an installed `codex` of a supported version. Otherwise it downloads the pinned release and checks its SHA-256 at the first Codex sign-in. The owner's 10 MB comparison with OpenCode is not verified.

**Name.** Keep OpenUsage. This closes the name hold of 30 November.

**Independent review.** Astra 6.3 medium reviewed the first 3.5 draft (`acc62a8`). The fixes: OU-DIST-003 and AT-81 permit only the verified Codex download. OU-SRC-008 names the credential owner for each route. Observe-only permits bounded sign-in and read-only collection processes. OU-MON-002 sets scheduling precedence, an adapter floor and 2-second spacing per provider. OQ-1 attributes a log record only by a matching verified account ID. OQ-5 keeps a session in memory for one run when no credential store exists. The slices split into independently frozen parts. A 1-minute interval is not proven safe for every provider. Slice 3 qualifies each adapter and declares a higher floor where needed.

**Tests.** Claude writes the frozen acceptance tests. Astra 6.3 medium reviews them against the SRS before they freeze. The owner chooses the implementer later. Verification layers: deterministic journeys on the built app; property tests for exact arithmetic and parsers; bounded exhaustive checks for the reset, consent, scheduler and sync state machines; Kani proofs for the reset rule and exact integer arithmetic only; and mutation testing of the core modules with an agreed fault set. Kani and mutation runs are milestone gates. No TLA+. These checks live in protected test directories, not inline. Astra's test review of 20 December, in the Deterministic quota tests thread, proposed the same layers. It built no property, Kani or mutation checks.

## SC-041: launch scope and limit insights

December 17, 2026. The owner set the first-launch scope and settled four features so that agents can build without further questions. The [research record](reviews/2026-12-17-limit-insights-research.md) holds sources and trade-offs.

**Intent.** One place that shows what a person used and has left across AI subscriptions, which account to use now and when each limit resets, with no terminal. The website mirrors the desktop from synced data and works on a phone. Three hooks guide priorities: live capacity across accounts is the reason to install, Ghost Mode, Records and Replay are the reasons to return daily, and Rank, Leagues and Wrapped cards are the reasons to invite others. Fold features into a few entry points on the November 29 screen rather than adding pages; the owner found the December 12 to 14 builds cluttered.

**Scope.** The first public release includes everything in the specification: the tracker, private website and sync, public Rank, WB-01–29, Friends and Leagues, Capacity Weather and predicted usage. The owner declined a smaller core release.

**Limit insights.** Pace, predicted usage, Ghost Mode and both halves of Capacity Weather answer overlapping questions from one input. Keep three:

| Keep | Question | Absorbs |
|---|---|---|
| Predicted usage (WB-19) | When will I run out? | Pace, as its first stage |
| Ghost Mode (WB-21) | Am I ahead of or behind my usual? | Personal Weather, as the Unusual badge |
| Community Weather (WB-29) | Are others seeing this too? | Nothing |

Each limit shows one picture: the current value, a ghost mark for the usual value, a cone ahead of now for the run-out time and a community badge when others also see unusual drain.

**Predicted usage (WB-19).** Computed on the device from that person's own readings.

- With fewer than 10 completed comparable windows of the limit, show a pace line labelled "At this pace" with one run-out time from the last 30 minutes.
- With 10 or more, show a run-out range from the 10th to 90th percentile of past pace errors at a similar point in the window. Show it only if its midpoint had a lower median error than the pace line on those past windows. Otherwise keep the pace line.
- If the range reaches the reset, show "Lasts until reset".
- Hide both after a gap of 10 minutes or more, when pace is zero or negative, or when adjacent 15-minute rates differ more than twofold.
- Never use a prediction in notifications, account choice or a provider reading.
- This replaces the [frozen evaluation protocol](implementation-slices.md#forecast-evaluation-protocol) as the display gate.

**Ghost Mode (WB-21).** Keep the existing comparison. Add an Unusual badge when the current value falls outside that person's 10th to 90th percentile at the same point for two consecutive readings. Personal Weather has no separate view.

**Community Weather (WB-29).** Off by default. A person who opts in sends one yes or no per account, limit and three-hour UTC block: whether the Unusual badge is on. No amounts, times or identifiers beyond what rate limiting needs. Group by provider, plan and window duration. Publish a group's share only with at least 25 distinct participants and at least 5 in each answer, rounded to 5%. After four weeks of history, call it unusual only when the share clearly exceeds that group's usual share for the same hour of the week. Otherwise show "Not enough reports yet". One vote per signed-in account per group and block. Delete raw votes within 24 hours. Never attribute a cause to the provider. The owner chose these thresholds over the December 12 proposal of 100 participants per hour and an outside review.

**Friends and Leagues (WB-28).** Private invite-only groups beside public Rank, which stays. Members share the same numbers as public Rank for the current UTC week: tokens, estimated value and active-day tiles. Only the group sees them. Sign-in uses GitHub and reuses the Rank upload. Joining a league never requires a public profile. Standings reset weekly. The December 12 membership, invitation, departure and reporting rules stand.

**Correct numbers at launch.** Claude Code, Codex and Gemini must pass real-log acceptance on the owner's computer before release. The owner uses all three. The other fifteen tools stay on and carry the Unverified mark until they pass AT-65. Releases bundle an OpenUsage build of `ccusage` 20.0.48 with the qualified patches from `patches/ccusage/`, built reproducibly from the pinned source. Each patch is offered upstream. When upstream merges a fix, drop the patch.

**Credit for ccusage.** `ccusage` is MIT-licensed by ryoppippi. Installers and the npm package already carry its license. Before launch, the README, the desktop Settings and the website footer name `ccusage` with a link and its license. When the bundled scanner carries OpenUsage patches, say it is modified and link the patches. Offer the useful fixes upstream.

**Tray panel and bar widgets.** The 20 December SC-047 amendment supersedes the widget exclusion in this historical entry. This replaces the November 2 rule of no floating widget (Section 0.5, item 24) for the tray only. The tray icon shows the tightest remaining limit. Its compact panel shows the chosen limits with bars and reset countdowns. A person chooses which tools, accounts and limits appear, their order, what the icon shows and the refresh interval. On Linux the tray opens a menu whose first item opens the panel, and the WB-02 shortcut also opens it. GNOME needs the AppIndicator extension; say so in install docs. `openusage status --json` feeds documented Waybar, KDE and GNOME bar widgets. No always-on-top window and no native OS widgets at launch.

**Definition of done.** A feature is done when its end-to-end journey drives the real built app and passes in CI on its pull request, with a screenshot attached. CI gives deterministic feedback: synthetic data, fixed clocks, no network, no real accounts and no model calls. Tests check what a person sees and does, not configuration snapshots. A test that fails because the product was deliberately changed, such as enabling Pi, is a test defect: fix the test in the same change. Unit tests are required only for exact arithmetic and parsers. Owner checks on real machines remain for the three proven tools and the release.

**Who decides.** Agents research and make product and architecture decisions on their own, and record each with its sources. They ask the owner about visual choices only. The November 29 prototype is the visual baseline and the December 1 prototype the Rank baseline.

**Resource budget.** OpenUsage is an extra tool and must not slow a computer down. Architecture decisions favour low memory and CPU over convenience. A WebKitGTK window alone costs about 125 MB, so these targets tighten OU-NFR-017 and OU-NFR-018 on the reference computer with ten profiles:

- Closed to the tray: destroy the main and panel web views. Collection runs in the Rust process. At most 80 MiB resident memory, excluding `ccusage` and Codex children.
- Window open and idle: at most 300 MiB.
- Idle CPU below 1% of one core outside collection. No timers faster than the refresh interval while hidden.
- Scans run at low process priority, one at a time, and read only changed files where the scanner allows.
- CI measures memory and CPU for both states on every release candidate. A regression of more than 10% fails.

Until the owner amends Sections 1.3 and 14 and OU-SHARE-001–010, [SRS 3.2](SRS.md) stays normative. These decisions direct the build.

## SC-032: no app password and no first-launch screen

Recorded November 21, 2026. Owner decision the same day. The SRS stays unchanged until the owner amends it.

The owner decided that OpenUsage has no app password and no setup step. The first launch shows data at once, as `ccusage` does.

- Without an OS key store, setup saves the random database key in a private file next to the database. The file is `database-key.file.v1` with mode 0600. This replaces the passphrase fallback in OU-CRYPT-007 to OU-CRYPT-009. With an OS key store, nothing changes (OU-CRYPT-003 to OU-CRYPT-006).
- The app creates the workspace at first launch without input.
- The app reads every detected tool by default. Settings turns a tool off (OU-LOG-002). This replaces the consent screen in OU-LOG-001, AT-72 and owner decision 9, and supersedes SC-018.
- The CLI opens a key file workspace without a prompt.
- A workspace from an older build with a password key (`database-key.v1`) no longer opens. No release shipped one. The owner moved the only known copy aside.

The owner accepted two risks on a system without a key store. Any program that runs as the user can read the database. A copy of the workspace folder includes the key. Backups exclude key files and keep their own password (OU-BACKUP-002). Account sign-in stays separate from database protection, so this decision also supersedes SC-014.

The pending owner amendment also needs to address OU-CRYPT-015 to OU-CRYPT-017. Those requirements specify a wrapped key and prohibit the unwrapped key file that SC-032 requires.

The SRS amendment covers OU-CRYPT-007 to OU-CRYPT-009, OU-LOG-001, OU-LOG-020, OU-NFR-020, AT-72, AT-97, the local log row of the source table and the first-launch use case.

Amended November 26, 2026: baseline 3.2 adopts this decision. It also changes OU-CRYPT-015 to OU-CRYPT-017, OU-ACCT-021 and Section 18.3. OU-SRC-008 named the removed passphrase fallback. Baseline 3.2 opens OQ-5 for that rule instead of a guess.

## SC-025: captured local records and producer completion

Status: implementation reading recorded under autonomous execution direction,
November 10, 2026. The SRS stays unchanged.

OU-LOG-007 requires strict report parsing. OU-LOG-011 preserves saved totals after
lower scans, and OU-LOG-012 requires repeatable totals from unchanged logs.
These rules describe observations from local logs. They do not require proof
that the source tool finished a writer operation or became idle.

L-1f11i applied a stronger test: refuse every report until Pi finished its entire
buffered write. That qualification assumption exceeded the local-log contract.
A captured header with no usage means no observation. A captured complete usage
record with 17 reported tokens is an observation of 17 tokens. Neither result
proves that no later record remains in Pi's memory. The completed writer's later
137-token report does not invalidate the earlier observation.

A valid capture must still cover every selected source within its bounds, reject
unknown or incomplete records and conflicting identities, and use one captured
input for its required reports. Changed or failed reads return unavailable.
Empty input remains distinct from measured zero. Missing categories, times,
and estimates remain unavailable under SC-022. Saved higher history and original
zones remain intact under SC-024. No delay, unchanged file, or equal total can
establish producer completion.

This reading supersedes L-1f11i's classification of the two valid prefixes as a
failure of ordinary log capture. The recorded reports and stronger test failures
remain historical evidence. It does not enable Pi or complete its remaining
qualification. The [boundary decision](decisions/2026-11-10-pi-capture-boundary.md)
records the alternative protocol for an explicit producer-completion guarantee.


