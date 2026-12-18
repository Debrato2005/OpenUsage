# Multi-account sign-in: competitor study (SC-042)

December 19, 2026. Public documentation and repository review only; no private credentials or vendor traffic inspected.

## How comparable tools isolate accounts and read limits

| Tool | Multi-account mechanism | Quota / limit source | How OpenUsage differs |
|---|---|---|---|
| **T3 Code** (`pingdotgg/t3code`) | Recognizes per-provider config directories (`CODEX_HOME`, `CLAUDE_CONFIG_DIR`, `GROK_HOME`, `OPENCODE_DATA_DIR`) so separate sessions keep isolated auth and histories. | Companion tools / provider CLI state. | Same isolated-home model (`CODEX_HOME`, `CLAUDE_CONFIG_DIR`) inside app-managed profile folders; never shares or copies tokens between profiles. |
| **CodexBar** (`steipete/CodexBar`) | Uses existing local auth across isolated folders and token accounts (`claude-swap` discussions). | OAuth/CLI RPC for Codex & Claude, `agy` CLI/HTTPS for Antigravity, OAuth or manual browser cookies for Gemini web (`gemini.google.com/usage`). | **No browser cookie scraping** and no reading other tools' saved tokens (OU-SRC-007). |
| **SwiftUsage** (`Blueemi/swiftusage`) | Maps multiple local tool sign-ins on macOS. | Official limits read from existing local sessions, plus local log tokens & heatmaps. | Linux-first, encrypted SQLCipher storage, exact provenance & reset confirmation, never compares unlike limits across providers. |
| **`robinebers/openusage`** | Multiple accounts per provider (personal/work side by side); GitHub sign-in or org fine-grained token for Copilot. | Local keychain / config discovery, browser OAuth/device code. | Separate project (name conflict tracked in `task-queue.md`). Keeps credentials inside vendor tools only. |

## Per-provider sign-in and terms posture for OpenUsage

1. **Codex (`codex`)**: Isolated empty `CODEX_HOME` per profile.
   - `device_code`: `account/login/start` (`chatgptDeviceCode`) — works today in an isolated login slot (`b369fa6`).
   - `browser`: `account/login/start` (`chatgpt`) uses fixed loopback callback port `1455` (`http://localhost:1455/auth/callback`). Because concurrent flows would clobber port `1455` (SC-005), browser flows must be serialized through a process-wide mutex/slot with strict cancellation and loopback validation before shipping.
2. **Claude Code (`claude`)**: Isolated `CLAUDE_CONFIG_DIR` per profile.
   - `status_line`: Consented `statusLine` hook (`openusage capture claude`) chaining any existing command, keeping only `rate_limits.five_hour` and `rate_limits.seven_day` (`used_percentage`, `resets_at`) sent over a local socket. Never holds or reads Claude.ai tokens. Identity remains unverified until an official identity source exists.
3. **Antigravity (`antigravity`)**:
   - `cli`: `agy usage --json` (agy 1.5.22+). Consumer Terms of Service warn against automated background polling loops wrapped inside third-party apps; keep this **manual / explicit user refresh only** (never automatic background polling). Ambient single account unless `agy` documents isolated home override.
4. **Gemini CLI (`gemini`)**:
   - `local_only`: No documented non-interactive JSON quota command (`/stats` is interactive TUI only). Stays local-log only until Google exposes a supported quota API.

## Tying local-log usage to accounts

- Only attribute local-log usage to an account when the log files carry sufficient account identity (never guess by timestamp or folder coincidence).
- Otherwise keep usage scoped to the tool (`grouped:<tool>` / `unplaced:<tool>`), never split or assigned onto an individual account.
- Cross-provider displays show each provider's limits with its own provider badge, window length, and reset time; unlike limits (e.g., Codex 5h vs Antigravity model pool vs Claude 7d) are never merged or compared.
