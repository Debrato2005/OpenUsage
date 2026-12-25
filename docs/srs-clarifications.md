> Public source copy: raw acceptance evidence remains private. Historical test statements keep their original scope and do not certify this source snapshot.

# SRS clarification record

This is the record of how requirements were read. Entries keep their original date and wording, so "the normative SRS" in an entry means the baseline at that date. [Baseline 3.5](SRS.md) is current.

| ID | Topic | Current status |
|---|---|---|
| SC-001 | Reset confirmation with rapid new-window use | Proposed, not approved |
| SC-002 | Restore interruption | In force; acceptance open |
| SC-003 | Device-code challenge display | In force |
| SC-004 | Companion preparation through Add | In force |
| SC-005 | Browser callback isolation | Unresolved |
| SC-006 | Initial account snapshot | In force |
| SC-007 | Three primary pages | Folded into OU-UI-001 |
| SC-008 | Consumed lower thresholds | In force |
| SC-009 | Authentication-required evidence | In force; OU-ALERT-007 open |
| SC-010 | Selected-profile activity | In force |
| SC-011 | Baseline 3.0 replaces baseline 2.0 | Adopted |
| SC-012 | Unknown freshness in summary marks | Unresolved; existing state preserved |
| SC-013 | Rich dashboard under Section 2.3 | Resolved; owner amended OU-DES-003, OU-DES-005 and OU-DES-008 |
| SC-014 | OAuth in place of the app password | Superseded by SC-032 |
| SC-015 | All accounts as Overview's opening view | In force |
| SC-016 | Leaderboard and platforms in the first release | Adopted in SRS Section 0.6 |
| SC-017 | Local usage store | In force; two SRS gaps wait for the owner |
| SC-018 | One consent screen for local logs | Superseded by SC-032 |
| SC-019 | Local log totals in CLI JSON | In force |
| SC-020 | A read-only CLI and the WAL index | In force |
| SC-021 | Sessions, projects, hours and reasoning from the pinned `ccusage` | In force, amended at L-1g2; quota movement waits for OQ-1 |
| SC-022 | Incomplete metrics from the other local tools | Owner approved; contract and consumers implemented; qualification pending |
| SC-023 | Copied Amp usage in the pinned scanner | Confirmed AT-65 gap |
| SC-024 | Legacy local usage during grouped migration | Resolved under owner execution direction. Combined rule revised December 17 and adopted as OU-DUP-006 in baseline 3.3 |
| SC-025 | Captured local records and producer completion | Implementation reading recorded; SRS unchanged |
| SC-026 | Profile removal and retained delivery controls | Implementation reading recorded, native Linux scope passed |
| SC-027 | Section 17 and current DTOs | Open implementation gap, SRS unchanged |
| SC-028 | Desktop and private website companion | Owner-authorized baseline 3.1. SC-033 replaces Stage 3. [Execution note](#execution-note) supersedes earlier push guidance |
| SC-029 | Local deletion and public enrollment | Implemented and accepted within synthetic Linux scope |
| SC-030 | Explicit public departure after credential loss | Implemented within synthetic Linux scope |
| SC-031 | Evidence for historical readings | Owner requires complete evidence. Release acceptance remains open |
| SC-032 | No app password and no first-launch screen | Owner decision. Adopted in baseline 3.2. OQ-5 covers OU-SRC-008 |
| SC-033 | Website workspace in the first release | Owner decisions. Adopted in baseline 3.2. Architecture decision and implementation open |
| SC-034 | Private sync architecture | Implementation follows the later owner-approved design |
| SC-035 | Public leaderboard before joining | Owner decision. Adopted in baseline 3.3 (OU-BOARD-001) |
| SC-036 | All scanner tools on before AT-65 | Owner decision. Adopted in baseline 3.3 (OU-LOG-009) |
| SC-037 | Dollars on Overview, uploads for every tool, and the Rank field | Owner decisions. SRS unchanged. Implementation open |
| SC-038 | Workbench and website scope | Proposed. SC-039 supersedes the proposed release split |
| SC-039 | Playful workbench and community scope | Scope and Leagues rules adopted in baseline 3.3 (Section 14D). SC-041 replaces the WB-29 design. Summary extension v2 pending |
| SC-040 | Predicted usage, prints and a simpler Overview | Predicted usage adopted in baseline 3.3 (Section 10A). Prints and Overview open |
| SC-041 | Launch scope and limit insights | Owner decisions. Adopted in baseline 3.3 |
| SC-042 | Several accounts per tool and how tools sign in | Owner decision. Adopted in baseline 3.3 (OU-ACCT-022 to OU-ACCT-024). Slices queued |
| SC-043 | Handoff-complete documentation | Owner decision. In force |
| SC-044 | One requirement set in the SRS | Owner decision. Baseline 3.3 |
| SC-045 | Claude `statusLine` hook default target | Implementation reading under OU-SRC-016 |
| SC-046 | Profile counts, project consent and monitoring integrations | Owner requested an SRS update. Baseline 3.4. Qualification open. |
| SC-047 | Independent monitoring and control scope | Widget, tray, icon and bar use required. Control question closed by SC-048. |
| SC-048 | Observe-only scope, provider access and test ownership | Owner decision. Adopted in baseline 3.5. |
| SC-049 | Competitive analysis and the Antigravity rule | Decided by Claude and Astra for the owner, with owner changes. Slices 3b, 4, 5c, 6a, 6b and 8. |
| SC-050 | First-release deferrals and the competitor floor | Owner decision, 21 December 2026. SRS text unchanged. Slices 4, 5b, 5c (deferred), 6b, 7 and 8. |
| SC-051 | Slice 3b provider evidence: Qwen route and Copilot client | Owner decision, 21 December 2026: Qwen quota Not available. Slices 3a and 3b. |
| SC-052 | Which reads start the manual cooldown | SRS reading for review, 22 December 2026 |
| SC-053 | Which days the bundled price table covers | SRS reading for review, 22 December 2026. Slice 5b. |
| SC-054 | When agents push | Owner decision, 22 December 2026 |
| SC-055 | Automatic refresh is fixed at 5 minutes | Owner decision, 22 December 2026. SRS text unchanged and in conflict. |
| SC-056 | Personal usage, Weather and launch usability | Owner approved all nine decisions on 22 December 2026. |
| SC-057 | Codex refreshes by itself after a sign-in and after a restart | Sign-in: owner decision, 22 December 2026. Restart: SRS reading for review. One open question about Pause. |
| SC-058 | Pace period, one prediction and Weather votes | Test-owner reading of SC-056 items 1 to 3, accepted by Astra with the tests on 23 December 2026. Three questions answered the same day. A warning from past windows follows the most accurate rule (owner's criterion). SRS wording waits for the owner. |
| SC-059 | Average tokens per minute and Claude Code activity | Test-owner reading, corrected after Astra's review, 23 December 2026. Reversible. Slice 5c |
| SC-060 | Project names, consent and links | Test-owner reading, reviewed on 24 December 2026. Reversible. Slice 5d |
| SC-061 | Machine prototype four (superseding three) is the target design | Owner decision, 24 December 2026 (upgraded to Prototype 4 for additional screens). SRS text unchanged and in conflict on Light and System (OU-UI-007). Slices 10a, 6b, 8 and 10b |
| SC-062 | Launch is tested with 10 accounts | Owner decision, 24 December 2026. SRS text unchanged and in conflict on the runs at 14, 50 and 100 (AT-137, AT-138, §15). Slice 7 |
| SC-063 | The background process, one instance and the storage cap | Test-owner reading, 24 December 2026. Reversible. Slice 7a |
| SC-064 | Bar and terminal surfaces, pace and scoped instances | Test-owner reading, 24 December 2026. Reversible. Slice 6a |
| SC-065 | Baseline gaps: Compare layout restore, export receipt count, gitless runner and persistent Pause | Test-owner reading, 24 December 2026. Reversible. Slice 8a |
| SC-066 | Verified Codex download, offline freshness, Linux sleep/wake, expired sign-in, 10-account capacity and Linux environment | Test-owner reading, 25 December 2026. Reversible. Slice 7b |

## SC-066. Verified Codex download, offline freshness, Linux sleep/wake, expired sign-in, 10-account capacity and Linux environment

**Test-owner reading, 25 December 2026.** Slice 7b covers the remaining non-UI parts of Slice 7 on Linux without UI or styling edits (`AT-44`, `AT-29`, `AT-30`, `AT-81`, `AT-137` at 10→11 profiles per [SC-062](#sc-062-launch-is-tested-with-10-accounts), and the remaining parts of `AT-127`; Windows and macOS suspend clocks stay deferred per [SC-050](#sc-050-first-release-deferrals-and-the-competitor-floor) #11, and `AT-52` / `AT-125` release budgets remain covered by `idle-budget.mjs` and `background.mjs`). The owner did not choose these test-level details, and each stays reversible.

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
   - Under `native-test`, `OPENUSAGE_NATIVE_GPU_ROOT` redirects Linux Wayland GPU/DRI detection (`dev/nvidia0`, `sys/module/nvidia`, `sys/class/drm/*/device/vendor`, `dev/dri/renderD*`) so real-binary runs verify NVIDIA and missing/broken DMA-BUF render nodes automatically set `WEBKIT_DISABLE_DMABUF_RENDERER=1` on `WebKitWebProcess` while rendering content cleanly, healthy non-NVIDIA DRI leaves it unset, and an explicit `WEBKIT_DISABLE_DMABUF_RENDERER=0` override is respected.
   - Ten active accounts across two plans add an 11th (never exceeding 11 per `SC-062`), display no "maximum 10" text on Overview, Accounts or Settings, survive archive/reactivate and backup/restore/restart reaching the 11th in Compare and Accounts, switch across 100 real `[data-account-row]` selections in ≤200 ms p95 (`OU-NFR-002`, timed until that account's inspector is the sole visible inspector showing its saved percentage), and complete 100 CLI `statusline` runs in ≤200 ms p95 (`OU-NFR-019`).

## SC-065. Baseline gaps: Compare layout restore, export receipt count, gitless runner and persistent Pause

**Test-owner reading, 24 December 2026.** Slice 8a closes the four baseline gaps without UI edits. The owner did not choose these test-level details, and each can change later (in particular, persistent Pause takes the recommended option recorded under [SC-057](#sc-057-codex-refreshes-by-itself-after-a-sign-in-and-after-a-restart) and stays reversible by the owner).

1. **Compare layout in backup and checkpoint restore (OU-FLEET-001, OU-BACKUP-001, OU-BACKUP-008).** Restoring an encrypted backup or a pre-restore checkpoint replaces `roster_layout` atomically with the source snapshot's row (hidden accounts, order, direction), including across legacy migration from schema v25. When the backup or checkpoint has no `roster_layout` row (default layout or pre-v25 schema), restore clears any stale `roster_layout` row so `load_roster_layout` returns `null` and Compare returns to its default layout. The encrypted archive format does not change.
2. **Export receipt `profileCount` bounds (desktop IPC contract).** `isReadingExportReceipt` in `desktop/src/contracts.ts` accepts only safe `u32` integers `1..=4294967295` (`Number.isSafeInteger(v.profileCount) && v.profileCount >= 1 && v.profileCount <= 4294967295`), matching Rust's `u32` receipt field and rejecting `4294967296`, `Number.MAX_SAFE_INTEGER + 1`, `Infinity`, and `NaN`.
3. **Gitless trusted acceptance runner (OU-ENG-013, AT-149).** Under `tests/acceptance.sh`, native journeys execute from a gitless clean archive of the candidate with `OPENUSAGE_ACCEPTANCE_COMMIT` set. Native journeys read commit and dirty-tree evidence through `tests/native/source-revision.mjs` (honoring `OPENUSAGE_ACCEPTANCE_COMMIT` without spawning `git`), enforced by `tests/tools/test-hygiene.test.mjs` and verified in a gitless directory by `tests/harness/trusted-runner.test.mjs`.
4. **Pause persists through app restart (OU-MON-015, SC-057).** Calling `pause_profile_monitoring` persists per-profile pause for both Codex and non-Codex scheduled adapters without setting `issue: "sign_in_required"` on connected profiles. Across an app restart, paused accounts remain `state: "paused"` (`nextReadInSeconds: null`, `issue: null`), perform zero scheduled reads, retain local viewing of saved readings/balances, stay paused across Settings adapter off/on toggles, and report `eligible: true` (for Codex when the reviewed companion is present — even when all connected Codex accounts are paused — and for connected enabled non-manual adapters) so `start_profile_monitoring` (with no `approvalId` needed for non-Codex or already-prepared Codex) clears the persisted pause, triggers a reading, and restores automatic restart scheduling on subsequent restarts. Unpaused connected accounts continue to resume automatically on restart (SC-057). A fresh sign-in clears any prior pause for that profile.

## SC-064. Bar and terminal surfaces, pace and scoped instances

**Test-owner reading, 24 December 2026.** Slice 6a builds the bar and terminal parts of OU-PORT-001, OU-PORT-004, OU-PORT-006, OU-UI-029, AT-147, AT-151 and SC-049 without adding desktop UI. Interactive widgets, the tray panel and desktop surface settings wait for Slice 6b (after Slice 10a). The owner did not choose these CLI details, and each can change later.

**Surfaces covered in Slice 6a.**

- **Terminal dashboard and versioned JSON:** `openusage` / `openusage status` and `openusage status --json` (OU-PORT-001, OU-UI-029).
- **tmux status segment:** `openusage statusline` (one line, OU-PORT-004, OU-CLI-006).
- **KDE Plasma panel text and GNOME panel entry:** `openusage widget` (one line for KDE Command Output and GNOME Executor, OU-PORT-001, OU-PORT-004).
- **Waybar custom module:** `openusage widget --waybar` (Waybar JSON: `text`, `tooltip`, `class` and optional `percentage`, OU-PORT-001, OU-PORT-004).
- **Documentation (OU-PORT-001, OU-UI-029):** `docs/install.md` and `crates/openusage-cli/README.md` document Waybar (`openusage widget --waybar`), KDE Plasma panel text (`openusage widget`), GNOME panel entry (`openusage widget`), tmux (`openusage statusline`), `openusage status --json` as the versioned feed for custom bar widgets, scoped instances, pace display options, and the read-only / no-collection rule.

**Read-only and no second collector (OU-PORT-001, OU-PORT-004, OU-UI-029, OU-CLI-001, OU-CLI-002).** Every bar and terminal command reads saved data only through a read-only database connection, links no web view or GTK library, prompts for nothing, spawns no provider or scanner process, makes no network call and leaves the database, its WAL and the workspace file set unchanged (SC-020). Bar and terminal redraws work both while OpenUsage runs and after it closes.

**Versioned JSON (`openusage status --json`, `schemaVersion: 2`).**

- Each active (non-archived) profile carries `provider` (`ProfileProvider::as_str()`, e.g. `"codex"`, `"claude"`, `"antigravity"`, `"openrouter"`). Archived profiles stay out.
- `quota.source` names the saved provider and version: `"codex app-server <version>"` for Codex, and `<provider> <version>` (never `"codex app-server"`) for non-Codex providers; `null` when there is no saved reading.
- Each saved window in `quota.windows[]` adds:
  - `resetState`: `"expected" | "due" | "unconfirmed" | "confirmed"`, computed by the same rule as desktop `load_profile_quota` (`pending_reset_at_unix <= now` gives `"due"`).
  - `pace`: `{ "state": "fast_burn" | "on_pace" | "idle" | "not_available", "evenPaceBp": <int | null>, "rateBpPerHour": <int | null>, "projectedUsedBp": <int | null> }`, computed from the one shared Rust calculation (`openusage_storage::pace::window_pace` over `Storage::window_pace_points` with `fresh = (quota.state == "current" && !reset_due(resets_at_unix, now))` and `complete = view.audit.reading_status().is_some()`, plus `Storage::past_window_warnings` applied when `!profile.archived && profile.connection_state == Connected && quota.state == "current" && !reset_due && pace.state == PaceState::OnPace` per SC-058). Values use exact integers in basis points, never floating point.

**Pace on bar and terminal text (SC-049, OU-FLEET-003).**

- Pace state uses the SRS words in sentence case: `Fast burn`, `On pace`, `Idle`. When pace is `not_available` (stale, unknown freshness, reset time passed, missing evidence, unknown bounds or insufficient history), compact text and bar outputs show no pace state, even-pace mark or projection; `status --json` reports `"state": "not_available"` with `null` for unknown fields.
- When pace is measured (`Fast burn`, `On pace`, `Idle`), text surfaces (`status`, `statusline`, `widget`, and Waybar `tooltip`) show:
  - pace state (`Fast burn`, `On pace` or `Idle`) unless `--pace-state hide`;
  - even-pace mark as `even <N>%` (remaining direction: `(10000 - evenPaceBp) / 100`, used direction: `evenPaceBp / 100`, exact decimal without trailing zeroes) when `evenPaceBp` is present, unless `--pace-mark hide`;
  - uncapped reset projection as `<N>% projected` (using the same exact decimal without trailing zeroes as `even <N>%`, matching desktop `formatBp`) when `projectedUsedBp` is present (and omitted when `null`, including `Idle` and history-warned `Fast burn` under SC-058), unless `--pace-projection hide`.
- In `openusage widget --waybar`, `text` shows `<N>%` followed by the pace state when pace is measured and `--pace-state show` (and `<N>%` alone when pace is `not_available` or `--pace-state hide`, or `"—"` when unavailable). `tooltip` carries each visible limit with its mark or countdown and the enabled pace details (`--pace-state`, `--pace-mark`, `--pace-projection`).

**Scoped instances and display controls (OU-PORT-001, OU-PORT-004, OU-PORT-006, SC-049).** `status`, `statusline` and `widget` (and bare `openusage`) accept:

- `--profile <UUID>` (repeatable): restrict to matching active profile(s). When set, `local.scopes` is empty so profile-scoped views never attribute device logs to an account (OU-LOG-015).
- `--provider <PROVIDER>` (repeatable): restrict profiles to matching provider(s) (`codex`, `claude`, `antigravity`, `gemini`, `github-copilot`, `kiro`, `openrouter`, `glm`, `deepseek`, `kimi`, `minimax`, `cline`, accepting `claude-code`, `gemini-cli` and `copilot` as aliases) and `local.scopes` to matching tool(s).
- `--limit <KEY>` (repeatable): restrict to matching limit key(s) `<profileId>/<limitId>/<role>` (canonical profile UUID, valid limit ID, and `primary` or `secondary`, matching `tray.v1.json`), with empty `local.scopes`.
- `--direction <remaining|used>` (default `remaining`): changes displayed quota percentage and even-pace mark direction only; in `status` text, `--direction used` renders `<N>% used` (not `left`). Low thresholds (`plenty` >= 50%, `low` 20–49%, `critical` < 20% in Waybar `class`) always evaluate remaining quota (OU-FLEET-003).
- `--pace-state <show|hide>`, `--pace-mark <show|hide>`, `--pace-projection <show|hide>` (each defaults to `show`).
- Invalid options or values exit with code 2 (`usage`, OU-CLI-005). An unknown valid profile UUID produces an empty scope without leaking other profiles.
- Without overriding scope flags, `openusage widget` follows `tray.v1.json` (`order`, `hidden`, `icon`) saved by the desktop app. Explicit `--profile`, `--provider` or `--limit` flags scope an independent instance without editing `tray.v1.json` (and `--limit` shows the requested limit even if hidden in `tray.v1.json`).

**Missing values, marks, privacy and locked states (OU-DATA-024, OU-QUOTA-015, OU-PORT-006, OU-CLI-006).**

- A missing quota stays `Not available` (`null` / `windows: []` in JSON, `"—"` with `class: "unavailable"` and no `percentage` in Waybar) and never becomes `0%` or wins `tightest`. An empty scope or workspace with zero matching profiles gives Waybar `text: "—"`, `class: "empty"`, no `percentage` and `tooltip: "No limits to show"`. Measured `0%` left (100% used) stays `0%` with Waybar `percentage: 0` and `class: "critical"`.
- A passed reset time never confirms a reset: saved percentages stay unchanged, `resetState` is `"due"`, `pace.state` is `"not_available"`, `status` prints `the expected reset time passed`, and `widget` / `widget --waybar` print `Reset time passed` with Waybar `class: "marked"`.
- Freshness and evidence marks keep their exact meanings in `widget` and `widget --waybar`: `Reset time passed` (takes precedence over freshness and evidence marks whenever the reset deadline passed, matching `tray_summary.rs`), `Stale`, `Freshness unknown` (never `Stale`), and `No reading record` (`legacy_gap`), each giving Waybar `class: "marked"`. Non-connected profiles keep their connection label (`Authentication required`, `Unauthorized`, `Offline`, `Unsupported`, `Error`).
- When locked or with no workspace, `openusage widget` prints `OpenUsage locked` (exit 7) or `OpenUsage no data` (exit 8) to standard output like `statusline`; `openusage widget --waybar` exits 0 with `{"text":"—","tooltip":"OpenUsage locked"|"OpenUsage no data","class":"unavailable"}` and no `percentage`.
- Private identifiers — returned emails, local home or source paths, credentials and saved project names — never appear in `status`, `status --json`, `statusline`, `widget` or `widget --waybar`.

**Test interface.** Under `--features native-test` only, `openusage` honors `OPENUSAGE_NATIVE_CLOCK` (an RFC 3339 UTC timestamp) as its evaluation time `now` (matching `openusage-desktop`'s virtual clock in `docs/engineering-workflow.md`). Production builds without `native-test` ignore `OPENUSAGE_NATIVE_CLOCK`.

## SC-063. The background process, one instance and the storage cap

**Test-owner reading, 24 December 2026.** Slice 7a builds the parts of OU-NFR-017, OU-NFR-018, OU-NFR-022 and OU-UI-034 below. The owner did not choose these rules, and each can change later.

**The background (OU-NFR-017, AT-125).** With no window open, no process of the app uses the web view or has its libraries loaded. Starting the same program again does not do that, because the program itself is linked to them. So the background is a second program beside the app: a new `openusage-background`, or the `openusage` CLI. It keeps the tray and all work that goes on with no window today: the alerts, the automatic reads, the scans of local logs, the Claude Code captures, the Rank uploads, private sync with the refresh that the website asks for, and the Weather votes. A login start goes there directly and waits 60 seconds before its first scan (OU-MON-017). Quit in the tray ends everything. The app and the background can be one process that changes its program or two processes.

**Timers (OU-NFR-018).** The tray redraws its countdown every 60 seconds unless the person changes that (OU-UI-029). No timer runs faster than that while the window is closed. The SRS says "the refresh interval" without naming which one.

**Coming back (OU-NFR-001, SC-056 item 8).** The SRS has no time for a window that opens from the tray. The tests use the 1.5 seconds of a cold start, for 30 openings. Each opening starts after the background has taken over. They see when the window appears, not when its content is drawn.

**Memory baseline (OU-NFR-017).** The first accepted release sets it. Until then the baseline is the release build of `f264b6d0`, and more than 10% above it fails. It cannot become worse while the targets of 30 and 200 MiB do not block.

**One instance (OU-UI-034, AT-127).** The rule also holds when the path of the runtime folder is too long for a socket, when there is no runtime folder, when two launches start at the same time, while a closed window hands over to the background, and after a crash. The later launch shows the running window and ends with exit code 0. A second `--background` start opens no window.

**Storage cap (OU-NFR-022).** Logs, caches and the restore points that the app makes by itself stay under 64 MiB together. The app removes the oldest restore points first. It always keeps the point that undoes the last restore, also after a restart, after previews that the person closed, and when that point alone is larger than the cap. While a preview is open, its own point and the point that the person goes back to stay too. Backup files that the person made, the live database and accepted history do not count and are never removed.

**Memory locks.** SQLCipher locks its memory so that the system does not write it to the swap file. Each lock that the system refuses prints a line, which can fill a log. The app keeps the locks and does not repeat that line. Only the Linux checks in CI build SQLCipher without them, to save time. Section 12.2 makes no promise about the swap file, so the app could drop the locks too and become faster. That is the owner's choice, and nothing waits for it.

## SC-062. Launch is tested with 10 accounts

**Owner decision, 24 December 2026.** Before launch, account capacity and speed are tested with 10 accounts. The runs with 14, 50 and 100 accounts in AT-137, AT-138 and §15 move to a later update, because they take long.

- The app still has no account limit (OU-CAP-001 to OU-CAP-006). Adding the eleventh account works, and nothing in the app or its texts names a maximum.
- Existing tests stay as they are, also the ones that already use more accounts. Write no new ones above 11 accounts.
- Until the later runs pass, do not claim a tested number above 10 in the app, the website or the release notes.

## SC-061. Machine prototype three is the target design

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

- `Picture` gets `bed`, a list of places `{x, y, s}` for the dark keys. Each lit key lies on one. The dark keys have their own canvas in `[data-stage]`, painted again only when the view or the size changes.
- The caption says "One key, 20M tokens". Each part is rounded to whole keys, and a part with tokens keeps at least one.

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

- Pictures that only the app has (Waffle, Sunburst, Bars, the other Records, Timeline, Tokens, Duration, Average, Months) come after them. The planner can sit under Forecast. No picture is lost.
- The group "Color by" offers Tools and Models on Days and Clock, and Tools and Tokens on Week and Year.
- Blocks has "Start block", "End block" and "Running". One day has "Day before" and "Day after". Agents says "Activity is off" until the person turns activity on.
- History has the group "Time" with Day and Week, and says "No reading" for a hole. Weather says "Weather is off" with "Turn on", and "Not enough reports yet" for a plan without a result. Plans has "Add plan".

**Racks, year and replay.**

- The regions Models, Projects and Left and the eight numbers show on every view. Each limit in Left is a button with a dial, named like "Work, Five-hour, 62% left, resets in 2h 10m", which opens the details.
- The year strip has the sliders "First day" and "Last day". An arrow moves one day, and Page Up and Page Down move seven. The value read aloud is the date. A press on the strip centres the shown days there and keeps their number. Escape brings the chosen period back. A range chosen on Left or Table opens Days.
- The group "Records" has "Busiest day", "Longest streak" and "Busiest seven days", and each selects its days.
- "Replay" becomes "Stop replay". Escape, P, the key itself and another page stop it. On Left it plays the saved readings of History.
- "Dates" opens a dialog with "First day", "Last day" and "Apply".

**Phone.** The navigation "Main" stays at the bottom. The head has the heading "Overview", Scan logs and "Menu", a dialog with Find, Share Story, Dates and Star on GitHub. The measure key is named "Tokens, switch to estimated value" or "Estimated value, switch to tokens". The period key opens the dialog "Period".

**States.**

- An Offline account keeps its reading in the numbers with the mark "Stale", stays in "Least left now" and shows "Offline" in the Left rack. Its details give the last accepted time. It never says "Disconnected" or "Sign in". An account that must sign in again keeps its reading but does not lead.
- The error bar sits between the view controls and the board, with "Details". A first run keeps the dark board and a list "Tools" with "Not found". Loading shows the dark board in the place where the first picture then appears.
- The desktop Overview fits one screen at 1280 by 800. Table heads stay in view while the rows scroll.

**Speed.** The build of Slice 10a-2 must reach the limit of half the time for the first Overview, because it replaces the first picture and Slice 10a-3 does not. After three failed attempts, report the measured share and what takes the time. The limit then stays due at the end of Slice 10a.

## SC-060. Project names, consent and links

**Test-owner reading, 24 December 2026.** The review of the same day added details that the tests already fixed. Slice 5d builds OU-PROJ-001 to OU-PROJ-004. The tests use the rules below. The owner did not choose them, and each can change later.

**Consent (OU-PROJ-001, OU-PROJ-003).**

- Settings, Tools has one switch for each tool whose logs give both a project and accepted dates: Claude Code, Pi and ZCode. The logs of Qwen Code and Grok name a project too, but no session dates are accepted for them yet, so no range can place its tokens. They have no switch, and their names are never saved. The switch is called "Claude Code projects" and so on, and starts off, also after an upgrade. A switch appears only for a tool that the app found on this computer. Other tools have no switch. Nothing asks at the first launch (SC-032).
- The switch opens a dialog that names the fields (project names and the sessions that belong to them) and says that they stay on this computer, with **Turn on** and **Cancel**. The app then reads the logs again by itself, also when they have not changed.
- When project data from before exists (an upgrade, a restore or an earlier consent), the dialog has **Keep saved names**, **Delete saved names** and **Cancel**. The first two turn the switch on. Until then, no view, reply or export gives the saved names.
- Turning the switch off needs no question and works at once. A scan that is already running saves its totals and no project field. While names of a tool that is off or has no switch are saved, the button "Delete Claude Code project names" opens a dialog that says earlier exports and backups keep theirs, with **Delete** and **Cancel**. Totals stay.
- Without consent, no project field from a scan is saved. The scan adapter or the storage can drop it. A name from before consent can stay there, unseen, until the person keeps or deletes it. Keep replaces the raw name with the alias.

**Names (OU-PROJ-002).**

- A project has an opaque local ID, made from the tool and its own evidence. Two tools with the same alias give two projects.
- The first alias is the folder name that the tool reports, without the person's home folder and the dashes at the start and the end. `<home>/work/web` becomes `work-web`, and a folder outside the home keeps its whole name, such as `home-dev-alpha`. The tools replace separators with dashes, so the app cannot tell which dash was a slash. The person can rename a project.
- Only the folder name that a tool makes from a full path is evidence. For Pi it is between two dashes on each side. For Claude Code it starts with a dash or a drive letter and holds only letters, digits and dashes. A folder that someone named by hand is Unknown. Helper logs in deeper folders belong to the project of the first folder (build check, 24 December).
- "Unknown project" holds every token without a project: tools without evidence, tools that are off and unclear records. Projects plus Unknown equal the total of the same dates and tools.
- A session ID that appears in two project folders is unclear. A session with a start and an end but no day counts (Pi, ZCode, or a kept one) counts only in a range that holds all of it. Otherwise its tokens are Unknown.
- Link and Unlink work at once and change no counts. A linked group takes the alias of the project that was open.

**Views (OU-PROJ-004).**

- The Projects table on Overview has the columns Project, Tool, Sessions, Tokens, Share, Estimated value and Change, starts with the most tokens, sorts by each heading and has the field "Search projects". The first press on Project sorts A to Z. Share is the part of the whole selected total, Unknown included.
- The name is a button. Its dialog shows Tokens, Share, Estimated value, Change, Uncached input, Output, Cache reads and Cache writes, and the tables Tools, Models, Sessions and Days. Models starts with the most tokens. It has **Rename** (field "Project name", **Save**), "Link with ALIAS, TOOL", "Unlink ALIAS, TOOL" and **Close**. It shows no quota.
- Change compares with the same number of local calendar days just before. The percentage is left out when the earlier count is zero or unknown.
- Change is "Not available" when one of the two counts can be incomplete (check of the build, 24 December). That is so when a tool of the project has tokens in Unknown project in the selected or the earlier days, or when the first saved day of such a tool is later than the first earlier day. A project without tokens in fully known earlier days compares with a real zero. For the row "Unknown project" only the first saved day counts, for every tool in the view.
- The pinned scanner reports no single requests, so a recorded request is not available.

**Files (OU-PROJ-003, OU-DATA-027).**

- "Export projects" opens a dialog with the dates, the fields, the Downloads folder and the words "not encrypted", with **Save CSV**, **Save JSON** and **Cancel**. Dates read like "Dec 17". After a save the dialog closes or offers **Close**. The CSV has the columns `project` and `total_tokens`. A text cell that starts with `=`, `+`, `-`, `@`, a tab or a carriage return gets an apostrophe in front. The JSON has `startDate`, `endDate`, `timeZone` and `projects` with `project` and `totalTokens`, and keeps the alias as it is. Both files have a row named "Unknown project".
- "Export all application data" and "Create a backup" each have the box "Include project names", always shown and off by default. Names of a tool that is off are never exported, also with the box on.
- The restore preview says when a backup holds project names. After a restore every switch is off, and turning one on offers Keep and Delete. Keep brings back aliases and links.

**Test interface.** `load_local_usage` keeps its shape. `project` is the alias, and only tools that are on have one. `projects` has one entry for each tool and project, also after a link, and leaves out Unknown project. New fields are optional, and the page accepts replies without them.

**For the implementer.** Settings, Privacy lists project names among the data that the app keeps. That is true only while a switch is on or names are saved.

**Not decided here.** Presentation mode does not exist yet (WB-04, Slice 6b). Its tests must hide project names.

## SC-059. Tokens per minute and Claude Code activity

**Test-owner reading, 23 December 2026.** Astra's review corrected the coverage and hook rules the same day. Slice 5c builds SC-056 items 4 and 5. The tests use the rules below. The owner did not choose them, and each can change later.

**Average tokens per minute (OU-RATE-001).** Most tools save only day totals, so the app can measure an average and never a live speed.

- The rate is the deduplicated saved tokens of the selected dates divided by the minutes that the logs cover in those dates. All minutes count, also nights and idle time. Days are local days in the saved zone, so a day can have 23 or 25 hours.
- A tool's covered time starts at its first saved day, at any date, and ends at its last finished scan. A check that finds the logs unchanged is also a finished scan. A day before the first saved log adds no minutes.
- For several tools, the rate is all their tokens divided by the minutes from the first covered day of any of them to the last scan of any of them. It is not the sum of the separate averages.
- A day is covered only when the tool has a saved entry for it. A saved entry of zero is a verified zero. A day without an entry can be a day off or a lost log, and a finished scan cannot tell them apart. Between the first saved day and the last scan its minutes count, but the day is not covered. Dates without any entry show no rate and never zero. For several tools, coverage counts only the days that every included tool covers.
- The view shows the average, its dates and the coverage as "N of M days". Today counts as a day, with only the minutes up to the scan. The breakdown gives uncached input, cache reads, cache writes and output per minute. A missing part is Not available and does not hide a measured total.
- Rates have one decimal place, half rounded up. A smaller rate above zero shows as <0.1.
- It sits beside the cache breakdown (`data-usage-breakdown="rate"`) and follows the same tool choice.

**Agent activity (OU-AGENT-001).** Claude Code is the only tool in this slice. It documents [hooks](https://code.claude.com/docs/en/hooks) for each state, and SRS §1.3 permits only the Claude hook as a change to another tool's settings. Other tools have no switch.

- Settings has one switch for each tool, "Claude Code activity", off by default. A dialog shows the file and the event, matcher and command of every added hook first, with **Turn on** and **Cancel**. The hooks go to the normal Claude Code folder of SC-045. Undo follows OU-SRC-012, and so does `openusage uninstall --integrations`.
- The hook always exits with 0 and prints nothing, also when OpenUsage is missing or the input is broken. Any other result can block a tool call or answer an approval.
- It keeps the session, subagent and call IDs, the kind of event and the time. It drops names, paths, commands and messages before it writes anything.

| State | Evidence |
|---|---|
| Working | A prompt, a tool call or its result |
| Awaiting approval | `PermissionRequest`, or the `permission_prompt` notification, which is the only event for a sandboxed command that asks for network access |
| Idle | `Stop`, `StopFailure` or `Interrupt` |
| Finished | `SessionEnd`, or `SubagentStop` for a subagent that the app already knows |
| Unknown | 15 minutes without an event in any other state |

- Claude Code reports no event when a person approves a call. A long approved command therefore shows Awaiting approval until it ends or turns Unknown.
- Overview shows a list named "Agent activity" while a tool is on. Subagents sit inside their session. A row shows its state and the number of requests, tool calls and failures. A session counts each call once, including those of its subagents. A failure is a failed tool call or a turn that an API error ended.
- Activity is temporary. A session leaves the list 24 hours after its last event, also when the app restarts in between. Turning the switch off deletes everything at once, so there is nothing left to offer for deletion, and later events from a running session are refused. Activity never enters a backup, export, sync, alert or pace.
- An event with a time later than the app's clock counts as received now.

**Test interface.** With `OPENUSAGE_NATIVE_CLOCK`, the date and time of a log scan and "today" in local usage also follow the virtual clock. `settle` takes in waiting activity events, as it does for status-line captures.

## SC-058. Pace period, one prediction and Weather votes

**Test-owner reading, 23 December 2026.** Astra accepted it with the tests. The [answers](#answers-23-december) came later the same day and change one rule. SC-056 asked for a period that fits the quota window, checked with traces before the freeze. The tests for Slice 4 limit insights use these rules.

**Pace period (OU-FLEET-003, OU-INS-001, OU-INS-003).**

- The period is one tenth of the window and at least 30 minutes. A 5-hour window uses 30 minutes, as before. A one-day window uses 144 minutes.
- A window longer than five days uses whole days, because each day has working hours and a night: one tenth, rounded to the nearest day, at least one. A week uses 24 hours and 30 days use 72 hours. Five days is where a tenth reaches half a day and so rounds to a whole one. Half days round up. No supported tool has a window between one day and a week, or of 15 days, so the tests leave those lengths open.
- The rate runs from the last reading at or before the start of the period to the current reading. When the readings do not reach back that far, the pace is Not available. A new weekly window therefore shows no pace on its first day.
- Below a day, a gap of a third of the period or two halves that differ more than twofold give Not available. For 30 minutes these are the 10 minutes and the 15-minute rates of OU-INS-003.
- A period of whole days has no check of its halves and allows a gap below two thirds of the period, 16 hours for a week.

**Evidence.** `python3 tests/tools/pace_period.py` compares periods on synthetic traces: steady use, office hours and evenings, read every 5 minutes as whole percents. "Wrong" means that the forecast said the limit runs out when it does not, or the reverse.

| Window | Period | Readings with a pace | Shown as Idle | Wrong | Median error at reset |
| --- | --- | ---: | ---: | ---: | ---: |
| 5 hours | 30 minutes | 68% | 9% | 8% | 1 point |
| One day | 30 minutes | 65% | 43% | 13% | 8 points |
| One day | 144 minutes | 72% | 20% | 7% | 2 points |
| Week | 30 minutes, today's rule | 81% | 96% | 48% | 387 points |
| Week | 6 hours | 94% | 36% | 19% | 10 points |
| Week | 24 hours | 83% | 8% | 9% | 4 points |
| Week | 48 hours | 66% | 3% | 8% | 4 points |
| 30 days | 24 hours | 96% | 9% | 11% | 9 points |
| 30 days | 72 hours | 88% | 0% | 8% | 5 points |

The traces are synthetic, so the percentages compare periods. They do not predict a person's accuracy.

**One prediction (OU-INS-001, OU-INS-002).** Both views use every accepted reading of every provider. OU-INS-001 names the person's accepted readings and does not limit them to Official ones. Until now the Left view used only Official Codex readings. Alerts keep their own rule for Unverified readings (OU-AUD-009). On pace goes with Lasts until reset, Fast burn goes with a run-out time before the reset, and Idle or Not available shows no prediction.

A range that reaches the reset says Lasts until reset (OU-INS-002), also when it starts before the reset. Until now Left showed such a range as "or at reset". For the same reading OU-FLEET-003 can say Fast burn, and the reverse is possible too. SC-056 item 3 asks for one projection across views and no contradictory outcomes. OU-FLEET-003 defines the state by the pace alone, so the range gives way and the simple line stays.

A prediction needs a current reading and a reset time that is still ahead. It does not need a confirmed reset, so an account has one in its first window too, for a weekly limit from the second day. Until now Left showed none there while Compare showed a pace. Only confirmed windows count as history.

**Ghost Mode and Weather (OU-INS-004 to OU-INS-006).** Ghost Mode no longer stops at nine past windows. The build may keep a limit of 30, as the prediction does. The usual value shows from five windows. The badge and a vote need ten. Turning the marker off does not stop a vote, and signing in to Rank does not start one. The app sends due votes after each new reading, also when the Left view is closed, and sends a refused vote again after the next reading. It sends an answer again in each new three-hour block, after a refusal and when the answer changed. A request needs at least one such answer and can carry the others with it. A vote names the account's real provider, plan and window length. Turning Weather on first shows what is shared.

**Questions for the owner.** The tests use the recommended answer to the first two. They leave the third open.

1. **Should a weekly pace show when the computer was off for less than 16 hours of the last day?** The usage meter only goes up, so a gap hides when the use happened and not how much. With the 10-minute limit of OU-INS-003, or a limit of 12 hours, a person who closes the laptop for 14 hours each night never sees a weekly pace. With 16 hours they see one for 83% of readings, and it is wrong as often as with the computer always on (15%, office hours only). Recommended: keep 16 hours. The tests use it.
2. **When past windows say that the limit can last and the pace says that it runs out, which one does Left show?** Recommended: the pace, so that Left and Compare say the same. The other answer changes two tests, `a_range_never_reverses_the_measured_state` and `a_range_that_reaches_the_reset_never_reverses_the_measured_state`.
3. **Is more left than usual a yes in Community Weather?** The Unusual badge shows on both sides of the usual range, and OU-INS-005 asks whether the badge is on. The published line says "see unusual drain". Recommended: no, as the app does today, because a yes for low use would make that line wrong.

<a id="answers-23-december"></a>
**Answers, 23 December 2026.** The owner asked for a check of competitors and a debate between Opus 5.6 and Astra. Both reached the same answers ([evidence](reviews/2026-12-23-limit-insight-questions.md)).

1. **Yes.** A weekly pace shows, and the 16-hour limit stays. The frozen tests already say so.
2. **Warn if either one runs out.** This replaces the recommendation above. A qualified history (OU-INS-002) can add a warning and never removes one.
   - The pace runs out and history lasts: Left shows "At this pace" with the run-out time. Compare shows Fast burn and the projected figure. This is today's frozen answer.
   - The pace lasts and most past windows run out: Left shows the range, or its start and "or at reset" when some of them lasted. Compare shows Fast burn, keeps the measured rate, hides the projected figure and counts the account in High burn. On pace would contradict the range, because OU-FLEET-003 defines it as a projection of at most 100%.
   - A tie, or a history that has not qualified, leaves the pace in charge. Idle stays as it is.
3. **No.** Only less left than usual is a yes. More left than usual is a no vote, and the personal Unusual badge stays on both sides.

**When past windows add a warning, 23 December 2026.** The answer says "most past windows run out", which leaves one point open: does a past window count when today's use is much lower? The test review found that the [replay](reviews/2026-12-23-limit-insight-questions.md#replay-of-disagreements) and the first draft of the tests treated this differently. The owner was asked and set the criterion: use the most accurate rule. The coordination thread applied it, and in the replay that is **careful**:

- A pace that lasts has spare time after the reset. A past window counts only when it ran out early enough to use up today's spare time too, so its error added to today's pace ends before the reset. A lighter week gets no warning only because earlier weeks were heavy.
- "Most" means more than half of the past windows of a qualified history. A tie leaves the pace in charge.
- The range starts from the reset: the reset plus the past pace errors, kept between now and the reset. These are not the raw past run-out times when a past pace was fast.
- Past windows add no warning to a limit whose pace is Idle or Not available, because OU-INS-003 hides both forecasts there.

**Reversible choices, not chosen by the owner:** weighing the ten synthetic cases equally, applying the careful rule on that basis, and starting the range from the reset. For a warning added by history, the displayed range cannot begin before the current time. This lower bound is also reversible.

The other rule, broad, counts negative past pace errors without subtracting today's spare time. Share of wrong forecasts among readings with a qualified history:

| Case | Pace alone | Careful | Broad |
|---|---:|---:|---:|
| Week, usual | 27% | 23% | 20% |
| Week, amounts vary | 24% | 21% | 20% |
| Week, half or double the amount | 6% | 6% | 38% |
| Week, changed to steady use | 3% | 4% | 6% |
| Week, changed to another routine | 25% | 25% | 21% |
| 5 hours, usual | 16% | 15% | 13% |
| 5 hours, amounts vary | 13% | 12% | 12% |
| 5 hours, half or double the amount | 6% | 6% | 12% |
| 5 hours, changed to steady use | 1% | 1% | 1% |
| 5 hours, changed to another routine | 28% | 28% | 28% |
| Mean of the rounded percentages | 14.9% | 14.1% | 17.1% |

Two limits: all data is synthetic, and the average gives every case the same weight, which is an assumption. Broad is better in four cases and misses fewer run-outs, almost none in a usual week against 10%. Careful adds few false alarms to the pace alone: 67.3% against 67.1% in a usual week and 8.8% against 8.6% with half or double the amount, where broad gives 84.8% and 58.0%. Astra repeated the first three weekly cases and got the same rates.

The start of the range was compared on the same right warnings of the careful rule. In a usual week it starts too late in 22 of 86 from the reset and in 60 of 86 from today's pace, and the real run-out is inside the range in 63 and 26. With half or double the amount there are only two right warnings, too few to judge.

The scripts and output are kept outside Git in `.tools/limit-insight-replay/` (`replay.py` is careful, `as-written.py` is broad, `times.py` compares the start).

Answer 2 changes one frozen expectation, the On pace half of `a_range_never_reverses_the_measured_state`. The On pace half of `a_range_that_reaches_the_reset_never_reverses_the_measured_state` stays Lasts until reset, because only two of its ten windows ran out early enough. Both cases have new names in the [follow-up tests](acceptance-traceability.md#december-23--warning-follow-up-tests-frozen-at-85650fd5).

**SRS wording for the owner to approve.**

- OU-FLEET-003: "When most qualified past windows say that the limit runs out before the reset, that forecast is the projection."
- OU-INS-002: "Lasts until reset shows only when neither the pace nor most qualified past windows run out first." It replaces the last sentence.
- OU-INS-005: "whether less is left than their usual range" replaces "whether the Unusual badge is on".

**SRS text that only the owner can amend.** OU-FLEET-003 and OU-INS-001 still say the last 30 minutes. OU-INS-003 still says 10 minutes and 15-minute rates. OU-INS-002 has no exception for a range that disagrees with the pace. AT-121 follows them for short windows.

## SC-057. Codex refreshes by itself after a sign-in and after a restart

**Owner decision, 22 December 2026.** After a person signs in to a Codex account, automatic refresh starts by itself, as for the other tools. The account gets one reading at once and then one every 5 minutes. Start monitoring is needed only after Pause.

**After a restart.** SC-055 expects automatic refresh every 5 minutes without a new sign-in or Start monitoring. The question was whether OU-MON-013 or the approval requirements forbid that for Codex. They do not:

- OU-MON-013 says that a restart triggers at most one immediate read for each eligible profile. OU-MON-001 then gives the cycle.
- OU-ACCT-019 wants a completed sign-in and a validated account. Both happened before the restart, and every read checks the account again. OU-AUTH-010 keeps the Codex sign-in in the managed home. The sign-in that OQ-5 asks for after a restart covers only keys and sessions held in memory.
- Add or Connect approved the reviewed Codex program ([SC-004](#sc-004-trusted-companion-preparation-through-add)). OU-PROTO-004 asks for a check of path, version and source before a launch, and the app can repeat that check without a person.

**Reading for independent review, 22 December 2026.** At launch the app prepares the reviewed Codex program in the same way as Add or Connect, when at least one connected Codex account is not archived. Each of those accounts then gets one read at once and its 5-minute schedule. Signed-out and archived accounts get none, and none starts while Codex is turned off. When Codex is turned on again, the connected accounts resume. Without a reviewed program the app starts nothing and keeps the saved readings. An approval by hand in Settings after the launch does not resume reads by itself, as today.

**Test interface.** The implementer builds it. A `native-test` build also accepts the registered synthetic provider as `openusage-codex` beside the app when it prepares Codex at launch. A production build still refuses it.

**A provider floor equal to the interval.** Every adapter declares a 5-minute floor, so today Refresh Now does nothing for these accounts until the next automatic read. SC-055 says that a person who wants a reading sooner presses the button, and that 5 minutes is the interval for every provider. A floor therefore delays Refresh Now only when it is higher than 5 minutes. The 30-second cooldown and provider backoff still apply.

**Open question for the owner.** Should Pause last through a restart (OU-MON-015)? Recommended: yes. Today the other tools resume. The tests do not cover it. The owner has not answered. Queue item 8a takes the recommended option ([SC-065](#sc-065-baseline-gaps-compare-layout-restore-export-receipt-count-gitless-runner-and-persistent-pause)), and the owner can reverse it (coordination thread, 23 December).

## SC-056. Personal usage, Weather and launch usability

The owner approved these changes on 22 December 2026. They supersede conflicting parts of SC-041, SC-049 and SC-050 for launch. Only the owner edits the SRS. The test owner and an independent reviewer must reconcile affected acceptance cases before implementation. These decisions do not authorize weakening existing checks.

A new user should see what is left, when it resets and whether it will last without configuring calculations or understanding the provider. Choose the measurement period, comparison history and confidence checks automatically. Put the explanation and source behind the number. Keep privacy choices explicit and optional. The four concepts (tokens used, limits left, activity and community) need no new tabs.

1. **Pace (Slice 4, OU-FLEET-003, AT-152).** Adapt the observation period to the quota window. The fixed 30 minutes can mistake rounded weekly readings for inactivity or rapid use. Test short and weekly windows, flat readings, sparse changes and gaps. Retain the even-pace mark, Idle, On pace, Fast burn and the distinct-account High burn count. Insufficient evidence means Not available. Choose and verify the period against representative traces before freezing cases.
2. **Ghost Mode (Slice 4, OU-INS-004).** Show the hideable usual-value marker by default after five comparable completed windows. Personal Weather remains the Unusual badge. Require ten comparable windows and two consecutive readings outside the same side of the historical band for the badge. Require ten comparable windows for Weather votes too. Insufficient history is no vote, never a negative vote. Expand history selection beyond the current nine-window cap.
3. **One prediction and separate consent (Slices 4 and 8, OU-INS-001–006).** Use the same accepted observations and projection across views. Show a forecast range only when it beats the simple forecast under OU-INS-002. Test for contradictory outcomes. Keep Ghost visibility independent of Weather consent. Verify actual provider, plan and window grouping, eligible votes outside the Left view, enrollment requirements and failed submissions. Explain what is shared before opt-in. Preserve retention, minimum participation and revocation rules.
4. **Tokens/min (Slice 5c, OU-RATE-001).** Use deduplicated log counts over elapsed minutes, with interval, coverage and cache breakdown available. Show a measured average, never an unsupported live rate. Keep token counts distinct from quota percentages. Missing evidence is not zero.
5. **Agent activity (Slice 5c, OU-AGENT-001).** Off by default with separate opt-in per tool. Show working, awaiting approval, idle or finished only from reliable events. Silence means unknown. Keep activity distinct from quota pace. Approval wait duration, generation speed and first-token latency stay deferred.
6. **Community Weather (Slice 8).** Include it on desktop and web at launch. Show only eligible aggregate results. Do not infer provider changes or enroll someone through a website visit.
7. **MCP (Slice 6c, OU-PORT-002).** Prefer a thin optional read-only interface over saved status with desktop grants. If substantial extra implementation is necessary, record the reason and allow MCP to wait. CSV and JSON export remain in scope.
8. **Performance (Slices 7a and 9, OU-NFR-017, AT-125).** Treat 30 MiB tray and 200 MiB open PSS as optimization targets. Exceeding either alone does not block release. Keep memory measurement, no closed web view, idle CPU, responsiveness and regression checks mandatory. Compare release builds on the same workload, including constrained older hardware and interaction during scans (OU-NFR-002/018/021). Investigate regressions and record evidence for tradeoffs. No replacement memory ceiling.
9. **Website (Slices 8 and 10, OU-WEB-001–004).** Follow desktop terminology, visual hierarchy and behavior on desktop and phone. Preserve private sync, public Rank, Friends and Leagues, installation and linking. The homepage layout and landing choice remain open. Tokenmaxxing is a reference only.

## SC-055. Automatic refresh is fixed at 5 minutes

OU-MON-001 lets the user select 1 to 60 minutes, and OU-MON-002 and OU-UI-029 refer to that choice. Settings offers it today.

**Owner decision, 22 December 2026.** There is no choice of interval. Automatic refresh runs every 5 minutes, and a person who wants a reading sooner presses the refresh button. The setting and its tests go in a separate change, tests first. This also settles the 5-minute floor that the Codex adapter declares and nothing reads: 5 minutes is the interval for every provider. The owner alone edits the SRS, so its text still differs.

## SC-054. When agents push

OU-ENG-012 lets agents push at milestones under a standing approval. [AGENTS.md](../AGENTS.md#publishing) asked for approval of each GitHub write.

**Owner decision, 22 December 2026.** Agents push `main` when a slice is complete, without asking. A complete slice is the milestone of OU-ENG-012, so the SRS does not change. Pull requests need explicit approval, which is stricter than OU-ENG-012. Releases, deployments and other branches need it too. On the same day the owner asked for the first push after a privacy check. Names, account handles and real usage data were removed from the unpushed history first. Published data stays synthetic.

## SC-053. Which days the bundled price table covers

OU-COST-001 asks for the effective price of each component. OU-LOG-026 says that saved days gain their estimated value when the bundled table gains a model, and that the detail panel shows the date of the table. AT-115 checks that past days gain their value.

Slice 5b took the first rule strictly. Its bundled prices carry the commit date of the table, 2 November 2026, and apply to that day alone (`usage_evidence.rs:739`). With 30 days of three known models, 4.8 million tokens had a price and 139.2 million had none. The scanner prices all of those days from its own copy of the table, and other pages show that estimate.

**Reading for independent review, 22 December.** The bundled table applies to every saved day of a model that it prices. The panel names the date of the table, so a reader can see that an older day uses a later price. A price entry with a known start date still wins from that date. An unknown model or component stays unpriced. The panel shows one scanner estimate for each currency, the exact sum of the saved rows, and not one amount for each row.

The frozen cases use injected prices and one scanner amount, so this reading changes none of them. The test owner adds a case with several models and days first.

## SC-052. Which reads start the manual cooldown

OU-MON-002 applies OU-MON-005 to Refresh Now and provider updates. It explicitly restarts the scheduled interval after any read. OU-MON-005 calls the separate 30-second limit a per-profile manual-refresh cooldown without naming its starting event.

At `b45886d`, the Slice 2b [interval journey](../tests/native/interval.mjs#L148) starts scheduled work at zero, rejects both early triggers at 29,999 ms and admits them at 30,000 ms through `request_early`. The [live monitoring journey](../tests/native/monitoring.mjs#L601) requires the same profile to start a manual read less than 30 seconds after a scheduled start. The provider tests also expect no manual delay after scheduled success or typed authentication and identity failures. Commit `4162f0f` records every start in both paths.

**Reading for independent review, 22 December.** The owner asked to follow the SRS and competitor practice. OU-MON-005 names a manual cooldown. OU-MON-002 extends it to provider updates and explicitly applies the scheduled interval to every read. A scheduled start therefore resets the interval alone. A started Refresh Now or provider update resets both timers for that profile, even on failure. Rejected requests reset neither. Active requests, provider retry times, transient backoff, adapter floors and two-second same-provider spacing still apply.

The competitor review found that [OpenUsage for macOS](https://github.com/robinebers/openusage/blob/164413960885dbe7e240ab17a36aa8e605247061/Sources/OpenUsage/Stores/RefreshBackoff.swift#L16-L22) distinguishes forced refreshes while retaining provider-requested waits. [CodexBar](https://github.com/steipete/CodexBar/blob/ef89323e28c36716a57b18d836d0760cacbda5dc/Sources/CodexBar/Providers/Claude/ClaudeOAuthUsageRateLimitGate.swift#L32-L43) also distinguishes user interaction. Its provider-limit exception does not apply here. Neither source defines the OpenUsage 30-second duration.

The interval journey checks both trigger orders, rejection at 29,999 ms and admission at 30,000 ms from an early start, plus the new scheduled deadline. The live journey retains its under-30-second admission check.

## SC-051. Slice 3b provider evidence: Qwen route and Copilot client

21 December 2026. Claude wrote the Slice 3b fixtures. A Gemini Helium scout read the competitor adapters and fixtures under rule 22. Claude then read the cited parts and the provider documents. Each fixture under `tests/contract/adapters/` names its sources.

**Owner decision needed: Qwen.** No public interface reads the Alibaba Coding Plan quota with a user key. CodexBar (`docs/alibaba-coding-plan.md`, `docs/qwen-cloud.md`), tidemark (`alibaba.rs`) and onWatch read it through console cookies and a `sec_token`. Their API-key attempts return `ConsoleNeedLogin`. OU-SRC-008 and SC-048 prohibit cookies. opencode-quota runs Alibaba's own `bl usage token-plan --output json`, which is the provider CLI route. Only `janekbaraniewski/openusage` calls `dashscope.aliyuncs.com/api/v1/quotas` with a key. No document or other project confirms that endpoint. The SC-048 table and the 3a test (`quota_routes_follow_the_sc048_table`) still say `user_key`. The options:

1. Provider CLI. Read `bl usage token-plan --output json` in the profile's own home. The 3a route changes to `provider_cli`. A test-owner change corrects the 3a row, and Astra reviews it.
2. Not available. Show `no_documented_interface` with this entry as evidence. The 3a row changes to `none`.
3. Keep the user key route and test the unconfirmed `/api/v1/quotas` endpoint. Claude does not recommend this: no source shows its response.

**Owner decision, 21 December 2026: option 2.** OpenUsage does not read the Qwen quota, as for Cursor and Grok. The Qwen quota route is `none` with the reason `no_documented_interface` and this entry as evidence. Qwen local logs stay as the catalog lists them. Where SC-048 and SC-050 item 1 list Qwen as a user key provider, this decision governs. The 3a test row moved from `user_key` to `none`. Astra reviews that correction in the Slice 3 review. Slice 3b has no Qwen fixture.

**Copilot client identity.** CodexBar and quotio sign in with the public client ID of VS Code (`Iv1.b507a08c87ecfe98`). AIUsage uses the one of the GitHub CLI (`178c6fc778ccc68e1d6a`). CodexBar also sends VS Code editor headers and a Copilot Chat user agent. OU-SRC-009 prohibits a hidden client identity, so the 3b journey rejects both client IDs and those headers. OpenUsage needs its own OAuth app. Nobody has checked that `copilot_internal/user` accepts a token from another OAuth app. That check needs a real account under OU-AUD-006.

**Other readings.**

- Kiro: `kiro-cli chat --no-interactive /usage --v2` prints text, not JSON. CodexBar reports that kiro-cli 3 sends `/usage` to the model as a prompt without `--v2`. The fixture therefore requires one run and no retry without `--v2` (AT-37).
- Antigravity: CodexBar and two other projects now run `agy usage --json` on agy 1.5.22 and later. tokscale runs `agy -p /usage --output-format json`. Both print the same JSON. The fixture keeps the SC-049 command.
- Kimi: the fixture reads the Moonshot balance on `api.moonshot.ai` in USD (SC-048). The Kimi Code plan endpoint needs a different key and stays out.
- MiniMax: projects disagree on the meaning of the usage counts on the China host. The fixture reads the remaining percentages on `api.minimax.io` only.
- GLM: projects send the key with and without `Bearer`. The fixture accepts both.
- License: `Dicklesworthstone/coding_agent_usage_tracker` adds a rider for OpenAI and Anthropic to MIT. onWatch is GPL-3.0 and cockpit-tools has no license. No fixture copies from them.

## SC-050. First-release deferrals and the competitor floor

December 21, 2026. Claude listed 15 Slice 3–9 rules that the first release could defer. The owner decided each one. The owner told the agents to apply this entry without an SRS edit. Where SRS 3.5 conflicts with this entry, this entry governs the first release. The SRS text stays as it is until the owner edits it.

**Competitor floor (owner rule).** The first release has at least every feature that a competitor ships. Every feature that the release keeps must work. A competitor is a project in the [SC-049 analysis](#sc-049-competitive-analysis-and-the-antigravity-rule), the [launch research](requirements/monitoring-launch.md) or the [idea ledger](idea-ledger.md#competitive-analysis-december-20). This rule does not override observe-only scope (SC-048), the access rules of OU-SRC-007 or §1.3.

**Kept for launch.**

| # | Rule | Slice |
|---|---|---|
| 1 | OU-FLEET-005 and the SC-048 route table: Copilot device flow, Kiro CLI and the seven user-key providers | 3b |
| 4 | OU-PROJ-001–004, all project analysis | 5d |
| 6 | OU-PORT-004 and OU-UI-029: floating widget, Plasma 6 widget, GNOME panel entry | 6b |
| 7 | OU-PORT-006 and the OU-FLEET-003 compact roster and page cycling | 6b |
| 13 | OU-NFR-017, at most 30 MiB PSS closed to the tray | 7 |
| 14 | Kani proofs and mutation gates | 9 |
| 15 | AT-137 scale runs at 50 and 100 profiles | 7 |

**Deferred until after launch.**

| # | Rule | What the first release does |
|---|---|---|
| 8 | OU-PORT-005 controls on compact surfaces | Compact surfaces show readings only. They have no account controls and no refresh button. Collection runs automatically on the user interval (default 5 minutes, OU-MON-002). The tray menu keeps Open dashboard and Quit. AT-151 checks this reduced journey. |
| 11 | Suspend-aware clocks on Windows and macOS (Slice 7) | Sleep and wake are tested on Linux only. Windows and macOS stay labelled previews (§0.6.3). |

**Decided by competitor evidence.** The owner rule: keep a feature when a competitor ships it, defer it when none does. Claude read each competitor README on 21 December 2026. These are the maintainers' own descriptions. Nobody installed a competitor.

| # | Rule | Decision | Evidence |
|---|---|---|---|
| 2 | OU-AGENT-001 and approval wait time (SC-049) | Defer (owner correction) | [ccdeck](https://github.com/BarganConstantin/ccdeck) shows which session "is working, which is waiting for you, which is done". [VibeBar](https://github.com/yelog/vibebar) shows the states running, awaiting_input, idle, stopped and unknown. [Agent HUD](https://github.com/jazzenchen/agent-hud-open) shows "who is working and who is waiting". [Token Monitor](https://github.com/Javis603/token-monitor) groups parent and subagent sessions. OpenUsage still never answers an approval (SC-048). |
| 3a | OU-RATE-001 generation speed and token burn | Defer (owner correction) | Token Monitor: "an optional live readout of generation speed in `tok/s` or total burn in `tok/min`". |
| 3b | OU-RATE-001 time to first token | Defer | No README names it. The launch research cited VibeBar for first-token latency, but its README does not show it. |
| 5 | OU-PORT-002, the read-only MCP interface | Keep | [Codeburn](https://github.com/getagentseal/codeburn) registers `codeburn mcp` as an MCP server. [Coding Agent Usage Tracker](https://github.com/Dicklesworthstone/coding_agent_usage_tracker) exposes account health through MCP. |
| 9 | OU-COST-001 local price overrides and manual exchange rates | Defer (owner correction) | Token Monitor shows cost in several currencies, lets the user override exchange rates and override the price of any model. Codeburn documents currency and price overrides. OpenUsage keeps manual dated rates only and contacts no rate service. |
| 10 | OU-FLEET-001 user-defined account groups | Defer | No README shows a group that the user defines. [CodexBar](https://github.com/steipete/CodexBar) groups by provider and currency. [Robin Ebers' OpenUsage](https://github.com/robinebers/openusage) puts several accounts on one provider card. The provider group of OU-FLEET-003 stays. |
| 12 | Capacity Weather on the website | Defer | No competitor has community Weather. The ccdeck incident chip reads provider status pages, which is the post-launch outage badge (CA-09). Weather stays on the desktop. |

**Owner correction, same day.** The owner deferred items 2, 3a and 9 until after launch, although competitors ship them. For item 9, the first release keeps the other OU-COST-001 rules: separate price categories, incomplete-coverage marks and no sum across currencies. The evidence above stays as the record. With 3b also deferred, Slice 5c has no first-release work. Agent activity, approval wait time, generation speed, token burn and time to first token all wait for a later release.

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

## SC-047. Independent monitoring and control scope

20 December 2026. The owner requires customizable standalone widgets, tray, bar and icon use without the main dashboard. This supersedes the native widget exclusion in §0.10. Keep one combined launch. See OU-PORT-004–006 and AT-151–152. The owner also chose to expand controls and will specify which operations. That choice establishes direction only. No blanket approval for proxies, credential changes, command execution, remote triggers, automatic switching or writes to other applications. Before implementing each selected operation, record its initiating user, target, privileges, confirmation, effect on running sessions, cancellation, rollback and failure test. Until then §1.3 applies.

Engineering interpretations in this reconciliation include independent surface settings, accessible accents, local CSV/JSON export on request, manual exchange rates, explicit encrypted project backup selection, disabled restored permissions, scale benchmarks and the fixed-window pace classification. No automatic publishing, arbitrary theme code or external login changes were inferred. See the [decision table](requirements/monitoring-launch.md#launch-decisions).

## SC-046. Account capacity and monitoring scope

20 December 2026. The owner requested a single production release, a review of fixed limits and the full monitoring workflow, including project analysis by consent. The owner explicitly authorized the SRS edit. The engineering interpretation removes the ten-account ceiling and keeps bounded work. Ten remains a performance fixture. The proposed scale points and operational rules in §10B are engineering decisions. The [reference review](requirements/monitoring-launch.md) identifies the sources, practical limits and open decisions.

The existing CP-01 and database checks enforce the old ceiling. They are valid evidence for 3.3. Their expectation conflicts with revised AT-03. Keep that history. The acceptance owner must reconcile the tests separately before implementation. The new project permission supersedes earlier automatic folder attribution. Do not treat folder access as consent. Section 1.3 still excludes credential borrowing, workload rotation and native mobile clients. Proxy routing and inference execution remain outside the observer boundary pending an explicit scope decision.

## December 20, 2026 — consent and evidence compatibility

OU-LOG-022 and AT-112 require an explicit opt-out to survive restart. The old inline fixture in `workspace/local_logs.rs` treated timestamps as proof of a defective save. A deliberate first-save opt-out produces the same record. The corrected journey preserves the withdrawal through discovery and checks that the person can turn that tool on without changing other opt-outs. The owner clarified on December 20 that there is no earlier workspace to recover during development. No repair migration or bulk recovery control is needed for this build. The upgrade case in OU-LOG-022 remains unverified for a database from an affected build.

OU-ID-013 and OU-AUD-001 require distinct evidence for CLI sources. Schema 19 permits only the Codex adapter. Migration 20 preserves existing records and changes the evidence constraints. The native activity history fixture now compares the database version with the migration list. The previous literal 19 rejected every migrated workspace. The native journey independently counts migrations in `tests/native/schema.mjs`.

## SC-045: Claude `statusLine` hook default target

December 19, 2026. Installing the opt-in Claude Code `statusLine` hook defaults to the user's normal Claude Code config directory (`$CLAUDE_CONFIG_DIR` if a single absolute path, else `~/.claude`) so normal Claude Code usage captures rate limits without forcing a separate launch wrapper. Passing `scope: "isolated"` targets the profile's isolated config directory instead. The hook checks `command -v` and exit codes `126`/`127` so missing or broken `openusage` falls back to the chained command without running it twice, records ownership per `--profile` ID so one profile cannot overwrite or remove another's hook, stores a raw byte-for-byte backup for Undo, and is removed from both default and isolated locations on Undo. Under `native-test` and unit tests, only explicit `OPENUSAGE_NATIVE_CLAUDE_DIR` is honored so tests never touch real home folders.

## SC-044: one requirement set in the SRS

December 19, 2026. The owner asked to merge the implicit requirements and the requirements research into one file, consolidated with the SRS, and then to apply the changes to [the SRS](SRS.md) directly: add only what is necessary and replace redundant or outdated text.

**Result.** Baseline 3.3 adopts SC-035, SC-036, SC-041, SC-042, the Leagues rules of SC-039, and the combined reading of SC-024. Section 22.0 lists each change. Appendix A maps every IMP and RQ ID to its requirement, acceptance test, priority, and change. The two source files now point to the SRS. Implementation evidence for the 13 requirements that likely fail moved to [implementation status](implementation-status.md#requirement-checks-of-december-19).

**Readings made by agents under the December 17 autonomy rule.** Day boundaries follow the system zone unless the user picks one, and saved days keep their dates (OU-LOG-010). Rank folds days older than 400 into months and deletes accounts idle for 12 months, following the owner's December 18 retention request (OU-BOARD-017). OpenUsage-added prices stay and are marked (OU-LOG-026).

## SC-042: several accounts per tool and how tools sign in

December 19, 2026 note. Slices A1 (`6f57aac`), A2 (`a559803`), A4 (`openusage capture claude`, `fdd360a`), and A5 (`provider`/`authMode` IPC and `create_profile_for`, `fdd360a`) are on local `main`. Codex browser sign-in (`OU-ACCT-005`, `SC-005`) remains blocked because the pinned Codex CLI binds fixed port `1455` and sends `/cancel` to any pre-existing listener (upstream issue `27618`). Antigravity `agy usage --json` remains manual-only pending a verified fixture and consumer ToS posture; Gemini CLI remains `local_only`.

December 18, 2026. The owner asked for sign-in that works like t3code: add several accounts for one tool, each with its own subscription, and track each account's limits.

**Requirement.** A person can add more than one account for Codex (including browser sign-in), Claude Code, Gemini and Antigravity. Each account shows its own limits and resets. Usage read from local logs is matched to the right account wherever the log files carry enough to do so. Where they do not, the usage stays on the tool and is never guessed onto an account.

**Reading.** The 2026-12-18 design keeps credentials with the tools:

- Codex: the existing app-server device sign-in in a new empty `CODEX_HOME`. Browser sign-in needs a fixed callback port (SC-005), so it waits for the OU-ACCT-005 waiver.
- Claude Code: one profile is one Claude config folder. A consented `statusLine` hook (`openusage capture claude`) chains the old command, keeps only `rate_limits` and sends them to the app over a local socket. Identity stays unverified. OpenUsage never holds Claude.ai tokens, because Anthropic's terms forbid it.
- Antigravity: `agy usage --json` (agy 1.5.22 or later), one ambient account at launch. Replaced: several accounts, each in its own home (OU-ACCT-022), and a person starts each refresh ([SC-049](#sc-049-competitive-analysis-and-the-antigravity-rule)).
- Gemini CLI: no documented quota interface, so it stays local-log only.
- Sign-in has its own process slot, apart from the two collection slots (OU-PROC-002).

Storage must allow any provider (provisional identity, a source method that is not Codex-only, no `provider='openai'` assumption). The web snapshot parser must accept more than Codex before Claude or Antigravity data reaches the website. Build order: storage, login slot, Add account with OU-ACCT-021 suggestions, Claude adapter, records. Tests come first and stay frozen ([engineering practices](engineering-practices.md)).

**Open.** OU-ACCT-005 needs the owner's waiver to defer Codex browser sign-in. SRS OU-SRC-007 still bans other tools' saved credentials, which is why the tools sign in themselves.

## SC-043: handoff-complete documentation

December 18, 2026. The owner asked that every requirement and working rule live in the repository, so a move to Codex or another agent needs no re-explaining of requirements, verification criteria or acceptance criteria.

**Requirement.** Product facts go to the SRS (owner edits) or [srs-clarifications.md](srs-clarifications.md). Working rules go to [engineering-practices.md](engineering-practices.md). The ordered work list and open owner decisions go to [task-queue.md](task-queue.md). An agent that learns a new owner rule records it in one of these files in the same change. Chat history and private agent memory are not a source of record.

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

## SC-040: predicted usage, a print for each feature, and a simpler Overview

December 12, 2026. The owner asked for predicted usage ("My predicted usage and everything. Those are such a good feature"), a shareable 1080 × 1920 print for each feature, and an Overview that is less cluttered but not sparse. The [ontology draft](design/interactive-dashboard.md#three-nouns-one-time-axis-five-gestures) and the [idea ledger](idea-ledger.md) hold the proposal.

| Requirement in conflict | Proposal for the owner |
|---|---|
| Section 1.3 excludes projections. WB-19 needs validation. | Show a P20 to P80 range for the time to exhaustion, only in the future zone of the time strip. Hide it under the conditions in the ontology draft. Never put it in notifications, account choice or provider readings. |
| OU-SHARE-001–010 list the approved share fields | Add one print for each feature, built from the current picture with the period, the handle and one number. Hide project names by default. A Review print can show one ratio of estimated value to plan price, with no advice. |
| The workbench design baseline keeps eight facts | Keep four facts that follow Pin and Scrub. Keep the streak and the least-left value live in the side column. |

Until the owner amends these requirements, SRS 3.2 stays normative and the forecast stays a prototype.

## SC-039: playful workbench and community scope

December 12, 2026. The owner requested [all ten features](workbench-requirements.md#playful-workbench) together with the existing workbench proposals. The desktop sets the quality bar. The website shares the build and the approved visual interactions. This supersedes the sequencing and forecast deferral proposed in SC-038. The owner requested documentation before authorizing implementation.

| Baseline boundary | Resolution needed for this release |
|---|---|
| Sections 1.3 and 2, OU-SEC-001, OU-PLAT-010 | Capacity Weather needs an owner-approved purpose, architecture, privacy model and data contract. No implicit telemetry, credential access or reuse of private snapshots. |
| Section 22, Sections 14A–14C | Leagues need explicit scope for membership, visibility, permitted data, moderation and deletion. Public Rank authorization alone is insufficient. |
| Section 1.3, OU-STATE-004, OU-QUOTA-015 | Historical comparisons can use observed values. A time-to-exhaustion projection requires an explicit amendment and validation. Never treat a forecast as a provider reading. |
| OU-SYNC-004–006/010/018, OU-WEB-004 | Review the encrypted summary fields needed for parity. Keep local-only controls and excluded data on device. |
| OU-SHARE-001–010 | Extend personal records and offline art within the approved fields. Subscription Review makes no payment or savings claim. |

Until the owner amends the affected requirements, [SRS 3.2](SRS.md) remains normative. Record unresolved conflicts as launch blockers in the [same build](implementation-slices.md#workbench-priorities-for-review).

### December 12 implementation decisions for owner review

The owner authorized local implementation and verification in one coordinated build. The following scope changes are proposed only. They confer no permission to upload, operate a service, access a real account or change the SRS.

- **WB-19.** Amend Section 1.3 only for an explicitly enabled, on-device experiment showing a separate time range to zero for one confirmed quota window. Never modify a reading, alert, account order or provider action. No production display until the [frozen validation gate](implementation-slices.md#forecast-evaluation-protocol) passes. Reject the experiment if the result does not beat recent pace.
- **WB-28.** Permit a separate invite-only group service under Sections 14 and 22. A member accepts a one-use invitation, sees the roster, chooses a group alias and previews exactly one UTC week of self-reported daily token counts before sharing. No other fields, automatic membership, public indexing or cross-group identity. Invitations expire in 24 hours, one redemption per invited identity, 20 invitations per organizer per day, 32 members per group. Check membership and blocks on every read and write. A departure or removal revokes all access immediately and erases that member's rows and recomputes standings. Keep weekly history for 28 days. Provide leave, block and report actions, organizer removal and an appeal path. Keep reports separately for at most 30 days. No group result enters public Rank.
- **WB-29.** Permit a separate, off-by-default service solely to compare unusual depletion with consenting peers. No raw samples, exact observation times, hardware identifiers or reuse of private keys, snapshots or public uploads. Compute 30-minute changes locally. A candidate requires 30 comparable intervals across at least ten prior confirmed generations. Flag strictly above the empirical 95th percentile. Group only by approved provider, plan version, duration, role and measurement version. Give one account one replaceable bit per nonoverlapping UTC hour using an independently authenticated single-use contribution token. Enforce issuance quotas and revocation at the issuer. Keep a separate withdrawal capability and delete reports on request or within 24 hours. Release one fixed aggregate per closed hour with at least 100 distinct participants, at least ten in each outcome, a rounded percentage, sample size and 95% Wilson interval. No arbitrary queries or small-cell differencing. Suppress suspect cohorts and withdraw the aggregate on erasure. This design requires independent privacy, bias, collusion, abuse and statistical review before collection.
- **WB-15/20–27.** Allow a separately consented v2 encrypted summary extension for read-only parity. Permit per-window position, median, match and omission counts, coarse replay frames, milestone dates, missing-day and coverage counts only. Keep reserves, work bookmarks, watch state, account and project labels, session data and evidence identifiers local. Preserve the v1 size limit and independent revision and key-epoch checks. Require exact field preview, version negotiation and per-source withdrawal before enabling v2. Legacy readers must expose unsupported data as unavailable.

## SC-038: workbench and website scope

December 12, 2026. The owner requested product recommendations and requirements before deciding how to proceed. The [draft](workbench-requirements.md) proposes the following interpretation and amendments.

- Keep the website in the first release under Section 0.9. Approve moving the existing tray and wake requirements forward with it. Closing to tray leaves the app running. Section 1.3 still rules out a separate collector that survives Quit.
- Add the draft's personal reserves, recovery watches, work blocks and display controls to Sections 6, 10 and 11 if adopted. Keep OU-ALERT-001 thresholds and OU-RESET-001–006. A personal margin changes no provider limit.
- Keep account comparison within OU-UI-004. Do not rotate accounts or submit test workloads. Keep subscription review within OU-SHARE-009. No paid-spend projections or savings claims.
- Keep WB-18/19 outside launch. Section 1.3 excludes projections. Require explicit owner clarification of any narrow exception for quota forecasts, with validation, before exposing one.
- Keep local planning data out of the approved sync payload. Any future web access to that data needs a separate scope and privacy decision under OU-SYNC-004–006.

The draft adds no OU or AT numbers. The owner controls changes to [SRS 3.2](SRS.md).

## SC-037: dollars on Overview, uploads for every tool, and the Rank field

Recorded December 11, 2026. The owner compared OpenUsage with the public [tokenmaxxing](https://tokenmaxxing.sh/) leaderboard and made three decisions.

1. Overview gets one Tokens | Estimated value switch, like the Spend | Tokens switch of tokenmaxxing. The charts with dated estimates redraw in estimated dollars. Hour charts and token types stay in tokens, because the logs give no price for them. The label says Estimated value under OU-LOG-014 and OU-SHARE-008. It never says Spend.
2. A leaderboard upload sends the total tokens and the estimate for every tool. A token type that a tool does not report stays out of the upload. It does not become zero. The undated total of a tool stays out of the upload, and it does not stop the upload. This closes the open item in SC-036. OU-BOARD-003 permits token counts, so the SRS text is unchanged.
3. Each Rank board row adds Active days and Last active. The service counts both from the dates that OU-BOARD-003 permits. Rank also gets back the Field view of the November 30 prototype: one bar chart of all participants, with the user's place in it. For this chart the service gives only a count for each bin. It gives no login and no total for a person outside the public rows.

## SC-036: all scanner tools on before AT-65

Recorded December 11, 2026. The owner asked for Gemini CLI, OpenCode, and the other tools that tokenmaxxing covers. Offered three choices, the owner chose to turn on all eighteen catalog tools everywhere, with no Preview mark, including leaderboard uploads.

Before this decision, the catalog enabled only Claude Code and Codex, because the other sixteen tools had not passed AT-65. Known gaps stay true: the pinned scanner counts a copied Amp thread twice ([SC-023](#sc-023-copied-amp-usage-in-the-pinned-scanner)), and Kilo and Pi fail copy and branch cases. Usage that the scanner reports without a date stays outside dated views ([SC-022](#sc-022-incomplete-metrics-from-the-other-local-tools)). Missing metrics stay unavailable. Qualification under L-1f11 continues, and a fix changes counts without a mark. OU-LOG-009 and the L-1f11 gate "Enable only qualified tools" need the owner's amendment.

Added December 11, 2026: all sixteen extra tools use the scanner's daily rows, so their usage reaches daily views. The scanner dates a record with no time as January 1, 1970. Rows dated before 2000 therefore stay in one undated total. A leaderboard upload refused an undated total and a model without token types, so the saved usage of these tools stopped every upload. [SC-037](#sc-037-dollars-on-overview-uploads-for-every-tool-and-the-rank-field) records the owner's decision.

## SC-035: public leaderboard before joining

Recorded December 11, 2026. The owner tested Rank and said that the page "was supposed to be leaderboard". They pointed to the approved December 1 prototype, which shows the public board and the user's would-be place before joining.

OU-BOARD-001 says that the app does not contact the service before the user joins. The owner's decision reads it as follows: before joining, the app can read the public standings only when the user opens Rank or changes its period or metric. The read sends no credential and no usage. The app never reads at launch or in the background, and it uploads nothing before Join. The app compares local totals with the public rows on the device. The normative SRS text is unchanged until the owner amends OU-BOARD-001.

## SC-034: private sync architecture

Recorded November 26, 2026. The later owner-approved private sync service design supersedes the [earlier proposal](decisions/2026-11-26-private-web-sync.md). GitHub sign-in happens on the desktop. A browser links through a one-time code. Use one key per desktop and one SQLite Durable Object per user. The [packet contract](data-contracts.md#private-sync-snapshot) defines the bytes for OU-SYNC-008 and OU-SYNC-018. This entry records the implementation reading of OU-SYNC-003, OU-SYNC-015, and OU-WEB-007.

## SC-033: website workspace in the first release

Recorded November 26, 2026. Owner decisions the same day. The owner asked to amend the SRS to baseline 3.2 now and to fold in SC-032.

An earlier reading treated the website as a download page. The owner's requirement is a second workspace. The user runs OpenUsage on Linux, opens the website on a phone or laptop, and sees the same usage and remaining quota as the desktop workspace. The owner named tokenmaxxing as the model for the flow: run once, keep coding, and open the website anywhere. The [requirements review](reviews/2026-11-26-web-workspace-requirements.md) records the source analysis and the comparison with other tools.

Decisions:

1. **Launch.** The first public download includes the website, private sync, public web profiles, and the leaderboard. The project launches on Linux and fixes reported problems after launch. This removes Stage 3 and amends owner decision 6 of November 13.
2. **Refresh.** Refresh on the website asks the linked desktop to collect. SRS 1.3 excluded remote workload control, and OU-SYNC-007 prohibited reads from a website refresh. Reading: a refresh request is a normal Refresh Now on a running desktop under OU-MON-005. It sends no workload to a provider and cannot bypass the cooldown or backoff. Section 1.3 keeps its exclusion and names this one permitted request (OU-SYNC-017).
3. **Encryption.** Private sync is end-to-end encrypted (OU-SYNC-018). The service cannot compute private charts or totals. The browser decrypts each snapshot and computes with the desktop's definitions. The leaderboard and public profiles stay readable by the service, because their data is public by choice.
4. **Browser key.** A browser gets the key from a desktop QR code or copy link, with the key in the URL fragment (OU-SYNC-019). The desktop must be at hand once for each browser. A lost key costs a new link, not data, because the desktop keeps local history (OU-SYNC-020).
5. **Sign-in.** GitHub only (OU-WEB-007). One sign-in can serve the dashboard, the profile, and the leaderboard. Each keeps its own consent, so OU-SYNC-001 and owner decision 4 of November 13 still hold.
6. **Public profiles.** Opt-in at launch and off by default, with leaderboard fields only (OU-BOARD-012).
7. **Domain.** The owner buys a domain before launch, after the rest of the setup works. OU-WEB-008 keeps builds independent of the final origin. Development uses a configured test origin.
8. **Design approval.** The owner approved the [private sync decision](decisions/2026-11-26-private-sync-service.md) and said "do not over-engineer, focus on the user experience". Reading: "GitHub only" sets the sign-in method. A phone that scans the desktop QR code needs no second sign-in. Private-sync secrets live in the encrypted database, which resolves OQ-5 for sync only. After a browser revocation, other browsers scan a new QR code.

Readings recorded with this update:

- A refresh request also runs one local log scan, because token history comes from local logs.
- The installation flow links to the source repository. This supports the adoption goal in owner decision 1 of November 2. It is not the purpose of the website.
- End-to-end encryption has one limit in a browser. The service delivers the website code, so a compromised service can deliver code that reads the key. OU-SYNC-015 requires the architecture decision to state this limit and its controls.

The [private sync decision](decisions/2026-11-26-private-sync-service.md) chose the host and the refresh path.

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

## SC-031: evidence for historical readings

Recorded November 16, 2026. Owner decision November 19, 2026.
The first release requires complete evidence for every historical reading.
OU-AUD-001 remains in force. The SRS remains unchanged.
Some existing histories lack the response hashes, format fingerprints, and
check records needed to meet that requirement.

Preserve the original values, times, bindings, provider versions, and source kinds.
Do not invent response hashes, adapter revisions, checks, comparisons, or earlier evidence records.
A stored provider version does not establish an adapter revision.
Only a trusted migration can mark an existing run as a historical evidence gap.
A new acceptance must supply complete evidence, including a delayed response through a non-live acceptance method.
Missing evidence on another run must remain invalid.

Source level describes the adapter interface. It establishes no verified identity or real-account qualification.
Synthetic fixtures retain their `test_fixture` provenance.
Evidence availability stays separate from the four reading statuses.
Each historical reading needs evidence tied to its original observation.
A fresh reading establishes only its own observation. A migration marker
records a gap and fails the release requirement. Preserve the original records
while the project determines whether their evidence can be recovered. Release
acceptance remains open. Any decision to remove saved data needs separate
owner authorization.

## SC-030: explicit public departure after credential loss

Recorded November 15, 2026. Implementation reading, SRS unchanged.
OU-BOARD-001 keeps service access off by default.
OU-BOARD-010 requires public departure even when local deletion removed an enrollment credential.
An explicit `board leave --reauthorize` starts fresh GitHub authorization after consent.
This recovery action creates no enrollment and consumes no device slot.
Ordinary launch, status, and dry run remain offline.

Fresh numeric GitHub identity authorizes public departure.
The service checks an optional exact service-token hash in the same deletion transaction.
Only that match permits local cleanup.
A login or device UUID is insufficient because logins can change and device IDs can recur across accounts.
Unrelated or unverified local enrollment remains.
A separate explicit `board forget` clears the local slot without public departure or network access.
Unknown credential storage never establishes absence.

The [recovery record](reviews/2026-11-15-departure-recovery.md) owns acceptance and limits.
Hosted D1, schedule operation, live GitHub, Settings, and other-platform acceptance remain open.

## SC-029: local deletion and public enrollment

Recorded November 15, 2026. Implementation reading, SRS unchanged.
OU-DATA-016 requires complete local data deletion.
OU-DATA-017 separates local deletion from Leaderboard Service records.
OU-BOARD-010 gives public departure its own effect.

The desktop now clears the local leaderboard slot under its shared guard and durable deletion intent.
It never issues public leave as a side effect of local deletion.
The confirmation distinguishes local erasure from public departure.
Unavailable storage cannot prove absence, including in a password-protected Linux workspace.
This stricter requirement preserves the deletion claim when a separate credential can exist.

The [acceptance record](reviews/2026-11-15-local-enrollment-erasure.md) covers active and pending records, competing processes, unavailable storage, and explicit restart recovery.
Full renderer and workspace checks pass within the recorded synthetic Linux scope.
Other-platform enrollment and hosted recovery after credential loss remain separate gates.
No new normative requirement or deployment authority is added.

## Execution note

December 13, 2026. OU-ENG-012 reserves publication for the owner. SC-028 records an earlier exception for reviewed pushes. The November permission does not carry forward. Follow [current project instructions](../AGENTS.md) for the assignment and any explicit owner request. No SRS change or standing GitHub authorization.

## SC-028: desktop and private website companion

Recorded November 13, 2026. The owner asked to research this chat, update the
SRS, and continue implementation with separate parallel ownership. The owner
also authorized work across local commits and prioritized end-to-end checks.
This authority superseded the task's earlier stop-after-commit instruction.
The owner later narrowed execution to the work already in progress. Complete
its checks and docs, commit locally, then wait for the next instruction. This
latest direction changes the stopping condition, not baseline 3.1 scope.

The owner resumed autonomous building on November 15 and explicitly authorized
periodic commits and pushes. This replaces that stop condition and the
publication prohibition for reviewed branch pushes only. Check the GitHub
login before each push. Releases, deployment, and pull requests still need
separate approval. Product scope remains baseline 3.1.

The accepted product has three benefits: remaining limits, estimated API value,
and public rank. The desktop runs collection internally. A responsive website
shows approved synced personal summaries on computers and phones. It is not
limited to public profiles. Private sync does not require public participation.

Baseline 3.0 excluded hosted services beyond the leaderboard and prohibited
provider readings in leaderboard uploads. [Sections 14B and 14C](SRS.md#14b-private-sync)
add private companion scope without changing that public-upload prohibition.
Provider credentials, raw logs, project names, and the live database stay local.
Automatic refresh follows source availability. Sleep, exit, or failed collection
cannot create fresh readings. The website remains Stage 3 because the owner
did not direct a release-stage change.

The user's price-figure request permits a prominent estimate. It does not turn
API-equivalent usage into actual spend or savings. A subscription comparison
uses entered prices and compatible periods, not a new payment-record feature.
Peer leagues, subscription advice, and domain purchases were brainstorming,
not approved requirements. Existing identity and scanner gates remain open.

Amended November 26, 2026: [SC-033](#sc-033-website-workspace-in-the-first-release)
moves the website, private sync, and public profiles into the first release.

The [SRS references](SRS.md#23-references) link the source documentation checked
for local file access, background scheduling, and provider availability.
This requirements update supplies no runtime or release acceptance evidence.

## SC-027: Section 17 and current DTOs

Status: open implementation gap, recorded November 12, 2026. This entry does not
approve a different normative contract. The owner controls the SRS.

Section 17 defines uniform metric state, source level, reading status, and
evidence references. Current provider DTOs expose freshness, executable source
kind, provisional identity, unknown scope, and coverage instead. The complete
uniform evidence/status boundary remains unbuilt in S-04 and S-05.

The current activity DTO also represents summary durations and streak counts as
exact decimal strings. The SRS example uses numbers for those fields. A future
contract change needs an explicit mapping and compatibility checks. Documentation
must preserve this difference rather than silently cast stored values or treat
executable provenance as a reading or identity guarantee.

The [data contract](data-contracts.md#planned-contract-fields-and-acceptance) links
the implemented definitions. No schema, parser, interface, or SRS changed when
this gap was recorded. Existing acceptance keeps its original scope.

## SC-026: profile removal and retained delivery controls

Status: implementation reading recorded under autonomous execution direction,
November 12, 2026. The SRS stays unchanged. App integration remains open.

OU-ACCT-001 and OU-ACCT-013 distinguish profile removal from disconnect.
Archive History retains the selected profile and its records with an archive
flag. Delete History removes the selected profile and records with explicit
profile ownership. It does not infer ownership from an email or shared account.

Local subscription rows require the selected profile through a foreign key.
Delete History removes those local records under OU-BILL-001. It does not
cancel a remote subscription or modify a provider session. Disconnect keeps
its separate preservation rule under OU-ACCT-014.

Durable submission receipts and operational incident state survive removal,
restore, and Undo. These records prevent another external notification under
OU-ALERT-012 and OU-ALERT-013. Complete application exports and backups still
contain these controls. Shared accounts remain because the current model has
no unique profile ownership contract for them.

Delete History means logical deletion of the owned records. It does not promise
physical erasure of storage pages. Retained journals, homes, credentials, and
earlier backups remain outside deletion.
An earlier backup can restore deleted history through the separate restore
flow. The [storage boundary](architecture.md#profile-removal) owns the API and
retained data. This reading does not complete removal in the app.

November 12 implementation update: S-08a2 connects these choices to the app.
The [native record](reviews/2026-11-12-profile-removal-app.md) owns executed scope.
The requirement reading and retained-data boundary stay unchanged.

December 19, 2026 owner update: `Delete History` now removes the selected
profile's isolated tool home directory, Claude capture file (if present), and
exact OS keyring entry (failing cleanly before removal if a marked keyring
entry cannot be deleted). Other profiles' homes stay untouched. `Archive
History` continues to keep the profile home, sign-in, and saved history.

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


## SC-024: legacy local usage during grouped migration

Status: resolved, November 9, 2026, under the owner's instruction to compare the evidence, resolve the issues, and continue. The SRS stays unchanged.

OU-LOG-011 preserves accepted totals after log deletion. AT-65 requires copied usage to count once. Schema 10 stores per-folder, per-model summaries without event identities. The writer retains each model maximum independently.

A later grouped report cannot establish how much deleted usage overlaps those summaries. For example, two saved folders with 100 tokens each can represent 100 copied tokens or 200 distinct tokens. Both histories fit the saved summaries.

Each source also pins its own zone. The scanner keeps that source zone. Sources added after a display-zone change can therefore hold different day boundaries. Moving their old dates into one zone would violate OU-LOG-010.

Resolution:

- Preserve all legacy records, differences, source membership, and original zones in encrypted history, export, and backup.
- Start grouped accounting separately. Never add legacy totals to grouped totals or claim that a maximum reconstructs deleted unique usage.
- Show Not available for a combined historical total when overlap or incompatible day boundaries prevent proof. Keep the original source values accessible in the existing detail panel.
- Pin the new accounting scope at its first grouped scan. Keep legacy dates and zones unchanged. A rescan cannot silently replace legacy history.

December 17, 2026 reading, after the owner asked for one combined total by default: Combined now takes each tool's grouped dated scope when one exists and leaves that tool's legacy rows out, because both read the same logs. Legacy rows count only for tools with no grouped scope. Different tools never overlap, so their totals add. Combined still shows Not available when one tool has two legacy folders or the counted scopes use different zones. Legacy history stays saved and selectable on its own, so usage from deleted logs remains visible there, not in Combined.

The main view cannot claim a combined historical total without proof of overlap and common day boundaries. SC-022 governs missing measurements. This reading extends the same rule to legacy history. No real database or logs were inspected.

Source basis: [schema 10](../crates/openusage-storage/src/schema_v10.sql), [saved maxima and zones](../crates/openusage-storage/src/local_logs.rs), and the [per-source scanner](../desktop/src-tauri/src/local_logs.rs). Source review establishes this rationale. [Acceptance traceability](acceptance-traceability.md) records the synthetic migration checks.

Comparison evidence: [ccusage Codex guidance](https://ccusage.com/guide/codex/) explains gaps after local log removal. [CodexBar request identities](https://github.com/steipete/CodexBar/blob/7447bc77c2497323d9c41e40164ce705533493c8/Sources/CodexBarCore/Vendored/CostUsage/CostUsageScanner%2BRequestIdentity.swift) suppress duplicate requests from event evidence. Its [release notes](https://github.com/steipete/CodexBar/releases) preserve a valid cache when roots cannot be read. These examples support keeping history and stating gaps. They give no proof that a merge of legacy sums is correct.

## SC-023: copied Amp usage in the pinned scanner

Status: confirmed acceptance gap, November 8, 2026. The SRS stays unchanged.

OU-DUP-004 places within-tool replay and fork handling in ccusage. AT-65 requires copied logs to count once. A synthetic Amp thread with 162 tokens counted 324 after an identical file copy. The copy kept the same thread and event IDs. The pinned scanner does not suppress this copy. The current upstream release and main source have no fix.

Amp remains disabled. An upgrade alone does not resolve this gap. A fix needs review and new fixture qualification before it can enter the release pin. On November 8, 2026, the owner approved downloads of pinned source and missing locked build dependencies to prepare and test the fix. The owner also replaced the blanket download restriction in the slice rules. This approval does not authorize an upstream message, pull request, or publication.

A local candidate now passes the stable-ID copy and failure cases. The [candidate record](reviews/2026-11-08-amp-dedup-design.md#local-candidate-after-review) holds its evidence and remaining gates. This does not qualify Amp or replace the release pin.

See the [executed fixture](../tests/tools/test_ccusage_formats.py) and the [upstream review](reviews/2026-11-08-ccusage-duplicate-handling.md).

## SC-022: incomplete metrics from the other local tools

Status: owner approved, November 8, 2026. The contract, storage, and consumers are implemented through L-1f10. Per-tool qualification remains open in L-1f11. The SRS stays unchanged.

The pinned scanner reports totals that its visible token buckets cannot always explain. Some session reports omit times and projects. OpenCode and Hermes can return stored charges even with `--mode calculate`. Pi and OpenClaw can omit hidden extra tokens from calculated cost. The [first](reviews/2026-11-08-l1f-formats-a.md) and [second](reviews/2026-11-08-l1f-formats-b.md) source notes record the exact contracts and synthetic fixture recipes.

The owner chose to show reliable totals and keep unavailable fields unavailable. Each unreliable breakdown, time, project, or estimate must show Not available. The app must not label a remainder as reasoning or invent a session time. Any schema change must preserve exact totals and carry absent values through storage and IPC. Unknown shapes still reject the scan under OU-LOG-007.

This decision authorizes the parser, storage, and interface changes needed for these incomplete reports. Each tool still needs its fixtures and acceptance checks before it is enabled.

## SC-021: sessions, projects, hours and reasoning from the pinned `ccusage`

Recorded November 8, 2026 against baseline 3.0. Status: in force; quota movement waits for the owner's OQ-1 decision.

OU-LOG-017 asks for hourly ranges and for breakdowns by reasoning, session and project. OU-LOG-018 asks for the quota movement of a session. Runs of the pinned `ccusage` 20.0.48 on the synthetic fixtures show what each tool reports:

| Data | Claude Code | Codex |
|---|---|---|
| Sessions (`<tool> session`) | Session ID, first and last activity, project folder, counts | Session ID, last activity, counts with reasoning |
| Project | The folder name that Claude Code writes, which encodes the path | None |
| Reasoning count | None | Yes |
| Hours (`blocks -n 1`) | One-hour blocks that start on whole UTC hours | No blocks |

The app reads these rules as follows:

- **Sessions:** the store saves each session with its key, project and times as `ccusage` reports them. A Codex session has a null start, because `ccusage` gives none. The app does not read a time from a file name.
- **Lower results:** a scan that reads less for a saved session keeps the saved counts, as for days (OU-LOG-011).
- **Reasoning and projects:** a tool that reports no reasoning count or project shows it as missing, not as zero (Section 0.2).
- **Hours:** hourly ranges cover Claude Code only. Where the pinned zone is not a whole number of hours from UTC, a UTC hour covers parts of two local hours, so the app shows no hourly range for that zone.
- **Quota movement:** a local session does not name a provider account. Until the owner settles OQ-1 and links log accounts to profiles, the app has no saved readings for a session and shows no quota movement. It never converts a percentage to tokens.

Amended November 8, 2026, at L-1g2: the hours rule above would hide hourly ranges in zones such as Asia/Kolkata, which is UTC+5:30. The app instead keeps each UTC hour and shows it at its local start time, so in such a zone each hour starts at :30. Schema 12 saves the hours in `local_usage_hours`, and a lower scan keeps the saved counts. The hourly view covers at most 7 days, because 168 bars is the most that one chart shows clearly. A tool without hours shows Not available in the chart key, never zero.

## SC-020: a read-only CLI and the WAL index

Recorded November 8, 2026 against baseline 3.0. Status: in force.

OU-CLI-002 says that the CLI shall not write the database. The CLI opens it read-only and refuses every write. When no WAL file exists, it opens the database as immutable and creates no file. When a WAL file exists, such as while the app runs, SQLite readers can update the shared index in the `-shm` file. That file holds lock and index state, not records. The database file and its WAL stay byte for byte unchanged, and no file is added. The `cli-status` native journey checks both cases.

## SC-019: local log totals in CLI JSON

Recorded November 8, 2026 against baseline 3.0. Status: in force.

OU-CLI-004 asks JSON output to give each value with its state, status, source and observation time. The reading statuses of Section 3.2 judge an adapter reading against other sources. A local log total is the authority only for what the log recorded on this device (Section 0.2, rule 1), so no status in Section 3.2 fits it. The CLI therefore gives local log totals `sourceLevel` `local_log`, the source as the `ccusage` version, the state `current`, the observation time, and a `status` of `null`.

## SC-018: one consent screen for local logs

Recorded November 8, 2026 against baseline 3.0. Status: in force.

Owner decision 9 and OU-LOG-001 ask for one consent screen with one action. With the system key store, the welcome screen already has one action, Create private workspace. The detected tools therefore appear on that screen, all selected, and the one action creates the workspace and saves the choice. With the password fallback, the same list sits above the password form. A workspace from before L-1d has no saved choice, so it shows one Local logs dialog with one action, Continue, after unlock. Escape does not skip it. Settings changes the choice later (OU-LOG-002). An unselected tool is saved as withdrawn, so no screen asks again.

## SC-017: local usage store

Recorded November 8, 2026 against baseline 3.0. Status: in force; the two gaps at the end wait for the owner.

L-1b stores local log totals in the `log_sources`, `local_usage_days` and `local_usage_differences` tables of SRS Section 13. The store reads the rules as follows:

- **Counts:** the pinned `ccusage` reports input, output, cache write, cache read and total counts. The store keeps these five counts as checked decimal text. It keeps no reasoning count, because `ccusage` reports none.
- **Estimated value:** the store keeps the whole number of millionths of a US dollar as digit text. The column name `estimated_value_usd_micros` is the label that Section 13 asks for.
- **Zone:** each source pins its zone at its first saved scan (OU-LOG-010). The store refuses a later scan in another zone for that source.
- **Lower results:** when a scan reads less for a day, the saved counts stay, the day gets `logs_gone` coverage, and the store saves the difference once for each saved and new pair (OU-LOG-011). A scan that reads all days and has no row for a saved day counts that day as zero. A scan that starts at a date does not judge earlier days.
- **Coverage:** the store writes `complete` and `logs_gone`. It does not write `partial`, because no requirement defines it.
- **Sessions and accounts:** `local_usage_sessions` and `log_accounts` are not built, because the daily report has no session or account data. All local totals stay under Unknown account until the owner settles OQ-1 (OU-LOG-015).
- **Consent:** the store refuses rows for a tool that has no granted source in the scan. Since L-1c, each run gives `ccusage` an empty private home and the folder variable of one granted tool only, so `ccusage` cannot see the folders of other tools.

Two gaps wait for the owner:

1. The `LocalUsageDay` type in Section 12 has no cache write field, so its parts do not add up to its total for Claude Code. A `cacheWriteTokens` field would close the gap.
2. The type has a `reasoningTokens` field that no current source fills. It stays null, because a missing count is not zero.

## SC-013: rich dashboard under Section 2.3

Recorded November 3, 2026 against baseline 3.0. Status: resolved November 6, 2026.

The owner tested the S-01 build and said its UI was much worse than the approved reference dashboard. That reference shows more numbers in place, a selected-account card, a full accounts table, page subtitles and second lines under some numbers, such as an exact count under a compact one.

OU-DES-005 allows a number with its name, and OU-DES-007 asks each number to open the detail panel. So the reference's density, cards, tiles and table columns meet Section 2.3. Page subtitles and second lines under numbers do not, because OU-DES-003 forbids taglines and secondary labels. S-03b leaves those two out and keeps exact values in the detail panel. If the owner wants them back, OU-DES-003 needs an owner change first.

On November 6, 2026 the owner rejected the S-03b build as well, asked for usability, interpretability and a modern look, and approved context such as "resets in" beside numbers. OU-DES-003 and OU-DES-005 now allow one short context line per number, and OU-DES-008 says helper text instead of secondary labels. Source, time, scope, coverage and derivation stay in the detail panel under OU-DES-007.

## SC-016: leaderboard and platforms in the first release

Recorded November 7, 2026 against baseline 3.0. Status: adopted in SRS Section 0.6.

The owner asked for a working product to launch for feedback, with the leaderboard in the first release for traction. The owner chose Linux first with Windows and macOS previews, and local logs, sharing, the CLI and npm installation as first-release features. For hosting the owner said to choose the best option that keeps an open-source service safe from malicious use; the [architecture decision](decisions/2026-11-07-leaderboard-service.md) records the choice. The Stage table, owner decisions 7 and 10, and the Section 16 platform rule were amended to match.

## SC-015: all accounts as Overview's opening view

Recorded November 6, 2026 against baseline 3.0. Status: in force.

The owner approved a modern Overview mockup that opens on all accounts, an unverified sum, and asked to build it. With two or more connected accounts, Overview therefore opens on All accounts, the Profile sum view of SC-010, until the person picks an account. The hero, the Share heading and Lifetime tokens carry the Unverified mark, the activity section keeps the SC-010 notice and per-account checkboxes, and Verified only keeps every verified-total gate. With one connected account, Overview opens on that account. This narrows SC-010's "explicit Profile sum view" for the opening state only.

## SC-014: OAuth in place of the app password

Recorded November 3, 2026 against baseline 3.0. Status: proposed; the owner decides.

The owner asked to replace the local app password with OAuth. The app password does not sign anyone in. It protects the database key when no system keychain is available. OAuth proves an identity to a server, and OpenUsage has none, so it cannot protect a local key. A key derived from expiring OAuth tokens would also lock the owner out. Account sign-in already uses OAuth through Codex.

S-03c removes the password instead: the system keychain holds the key by default, a password-protected workspace can move to the keychain, and the password stays only where no keychain exists.

## SC-012: unknown freshness in summary marks

Recorded November 3, 2026 against baseline 3.0. Status: unresolved; no normative or Rust freshness rule changed.

OU-DES-006 asks for one mark using the SRS name for the state. Saved quota IPC also has `freshness: unknown`, including after restart and a failed cache reload. Section 3.1 does not name that freshness state. Calling it Current, Stale, or Unverified would assert evidence the state does not supply; Unverified describes source matching under Section 3.2.

The Overview summary keeps the existing wording Freshness unknown as its single mark. Details retain the observation time and each connected profile's freshness. Incomplete takes precedence when a connected profile has no saved quota; Stale takes precedence over unknown freshness when all profiles have quota. The panel keeps every underlying state. Choosing a normative name for unknown freshness remains an owner decision. This does not approve an identity or source-audit contract.

November 12, 2026, R-7: the CLI uses the same Freshness unknown wording when
its saved observation is after the current clock time. JSON uses `unknown`
for that quota's state. The exact ten-minute boundary is Stale. These changes
preserve values, source, observation time, and the version 2 JSON shape.
The normative name for unknown freshness remains an owner decision.

## SC-001: reset confirmation with rapid new-window use

Status: proposed, not approved. No normative text or runtime reset rule changed.

SRS section 6.2 condition 4 requires a lower usage percentage before reset confirmation. Master Build Prompt D1 identifies a missed-reset case: new-window usage can already equal or exceed the prior reading. A missing percentage drop therefore cannot prove that no reset occurred.

The reviewed [Codex window schema](https://github.com/openai/codex/blob/rust-v0.163.0/codex-rs/app-server-protocol/schema/typescript/v2/RateLimitWindow.ts) contains no explicit generation identifier. The [quota response](https://github.com/openai/codex/blob/rust-v0.163.0/codex-rs/app-server-protocol/schema/typescript/v2/GetAccountRateLimitsResponse.ts) does not establish a replacement reset-proof contract.

Proposed narrow addition: distinguish an overdue expected reset from a reset whose completion evidence is unavailable. Continue bounded full-read reconciliation and preserve the latest measurement. Neither state permits a reset-completed alert or a new durable alert generation. Keep the five existing confirmation conditions until an approved provider-backed rule replaces them.

Implementation and migration remain not started. The future Rust state machine must preserve identity and bucket compatibility, stale-reading rejection, and alert deduplication across restarts. Acceptance must cover rapid new-window use, later confirmation, unknown reset times, sparse updates, clock changes, and repeated reads.

This proposal does not authorize treating elapsed time, a moved timestamp, or changed percentage alone as confirmation.


## SC-002: interruption after restore COMMIT and before acknowledgment

Status: implementation interpretation recorded for acceptance review. No normative text changed. Power-loss and native interruption acceptance remain open.

OU-BACKUP-010 requires the previous valid database to survive a failed or interrupted restore. OU-NFR-007 requires transactional writes. Before COMMIT, the previous live records survive. After COMMIT but before acknowledgment, complete restored records survive, while the encrypted pre-restore checkpoint preserves the previous records. A lost reply does not prove rollback.

The owned-process tests execute the production transaction and terminate their child before COMMIT and after COMMIT without acknowledgment. Both cases retain the original encrypted checkpoint. The user can prepare a new preview after restart rather than retry a consumed token. This interpretation does not permit partial records, deletion of the checkpoint, or automatic confirmation. See [the review](reviews/2026-10-18-restore-process-crash.md).


## SC-003: transient device-code challenge display

Status: the user approved the narrow interpretation on October 18, 2026. No normative SRS text changed.

OU-ACCT-005 requires device-code login, while section 19.1(1) broadly prohibits secret frontend payloads. The approved scope permits only the selected profile's validated verification URL and human user code in transient typed IPC after explicit consent. The code remains a sensitive challenge. OAuth tokens, provider login identifiers, device authorization secrets, credentials, and database keys stay in Rust or the provider.

Codes must stay out of logs, notifications, toasts, exports, backups, application persistence, and retained real test evidence. Terminal states and approval invalidation clear the challenge. Clipboard retention remains under operating-system control. See the [exact approved interpretation](proposals/device-code-display-interpretation.md). Synthetic native checks passed. Real OAuth remains unexecuted.

October 21 implementation update: the user's explicit per-account Sign in action supplies selected-profile consent. A separate Get sign-in code confirmation is no longer required. The named pending dialog retains Cancel; the fixed official verification page opens automatically. Production anonymous challenge/cancellation passed without retaining a code. Successful real OAuth remains unverified. See the evidence (private evidence omitted).

## SC-004: trusted companion preparation through Add

Status: user-directed implementation interpretation, October 21, 2026. The normative SRS stays unchanged.

The user requires normal onboarding without manual executable paths or technical approval panels. Add or Connect now authorizes preparation of the exact reviewed official companion. Rust retains the source pin, held-file checks, isolated homes, and process controls required by OU-PROTO-002/004/005. Sign-in retains explicit consent for the selected account. A present invalid companion fails closed. No credential import or runtime download is permitted.

Technical review remains available in Settings for troubleshooting. Test fixtures still require the explicit test-build approval path and cannot pass normal production preparation. See the [source review and decision](reviews/2026-10-21-onboarding-sources.md). This change does not grant another profile access to an active sign-in or saved reading. Scoped native Linux qualification passed. Real OAuth and release-platform acceptance remain open.

## SC-005: browser callback isolation remains unresolved

Status: confirmed implementation restriction, October 21, 2026. No normative requirement changed or waived.

OU-ACCT-005 requires browser login. OU-AUTH-007 restricts authentication operations to the selected profile. The pinned provider can cancel another listener on its fixed callback port. A probe reproduced that behavior against owned listeners. No supported app-server port override was found. A precheck leaves a race and does not establish isolation. The browser draft stays outside the working build while this conflict remains unresolved. Official device-code login remains available. See [the source review and executed result](reviews/2026-10-21-official-authentication.md).

## SC-006: initial account snapshot before measurements

Status: source-backed implementation correction, October 21, 2026. No normative requirement changed.

The pinned official provider sends an initial routing snapshot through `account/updated`. It is not by itself evidence of an account switch. Rust accepts one validated matching snapshot before the measurement baseline, supported by a full account response and routing context. A deferred snapshot requires another full account check before measurement requests. The snapshot never establishes identity, freshness, or reset evidence. Mismatches, duplicate snapshots, malformed envelopes, and all later account-update notifications still invalidate the collection. Message and read deadlines remain bounded. See the source and executed evidence (private evidence omitted).

## SC-007: three primary pages with contextual account management

Status: explicit user-directed navigation correction, October 21, 2026. The normative SRS stays unchanged.

OU-UI-001 lists Accounts and other functional views. The user requires only Overview, Usage and Settings in primary navigation. Account selection, sign-in, management and details remain accessible through Overview, Usage and contextual dialogs. This changes navigation placement, not the required capabilities. Unimplemented Compare, Subscriptions, Calendar and Notifications functions remain acceptance gaps; removing their navigation entries does not waive them.

Show each returned quota window. Do not infer a five-hour or weekly limit from the plan name. Refresh must preserve the current Overview route. See native evidence (private evidence omitted).

### Desktop navigation and Usage

The December 1–7 redesign gives Rank and Accounts their own pages in the primary rail (`Overview`, `Accounts`, `Rank`, `Settings`), moves local records into Overview, and unites account lifecycle controls with saved provider readings, quota/activity histories, and exports inside the Accounts page. The separate Usage view and modal account dialog are retired.

OU-UI-001 still names three primary pages (`Overview`, `Usage`, `Settings`). OU-LOG-016 still requires a source control on `Usage`. The owner amendment remains open. OU-LOG-017 still applies to local records in Overview. [Desktop design](design/interactive-dashboard.md#accounts)


## SC-008: consumed lower thresholds and desktop delivery

Status: implementation interpretation, October 22, 2026. No normative text changed.

OU-ALERT-018 consumes lower satisfied thresholds after the first reading selects the highest threshold. The saved Covered state means that no separate OS notification was submitted for that lower level. It does not claim OS delivery. The consumed key survives restore and Undo even if the higher notification fails. Later crossings remain separate under OU-ALERT-002. The normative SRS is unchanged.

## SC-009: authentication-required evidence

The approved app-server interface can report `AuthenticationRequired`. For a profile with an accepted reading from the same home and association, OpenUsage can report that sign-in is required. This response does not establish `invalid_grant` or confirmed invalid credentials. Missing identity, unsupported methods, malformed responses, cancellation and stale operations do not qualify as authentication proof.

OU-ALERT-007 remains open for confirmed invalid-credential evidence through a supported interface. The added sign-in alert is a narrower capability, not a change to that requirement. The normative SRS is unchanged.

## SC-010: approved unverified selected-profile activity

The owner approved [the narrow amendment](proposals/user-curated-profile-activity.md) on October 22, 2026. An explicit Profile sum view may calculate observed subtotals and shares from the same pinned provider contract and matching provider dates. Its visible Unverified label and details retain unknown identity, application scope and day-definition limits. This does not certify compatibility or distinct accounts. Known duplicate identities and known contract differences are excluded. Verified combined totals retain every existing identity, scope and live-contract gate. The normative SRS file remains unchanged.

## SC-011: baseline 3.0 replaces baseline 2.0

Status: adopted November 2, 2026.

The owner's November 2 decisions conflicted with baseline 2.0. They widen the product to many tools, permit local logs and auditable Unofficial sources, add an opt-in hosted leaderboard, remove promotions, payments and receipt import, make paid code signing optional and cut secondary labels. [Baseline 3.0](SRS.md) records them, and its Section 22.1 lists every change. Baseline 2.0 remains in Git history at commit `5f1c2c7`.
