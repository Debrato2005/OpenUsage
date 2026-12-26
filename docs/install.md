# Install, upgrade and remove OpenUsage

This page covers OU-PLAT-007, OU-DIST-006 and OU-DIST-008. Linux x86_64 is the first platform. Windows and macOS builds are previews, and nobody has run these steps on a real Windows PC or Mac yet.

## Install

### npm

You need Node.js 18 or later.

```sh
npm install -g openusage
openusage doctor
openusage app
```

`openusage doctor` checks the platform, the bundled `ccusage`, the desktop app and its libraries. `openusage app` starts the desktop app. The package runs no install script and downloads nothing at install time or at run time.

On Linux, the desktop app needs WebKitGTK 4.1 and GTK 3. On Ubuntu 24.04:

```sh
sudo apt install libwebkit2gtk-4.1-0 libgtk-3-0
```

The CLI works without these libraries. `openusage app` then prints the install command.

### Debian or Ubuntu package

1. Download `OpenUsage_<version>_amd64.deb` and `SHA256SUMS` from the release.
2. Make sure that the digests match:

   ```sh
   sha256sum --check --ignore-missing SHA256SUMS
   ```

3. Install the package. apt also installs WebKitGTK 4.1 and GTK 3.

   ```sh
   sudo apt install ./OpenUsage_<version>_amd64.deb
   ```

The package installs the desktop app. The `openusage` command comes with the npm package.

### From source

See [Build from source](../CONTRIBUTING.md#build-from-source).

## First launch

The desktop creates a workspace and scans detected Claude Code and Codex logs. To turn off a tool, open **Settings → Tools**. Provider accounts and the public leaderboard have separate sign-in steps.

## Tray, panel and bar widgets

OpenUsage puts a meter in the system tray. Its menu opens a compact panel with each limit and its reset. Choose the limits, their order, what the icon shows and how often it updates in **Settings → Tray and startup**. Closing the window keeps OpenUsage and its alerts running in the tray. **Quit OpenUsage** in the tray menu stops everything.

The tray needs no extra package. KDE Plasma, Xfce, Cinnamon and Waybar's tray show it. GNOME shows it only with the [AppIndicator extension](https://extensions.gnome.org/extension/615/appindicator-support/). On Hyprland / Wayland, run a StatusNotifierItem host such as Waybar with its `tray` module (or use `openusage widget --waybar` directly). On Wayland, OpenUsage checks DMA-BUF import when opening a window. It keeps WebKit’s default renderer after a successful check, including on NVIDIA and hybrid systems. It sets `WEBKIT_DISABLE_DMABUF_RENDERER=1` if the check fails, no usable render node exists, or NVIDIA is present and the active device cannot be determined. Reopening from the tray checks again. An explicit value always takes precedence (`OU-PLAT-011`). Without a tray, closing the window quits OpenUsage.

To open the panel with a key, bind `openusage-desktop --panel` in your desktop's keyboard settings. It works on X11 and Wayland.

For bars and terminals, every surface reads saved data only through a read-only database connection. None of these commands prompt, make network calls, spawn provider or scanner processes, or alter the database or its WAL. They work while OpenUsage runs and after it closes:

- **Waybar**: add `"custom/openusage": { "exec": "openusage widget --waybar", "return-type": "json", "interval": 60 }` and style the classes `plenty`, `low`, `critical`, `marked`, `unavailable`, and `empty`.
- **KDE Plasma 6**: install the [OpenUsage widget](#kde-plasma-6-widget), or add the Command Output widget with the command `openusage widget`.
- **GNOME**: with the Executor extension, run `openusage widget` every 60 seconds.
- **tmux**: add `#(openusage statusline)` to `status-right` for a one-line status segment.
- **Custom bar widgets**: read `openusage status --json` (`schemaVersion: 2`) for provider provenance, `resetState`, exact basis-point `pace`, and local log scopes.

Without scope flags, `openusage widget` follows `tray.v1.json` (`order`, `hidden`, `icon`). Pass scope and display flags to run independent bar or terminal instances without editing `tray.v1.json` (`status`, `statusline`, `widget`, and bare `openusage`):

- `--profile <UUID>` (repeatable): restrict to active profile(s); clears local scopes so device logs are never attributed to an account.
- `--provider <PROVIDER>` (repeatable): restrict to matching provider(s) and local tool(s), including `claude-code`, `gemini-cli`, and `copilot` aliases (`github-copilot` maps to the `copilot` local tool).
- `--limit <KEY>` (repeatable): restrict to `<profileId>/<limitId>/<primary|secondary>`, overriding tray hidden/icon settings on `widget` and clearing local scopes.
- `--direction <remaining|used>`: switch displayed percentages and even-pace marks (default `remaining`). Low thresholds (`plenty`, `low`, `critical`) always evaluate remaining quota.
- `--pace-state <show|hide>`, `--pace-mark <show|hide>`, `--pace-projection <show|hide>`: show (default) or hide pace state (`Fast burn`, `On pace`, `Idle`), `even <N>%`, and `<N>% projected` independently.

Invalid options exit with code `2` (`usage`). Missing quotas stay `Not available` (`—`, `class: "unavailable"`, no `percentage`). Passed reset deadlines show `Reset time passed` (`resetState: "due"`), stale readings show `Stale`, future observations show `Freshness unknown`, and missing reading evidence shows `No reading record` (each `class: "marked"`). Locked or missing workspaces exit `7` or `8` with `OpenUsage locked` / `OpenUsage no data` on `statusline` and `widget`, while `openusage widget --waybar` exits `0` with `class: "unavailable"`.

**Start at login** in the same settings starts OpenUsage in the tray when you sign in. It is off by default.

### Floating widgets

**Settings → Tray and startup → Add widget** opens a floating widget. Each widget keeps its own accounts, limits, layout and monitor, and it never stays above other windows. Bind `openusage-desktop --widget` to open the first one, or `openusage-desktop --widget --instance <id>` for another. **Remove widget** removes only that widget.

On Wayland, a program cannot read or set the position of its window, so the desktop decides where a widget opens.

### KDE Plasma 6 widget

The widget for the desktop and the panel is in `packaging/plasma/app.openusage.widget` of this repository. It runs `openusage status --json`, so `openusage` must be on the `PATH` of your Plasma session.

```sh
kpackagetool6 --type Plasma/Applet --install packaging/plasma/app.openusage.widget
```

Then right-click the desktop or the panel, choose **Add Widgets**, and add **OpenUsage**. Each copy has its own settings. **Hide names** in those settings is separate from the switch in the app.

To install a newer version over it, use `--upgrade` in place of `--install`. To remove it:

```sh
kpackagetool6 --type Plasma/Applet --remove app.openusage.widget
```

This removes only the OpenUsage widget. Your other widgets, your Plasma settings and your OpenUsage data stay.

## Local export and conditional read-only stdio MCP

`openusage export` writes saved readings and/or local usage totals through a read-only database snapshot without starting provider reads, scanning logs, or modifying the database or WAL. Project names, paths, session IDs, secrets, and internal `@local.invalid` sentinels are never exported.

```sh
openusage export --format json --scope readings --output ~/Downloads/OpenUsage/readings.json --preview --json
openusage export --format csv --scope local --since 2026-12-01 --until 2026-12-31 --output ~/Downloads/OpenUsage/local.csv --yes
openusage export --format json --scope all --output ~/Downloads/OpenUsage/all.json --yes
```

Key flags:

- `--format <csv|json>`: output format (`--scope all` supports `json` only).
- `--scope <readings|local|all>`: export saved readings (default), the 14-column local usage projection, or combined JSON.
- `--output <PATH>`: destination file path (required unless `--preview`). Files are written atomically with mode `0600` and symlinks are always refused.
- `--preview`: inspect selection, fields, destination, and redactions without writing a file.
- `--yes`: confirm writing the unencrypted export file (omitting it exits `3`, `consent_required`).
- `--overwrite`: replace an existing regular file (without it, an existing target exits `19`, `file_exists`).
- `--include-identifiers`: opt into profile IDs, labels, and non-sentinel emails for `readings` exports. CSV refuses cells starting with spreadsheet formula prefixes (exit `20`, `export_unsafe_text`); JSON preserves the original text.
- `--profile <UUID>`, `--provider <PROVIDER>`, `--since <YYYY-MM-DD>`, `--until <YYYY-MM-DD>`, `--json`.

`openusage mcp` runs a conditional, read-only stdio MCP server (`get_usage_status` and `get_account_status`) over standard input and output with zero network listeners. It is disabled by default, rejects all CLI flags, and reads desktop-only grants from `<workspace>/mcp-grants.v1.json` (mode `0600`) on every call with zero caching. Revoking grants, narrowing fields, restoring a backup, or locking/deleting the workspace takes effect immediately without restarting the client. Budget thresholds are advisory warnings only (`advisoryOnly: true`) and never block or switch accounts.

## Upgrade

1. In the app, make a backup: **Settings → Backups and exports → Create a backup**.
2. Install the new version over the old one:

   ```sh
   npm install -g openusage@latest
   ```

   For the Debian package, install the new `.deb` with `sudo apt install`.

3. Start the app. It opens your existing workspace and updates its database.

An unreleased development workspace that used an app password cannot open in this build. Preserve the original folder and any encrypted backups. [Owner decision SC-032](srs-clarifications.md#sc-032-no-app-password-and-no-first-launch-screen)

An older version does not open a database that a newer version updated. It shows "This database requires a newer version of OpenUsage." To go back, restore the backup with the older version.

## Uninstall

Uninstalling keeps your data. To remove the desktop launcher entry, autostart entry, and owned Claude Code `statusLine` and activity hooks before uninstalling (restoring settings byte for byte when unchanged, or preserving later edits), run:

```sh
openusage uninstall --integrations
```

To delete the data too, do the steps in [Delete your local data](#delete-your-local-data) first.

```sh
npm uninstall -g openusage
```

For the Debian package:

```sh
sudo apt remove open-usage
```

## Remove a profile

On Linux, use these steps for an active profile:

1. Open **Accounts**, select the profile, and choose **Remove**.
2. Choose **Archive History** or **Delete History**.
3. Read the confirmation.
4. Select its approval checkbox.
5. Select the matching history action.

For an archived profile, open **Accounts → Archived profiles**, select the profile, and choose **Remove**.
Archive History keeps the profile and its saved history. Delete History removes
its managed home, capture file, credential-store entry, and any default Claude Code
`statusLine` hook owned by that profile. Provider subscriptions and unowned settings
remain. [SC-026](srs-clarifications.md#sc-026-profile-removal-and-retained-delivery-controls)
lists retained account records, delivery controls, exports, and backups.

The Linux leaderboard guard uses `/run/user/<uid>/app.openusage.desktop-leaderboard/enrollment.lock`.
It contains no credential. Never remove it to clear a busy command.
The [keys contract](../crates/openusage-keys/README.md#credential-coordination) owns its runtime requirements.

## Delete your local data

### In the app

On Linux and macOS, open **Settings → Privacy and data**, then select **Delete all local data**. This deletes the workspace, its database key and the provider account sessions that OpenUsage keeps. It keeps the display size, the files that you exported or shared, and your backups.

On Linux this also removes the local leaderboard credential. Public leaderboard data remains. Linux local deletion needs an available, unlocked system credential store, including workspaces that keep their database key in a file. Restore store access, then confirm deletion again. The private user runtime directory must also be available. The [erasure contract](../crates/openusage-keys/README.md#complete-local-credential-erasure) owns these checks.

Windows does not have this action yet.

### By hand

Close the app first. Then delete these folders:

| System | Folders |
|---|---|
| Linux | `~/.local/share/app.openusage.desktop` and `~/.config/app.openusage.desktop`. If you set `XDG_DATA_HOME` or `XDG_CONFIG_HOME`, the folders are in those locations. |
| macOS | `~/Library/Application Support/app.openusage.desktop` |
| Windows | `%LOCALAPPDATA%\app.openusage.desktop` and `%APPDATA%\app.openusage.desktop` |

On Linux, a run on November 8, 2026 confirmed these folders. The macOS and Windows rows come from the code, and no real machine has confirmed them.

Then delete the database key from the OS credential store, if OpenUsage keeps it there. It has the service `app.openusage.desktop` and the account `primary-database-key-v1`. If the app created a key file, deleting the workspace folder also deletes that file.

| System | Command or place |
|---|---|
| Linux | `secret-tool clear service app.openusage.desktop username primary-database-key-v1` |
| macOS | `security delete-generic-password -s app.openusage.desktop -a primary-database-key-v1` |
| Windows | Credential Manager, then Windows Credentials. Remove the entry for `app.openusage.desktop`. |

These items stay until you delete them:

- Exports and share images in `Downloads/OpenUsage`.
- Backups that you saved.
- Your own Codex installation and its sign-in. OpenUsage keeps its account sessions in its workspace, apart from your Codex home.
- The logs of your AI tools. OpenUsage reads only usage numbers from them and never changes them.

## Unsigned builds

OpenUsage builds have no paid code signing. Release notes say if a build has signing.

| System | What an unsigned build does |
|---|---|
| Linux | Linux does not check signatures for these packages. Check the SHA-256 digests in `SHA256SUMS` before you install. |
| macOS | Gatekeeper can stop the first start of an app that is not notarized. If macOS says that it cannot check the developer, open System Settings, then Privacy & Security, and select Open Anyway. |
| Windows | SmartScreen can show "Windows protected your PC". Check the digest first. Then select More info, then Run anyway. |

The macOS and Windows rows describe the usual behavior of each system. They were not tested with an OpenUsage build.

## What the bundled ccusage can do

See [Bundled ccusage](../SECURITY.md#bundled-ccusage) in the security policy.
