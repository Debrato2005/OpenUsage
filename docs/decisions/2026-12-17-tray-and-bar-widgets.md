# Tray, compact panel, bar widgets and start at login

December 17, 2026. Agents decided this under [SC-041](../srs-clarifications.md#sc-041-launch-scope-and-limit-insights), which sets the tray scope and the resource budget. The owner reviews visual choices only.

## Tray

Rust draws the tray from saved readings with Tauri's tray feature. On Linux that is a StatusNotifierItem through libayatana-appindicator, which KDE, Xfce, Cinnamon, Waybar's tray and GNOME with the AppIndicator extension show. The icon is a 32 px ring whose arc is the share left of the limit it follows: the lowest remaining visible limit by default, or one the person picks. A mark (stale, unknown, reset time passed, no reading record) turns the arc grey, and the menu line names the mark in place of the countdown. Missing readings say Not available and never count as zero. Where the host supports it, the percentage shows as text beside the icon. [Tauri system tray](https://v2.tauri.app/learn/system-tray/) · [StatusNotifierItem](https://www.freedesktop.org/wiki/Specifications/StatusNotifierItem/) · [GNOME AppIndicator extension](https://extensions.gnome.org/extension/615/appindicator-support/)

The Linux tray opens a menu, not the panel, because the protocol has no reliable click position. The first item opens the panel. Then one disabled line per visible limit, Open dashboard, Refresh now, the monitoring state and Quit (OU-UI-008, OU-UI-024).

One thread redraws the tray at the chosen interval (30 s to 15 min, default 1 min) and right after a command or scheduled read changes saved data. It compares the new picture with the last one and touches the tray only on a change. libappindicator aborts a process when its library is missing, so OpenUsage checks for the library first and runs window-only without it.

## Closing to the tray

Closing the last window keeps OpenUsage running only while a StatusNotifierWatcher is on the session bus, so a tray shows the icon and its Quit. Without one, closing quits as before (OU-MON-016, OU-UI-021). The person can turn this off in Settings. Quit always ends monitoring and owned children (OU-UI-022).

Closing destroys the window's web view, and the panel is a separate small web view built when opened and destroyed when closed. Monitoring, alerts and scans run in Rust and do not need a web view. On the debug test build the tray-only process tree measured 256 MiB (the app 209 MiB, WebKit's network process 47 MiB) against 935 MiB with the dashboard and panel open. The release figure and the 80 MiB target stay open in [performance](../performance-report.md).

## Panel

The panel is one plain TypeScript page with no framework, to keep its web view small. It reads the same Rust state as the tray and Settings, through two commands only (`load_tray`, `tray_action`), in its own capability. It shows each visible limit with a bar, the percentage left and the reset countdown or mark, and optionally today's tokens for each tool. It has no always-on-top behaviour.

## Shortcut and single instance

Global shortcuts in Tauri use X11 key grabs and do not work under Wayland, so OpenUsage does not register one. A second launch reaches the running process through a socket in the private `XDG_RUNTIME_DIR`: `openusage-desktop --panel` opens the panel and a plain launch opens the dashboard. People bind that command to a key in their desktop settings, which works on X11 and Wayland (WB-02). [global-hotkey platform support](https://github.com/tauri-apps/global-hotkey#platform-support)

## Start at login

Off by default (OU-MON-017). On Linux, Settings writes a private XDG autostart entry, marked as OpenUsage's own, whose `Exec` runs `openusage-desktop --background`, quoted as the Desktop Entry specification requires. An AppImage starts through `$APPIMAGE`. Turning it off removes only an entry with that mark. A background start opens no window, opens the workspace in Rust and fills the tray. If no tray host appears within 20 seconds it opens the dashboard, so OpenUsage never runs unseen. This avoids the autostart plugin and its extra dependencies. [XDG Autostart](https://specifications.freedesktop.org/autostart-spec/latest/) · [Exec quoting](https://specifications.freedesktop.org/desktop-entry-spec/latest/exec-variables.html)

## Bar widgets

`openusage widget` prints the tray's limit as one line for KDE's Command Output widget and GNOME's Executor or Argos extensions. `openusage widget --waybar` prints Waybar's JSON (`text`, `tooltip`, `class`, `percentage`). Both read saved data only, like `status`, and follow the tray choices that the desktop saves in `tray.v1.json` in its configuration folder. [Waybar custom module](https://github.com/Alexays/Waybar/wiki/Module:-Custom)

## Alerts

Reset, threshold, sign-in, failure and renewal alerts already run in Rust. With the process alive in the tray they keep arriving after the window closes, and a login start brings them back after a reboot. The renewal alert body now names OpenUsage instead of Overview, because the window may be closed.

## Verification

`tests/native/tray-journey.mjs` drives the real binary under Xvfb with a private tray host and notification service on a private D-Bus. It runs in the Launch journey CI job.
