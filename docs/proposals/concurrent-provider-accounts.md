# Concurrent Provider Accounts Proposal

- Status: **Proposed for owner review. Implementation not started.**
- Base commit: `17a129b89d5be53a4918756b6b30bb2d6b119df6` (December 20, 2026)
- Scope: Design proposal only. Does not amend normative [SRS 3.3](../SRS.md), [clarifications](../srs-clarifications.md), tests, CI, or product code.

## 1. Goal and non-goals

Enable one **Add account** experience in OpenUsage where multiple Codex, multiple Claude Code, multiple Antigravity, Gemini CLI, and future supported provider accounts stay signed in and monitored simultaneously with **no external account switching**.

Guiding constraints (from `skill-router` principle `principle-subtract-before-you-add`, `principle-prove-it-works`, and SRS §2.3):

- Reuse the existing single data path (`adapter → checks → reading → store → view`, `OU-DES-009`), one `profiles` table (schema v19), one `Accounts` workspace, one detail panel, and existing Rust supervisor primitives (`ProviderCoordinator`, `ManagedProfileHome`, `CliLoginRegistry`).
- Do **not** scrape browser cookies, read other tools' saved tokens, borrow OAuth client identities, run inference to probe quota, add `CLIProxyAPI`-style account routing hubs, or symlink credential homes (`shadowHomePath`).
- Do **not** assume provider support, keyring isolation, callback-port override, or stable account IDs until verified on the pinned tool version.
- Do **not** change the user's normal CLI sign-in (`~/.codex`, `~/.claude`, `~/.gemini`, or ambient `HOME`) without explicit per-action consent.

## 2. Independent comparison: code at `17a129b` vs requirements and evidence

### 2.1 Requirement and source baseline

| Source | Relevant requirements / findings |
|---|---|
| [SRS 3.3](../SRS.md) §2.2, §4 | `OU-CAP-001`–`008` and `OU-ACCT-002`: **10 active profiles** total across providers (archived free slots, local-log-only tools take 0 slots). `OU-ACCT-001`–`021`: UUIDs, labels, official flows, isolated homes, no token copying (`OU-ACCT-018`), no monitoring before validation (`OU-ACCT-019`), suggestions (`OU-ACCT-021`). `OU-ACCT-022`: several profiles per provider, own official flow, refuse unsupported with reason, never launch another tool's sign-in, sign-in uses its own slot apart from the 2 collection slots. `OU-ACCT-023`: per-profile limits/credits/resets or `Not available`, real provider name in details, scoped removal (home, capture file, credential-store entry). `OU-ACCT-024`: profile label everywhere (tray, notifications, website). |
| [SRS 3.3](../SRS.md) §4.2, [identity contract](../identity-contract.md) | `OU-ID-001`–`013` and `ID-G1`: every reading links to profile UUID; email alone never verifies identity (`OU-ID-003`); provisional/unknown excluded from verified combined totals (`OU-ID-004`, `OU-ID-010`); identity change stops attribution and never reassigns history (`OU-ID-007`, `OU-ID-008`); no token-file reads for identity (`OU-ID-011`); live contract test required before verified aggregation (`OU-ID-012`). |
| [SRS 3.3](../SRS.md) §5, §5A, §14, §15 | `OU-PROC-002`: max 2 active provider collections. `OU-PROC-003`: max 1 per profile. `OU-PROC-005`/`007`/`OU-REL-011`: stop only owned children within 5 s. `OU-SRC-007`: no cookies, no other tools' saved creds, no pasted tokens. `OU-SRC-011`–`016`: Claude `statusLine` consent, byte-for-byte Undo, quota fields only, `identity_unverified`, transparent fallback on failure. **§5A.4**: Codex app-server and Claude `statusLine` are Official; Antigravity `agy usage --json` is **Unofficial** until verified fixture + terms review. `OU-SEC-001`–`023`: no secrets in frontend/logs/backups/exports, `0700`/`0600` isolation, least privilege, no quota-testing inference. `OU-NFR-017`/`018`: tray-only ≤ 80 MiB RSS, open idle ≤ 300 MiB, idle CPU < 1%. |
| [SC-042, SC-045, SC-005](../srs-clarifications.md) | `SC-042`: multi-account per tool, credentials stay inside vendor tools. `SC-045`: Claude `statusLine` hook defaults to `$CLAUDE_CONFIG_DIR` (if single absolute path) or `~/.claude`, with `scope: "isolated"` option; per-`--profile` ownership check; raw backup for byte-for-byte Undo; `OPENUSAGE_NATIVE_CLAUDE_DIR` under tests. `SC-005`: unresolved Codex browser callback isolation (fixed port `1455` sends `/cancel` to existing listener, upstream `27618`). |
| [Competitor study](../reviews/2026-12-19-multi-account-competitors.md) | `t3code` `shadowHomePath` causes WAL splitting, locks, and broken symlinks on `auth.json` rewrite — OpenUsage must stay fully isolated. Never change `HOME` for Claude (`CLAUDE_CONFIG_DIR` preserves keychain). `agy 1.6.1` ignores `ANTIGRAVITY_DATA_DIR` alone and isolates auth via `HOME`. `agy -p /usage --output-format json` (`>= 1.1.11`) avoids internal endpoints and burns no turn. `gemini 0.49.0` isolates via `GEMINI_CLI_HOME` without changing `HOME`; no non-interactive quota API. Future providers documented there: `OPENCODE_DATA_DIR`, `GROK_HOME`. |
| Existing native and review evidence | [Official auth review (Oct 21–22)](../reviews/2026-10-21-official-authentication.md): 2 real Codex file-backed accounts confirmed across restart; `/cancel` on port `1455` reproduced against owned listeners; synthetic Linux direct keyring (`Codex Auth`) isolation & EOF cleanup verified; macOS/Windows keyring, real token renewal, and real revocation remain open. [Verification matrix (Dec 19)](../reviews/2026-12-19-verification.md): schema v19, synthetic `multi-provider-accounts.spec.ts` (6/6 Chromium+WebKit), `openusage-cli`, `multi::`/`backup::`/`profile_removal::` (13/13), 10-min tray soak (`73.32 MiB` peak RSS, `0.04%` CPU); live OAuth for 2× Codex browser, Claude, Antigravity, Gemini remains blocked/unrun. [Traceability](../acceptance-traceability.md): `NATIVE-PROFILES-001` (10/11 cap), `NATIVE-DEVICE-LOGIN-001`, `NATIVE-DEVICE-BROWSER-001`, `NATIVE-DEVICE-LOGIN-TIMEOUT-001` (900 s), `AT-118`/`AT-119`/`AT-135` scoped synthetic passes. [Provider evidence](../provider-evidence.md): formal `AT-60` open for all 4 Stage 1 sources. |

### 2.2 Stale status notes resolved by reading current code

Two items still listed as failing in [implementation-status.md](../implementation-status.md) and [task-queue.md](../task-queue.md) are already resolved at `17a129b`:

- **`IMP-ACCT-01` / `F7` (`workspace.rs:900-912`):** `begin_profile_login_flow` now checks `profile.provider != ProfileProvider::Codex` and returns `CommandError::ProviderUnsupported` rather than launching Codex.
- **`IMP-ACCT-05` / `F9` (`desktop/src/report/limit-charts.tsx:93`):** now renders `localLogToolNames[profile.provider ?? 'codex']`.
- **`IMP-ACCT-04` / `F8` (`crates/openusage-cli/src/capture.rs:169-247`):** commit `43693ef` replaced the early-return parser with `stream_chain`, which forwards stdin to `--chain`, preserves output and exit status on bad JSON/write failure/oversized input, and includes unit tests (`capture.rs:310-377`).

*(Do not update those docs in this proposal-only commit; reconcile them in the implementation or doc-hygiene change.)*

### 2.3 What exists today vs remaining gaps

| Area | Exists at `17a129b` | Remaining gap / defect |
|---|---|---|
| Storage schema & capacity | `schema_v19.sql:2-3` adds `provider` and `auth_mode` (`CHECK` allowlists). `profiles.rs:358-369` enforces **10 active profiles** total across providers. Unicode labels 1–100 chars (`profiles.rs:348-352`). UUID `0700` managed homes (`workspace.rs:640-668`). | Hardcoded 4-provider enum + SQL `CHECK` blocks `OU-DES-011` (adding a tool without storage/UI edits). `backup.rs:346-383` unit test confirms `profiles/` and `captured/` are excluded from encrypted backups. |
| Codex auth & callback lock | `device_code` and `browser` modes. `ProviderCoordinator::logins` (`provider/login.rs:201-203`) allows 1 Codex login globally, separate from `read_count()` (`provider.rs:206-214`, max 2 collections). Linux direct keyring via `.openusage-credentials-v1` (`provider/credentials.rs`, `provider_credentials.rs`). | `crates/openusage-codex/src/session.rs:891-901` uses an in-process `PORT_1455_LOCK` + `TcpListener::bind(("127.0.0.1", 1455))` **probe-then-drop**. That leaves a TOCTOU race and does **not** isolate against external `codex` logins (`SC-005`). macOS/Windows keyring cleanup unimplemented. `provider/multi.rs:186-189` (`find_cli`) rejects `"codex"`, so `load_status` reports `installed: false` for Codex. |
| Non-Codex login orchestration | `start_cli_login` (`provider/multi.rs:885-989`) launches `claude auth login` (`CLAUDE_CONFIG_DIR`), `agy login [--no-browser]` (`HOME` + `ANTIGRAVITY_DATA_DIR`), and `gemini` (`GEMINI_CLI_HOME`) in a terminal or returns a copyable command. `CliLoginRegistry` (`provider/multi.rs:90-137`) tracks children by `profile_id` and kills on `close_all()`. | **No global login slot cap, no per-provider callback lock, and no process budget** across `CliLoginRegistry` and `ProviderCoordinator::logins`. Spawning Claude/Antigravity/Gemini logins in parallel can collide on local redirect ports and bypass `OU-ACCT-022`'s slot rule. No exit/completion watcher (Claude/Antigravity stay un-updated until manual Refresh). `agy login --no-browser` does a single blocking `stdout.read(&mut buf)` with **no timeout or loop** (`provider/multi.rs:930-940`), risking hangs or truncated URLs. No `Cancel login` button in `CliProviderPanel` (`desktop/src/accounts/provider-panel.tsx`). |
| Claude `statusLine` capture (`SC-045`) | `openusage capture claude` strips non-quota fields and chains existing executables safely. `install_claude_hook` / `uninstall_claude_hook` (`provider/multi.rs:633-802`) write `0600` atomically, refuse symlinks/shell syntax, store raw backup, and enforce per-profile ownership (`is_openusage_hook_for`). | **Multi-account conflict:** `main.rs:1879-1886` defaults to `~/.claude/settings.json` (`default_claude_config_dir()`), which can only hold **one** profile's hook! `provider-panel.tsx:96-111` offers **no `scope` selector** (`default` vs `isolated`) and never displays which config dir owns the hook. Adding Claude A and Claude B leaves B blocked with `"Another OpenUsage Claude profile already owns this statusLine hook."` Archiving Claude A does not warn or release `~/.claude` ownership. `read_claude_capture` (`multi.rs:991-1002`) calls `path.exists()` before `read_regular_capped` (follows symlink before rejecting). |
| Non-Codex quota & source honesty | `parse_claude_capture_json`, `parse_agy_usage_json` (manual-only), Gemini returns `"not_available"`. `workspace/multi_provider.rs` writes readings with evidence hashes and sentinel email (`<provider>-<id>@local.invalid`). | **1) Wrong source level:** `multi_provider.rs:191,207` hardcodes `ActivitySourceKind::OfficialArtifact` even for Antigravity, contradicting SRS §5A.4 (`Unofficial`); DB `CHECK` constraints (`schema_v2/3/5/8.sql`) don't allow `'unofficial'` yet. **2) Binding churn:** `multi_provider.rs:129-174` generates a new `binding_id` on every single quota save, causing unnecessary plan refetches and breaking historical binding continuity. **3) Error conflation:** `fetch_antigravity_usage` (`multi.rs:1068-1082`) maps any non-zero exit / non-`SUCCESS` status to `AuthenticationRequired` (hiding Offline/Unsupported/Error/Unauthorized). `check_claude_logged_in` (`multi.rs:869-883`) returns `Option`, so `main.rs:1797` maps timeout/missing-CLI/offline to `AuthenticationRequired`. **4) Missing CLI version:** `load_status` (`multi.rs:852`) always sets `cli_version: None`. |
| Monitoring, Refresh All & Sign-out | `workspace/monitoring.rs` runs Codex at 300 s cycle, 5 s stagger, backoff, pause/resume. `workspace/sign_out.rs` handles Codex `account/logout`. `profile_removal.rs:132-171` deletes keyring entry (Codex only), DB row, default-dir Claude hook, capture file, and validated `0700` home. | Monitoring (`monitoring.rs`) and `Refresh all` (`profiles.tsx:362`) are **Codex-only**. Non-Codex profiles have **no Disconnect / Sign-out** action (`OU-ACCT-012`/`014`). `profile_removal.rs` cleans OS keyring entries only for Codex (`provider_credentials.rs:15`, Linux-only); non-Codex keyring entries (if any are stored by vendor CLIs) are not tracked or removed. |
| Provider naming & UI truthfulness | `AccountsBar` unified provider picker (`accounts.tsx:195-248`). `groupAccountsByProvider` (`accounts.tsx:87-98`). `QuotaCompare` isolates by provider (`quota-compare.tsx:14-75`). | Hardcoded Codex/OpenAI strings remain in `overview-glance.tsx:28,41` (`'Codex app-server'`), `activity.tsx:38` (`'Codex app-server'`), `accounts.tsx` `AccountsFooter` (`activeCount` labeled Codex), `profiles.tsx:748` (`"Add an OpenAI account..."`), and `overview.tsx:267` (`'Add OpenAI account'`). **`overview-glance.tsx:70-73` compares `lowest`, `most`, and `reset` across ALL providers mixed together** (violates `OU-UI-004`). `quickAddCodex` (`profiles.tsx:332-345`) bypasses provider selection when triggered from Overview. `quickSignIn` (`profiles.tsx:515-521`) invokes Codex executable discovery (`onConnectAccount()`) even for Claude/Antigravity/Gemini rows. |
| Labels/aliases everywhere (`OU-ACCT-024`) | Tray (`tray_summary.rs:15,68,111`), alerts, notifications, and exports carry `profile_label`. | **Website sync drops aliases:** `private_sync/build.rs:186` hardcodes `alias: None`. Also `private_sync/projection.rs:222-227` and `apps/web/src/snapshot.ts:22-23` restrict `alias` to ASCII `1..=48`, whereas `profiles.rs:348-352` allows Unicode `1..=100`. **Tray omits provider:** `TrayLimit` (`tray_summary.rs:11-26`), `tray.rs:173-188` (40-char truncation), and `panel.ts:30-40` omit `provider`, making multi-provider labels ambiguous if two tools share an alias like `"Work"`. |
| Keyboard & accessibility | ArrowUp/ArrowDown in `AccountRow`, `bdi` wrapping, `aria-pressed`, narrow inspector focus return. | `moveRowFocus` (`profiles.tsx:523-529`) traps ArrowUp/ArrowDown inside a single provider group and lacks `Home`/`End`. `profiles.tsx:614` uses lowercase slug (`claude accounts`) instead of display name (`Claude Code accounts`) for `aria-label`. No live-region announcement when login finishes/fails or hook ownership blocks. |

## 3. Core architectural distinction: saved sessions vs interactive logins

Conflating saved accounts with active login commands breaks both UX and `OU-PROC-002` / `OU-ACCT-022`.

```mermaid
flowchart LR
  subgraph Saved["Concurrent saved sessions (up to 10 active)"]
    P1["Codex A (0700 home + keyring)"]
    P2["Codex B (0700 home + keyring)"]
    P3["Claude A (CLAUDE_CONFIG_DIR)"]
    P4["Claude B (CLAUDE_CONFIG_DIR)"]
    P5["Antigravity A (HOME + DATA_DIR)"]
    P6["Antigravity B (HOME + DATA_DIR)"]
    P7["Gemini A (GEMINI_CLI_HOME)"]
  end

  subgraph Sched["Rust bounded process supervisor"]
    C["Collection pool: max 2 active (OU-PROC-002)\nCodex 300s · Claude local capture · Agy manual"]
    L["Login slot: 1 active interactive slot (OU-ACCT-022)\n+ per-provider callback lock (e.g. Codex :1455)"]
    S["Local-log scanner: 1 low-prio ccusage"]
  end

  Saved --> C
  Saved -.->|explicit Sign in / Reconnect| L
```

1. **Concurrent saved authenticated sessions (target: all 10 active profiles simultaneously):**
   - Each profile persists its own isolated `0700` managed home (`<workspace>/profiles/<home_ref>`) and vendor-managed credential/keyring entry.
   - No session needs to be signed out or externally switched to keep another session valid.
   - Routine monitoring cycles across eligible profiles using **at most 2 concurrent collection child processes** (`OU-PROC-002`), at most 1 per profile (`OU-PROC-003`), staggered by 5 s, 300 s minimum cadence per profile (`OU-PROC-013`, `OU-NFR-003`).
   - Reading Claude's `captured/claude-<id>.json` is a tiny local file read (no subprocess needed except optional bounded `claude auth status` on explicit refresh or infrequent check).

2. **Concurrent interactive login requests (bounded separately):**
   - Unify `ProviderCoordinator::logins` (`provider/login.rs`) and `CliLoginRegistry` (`provider/multi.rs`) behind a single Rust **LoginCoordinator** owning **one active login slot** apart from the 2 collection slots (strictly matching `OU-ACCT-022`: *"Sign-in uses its own process slot, apart from the two collection slots"*).
   - Add a **per-provider callback lock** table inside `LoginCoordinator` (defense in depth if the owner later approves 1 slot *per provider* instead of 1 global slot — see §9 Decision D1):
     - `codex` `browser`: process-wide + cross-instance advisory lockfile (`<runtime>/codex-oauth-1455.lock`) **plus** explicit `SC-005` warning that an external `codex` process can still collide on port `1455` because the pinned CLI provides no port override and sends `/cancel`. Prefer `device_code` as the default Codex flow until upstream fixes `27618`.
     - `codex` `device_code`: no local callback port; safe across profiles.
     - `claude`: verify whether `claude auth login` binds a fixed or ephemeral loopback port before allowing parallel Claude logins; until verified, hold a `claude-oauth` lock and fail fast with a typed `ProviderLoginInProgress` message naming the blocking profile's alias.
     - `antigravity`: hold an `antigravity-oauth` lock for browser mode until `agy login` redirect port behavior is verified; `--no-browser` copy-paste mode avoids loopback listeners.
     - `gemini`: interactive terminal handoff; track child PID with cancel/cleanup (`OU-REL-011`) and never steal the collection pool slots.
   - **Queued/busy feedback:** if a user clicks **Sign in** on Profile B while Profile A holds the login slot, keep Profile A intact (`OU-AUTH-004`), disable or return a typed busy error showing Profile A's alias, and offer **Cancel sign-in** for Profile A (or let the user finish Profile A first). Never silently kill Profile A's pending login.
   - **Process budget (`OU-NFR-017`/`018`):** peak active OpenUsage-managed children = at most `2` collectors + `1` interactive login + `1` low-priority `ccusage` scan. Idle closed-to-tray keeps `0` login children, `0` WebKit web processes, and stays ≤ 80 MiB RSS / < 1% idle CPU.

## 4. Per-provider authentication, isolation, and capability matrix

Do not assume any provider capability beyond verified evidence in this repo.

| Provider (`auth_mode`) | Official sign-in flow | Isolation boundary (never touches ambient CLI) | Credential store / OS keyring | Quota source & SRS §5A.4 level | Monitoring mode | Identity & duplicate status |
|---|---|---|---|---|---|---|
| **Codex** (`device_code`, `browser`) | App-server `account/login/start` (`chatgptDeviceCode` / `chatgpt`) | `0700` `CODEX_HOME=<home>` (no symlinks); `~/.codex` untouched | Linux direct keyring via `.openusage-credentials-v1` (`Codex Auth`, `cli\|<sha256>`). macOS/Windows keyring **open**. File-backed legacy homes stay file-backed. | `account/rateLimits/read` (**Official**); activity `account/usage/read` | Scheduled 300 s (max 2 pool) + manual | `provisional` (email descriptive only, never verified key); same email → `Duplicate?` (`AT-64`) |
| **Claude Code** (`status_line`) | `claude auth login` (browser); status via `claude auth status` (read `loggedIn` + `planTier` only, discard `email`/`orgId`/`orgName`/tokens) | `0700` `CLAUDE_CONFIG_DIR=<home>`; **never override `HOME`** (preserves keychain) | **Unverified** whether `claude` namespaces OS keyring entries per `CLAUDE_CONFIG_DIR` on Linux/macOS/Windows; verify before claiming cleanup or zero overwrite | Opt-in `statusLine` hook → `openusage capture claude` (**Official** per §5A.4) | Local capture file watcher/poll + manual Refresh (no inference, no token use) | `identity_unverified` (`OU-SRC-015`, no account ID in `statusLine`); duplicate detection **Not available** |
| **Antigravity** (`cli`) | `agy login` (browser) or `agy login --no-browser` (copy-paste URL + code over stdin) | `0700` `HOME=<home>` + `ANTIGRAVITY_DATA_DIR=<home>` (`agy 1.6.1` ignores `ANTIGRAVITY_DATA_DIR` alone); verify `HOME` side effects (`XDG_*`, `DBUS_*`, `xdg-open`, keyring) | **Unverified** keyring/file layout inside overridden `HOME` | `agy -p /usage --output-format json` (`>= 1.1.11`, **Unofficial** per §5A.4 until fixture + terms review pass) | **Manual-only** until approved & terms reviewed; off/marked `Unverified` by default | `identity_unverified` (no stable account ID parsed); duplicate detection **Not available** |
| **Gemini CLI** (`local_only`) | Interactive `gemini` launched in terminal emulator (or copyable command) | `0700` `GEMINI_CLI_HOME=<home>`; **never override `HOME`** | **Unverified** vendor credential location / keyring namespace | **Not available** (no documented non-interactive JSON quota API; `/stats` is TUI-only) | None (local logs only via `ccusage`, 0 quota reads) | `identity_unverified` / unknown; local logs never attributed onto profile (`OQ-1`) |
| **Future providers** (e.g., `opencode`, `grok`) | Adapter-declared official flow only (`OU-ACCT-020`/`022`) | Documented per-tool override (e.g., `OPENCODE_DATA_DIR`, `GROK_HOME`) | Per-adapter verified boundary | Refused with explicit reason until adapter + fixture + terms review ship | Declared per adapter | Declared per adapter |

### 4.1 Normal Claude Code `statusLine` hook attribution with multiple accounts (`SC-045`)

There is a fundamental constraint in Claude Code's settings file: `~/.claude/settings.json` supports **one** `statusLine` command.

- **Single Claude account:** `scope: "default"` (`SC-045`) lets the user keep running plain `claude` with zero wrapper. OpenUsage chains any existing safe executable, backs up raw bytes for exact Undo, and handles `command -v` / exit codes safely (`OU-SRC-016`).
- **Two or more Claude accounts simultaneously:**
  - **Recommended concurrent mode (`scope: "isolated"`):** each Claude profile installs its hook into its own `<profile-home>/settings.json` (`CLAUDE_CONFIG_DIR=<profile-home> claude`). Both accounts capture cleanly to separate `captured/claude-<profile-id>.json` files with zero contention and zero edits to `~/.claude`.
  - **Hybrid mode (explicit user choice):** at most **one** Claude profile may attach `scope: "default"` (`~/.claude/settings.json`), while all others use `scope: "isolated"`. Because `statusLine` carries **no account ID** (`OU-SRC-015`), the UI must disclose on consent that switching accounts externally inside `~/.claude` can send readings to the wrong profile (`identity_unverified`).
  - **Required changes:** expose the `scope` choice (`Isolated folder` vs `Default ~/.claude`) in the hook consent UI with the exact target path and setting diff (`OU-SRC-012`), show which profile currently owns `~/.claude` (and offer a one-click `Move hook here` only after explicit Undo/confirm), and prompt to release `~/.claude` hook ownership when **archiving** a Claude profile (not only on Delete).
  - **Test isolation:** continue honoring only `OPENUSAGE_NATIVE_CLAUDE_DIR` under `native-test` and unit tests (`SC-045`).

### 4.2 Protecting the user's default CLI sign-ins

- OpenUsage never reads, writes, copies, symlinks, or deletes `~/.codex`, `~/.claude` (except the explicitly consented `statusLine` hook under `SC-045` with byte-for-byte Undo), `~/.gemini`, or ambient `HOME`.
- Codex `discovery.rs` already excludes `.codex` and `CODEX_HOME` before traversal; extend the same exclusion check to non-Codex binary lookup (no descending into credential dirs) and keep binary paths checked via `lstat`/`O_NOFOLLOW`.
- `sign_in_command` shown for manual CLI use wraps the exact managed home path with `shell_quote` (`multi.rs:141-170`) and never mutates shell rc files or global env vars.
- Add a clean per-profile launcher hint (copyable command) for `isolated` Claude/Gemini/Antigravity profiles when users want to open a shell in that exact account without global switching.

## 5. Lifecycle, truthfulness, and failure handling

### 5.1 Lifecycle flows

- **Add account (single unified flow):** both Overview (`"Add account"`, replacing `"Add OpenAI account"`) and Accounts open the same **Add account** panel backed by a **provider capability descriptor** (provider ID, display name, supported auth modes, quota support, binary status, refusal reason if unsupported). Overview's `quickAddCodex` path is retired in favor of opening that picker. Unsupported providers stay visible only with a refusal reason and never spawn Codex (`OU-ACCT-022`).
- **Interactive login completion & cancellation:** add bounded async completion watchers in `LoginCoordinator` (polling exit status outside Workspace locks, bounded `WAIT_LIMIT_SECONDS = 900`, streaming bounded line reads with 15 s prompt timeout for `agy login --no-browser`). Emit typed outcomes (`connected`, `auth_required`, `cancelled`, `timed_out`, `port_busy`, `cli_missing`, `failed`). Always show **Cancel sign-in** while active (`OU-AUTH-005`).
- **Safe refresh & monitoring:**
  - Generalize `monitoring.rs` eligibility via a provider adapter trait (`collect`, `refresh_manual`, `capabilities`).
  - Codex: existing 300 s cycle, 5 s stagger, 30 s manual cooldown, jittered 30–3600 s backoff.
  - Claude: lightweight local `captured/claude-<id>.json` ingest when mtime changes (no subprocess burst), plus optional `claude auth status` on explicit Refresh or low-frequency check (bounded timeout, non-network where possible).
  - Antigravity: **manual-only** (`Refresh usage`) until §9 Decision D4 is resolved and terms/fixture review passes. Never auto-poll `agy -p /usage`.
  - Gemini: skip quota scheduling; `Refresh all` skips Gemini with status `Not available`.
  - Ensure `Refresh Now` and website Refresh immediately wake the monitoring worker (respecting cooldown and backoff; see [review-2](../reviews/2026-12-19-review-2.md) issue 1).
- **Restart recovery:** load cached profiles, aliases, stable `binding_id`, connection states, and saved readings first (`OU-REL-001`). Re-check `cli_version` and hook status lazily outside Workspace lock without firing catch-up bursts (`OU-PROC-013`). Never trigger repeated OS keyring unlock prompts when locked (`AT-128`). On exit/crash, kill only owned login/collection children within 5 s (`OU-REL-011`).
- **Expired / revoked credentials:** split error mapping strictly across `OU-ACCT-015` states instead of collapsing everything to `AuthenticationRequired`:
  - `authentication_required`: never signed in, signed out, or explicit logged-out status.
  - `unauthorized`: expired/revoked token (e.g., structured 401/invalid-grant/revoked output) — keep last accepted reading visible marked `Stale`, pause scheduled polling for that profile only (`AT-30`), record operational alert (`OU-ALERT-007`).
  - `offline`: DNS/TLS/network unreachable or timeout — retain `Connected` or mark `Offline` with backoff, never claim logged out.
  - `unsupported`: CLI missing, incompatible version, missing JSON field, or Gemini quota — `Not available` with exact reason (`OU-AUD-003`).
  - `error`: malformed JSON, unexpected exit, unreadable capture — preserve previous reading (`OU-PROC-004`).
- **Reconnect:** clicking `Reconnect` on any row runs that profile's **own** provider flow (fix `quickSignIn` in `profiles.tsx:515-521`). Keep a stable `binding_id` across ordinary quota refreshes in `multi_provider.rs` (only rotate after an explicit identity-change review or new login binding — never reassign old readings under `OU-ID-008`). Keep the 300 s association review fence for Codex descriptive changes.
- **Disconnect / Sign out:** keep history intact (`OU-ACCT-014`). Codex keeps `account/logout`. Add verified per-provider logout commands only where the official CLI documents an isolated logout (`CLAUDE_CONFIG_DIR=<home> claude auth logout`, `HOME=<home> agy logout`, etc. — verify on pinned versions first); otherwise show explicit refusal/manual command inside the isolated home.
- **Archive & Delete:**
  - **Archive:** cancels active ops, releases the active slot (1 of 10), keeps DB history and managed home, prompts/warns to Undo `~/.claude` hook if this profile owns it, and keeps the profile inspectable under **Archived profiles**.
  - **Delete (Delete History):** preview + explicit confirmation, cancels active ops, deletes exact verified OS keyring entry *first* (aborting with home intact on locked/failed store), deletes DB row, removes `~/.claude` hook if owned by this profile, removes `captured/claude-<id>.json`, removes validated `0700` managed home (symlink/uid/mode checked), and preserves every other profile and all default CLI homes (`OU-ACCT-023`).
- **Duplicates:**
  - Verified key duplicates (`OU-ACCT-008`, `OU-ID-006`) remain inactive until a provider supplies an approved stable key (`ID-G1`).
  - Same email with no stable key (Codex): keep both, mark `Duplicate?` (`AT-64`).
  - No email and no stable key (Claude, Antigravity, Gemini): show duplicate detection as `Not available` inside Reading details — never claim two profiles are distinct accounts.
  - Local logs stay scoped to tool (`grouped:<tool>`) and are never guessed onto individual profiles (`OQ-1`).

### 5.2 Truthful limits, provenance, and `Not available`

- **Fix `source_kind` truthfulness:** add `'unofficial'` to `ActivitySourceKind` and SQLite `source_kind` `CHECK` constraints (new schema migration v20, keeping backup/restore/downgrade refusal tested per `OU-REL-009`), or explicitly hold Antigravity outside `official_artifact` until §5A.4 review passes. Never write `official_artifact` for an Unofficial source.
- **Never emit `@local.invalid` sentinel emails to UI, exports, or alerts:** keep `identity_evidence` explicitly provisional/unverified without storing fake addresses that look like provider emails (or filter sentinel values strictly in storage).
- **Name the real provider everywhere (`OU-ACCT-023`):** replace hardcoded `'Codex app-server'` in `overview-glance.tsx:28,41` and `activity.tsx:38` with adapter/source names derived from `profile.provider` and `sourceKind` (`Codex app-server`, `Claude Code statusLine`, `Antigravity agy CLI (Unverified)`, `Synthetic test data`). Fix `AccountsFooter` (`accounts.tsx:495-519`) to show per-provider counts instead of labeling `activeCount` as Codex.
- **Never mix unlike limits (`OU-UI-004`):** change `OverviewGlance` (`overview-glance.tsx:70-73`) to compute tightest / most-left / next-reset **per provider group** (or show the active provider's summary with explicit provider selector) instead of picking one winner across Codex, Claude, and Antigravity.
- **Missing ≠ zero:** Gemini quota, absent Claude `five_hour`/`seven_day`, failed `agy /usage`, and missing `resets_at` stay `Not available` or `Stale` (`OU-STATE-003`, `OU-SRC-014`). Time alone never confirms resets (`OU-RESET-*`).
- **Record `cli_version`:** populate `ProviderCliStatus.cli_version` via bounded `--version` check (`OU-AUD-001`, `OU-AUD-008`) cached per executable path+mtime+size so version changes void prior field qualification visibly.

## 6. UI, aliases, keyboard accessibility, and copy restraint

- **Unified `Add account` (`OU-DES-010`, `OU-UI-001`):** one disclosure panel in `Accounts` (also opened from Overview's `Add account` button) with Provider, Sign-in method (only when provider offers >1, e.g., Codex `Device code` vs `Browser (port 1455)`), and Alias.
- **Grouped by provider (`OU-UI-030`, `OU-UI-004`):** keep `groupAccountsByProvider` sections with provider badge + display name header (`Codex`, `Claude Code`, `Antigravity`, `Gemini CLI`). Sort accounts **within** each provider by room left in tightest limit, then soonest reset, then label. Never merge unlike provider bars into one ranking.
- **Aliases everywhere (`OU-ACCT-024`, `AT-135`):**
  - Desktop rows, inspector, compare table, alerts, notifications, and exports use `profile.label` wrapped in `<bdi>`.
  - **Website sync:** pass `profile.label` in `private_sync/build.rs:186` (replacing `alias: None`). Reconcile Unicode 1–100 (`profiles.rs:348-352`) vs ASCII 1–48 (`projection.rs:222`, `apps/web/src/snapshot.ts:22`) — see §9 Decision D5.
  - **Tray & bar widgets:** add `provider` to `TrayLimit` (`tray_summary.rs`) and `tray-contract.ts`, displaying `<Provider> · <Alias>` (preserving visible state marks in grayscale, `AT-129`).
- **Keyboard & WCAG 2.2 AA (`OU-UI-012`–`014`, `OU-ACC-001`–`007`):**
  - Cross-group `ArrowUp`/`ArrowDown` plus `Home`/`End` across the flattened visible account list in `moveRowFocus` (`profiles.tsx:523-529`).
  - Use display names for `aria-label` (`Claude Code accounts`, not `claude accounts`).
  - Full keyboard reachability for Add account, Cancel, Sign in / Reconnect / Cancel sign-in, Hook scope radio + consent checkbox + Install/Undo, Refresh, Disconnect, Archive, Delete, and Detail panel dismiss with focus return.
  - Announce login completion, expiry, busy slot, and hook block via `role="status"` / `role="alert"` without stealing focus unexpectedly (`OU-ACC-004`).
  - Readable at 100%–200% scaling and 360 px narrow viewport; respect `prefers-reduced-motion`; non-color state marks (`shape` + text) and SR-only chart tables.
- **Minimal copy (`OU-DES-003`–`008`):** no taglines or helper paragraphs. Allowed text only:
  - One short context line per number (e.g., `Work · 5h · resets in 2h`, or `Personal · Unverified`).
  - Required state marks (`Stale`, `Unverified`, `Not available`, `Duplicate?`, `Reset due`).
  - Required errors, destructive confirmations, capacity message (`10 of 10 active`), and concise consent notices (exact `~/.claude/settings.json` diff + external-switch disclosure; Codex browser port `1455` warning).

## 7. Worked example: 7 of 10 active accounts signed in simultaneously

Scenario: owner uses **2 Codex + 2 Claude Code + 2 Antigravity + 1 Gemini CLI** with no external account switching. **3 active slots remain** (e.g., for extra accounts or future OpenCode/Grok).

| Alias | Provider | `auth_mode` | Isolated home (`0700`) | Credential store | Hook target | Quota source & level | Cadence | Identity |
|---|---|---|---|---|---|---|---|---|
| `Codex Work` | Codex | `device_code` | `.../profiles/<uuid-1>` | Linux keyring `Codex Auth` | N/A | `account/rateLimits/read` (Official) | 300 s auto | `provisional` |
| `Codex Personal` | Codex | `device_code` | `.../profiles/<uuid-2>` | Linux keyring `Codex Auth` | N/A | `account/rateLimits/read` (Official) | 300 s auto | `provisional` |
| `Claude Work` | Claude Code | `status_line` | `.../profiles/<uuid-3>` | `CLAUDE_CONFIG_DIR` (keyring TBD) | `isolated` (`<uuid-3>/settings.json`) | `captured/claude-<uuid-3>.json` (Official) | File ingest + manual | `identity_unverified` |
| `Claude Personal` | Claude Code | `status_line` | `.../profiles/<uuid-4>` | `CLAUDE_CONFIG_DIR` (keyring TBD) | `isolated` (`<uuid-4>/settings.json`) | `captured/claude-<uuid-4>.json` (Official) | File ingest + manual | `identity_unverified` |
| `Agy Work` | Antigravity | `cli` | `.../profiles/<uuid-5>` | `HOME=<uuid-5>` (keyring TBD) | N/A | `agy -p /usage` (Unofficial until review) | Manual only | `identity_unverified` |
| `Agy Personal` | Antigravity | `cli` | `.../profiles/<uuid-6>` | `HOME=<uuid-6>` (keyring TBD) | N/A | `agy -p /usage` (Unofficial until review) | Manual only | `identity_unverified` |
| `Gemini Main` | Gemini CLI | `local_only` | `.../profiles/<uuid-7>` | `GEMINI_CLI_HOME=<uuid-7>` | N/A | `Not available` | None (local logs only) | `identity_unverified` |

Walkthrough:

1. **Add all 7:** user opens **Add account** 7 times; each creates a fresh `0700` UUID directory. Adding accounts 8–10 succeeds; attempting an 11th fails cleanly with `"Archive an active profile before adding another. The active limit is 10."`
2. **Sign in without switching:** user signs into `Codex Work` (device code), then `Codex Personal`, then `Claude Work` (`CLAUDE_CONFIG_DIR=<uuid-3> claude auth login`), `Claude Personal`, `Agy Work`, `Agy Personal`, and `Gemini Main` — one interactive login slot at a time (or per provider if D1 approves), zero edits to `~/.codex`, `~/.claude`, or `~/.gemini`.
3. **Daily view:** **Accounts** shows four provider groups (`Codex`, `Claude Code`, `Antigravity`, `Gemini CLI`). Within Codex, `Codex Work` and `Codex Personal` rank by tightest remaining window then soonest reset; Claude ranks separately; Antigravity ranks separately with `Unverified` mark; Gemini shows `Not available`. **Tray** lists `<Provider> · <Alias>` for chosen limits. **Website** receives synced aliases and provider tags after user opt-in.
4. **Refresh All:** collects `Codex Work` and `Codex Personal` within the 2-slot pool, ingests fresh `captured/claude-*.json` for both Claude profiles, skips Antigravity (manual-only) and Gemini (`Not available`) without errors.
5. **Failure isolation (`Claude Personal` expires):** only `Claude Personal` flips to `Session expired` (`unauthorized`), retains prior values marked `Stale`, and emits an alert naming `Claude Personal`. The other 6 profiles keep updating untouched.
6. **Remove `Agy Personal`:** confirms delete → cancels any active op, cleans verified keyring entry (when supported), deletes DB row and `<uuid-6>` only; `Agy Work`, `~/.gemini`, `~/.claude`, and `~/.codex` keep identical bytes. Capacity returns to `6 of 10 active`.

## 8. Implementation plan (tests first, frozen boundary)

Astra 6.3 medium writes/updates frozen acceptance tests first; implementation agents modify assigned product files only and run `bash tests/check-frozen.sh BASE_SHA`.

1. **Slice 1 — Unified `LoginCoordinator` & error truthfulness:** unify `ProviderCoordinator::logins` + `CliLoginRegistry` under 1 login slot (or D1 choice) + per-provider callback locks + cross-process Codex port `1455` advisory lockfile + exit watchers + bounded timeout/line-read loop for `agy login --no-browser`. Fix `find_cli("codex")`, `cli_version` caching, `read_claude_capture` `symlink_metadata`, and split `Unauthorized` / `Offline` / `Unsupported` / `Error` / `AuthenticationRequired`.
2. **Slice 2 — Storage & Claude hook scope:** schema v20 adding `'unofficial'` to `source_kind` `CHECK` (plus `ActivitySourceKind::Unofficial`), stable `binding_id` across non-identity-changing CLI commits, remove fake email leaking, expose Claude hook `scope` (`isolated` vs `default`) + owner badge + archive warning/Undo in `CliProviderPanel` and `profile_removal.rs`.
3. **Slice 3 — Multi-provider monitoring, Sign-out, and Refresh All:** generalize `monitoring.rs` eligibility by capability descriptor, include Claude capture ingest in monitoring + `Refresh All`, keep Antigravity manual-only, skip Gemini, wake worker immediately on Refresh Now / website Refresh, add verified Disconnect/Sign-out for non-Codex providers (where documented).
4. **Slice 4 — UI truthfulness, aliases everywhere, and keyboard navigation:** fix remaining hardcoded Codex/OpenAI strings (`overview-glance.tsx`, `activity.tsx`, `accounts.tsx` footer, `profiles.tsx:748`, `overview.tsx:267`), remove `quickAddCodex`, stop `quickSignIn` invoking Codex approval for non-Codex, split `OverviewGlance` comparisons by provider, wire `alias` into `private_sync/build.rs` (with D5 schema parity), add `provider` to `TrayLimit` and tray/panel display, fix cross-group keyboard nav (`Home`/`End`/arrows) and display-name `aria-label`s.
5. **Slice 5 — Non-Codex keyring audit & future provider registry:** verify actual Linux/macOS/Windows credential locations for `claude`, `agy`, and `gemini`; implement exact scoped keyring cleanup only where deterministic and verified (never broad deletes). Plan follow-up provider registry decoupling `ProfileProvider` if D6 approves.

## 9. Proposed SRS clarifications for owner review (do NOT apply directly)

| Candidate ID | Affected SRS / SC | Proposed clarification for owner decision |
|---|---|---|
| **SC-046 (proposed)** | `OU-ACCT-022`, `OU-PROC-002` | Confirm whether interactive sign-in uses **1 global login slot** across all providers (recommended default, strictly matching `OU-ACCT-022` wording) or **1 slot per provider** (e.g., Codex device code + Claude browser in parallel, max 4 bounded login children). Saved sessions remain up to 10 concurrently either way. |
| **SC-047 (proposed)** | `OU-ACCT-005`, `SC-005` | Record explicitly that `PORT_1455_LOCK` + probe-then-drop cannot prevent external `codex` `/cancel` or TOCTOU. Decide whether to keep Codex browser sign-in marked **experimental / unisolated (prefer Device code)** or formally waive/defer `OU-ACCT-005` browser isolation until upstream `27618` adds a port override. |
| **SC-048 (proposed)** | `SC-045`, `OU-SRC-012`, `OU-SRC-015` | Clarify multi-account Claude hook targeting: `scope: "default"` (`~/.claude`) is permitted for **at most one** Claude profile with explicit external-switch misattribution disclosure; additional Claude profiles (or recommended concurrent mode) use `scope: "isolated"` (`<profile-home>/settings.json`). Archiving the `default` owner prompts to Undo the hook. |
| **SC-049 (proposed)** | SRS §5A.4, `OU-SRC-004`/`005`, `OU-AUD-009` | Reconcile `multi_provider.rs:191,207` writing `official_artifact` for Antigravity with §5A.4 classifying `agy usage --json` as **Unofficial** until verified fixture + terms review pass. Authorize adding `'unofficial'` to `source_kind` `CHECK` constraints (schema v20) and keeping Antigravity manual-only with `Unverified` mark until accepted. |
| **SC-050 (proposed)** | `OU-ACCT-024`, `AT-135` | Decide canonical website `alias` rule: expand `private_sync/projection.rs:222` and `apps/web/src/snapshot.ts:22` to Unicode 1–100 (matching `profiles.rs:348-352`, still rejecting control chars) **or** cap desktop profile labels to the existing web subset (ASCII 1–48). |
| **SC-051 (proposed)** | `OU-ACCT-002`, `OU-CAP-001` | Confirm **10 active profiles total** across all providers (so 2+2+2+1 = 7/10). Raising the cap later requires re-passing `OU-NFR-017`/`018` and `AT-34`/`AT-35`/`AT-125`. |
| **SC-052 (proposed)** | `OU-ID-003`/`010`, `OU-ACCT-008`, `OU-ACCT-023` | Confirm that for providers returning neither a stable ID nor an email (Claude `statusLine`, Antigravity, Gemini), duplicate detection shows `Not available` instead of claiming accounts are unique, and sentinel `@local.invalid` strings never surface outside storage internals. |
| **SC-053 (proposed)** | `OU-ACCT-012`/`014`, `OU-AUTH-006`, `OU-SRC-008`/`OQ-5` | Define Disconnect behavior for non-Codex profiles where an official isolated CLI logout does or does not exist, and clarify keyring cleanup scope for Claude/Antigravity/Gemini when vendor tools do not document deterministic keyring item keys. |

### Open decisions summary

| # | Decision needed from owner | Recommended default | Impact if changed |
|---|---|---|---|
| D1 | 1 global interactive login slot vs 1 per provider? | **1 global slot** (+ per-provider callback lock) | Higher ceiling adds up to 4 concurrent login children and requires extra process-budget tests. |
| D2 | Codex browser sign-in (`SC-005`) posture? | Keep `device_code` default; mark `browser` unisolated against external `codex` (no waiver needed if disclosed, or waive `OU-ACCT-005` browser until upstream `27618`). | Blocks claiming `OU-ACCT-005` fully isolated until upstream adds callback port override. |
| D3 | Default Claude hook scope when a 2nd Claude profile is added? | Keep `default` for 1st profile (with explicit external-switch notice), default to **`isolated`** when `~/.claude` is already owned or on user choice. | Defaulting always to `isolated` avoids external-switch misattribution but requires `CLAUDE_CONFIG_DIR` wrapper. |
| D4 | Antigravity `source_kind` & terms review timing? | Add `'unofficial'` (schema v20), mark `Unverified`, keep manual-only until fixture + terms review pass. | Enabling background polling requires explicit owner terms approval and `AT-60`. |
| D5 | Alias format parity on private website (`OU-ACCT-024`)? | Expand web/sync snapshot parser to Unicode 1–100 (no control chars). | Restricting desktop labels breaks existing Unicode profiles (`profiles.rs:821`). |
| D6 | Decouple `ProfileProvider` enum + SQL `CHECK` now (`OU-DES-011`) or when adding 5th provider (`opencode`/`grok`)? | Defer schema refactor until adding a 5th provider; keep 4-provider descriptor table in Rust/TS now. | Saves unnecessary migration churn before a 5th adapter is ready. |

## 10. Measurable acceptance criteria and Definition of Done

### 10.1 Synthetic E2E (deterministic CI, no network, no real accounts, private temp homes)

Runs with synthetic Codex app-server, synthetic `claude`/`agy`/`gemini` stubs, fixed clocks, `OPENUSAGE_NATIVE_CLAUDE_DIR`, Chromium + WebKit renderer tests, native Linux Xvfb journeys, and `tests/check-frozen.sh`.

| ID | SRS / AT link | Scenario | Pass threshold (observable behavior) |
|---|---|---|---|
| **CP-01** | `OU-ACCT-022`, `AT-118` | Create 2 Codex + 2 Claude + 2 Antigravity + 1 Gemini (7 profiles) via single **Add account** flow, then add 3 more and attempt an 11th. | All 7 appear in 4 provider groups (`7 of 10 active`); 10 succeed; 11th fails with capacity message. Zero `codex` process starts for non-Codex profiles. |
| **CP-02** | `OU-ACCT-022`, `OU-ENV-001`–`004` | Inspect filesystem & synthetic ambient `~/.codex`, `~/.claude`, `~/.gemini` hashes before/after sign-in, refresh, and removal of all 7. | 7 distinct `0700` UUID directories; zero symlinks; ambient home SHA-256 unchanged (except explicitly consented `default` Claude hook, restored byte-for-byte on Undo). |
| **CP-03** | `OU-ACCT-022`, `OU-PROC-002` | Start interactive login A; attempt login B on same/other provider while A pending; run `Refresh All` with 10 active Codex profiles. | Login B refused with typed busy error naming A's alias (or per D1); A finishes/cancels untouched. Max active collection children ≤ `2` (login slot excluded). All children gone within `5 s` of Quit (`OU-REL-011`). |
| **CP-04** | `OU-ACCT-005`, `SC-005` | Hold stub listener on `127.0.0.1:1455` and start Codex browser login; cancel pending `agy login --no-browser` with silent stdout. | Codex returns `ProviderLoginPortBusy` without spawning `codex` or sending `/cancel`. `agy --no-browser` times out/cancels within configured deadline with zero hung threads. |
| **CP-05** | `SC-045`, `AT-119`, `OU-SRC-016` | Install Claude A hook (`default`), try Claude B (`default`) → blocked naming A; install Claude B (`isolated`); feed bad JSON, >64 KiB, missing `openusage`, and exit 7/126/127. | Chained status line prints verbatim with identical exit code every time; Claude B captures independently to `captured/claude-<B>.json`; Undo restores exact bytes even with unrelated settings edits. |
| **CP-06** | `OU-ACCT-023`, `OU-UI-004`, `SRS §5A.4` | Populate distinct limits across 2 Codex, 2 Claude, 2 Antigravity (`agy` stub), 1 Gemini. Open Accounts, Overview, Compare, Reading details, and Activity details. | Zero hardcoded `"Codex"`/`"OpenAI"` on non-Codex views. Unlike provider windows never merge or rank together. Antigravity carries `Unverified` (per D4). Gemini shows `Not available`, never `0%`. |
| **CP-07** | `OU-ACCT-015`, `AT-30` | Fault `Claude B` (expired/revoked), `Agy A` (offline/timeout), `Agy B` (malformed JSON), leaving others healthy. Restart app. | Exact states (`Unauthorized`, `Offline`, `Error`); prior readings stay visible marked `Stale`; other profiles continue unchanged; restart preserves aliases, states, and stable `binding_id` with zero catch-up burst. |
| **CP-08** | `OU-ACCT-024`, `AT-135` | Rename `Codex Work` (including Unicode if D5 approves) and inspect Accounts, Tray menu/panel, Alerts, Notifications, Export, and decrypted private-sync snapshot. | New alias + provider name appear in all destinations; zero `@local.invalid` sentinel strings or emails appear in UI, exports, or snapshots; backups contain zero bytes from `profiles/` or `captured/`. |
| **CP-09** | `OU-ACCT-013`/`023`, `AT-04` | Archive `Claude A` (with `default` hook) and delete `Agy B` and `Codex B` (with synthetic Linux keyring marker). Test locked keyring refusal. | Archive frees 1 slot (`6 of 10`), keeps history, prompts Undo for `default` hook. Delete removes exact keyring entry + DB row + capture file + `<home>` only; locked keyring aborts keeping home intact. |
| **CP-10** | `OU-UI-012`–`014`, `OU-ACC-001`–`007` | Keyboard-only walkthrough + axe at `1366px`, `760px`, `360px` (`200%` text), light & dark, reduced motion. | Cross-group `ArrowUp`/`ArrowDown`/`Home`/`End` traverse all 7 rows; display-name `aria-label`s; zero axe critical/serious issues; non-color marks distinguishable in grayscale; zero helper/tagline text (`OU-DES-003`). |
| **CP-11** | `OU-NFR-017`/`018`, `AT-125` | Release-build 10-min tray-only soak and open-idle check with 10 cached multi-provider profiles. | Tray-only ≤ `80 MiB` RSS, `0` WebKit web procs, open idle ≤ `300 MiB`, mean idle CPU `< 1%`, no timer faster than refresh interval while hidden. |

### 10.2 Separate authorized live checks (owner machine only)

Run only after owner approval, with private raw evidence retained locally (never committed) and redacted summaries published in [docs/provider-evidence.md](../provider-evidence.md) (`OU-AUD-006`/`007`):

1. **Ambient isolation proof:** SHA-256 of `~/.codex`, `~/.claude` (outside consented hook), and `~/.gemini` before and after live sign-in, refresh, restart, and removal of synthetic test profiles.
2. **2× Codex live:** two authorized accounts (`device_code` first; optional `browser` test if D2 permits) signed in concurrently, readings compared against OpenAI display (`>= 5` samples, `>= 2` usage levels, `AT-60`), persistence across restart, real token renewal & revocation (`OU-AUTH-010`, `AT-45`).
3. **2× Claude Code live:** verify whether `CLAUDE_CONFIG_DIR` isolates OS keyring entries across two real subscriptions on Linux (plus macOS/Windows when previewing), verify `claude auth status` output excludes secrets, verify isolated `statusLine` capture in both sessions simultaneously and single-owner `default` hook byte-for-byte Undo.
4. **2× Antigravity live (pending D4 terms review):** verify `HOME=<profile-home>` side effects (`XDG_*`, `DBUS_*`, `xdg-open`, keyring storage), verify `agy login --no-browser` URL/code framing, verify `agy -p /usage --output-format json` version pinning and `>= 5` samples vs Antigravity display (`AT-60`).
5. **1× Gemini CLI live:** verify `GEMINI_CLI_HOME` isolation with no `HOME` override and confirm `Not available` quota display with local-log parity (`AT-114`).
6. **Platform matrix:** repeat keyring, file-permission, and webview checks on Windows 11 (`WebView2`) and macOS (`WKWebView`) before claiming cross-platform parity (`AT-38`).

### 10.3 Definition of Done

The concurrent provider accounts initiative is done when:

- Owner resolves Decisions D1–D6 (and approves/records corresponding SRS clarifications).
- Frozen tests covering **CP-01** through **CP-11** pass in CI on Chromium, WebKit, and native Linux with screenshots attached, `bash tests/check-frozen.sh BASE_SHA` passes, and `git diff --check` + secret scans are clean.
- Product code passes `python3 scripts/engineering.py verify`, `cargo clippy -D warnings`, and `perf-gate` with zero new regressions against `OU-NFR-017`/`018`.
- Redacted live results (or explicit `blocked`/`unverified` disclosures) are recorded in [docs/provider-evidence.md](../provider-evidence.md) and [docs/implementation-status.md](../implementation-status.md).
- No secret, email, cookie, raw provider response, or token file enters frontend payloads, logs, SQLite, exports, backups, or private-sync snapshots.
