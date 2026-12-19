# Multi-account sign-in: competitor study (SC-042)

December 19, 2026. Public documentation and GitHub repository review only (`pingdotgg/t3code` docs, issues, discussions, and module layout); no private credentials or vendor traffic inspected.

## How comparable tools isolate accounts and read limits

| Tool | Multi-account mechanism | Quota / limit source | How OpenUsage differs |
|---|---|---|---|
| **T3 Code** (`pingdotgg/t3code`) | Provider instances routed by instance ID (`docs/internals/03_providers.md`), respecting `CODEX_HOME` (plus optional symlinked `shadowHomePath`), `CLAUDE_CONFIG_DIR` (never overriding `HOME`), `GROK_HOME`, `OPENCODE_DATA_DIR`, and `ANTIGRAVITY_DATA_DIR` / `~/.t3/userdata/providers/antigravity/<profile-hash>/`. | Codex app-server JSON-RPC (`account/rateLimits/read`, `account/rateLimits/updated`); Claude Agent SDK (`rate_limits`, null until an active turn reports it); Antigravity managed `agy` CLI (`agy -p /usage --output-format json`, no billable turn on `agy >= 1.1.11`); optional `CLIProxyAPI` hub (`kind: "cliproxy"`). | Same isolated-home model without `shadowHomePath` symlinks (avoiding `t3code`'s reported SQLite WAL split, file lock, and symlink-breakage issues on credential rewrite). Never scrapes cookies or reads other tools' tokens (OU-SRC-007). |
| **CodexBar** (`steipete/CodexBar`) | Uses existing local auth across isolated folders and token accounts (`claude-swap` discussions). | OAuth/CLI RPC for Codex & Claude, `agy` CLI/HTTPS for Antigravity, OAuth or manual browser cookies for Gemini web (`gemini.google.com/usage`). | **No browser cookie scraping** and no reading other tools' saved tokens (OU-SRC-007). |
| **SwiftUsage** (`Blueemi/swiftusage`) | Maps multiple local tool sign-ins on macOS. | Official limits read from existing local sessions, plus local log tokens & heatmaps. | Linux-first, encrypted SQLCipher storage, exact provenance & reset confirmation, never compares unlike limits across providers. |
| **`robinebers/openusage`** | Multiple accounts per provider (personal/work side by side); GitHub sign-in or org fine-grained token for Copilot. | Local keychain / config discovery, browser OAuth/device code. | Separate project (name conflict tracked in `task-queue.md`). Keeps credentials inside vendor tools only. |

## Detailed findings from `pingdotgg/t3code` (docs + codebase)

- **Key paths**: `docs/user/usage.md` (Usage access permission, 92-day default server retention, pooled limits, custom config dirs), `docs/user/providers-antigravity.md` (managed `agy` runtime + Google OAuth + copy-paste remote code flow), `docs/internals/03_providers.md` (instance-ID routing, isolated credentials, honest capability declarations, `packages/provider-<name>` boundaries), `apps/server/src/provider/Layers/CodexAdapter.ts`, `apps/server/src/codexAppServerManager.ts`, `apps/server/src/provider/builtInProviderCatalog.ts`.
- **Usage access consent**: `Settings → Providers → Usage access` gates quota/log reading per agent — matches OpenUsage's per-tool consent model.
- **Claude `CLAUDE_CONFIG_DIR` pitfall**: `t3code` explicitly documents *never* changing `HOME` because that breaks system keychain paths; always set `CLAUDE_CONFIG_DIR` per account (`CLAUDE_CONFIG_DIR=~/.claude_personal claude auth login`).
- **Codex `shadowHomePath` tradeoff**: `t3code` symlinks history/config between `~/.codex` and `~/.codex_personal` for mid-thread account switching, but issues document WAL splitting, file locking, and `auth.json` rewrites breaking symlinks. Because OpenUsage only tracks usage/limits (not threads), keeping fully isolated `0700` `CODEX_HOME` directories per profile is safer.
- **Antigravity safety pivot**: `t3code` moved away from direct internal API queries (`cloudcode-pa.googleapis.com`) to protect accounts from flagging. Discussion #43343 documents `agy -p /usage --output-format json` (`agy >= 1.1.11`) returning structured 5h/weekly quotas and reset timestamps without burning tokens or creating a conversation turn.
- **Optional future hub**: `CLIProxyAPI` (`router-for-me/CLIProxyAPI`) pools multiple upstream accounts, though `t3code` issues note filtering/auth-file mapping bugs; out of scope for OpenUsage unless requested.

## Per-provider sign-in and terms posture for OpenUsage

1. **Codex (`codex`)**: Isolated `0700` `CODEX_HOME` per profile (no symlinks).
   - `device_code`: `account/login/start` (`chatgptDeviceCode`) in an isolated login slot (`b369fa6`).
   - `browser`: `account/login/start` (`chatgpt`) serialized through a process-wide port `1455` lock with `ProviderLoginPortBusy` recovery (`4d54d3c`).
2. **Claude Code (`claude`)**: Isolated `0700` `CLAUDE_CONFIG_DIR` per profile (never modify `HOME`).
   - `status_line`: Consented `statusLine` hook (`openusage capture claude`, `fdd360a`) keeping only `rate_limits.five_hour` and `rate_limits.seven_day` (`used_percentage`, `resets_at`) over a local socket. Never holds or reads Claude.ai tokens.
   - **Implemented (2026-12-19)**: in-app `CliProviderPanel` launches `claude auth login` with `CLAUDE_CONFIG_DIR=<profile-home>` (leaving `HOME` untouched), checks `claude auth status` (`loggedIn`/`planTier` only, discarding `email`/`orgId`), and installs/chains/undoes the consented `statusLine` hook (`settings.json` backup stored in `.openusage-claude-hook-backup.json`).
3. **Antigravity (`antigravity`)**:
   - `cli`: **`agy -p /usage --output-format json`** (`agy >= 1.1.11`, verified on `agy 1.6.1`) — **manual / explicit user refresh only** (never automated background polling or `cloudcode-pa.googleapis.com`).
   - **Empirical finding on `agy 1.6.1` (2026-12-19)**: `ANTIGRAVITY_DATA_DIR` is ignored by `agy 1.6.1` for auth (it still returned signed-in from the ambient account), whereas `HOME=<profile-home>` isolates auth cleanly. OpenUsage sets both `HOME=<profile-home>` and `ANTIGRAVITY_DATA_DIR=<profile-home>` for forward compatibility.
   - **Implemented (2026-12-19)**: in-app manual `agy -p /usage --output-format json` runner and `agy login` (browser + `--no-browser` copy-paste code) in `desktop/src-tauri/src/provider/multi.rs`.
4. **Gemini CLI (`gemini`)**:
   - `local_only`: No documented non-interactive JSON quota command (`/stats` is interactive TUI only). Stays local-log only until Google exposes a supported quota API.
   - **Empirical finding on `gemini 0.49.0` (2026-12-19)**: `GEMINI_CLI_HOME=<profile-home>` isolates Gemini CLI without overriding `HOME`. In-app launcher starts `gemini` in a detected terminal (or provides the copyable command) and honestly shows `"Not available"` for quota.
5. **OpenCode / Grok Build (future slices if requested)**: `OPENCODE_DATA_DIR` (`opencode auth login`) and `GROK_HOME` are already documented by `t3code` as clean env-override boundaries.

## Tying local-log usage to accounts

- Only attribute local-log usage to an account when the log files carry sufficient account identity (never guess by timestamp or folder coincidence).
- Otherwise keep usage scoped to the tool (`grouped:<tool>` / `unplaced:<tool>`), never split or assigned onto an individual account.
- Cross-provider displays show each provider's limits with its own provider badge, window length, and reset time; unlike limits (e.g., Codex 5h vs Antigravity model pool vs Claude 7d) are never merged or compared.
