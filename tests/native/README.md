# Native startup smoke

Run `python3 scripts/engineering.py verify --desktop --run` on Linux for startup and [persistence](#native-persistence). The runner builds the application once and starts both journeys on separate Xvfb displays. It uses the shared Cargo target and detects the local driver in `.tools/native-tools/bin` and the GNOME tools in `.tools/secret-service-sdk`. Results are under the reported diagnostic directory.

Run `node tests/native/smoke.mjs` after the native binary build.

This Linux test uses the real Tauri binary, `tauri-driver`, and `WebKitWebDriver`.
It needs Node 22 and a working display, such as a separate Xvfb session.
It adds no application test plugin or npm package.
Windows and macOS remain untested.

The default binary is `target/debug/openusage-desktop`.
Set `OPENUSAGE_NATIVE_BINARY` to test another binary.
If that binary comes from another checkout, also set `OPENUSAGE_NATIVE_SOURCE_ROOT`.
Set `TAURI_DRIVER` or `WEBKIT_WEBDRIVER` when a driver is outside `PATH`.

The driver receives fresh XDG directories and a synthetic `CODEX_HOME`.
The driver uses the private fixture as `HOME`.
All native tests use a private D-Bus configuration without service activation directories.
The smoke starts no Secret Service.
The persistence test starts only its isolated GNOME Secret Service.
The test removes only its temporary fixture and closes its own session and processes.

`NATIVE-SMOKE-001` checks real bootstrap IPC, command rejection, key file permissions and an empty Overview.
It does not establish provider login, encrypted storage, or AT-01 acceptance.

Each run prints its evidence directory.
The JSON record includes the binary hash, source commit, platform, fixture type, expected result, actual result, and pass/fail status.
A successful run also saves a native screenshot.
Set `OPENUSAGE_NATIVE_EVIDENCE` to select the evidence directory.

This test uses the [official external-driver setup](https://v2.tauri.app/develop/tests/webdriver/manual-setup/).

## Owned scanner shutdown

This Linux journey checks normal Quit while an owned scanner and a scheduled
provider read are active. It keeps an external stdout holder and an unrelated
sentinel alive. A read-only oracle compares all 42 encrypted database tables
and the protected key before and after Quit. All inputs are private and synthetic.

Use the shared Cargo target and environment from the
[engineering workflow](../../docs/engineering-workflow.md). Build the renderer,
then the test application and the existing activity oracle:

```sh
bun run build
cargo build --locked -p openusage-desktop --features native-test
cargo build --locked --manifest-path tests/native/backup-verifier/Cargo.toml
```

Set `OPENUSAGE_NATIVE_BINARY` to the absolute shared-target desktop path.
Set `OPENUSAGE_LOGIN_VERIFIER` to the built `openusage-native-activity-verifier`.
Set `OPENUSAGE_LOGIN_VERIFIER_SHA256` to its checked digest. Set
`OPENUSAGE_NATIVE_EVIDENCE` to a new private output directory. Set the driver
variables above if needed. The harness creates the pinned scanner fixture.

```sh
timeout 240 xvfb-run -a node tests/native/owned-shutdown.mjs
```

Then build the normal desktop without features. Select a separate evidence
path and run the guard with `OPENUSAGE_SHUTDOWN_PRODUCTION_GATE=1`.
The guard checks that the exact fixture override cannot execute and that the
normal binary excludes its override and version strings. It also checks Close.
The [record](../../docs/reviews/2026-11-13-owned-scanner-shutdown.md) owns executed
results. Tray, autostart, live providers, and other platforms remain separate.

## Native Pi candidate

This Linux experiment uses the disabled Pi candidate through the normal consent,
worker, grouped storage, and typed view paths. Build the renderer first. Use the
shared Cargo target and the pinned toolchain.

```sh
bun run build
cargo build --locked -p openusage-desktop --features pi-native-qualification
cargo build --locked --manifest-path tests/native/backup-verifier/Cargo.toml
```

Set `OPENUSAGE_NATIVE_BINARY` to the absolute desktop path. Set
`OPENUSAGE_NATIVE_PI_SCANNER` to the bounded release candidate with the digest in
`tests/tools/fixtures/pi-producer/pin.json`. Set `OPENUSAGE_LOGIN_VERIFIER` to the
built `openusage-native-activity-verifier`. Set
`OPENUSAGE_LOGIN_VERIFIER_SHA256` to that verifier's checked digest. Set
`OPENUSAGE_NATIVE_EVIDENCE` to a private output directory. Use the driver variables
above when needed.

Run `xvfb-run -a node tests/native/pi-qualification.mjs` with a 240-second deadline.
The journey creates private logs and a key file workspace. It checks copies,
exact growth, unavailable details, the pinned zone, and scanner provenance.
Malformed input and a wrong binary digest must preserve saved data. Withdrawal
must prevent a later source change from entering storage. The independent
SQLCipher oracle checks saved records after native shutdown. Source hashes must
stay unchanged by scans.

Rebuild with only `--features native-test`. Run the same journey with
`--expect-disabled` and a separate evidence directory. This checks that the
ordinary build neither offers nor grants Pi. The catalog and production scanner
pin stay unchanged. These results cover synthetic Linux input only. They do not
qualify real histories, other platforms, or a production release.

Set `OPENUSAGE_LOGIN_VERIFIER_SHA256` to the checked digest for a newly built
activity verifier. Existing journeys keep their historical pin when it is unset.
An invalid pin or a mismatch refuses execution.

## Native Codex candidate

This Linux build tests the combined Codex snapshot through consent, worker scans,
grouped storage, and saved views. Build the renderer first. Use the shared Cargo
target and the pinned toolchain.

```sh
bun run build
cargo build --locked -p openusage-desktop --features codex-native-qualification
cargo build --locked --manifest-path tests/native/backup-verifier/Cargo.toml
```

Set `OPENUSAGE_NATIVE_BINARY` to the absolute desktop path. Set
`OPENUSAGE_NATIVE_CODEX_SCANNER` to the combined candidate whose digest appears
in `tests/tools/fixtures/codex-snapshot-candidate/pin.json`. Set
`OPENUSAGE_CODEX_CAPTURE_RECEIPT` to the private synthetic producer receipt named
by `tests/tools/fixtures/codex-producer/capture.json`. The journey checks its
hash before it copies the three captured source files. It reads no real logs.

Set `OPENUSAGE_LOGIN_VERIFIER` to the built activity verifier. Set
`OPENUSAGE_LOGIN_VERIFIER_SHA256` to its checked digest. Set
`OPENUSAGE_NATIVE_EVIDENCE` to a private output directory. Use the driver
variables above when needed.

Run `xvfb-run -a node tests/native/codex-qualification.mjs` with a 360-second
deadline. The journey uses a private home, bus, and key file workspace. It checks
measured zero, copied files, the full fork, missing attribution, the pinned zone,
and scanner provenance. It also checks refused input, withdrawal, wrong digests,
and genuine reopen. Independent SQLCipher reads check exact saved records.
Authenticated backup, full JSON export, restore checkpoints, and applied restore
must retain every local field. The journey retains metadata and screenshots.
The capture dates are November 11, 2026. Overview checks require them in the
last 30 days.

Rebuild with only `--features native-test`. Run the same journey with `--ordinary`
and a separate evidence directory. Codex must remain available with the production
scanner. The ordinary build must ignore the candidate override. These experiments
do not change the production pin or qualify real histories, other platforms,
or a release.

## Native reading exports

Build the frontend and standalone oracles before the final native-test desktop build.
Set `OPENUSAGE_NATIVE_ACTIVITY_HISTORY_FIXTURE` to the current activity-history fixture binary.
Set `OPENUSAGE_LOGIN_VERIFIER` to the current activity verifier.
Set `OPENUSAGE_LOGIN_VERIFIER_SHA256` to that verifier's digest.
Use the private display, drivers, binary, source-root, and evidence settings above.
Run `node tests/native/activity-history-export.mjs` with a new evidence directory.
For quota history, set `OPENUSAGE_NATIVE_HISTORY_FIXTURE` to the quota-history fixture binary.
Run `node tests/native/quota-history.mjs` in a new evidence directory.
For latest-reading export, set `OPENUSAGE_NATIVE_READINGS_EXPORT=1` and run `node tests/native/monitoring.mjs`.
This mode checks saved-reading export. It does not run the scheduled-monitoring interval.

The same fixture and verifier settings support `node tests/native/activity-history.mjs`.
The activity and quota history journeys check compact audit fields on saved pages and in snapshot details.
Activity compares each returned run with the independent encrypted-copy oracle.

The activity-history export journey also compares all eleven audit fields with the independent encrypted-copy oracle.
All three selected export routes use CSV and schema-2 JSON.
Activity history compares every metric and audit field across all retained observations.
Latest and quota-history exports compare saved audit fields within their existing route checks.
The metadata receipt uses the current schema's table count.
These checks retain private files, identifier consent, aliases, exact values, and unchanged encrypted source records.

## Native summary details

After the renderer build, build the desktop with `--features native-test` in the shared Cargo target. Run `node tests/native/summary-details.mjs` on a private Xvfb display with `OPENUSAGE_NATIVE_BINARY` and `OPENUSAGE_NATIVE_EVIDENCE` set to absolute paths. Use the driver variables above when needed. Restore the production build afterward and run `provider-source-gate.mjs` against it.

`NATIVE-SUMMARY-DETAILS-001` creates a private home, D-Bus session and SQLCipher workspace. An approved synthetic provider supplies one account's saved readings. The journey checks summary disclosure with real keyboard input, focus, source details, missing-value behavior, both themes and narrow text layout. It verifies unchanged saved quota, protected key and synthetic provider-request evidence. It saves screenshots and source hashes, then removes its private fixture. It does not qualify real accounts, OS text scaling, screen readers, other platforms or the complete AT-85 review.

The summary journey also opens the four account activity panels and checks their actual saved metadata.
It checks preserved activity and quota, and captures activity details in both themes at 360 pixels and 200% text.
The enlarged capture proves that the dialog fills the viewport, then scales and restores every rendered dialog font.
It checks baseline, enlarged, and restored sizes, plus title and Close geometry.
This is text layout, not operating-system scaling.

The summary journey also opens complete saved evidence for all four activity panels and quota.
It checks exact profile, method, run, observation context, hashes and checks through the real command.
It compares the compact audit metadata on saved quota, activity, and daily rows with the complete records.
Locked, malformed, and wrong-target requests must retain their expected errors or unavailable result.
Evidence reads must preserve saved activity, quota, the protected key, and provider requests.
Expanded hash captures check both themes at 360 pixels and 200% text with the same dialog-only scaling and restoration assertions.

## Native persistence

Build the application with the `native-test` Cargo feature before `node tests/native/persistence.mjs`.
This feature uses the separate `app.openusage.desktop.native-test` credential namespace.
The test checks that the production namespace stays empty on its private bus.

The persistence test needs `dbus-daemon`, `gdbus`, Python 3, `gnome-keyring-daemon`, and `secret-tool`.
Set `OPENUSAGE_SECRET_SERVICE_SDK` to a verified package directory when GNOME tools are outside the system installation.
The SDK layout must contain `runtime/usr/bin` and `runtime/usr/lib/x86_64-linux-gnu`.

The test creates a private D-Bus session and synthetic XDG directories.
It starts only the GNOME secrets component and unlocks its temporary keyring with a synthetic passphrase.
The application and keyring use a private `HOME` and never query the user's Secret Service.

`NATIVE-STORAGE-001` checks workspace creation with no input, saved appearance, application and keyring restarts, the private key file without a keyring, damaged-key recovery, and missing-key recovery (SC-032).
It also checks the native database, active WAL, wrapped-key file, private file modes, and rejection by unkeyed SQLite.
It does not establish power-loss recovery, live provider capability, or release qualification.

The private bus uses the [documented D-Bus configuration](https://dbus.freedesktop.org/doc/dbus-daemon.1.html).

After the renderer build, build the test binary with `cargo build -p openusage-desktop --features native-test`.
Use Node 22 for this command from the repository root:

```sh
xvfb-run -a env \
  GDK_BACKEND=x11 \
  GIO_USE_PROXY_RESOLVER=dummy \
  TAURI_DRIVER=/tmp/openusage-native-tools-01a14ad0/bin/tauri-driver \
  WEBKIT_WEBDRIVER=/usr/bin/WebKitWebDriver \
  OPENUSAGE_SECRET_SERVICE_SDK=/tmp/openusage-secret-service-sdk-01a14ad0 \
  node tests/native/persistence.mjs
```

These task-local SDK paths must exist and match their package integrity records.
The GLib resolver setting applies only to this local test process after a proxy lookup failure.
For a preserved binary from another checkout, also set `OPENUSAGE_NATIVE_BINARY` and `OPENUSAGE_NATIVE_SOURCE_ROOT`.

## Native backup export

Build the standalone verifier from the repository root:

```sh
cargo build --locked --manifest-path tests/native/backup-verifier/Cargo.toml
```

Then run the native backup test with Node 22:

```sh
xvfb-run -a env \
  GDK_BACKEND=x11 \
  GIO_USE_PROXY_RESOLVER=dummy \
  TAURI_DRIVER=/tmp/openusage-native-tools-01a14ad0/bin/tauri-driver \
  WEBKIT_WEBDRIVER=/usr/bin/WebKitWebDriver \
  OPENUSAGE_BACKUP_VERIFIER="$PWD/tests/native/backup-verifier/target/debug/openusage-native-backup-verifier" \
  node tests/native/backup.mjs
```

The fixture sets its Downloads directory inside its temporary XDG configuration.
The test does not use the user's Downloads directory or credential store.
The password goes to the verifier through standard input.
The verifier uses the production archive codec and reads the SQLite snapshot in memory.
It writes no plaintext records to disk.

`NATIVE-BACKUP-001` checks explicit records consent, password confirmation, native export, private file modes, and the saved receipt.
It checks schema and appearance in the authenticated records, wrong-password rejection, and tamper rejection.
It also checks locked-workspace rejection, malformed arguments, and the absence of pending files after success.
The evidence directory contains the encrypted archive and a native screenshot.
This test does not establish restore acceptance, power-loss recovery, or live provider capability.

## Native visual checks

Set `OPENUSAGE_VISUAL_FONT="DM Sans"`, then run `node tests/native/visual.mjs` with the same drivers and display.
The test also needs the private Secret Service tools from the persistence test.
Use a `native-test` binary and set `OPENUSAGE_NATIVE_SOURCE_ROOT` when it comes from another checkout.

`NATIVE-VISUAL-001` saves light and dark native images for the ready, key file, recovery, and backup states.
It checks the loaded font, keyboard focus outline, horizontal overflow, and unavailable provider metrics.
The form checks require the correct error focus, field association, and semantic error color.
The native window must supply the recorded 1280×850 and 360×800 viewports.
The test enlarges computed font sizes to 150% inside the renderer, then removes those test styles.
This checks text layout. It does not establish operating-system zoom or display scaling.

The Unicode byte-limit case enters 600 `é` characters through native WebDriver input.
Their 1200 UTF-8 bytes exceed the Rust limit while their 600 UTF-16 units fit the HTML limit.
This environment left emoji fields empty during a separate native input diagnosis.
The visual test does not establish emoji input acceptance.

Timing records describe individual synthetic lab launches.
They include driver creation and polling where stated.
They do not establish a percentile, release performance, or complete accessibility acceptance.

## Native profile lifecycle

Build the `native-test` binary first. The profile test needs Python 3 with PyGObject and GTK 3.
Run it on a private Xvfb display:

```sh
xvfb-run -a env \
  GDK_BACKEND=x11 \
  GIO_USE_PROXY_RESOLVER=dummy \
  TAURI_DRIVER=/tmp/openusage-native-tools-01a14ad0/bin/tauri-driver \
  WEBKIT_WEBDRIVER=/usr/bin/WebKitWebDriver \
  OPENUSAGE_NATIVE_PRIVATE_XVFB=1 \
  node tests/native/profiles.mjs
```

The 100-emoji label uses the [GTK clipboard](https://docs.gtk.org/gtk3/method.Clipboard.set_text.html) and native Control+V on that private display.
The helper changes no renderer values through JavaScript.
It closes its clipboard owner after the real input receives the label.

`NATIVE-PROFILES-001` creates ten profiles through the GUI and checks the refusal of an eleventh.
It checks rename, archive, restore, restart, and slot reuse through the GUI.
Direct native IPC checks metadata, locked access, malformed input, and capacity enforcement.
The test checks SQLCipher persistence and private managed homes without provider login.
An explicit synthetic marker checks local data retention across archive and restore.
Separate file and symlink faults affect only synthetic paths and must preserve their markers.
This test does not establish provider collection, remote history, or other-platform acceptance.


The removal confirmation offers Archive History and Delete History separately.
Both actions require the unchecked approval control. The journey checks active
and archived deletion, cancelled and stale previews, retained home markers,
and persistence after a genuine restart. Native keyboard actions select the
history choice, reach consent, cancel with Escape, and return focus.
Native images cover both themes and narrow 200% text. This is text enlargement,
not OS scaling or complete assistive-technology qualification.

### Profile work during deletion

Run `node tests/native/collection.mjs` with the same private display settings.
Set `OPENUSAGE_LOGIN_VERIFIER` to the activity verifier and set
`OPENUSAGE_LOGIN_VERIFIER_SHA256` to its checked digest. The journey refuses a
mismatch before the oracle starts. Its encrypted-copy view includes all 44
current tables. It checks populated selected-profile deletion while two owned
provider operations are pending. The other profile's worker must remain alive.
This journey does not exercise scheduled monitoring.

Run `node tests/native/monitoring.mjs` with
`OPENUSAGE_NATIVE_PROFILE_REMOVAL=1` for the separate monitoring removal case.
Public typed commands complete the actual synthetic login and grant.
Start and Delete History use the GUI with the initial scheduled worker.
The [app record](../../docs/reviews/2026-11-12-profile-removal-app.md) owns executed
results and remaining gates. This mode does not measure the 300-second interval.

The changed archive callers in activity, quota, login, backup, export, and
restore journeys use `NativeDriver.archiveProfile`. It opens the actual dialog,
checks the default choice, gives explicit consent, and waits for completion.
For journeys that use `OPENUSAGE_ACTIVITY_VERIFIER`, select the same frozen
activity oracle. Keep its checked digest in `OPENUSAGE_LOGIN_VERIFIER_SHA256`.

On the qualified host, concurrent journeys use `xvfb-run -d` for atomic display
allocation. Its `-a` wrapper can select the same display in concurrent launches.
Check local wrapper support before selecting its allocation option. Keep Node
and wrapper exit codes separate. The [app record](../../docs/reviews/2026-11-12-profile-removal-app.md)
records the probe and corrected runs.

The login-timeout journey observes the real 900-second application wait.
Give its outer runner at least 1080 seconds. Keep the application constants,
clocks, and responses unchanged. Preserve a failed run before a corrected input.

## Native backup inspection

Run `node tests/native/backup-inspection.mjs` with the same private display, driver, binary, and source settings.
This test uses a key file workspace and starts no Secret Service.
Build the standalone package above first, then set `OPENUSAGE_BACKUP_FIXTURE_GENERATOR` to its `target/debug/openusage-native-backup-fixtures` binary.

`NATIVE-BACKUP-CONTENT-001` extends the archive checks in `NATIVE-BACKUP-INSPECTION-001`.
It creates three profiles through the GUI, archives one, exports a backup, and checks two active profiles, one archived profile, and no account records.
It checks the empty catalog, wrong password, authenticated metadata, and recovery after a malformed archive.
The GUI checks cleared passwords, error association, focus, and both themes at 360 pixels.
It checks focus after pointer and keyboard appearance saves.
Direct IPC checks malformed requests, tampering, truncation, trailing bytes, symlinks, hardlinks, and unsafe file modes.
The test checks that inspection preserves the source archive and encrypted workspace, then removes all temporary fixtures.
The evidence directory keeps the encrypted archive and native images.

The fixture generator authenticates the exported snapshot and changes records only in memory.
It writes encrypted fixtures for non-SQLite content, a future manifest, a future database schema, and a broken account relation.
Invalid or unsupported contents must retain authenticated archive metadata, show a useful warning, and omit record counts.
The receipt must state that restore is unavailable for every result.
This test does not establish restore or other-platform acceptance.

## Native restore preview

Run `node tests/native/restore-preview.mjs` with the same private display, drivers, and source settings.
Build the standalone package first. Set `OPENUSAGE_CHECKPOINT_VERIFIER` to its `target/debug/openusage-native-checkpoint-verifier` binary.
Keep `OPENUSAGE_BACKUP_FIXTURE_GENERATOR` set for invalid-content cases.

`NATIVE-RESTORE-PREVIEW-001` exports GUI state A, changes profiles and appearance to state B, then prepares a restore preview.
The preview must follow publication of a private encrypted checkpoint containing exact state B.
The Rust verifier unwraps only the synthetic fixture key, opens the checkpoint read-only, and checks its schema and records.
Checkpoint and live verifiers compare the full expected profile records, including the stored provider and authentication mode. The database column `auth_mode` maps to `authMode` in the profile response.
It runs no migration, changes no journal mode, returns no key, and writes no plaintext database.
The test checks unchanged checkpoint bytes, live records, wrapped key, and synthetic home markers.

The journey checks cancel, invalidation after a live write, failed replacement, and restart after a normal native window close.
It waits for the owned desktop process to exit before driver cleanup.
The layout checks include both narrow themes and test-side text scaling to 200%.
This is a CSS text-layout check, not operating-system zoom or display scaling.
The test does not establish apply, undo, interrupted-commit recovery, or memory cleanup after forced termination.

## Confirmed native restore

Run `node tests/native/restore-apply.mjs` with the private display and drivers above.
Set `OPENUSAGE_NATIVE_SOURCE_ROOT` to the frozen build source.
Set `OPENUSAGE_LIVE_VERIFIER` and `OPENUSAGE_CHECKPOINT_VERIFIER` to their standalone Rust binaries.
Keep evidence outside temporary executor storage with `OPENUSAGE_NATIVE_EVIDENCE`.

`NATIVE-RESTORE-APPLY-001` exports one active and one archived GUI profile with Light appearance.
It changes that workspace to three active profiles with Dark appearance.
The test checks stale previews, strict confirmation arguments, checkpoint faults, and unsafe home permissions.
Each refusal must preserve the live records, key, and existing homes.
The GUI requires an unchecked confirmation before Restore records becomes available.
After confirmation, the test checks selected restored fields, appearance, and a normal restart.
Those fields are profile IDs, labels, archival flags, environment, connection state, and account count.
It does not compare every column or timestamp.
A changed source archive must not replace the retained authenticated contents.

The live verifier opens SQLCipher read-only with WAL support and no migrations.
It unwraps only the private synthetic fixture key through production code.
It checks fresh, private, empty homes for active and archived imported profiles.
It checks unchanged database, WAL, and wrapped-key bytes and reports shared-memory changes separately.
After normal exit, it checks a byte-identical private encrypted copy with the existing WAL, when present.
SQLite can create empty WAL and shared-memory sidecars on that derived copy. The receipt records this.
The original closed database, WAL, and key remain unchanged. The verifier never uses immutable mode.
Existing synthetic home markers must stay intact.
Native screenshots and debug GUI timing do not establish release performance or cross-platform acceptance.
The historical recovery audit records preserved receipt hashes and missing temporary executables.

## Native checkpoint recovery

`restore-checkpoint.mjs` is the next native journey after confirmed backup restore.
Use the same drivers, source root, and verifier settings.
The test creates GUI states A and B, restores A, then restarts OpenUsage.
It lists durable checkpoint metadata and recovers B with explicit confirmation.
The preview must save a new encrypted checkpoint of A before replacement.

The test checks stale previews, corrupted checkpoints, and a replaced original home.
Each refusal must preserve current records, key, and home directories.
After recovery, selected semantic fields and the three original home mappings must match B.
Existing synthetic markers and the two imported homes must stay intact.
The read-only oracle requires explicit existing-home mode and exact expected mappings for this check.
Its default mode continues to require fresh, private, empty homes for a backup import.
This journey does not establish forced-interruption recovery or cross-platform acceptance.

The recovery journey also captures the catalog, comparison, and confirmation at 360 pixels with doubled text.
It checks whole label words, comparison reflow, keyboard access to the unchecked confirmation, and horizontal overflow.
The runner restores all temporary inline text styles before the actual restore.
This is test-side CSS scaling, not operating-system zoom or full accessibility acceptance.

## Native provider lifecycle

`provider-lifecycle.mjs` uses an owned synthetic executable copied into a private fixture.
It does not use a real Codex executable or inspect existing credential homes.
The executable supports only version output, initialization, and a read-only account response.
Its central execution log detects any process launch before explicit executable approval.
The reviewed fixture has one fixed native-test digest and an explicit test-fixture classification.
Unknown digests must fail approval before any execution. The default production build must reject the test fixture.
Behavior modes come from adjacent private JSON. They do not change the executable bytes.
The log records controlled environment values and unexpected variable names, without recording other values.

The journey checks executable changes, malformed responses, two active slots, duplicate rejection, and real GUI cancellation.
A restore must stop the old owned check before it changes home mappings.
The next check must use the fresh restored home.
Normal window close must stop and reap the registered provider child and process group.
This fixture does not establish live authentication, official executable provenance, monitoring, or account identity.

## Native device-code sign-in

Run `node tests/native/device-login.mjs` with the private display and drivers above.
Set the frozen native-test executable, source root, and persistent evidence directory.
The journey uses only `fixtures/synthetic-login-provider.py` and fresh synthetic homes.
The existing read-only provider fixture stays unchanged.

Sign in starts only the selected profile. Approving Codex in Settings is the consent.
The test follows keyboard focus from Sign in to the selectable code and the Open sign-in page button.
It captures the actual prompt in both themes, at a narrow width, and with doubled text.
A completed sign-in shows the connected account, not a result panel. Errors and cancellations keep their result.
The journey never opens a browser or performs real OAuth. `browser-login` checks the sign-in page request.

Early completion must precede a fresh account check.
Mismatched completion, malformed challenges, and unsupported account states must fail.
Cancel must work before the challenge arrives and must not affect a newer attempt.
A restore and genuine X11 window close must stop and reap the owned login process.
Other homes, archived homes, and application records must stay intact.
Identity remains provisional or unknown, and monitoring never runs. A failed reading can pause the app-wide summary.

The native application wait limit remains 900 seconds.
Short timeout behavior is checked in the Rust core, not this native journey.
The production source gate waits for startup writes to settle, then checks that rejecting all six synthetic providers leaves the database, write-ahead log and key file unchanged.
These checks do not establish live login, token persistence, verified identity, or release qualification.

The X11 helper verifies the exact process ID and visible OpenUsage window before it acts.
Under Xvfb without a window manager, native automation can update `activeElement` while `document.hasFocus()` stays false.
That state does not apply the focused field's CSS outline.
The login journey raises and focuses only its owned native window before keyboard input.
It checks document focus and records the X11 receipt.
No DOM focus or style override substitutes for this setup.
Normal close separately sends `WM_DELETE_WINDOW`, then waits for the application and provider to exit.

## Native local log consent

Run `node tests/native/local-log-consent.mjs` with the private display and drivers above. Set `OPENUSAGE_LOGIN_VERIFIER` to the activity verifier.

`NATIVE-LOCAL-LOG-CONSENT-001` copies synthetic Claude Code logs from `crates/openusage-locallogs/tests/fixtures/home/.claude` and Codex logs from `crates/openusage-locallogs/tests/fixtures/codex` into a private home, and names it with `OPENUSAGE_NATIVE_LOG_HOME`. A native-test build reads only that variable for detection, never the real home. `OPENUSAGE_NATIVE_CCUSAGE` names the provisioned pinned `ccusage`, and both the journey and the app check its digest.
The journey moves the copied Claude Code log days to the two days before today in UTC, so that the 30-day Overview includes them. Only Claude Code logs exist at first launch. Launch must create a key file workspace and grant Claude Code with no screen (SC-032). The app must scan only its folder. Codex logs appear later. The next launch scan must read them by default (OU-LOG-001). With no account, Overview must show the This device section with the exact Claude Code total and no Codex card (AT-91). The saved local usage must hold the two Claude Code sessions with their project, start and end times, and no reasoning count, and the three Claude Code hours (SC-021). The verifier then checks the saved sources and the exact daily totals.
A restart must ask no second consent, and a second scan must give the same totals. The synthetic logs must stay unchanged. This journey reads no real logs and does not establish other platforms.

After the original consent, persistence, and root-isolation checks, the journey adds Codex logs and restarts.
The journey waits for the launch scan, then Settings must show Codex on.
One Connect OpenAI action opens the unselected account manager. The saved profile stays signed out and unchanged.
Turning Codex off in Settings removes the suggestion. A restart and a new scan keep Codex off.
Claude Code quota connection stays Unsupported. Synthetic logs stay unchanged.

## Native local-history performance

Build the desktop with `--release --features native-test` after the renderer
build. Set `OPENUSAGE_NATIVE_BINARY` and `OPENUSAGE_NATIVE_EVIDENCE` to absolute
paths. Use the private display and driver settings above. Limit the runner
to four CPU affinity slots, then run `node tests/native/local-log-performance.mjs`.

The benchmark creates three private 1 GiB Claude Code histories. It measures
from the setup action that grants consent to two animation frames after the
saved total appears. It checks all 64 saved sessions and unchanged source
hashes. Each sample must finish within 60 seconds. The machine and memory
scope remain explicit in the [performance report](../../docs/performance-report.md).

## Native CLI status

Build both native binaries in the shared Cargo target.

```sh
cargo build --locked -p openusage-desktop -p openusage-cli --features openusage-desktop/native-test,openusage-cli/native-test
```

Set `OPENUSAGE_NATIVE_CLI` to the CLI binary. Set `OPENUSAGE_NATIVE_BINARY` to
the desktop binary. Set `OPENUSAGE_NATIVE_EVIDENCE` to a private output directory.
Use the private display, driver settings, and `OPENUSAGE_SECRET_SERVICE_SDK`
above. Run `node tests/native/cli-status.mjs`. The `native-test` CLI reads the
separate credential namespace.

`NATIVE-CLI-STATUS-001` starts a private GNOME Secret Service. The native-test app creates a key-store workspace, gets consent for the synthetic Claude Code and Codex logs, and scans them with the real pinned `ccusage`. The journey moves the copied Claude Code days to today and yesterday in UTC. The CLI must give the exact saved total for today in `status --json` and `statusline`, first with the app open and then after a genuine close. After the close, the database, its WAL and the file set must stay unchanged. With the Secret Service gone, both commands must give `locked` with exit code 7 and no prompt. Version 2 JSON keeps legacy scope metadata and unavailable measurements explicit. The journey also checks `report` consent, `--yes`, and copied Claude roots with the pinned scanner. Report must leave the saved workspace unchanged.

The report check also moves private source days before today. One selected day
must show no usage, while the longer range retains the original totals. JSON
keeps an empty `tools` array for the empty day. The scan must preserve source
hashes and saved workspace files. Future quota and subsecond boundary cases use
public-command tests with private SQLCipher workspaces. The native journey
checks report text and actual CLI access to the isolated key store.

The journey also reopens the native app and creates one private profile without
a sign-in. After the app closes, the real CLI must show Authentication required
and unavailable quota. JSON keeps null source and observation time, with no
windows. Status and statusline must show the connection state. Reads must
preserve the saved workspace and source hashes. Saved-quota Offline and other
connection states use the public-command SQLCipher tests.

The same journey signs in with the approved synthetic provider after the
unavailable-quota check. It compares the native saved audit and both quota
windows with the CLI output after the app closes.
The explicit historical evidence check counts the complete records and refuses
the locked workspace after private key-store shutdown.

## Native share images

Run `node tests/native/share-images.mjs` with the private display and drivers above.

`NATIVE-SHARE-IMAGES-001` creates a key file workspace with synthetic Claude Code and Codex logs in a private home, and scans them with the real pinned `ccusage`. It opens Share Story from Overview. A preview must save nothing. Save PNG and Save SVG must each write one file in the private Downloads/OpenUsage folder. The receipt PNG must be 2400 by 1260 pixels. Share Story opens the annual Cool Grid portrait directly, allows a 30-day choice and takes focus again on Escape. The three portrait styles and a customized Grid must export 1080 by 1920 PNGs and SVGs matching their previews. A changed or missing portrait fingerprint must block saving.

The native share journey also selects one saved folder and checks its exact total. Unknown and undated scopes must fail. The selected image must contain no folder path or project name.

## Native leaderboard CLI

Build the CLI with native-test in the shared Cargo environment.
Build the ignored board_native fixture test with the same feature.
Select its executable from Cargo's JSON artifact output.
Set OPENUSAGE_NATIVE_CLI, OPENUSAGE_BOARD_SEED_BINARY, and OPENUSAGE_NATIVE_EVIDENCE to absolute paths.
Run timeout 180 node tests/native/board-cli.mjs.
The harness creates private homes, D-Bus, GNOME Secret Service, SQLCipher, and an HTTPS stub.
It supplies synthetic credentials and local totals.
No live GitHub account, hosted service, provider home, or user keyring is read.

The native endpoint override permits HTTPS loopback hosts only.
Certificate and hostname checks remain active.
The CLI requires a canonical private fixture with an exact owned D-Bus socket.
Traversal, links, and extra endpoints refuse before credential access.
Ordinary builds contain neither this endpoint override nor the fixture-store entry point.
The harness removes its private fixture and retains result metadata.

The journey also checks fresh departure without an available credential store.
A foreign account with the same display login preserves the saved enrollment.
Confirmed remote departure with failed cleanup reports a partial result.
Explicit local forgetting clears active and pending records without a network request.
A pending record remains after recovery because it supplies no token witness.
The ordinary-build check refuses online recovery before requests or database access.

## Native Rank page

Build the frontend, then build the desktop with the native-test feature in the shared Cargo target.
Build the CLI board_native fixture test with the same feature.
Select both executable paths from Cargo artifact output.
Set OPENUSAGE_NATIVE_BINARY, OPENUSAGE_BOARD_SEED_BINARY, and OPENUSAGE_NATIVE_EVIDENCE to absolute paths.
Use the private Xvfb display, driver, and Secret Service settings above.
Run timeout 360 node tests/native/leaderboard.mjs.

The harness uses a new private home, D-Bus, GNOME Secret Service, SQLCipher, and a synthetic HTTPS service.
Its typed Rust fixture saves local totals and keeps automatic scanners disabled.
It checks GUI join, retained preview bytes, cancellation, fresh departure, local forgetting, store failures, deletion, and native close.
The same journey checks own-rank reads beyond the public top 100.
It covers period selection, immediate reopen, exact counts, nulls, refusal, deletion exclusion, and native close.
Reads issue no join or upload.
Screenshots and result metadata remain private.
No live GitHub account, hosted service, provider credential home, or existing user keyring is read.

## Native setup

Build the app with native-test after the renderer build.
Build `openusage-board --features native-test --test local_erasure_fixture` with `cargo test --no-run --message-format=json`.
Select its executable from Cargo's JSON artifact output.
Set OPENUSAGE_BOARD_ERASURE_TEST_BINARY to that absolute path.
Use the existing private display, driver, and credential-service settings.
Run `timeout 420 node tests/native/local-data-deletion.mjs` with a new evidence directory.
The harness supplies the private marker before any keyring access.
It removes its private fixture and retains concise results and the changed confirmation screenshot.

The separate board-vault harness now runs seed, reopen, erasure, and unavailable phases.
It restarts the private daemon before reopen and erasure.
No existing user keyring, provider credential home, or live account is read.

# Tray journey

`tests/native/tray-journey.mjs` (`NATIVE-TRAY-001`) runs in the Launch journey CI job. It starts `tests/native/tray-host.py`, a private StatusNotifierWatcher, and the private notification service on the fixture bus. It reads the tray's label, icon file and menu over D-Bus and clicks menu items there. It checks the meter and menu lines, `openusage widget --waybar`, Tray settings, the panel, closing to the tray with every web view process gone, a renewal alert while only the tray runs, Open dashboard, Quit, a `--background` login start and a second `--panel` launch.

Set `OPENUSAGE_NATIVE_BINARY`, `OPENUSAGE_NATIVE_EVIDENCE`, `OPENUSAGE_NATIVE_TRAY_FIXTURE` (`openusage-native-tray-fixture` from the backup verifier crate) and `OPENUSAGE_CLI_BINARY`. Set `OPENUSAGE_NATIVE_PYTHON` when the system Python with `python3-dbus` and `python3-gi` is not `/usr/bin/python3`. The host needs `libayatana-appindicator3-1`.

## Background process and single instance

`background.mjs` (AT-125) and `single-instance.mjs` (AT-127) use `app-processes.mjs`, which finds processes, windows and tray icons by the private folder of the test. So the window and the background can be one program or two. They copy the app with `openusage-background` and `openusage` when these are beside it, and expect the background in a program without the web view libraries. `background.mjs` also needs `OPENUSAGE_NATIVE_INSIGHTS_FIXTURE` and `OPENUSAGE_NATIVE_CCUSAGE`, and up to 1,200 seconds. `idle-budget.mjs` is the soak of the release build ([commands](../../docs/engineering-workflow.md#commands)).

## Limit insights

`NATIVE-LIMIT-INSIGHTS-001` (SC-041, SC-056) creates an account in the GUI, closes the
app and seeds thirteen finished five-hour Codex windows and the current one
through the production storage API. It then approves the reviewed synthetic
provider `crates/openusage-codex/tests/fixtures/synthetic-insights-provider.py`,
signs in and checks that Overview, Left shows a run-out
range and the Unusual badge, and that the pace for Compare is Fast burn for the
same reading (SC-056). It then accepts the explanation of community Weather and reads
a published share from the real leaderboard Worker, served on a local HTTPS
stand-in seeded with 30 synthetic votes, and checks that no token or vote is
sent without a Rank sign-in. Last, it signs in to Rank with a synthetic GitHub
device flow. The stand-in refuses the first vote, and the next reading must send
it again with the Left view closed. It needs the private Secret Service of the
`leagues` journey. CI runs it in the Launch journey job.

```sh
OPENUSAGE_NATIVE_BINARY=$PWD/target/debug/openusage-desktop \
OPENUSAGE_NATIVE_INSIGHTS_FIXTURE=$PWD/target/debug/openusage-native-insights-fixture \
timeout 420 xvfb-run -a node tests/native/limit-insights.mjs
```

`weather-votes` (SC-056, SC-058) needs only the desktop binary and the same
Secret Service. Codex and Claude accounts with the same plan and window read on
the virtual clock. The Left view shows the share of each account's own group.
With another page open, the first votes follow the tenth finished window, each
three-hour block needs the same answers again, a changed or refused answer goes
out with the next reading, and a person who leaves Weather sends none. `weather-board.mjs` holds the synthetic
Weather service of both journeys. CI runs it in the same job.

## Tokens per minute and agent activity

`bash tests/acceptance.sh native=token-rate,agent-activity` runs the Slice 5c journeys (SC-059). [token-rate.mjs](token-rate.mjs) writes synthetic Codex and Claude Code logs and needs the pinned scanner. [agent-activity.mjs](agent-activity.mjs) plays the part of Claude Code: it runs the commands that the app added to a private `settings.json` and passes documented events to them. No Claude Code process or account takes part.

## Projects

`OPENUSAGE_GROUP_TIMEOUT=900 bash tests/acceptance.sh native=projects` runs the Slice 5d journeys (AT-142, AT-143, SC-060). [projects.mjs](projects.mjs) writes synthetic Claude Code, Qwen Code and Codex logs and needs the pinned scanner. `openusage-native-projects-fixture` builds a workspace from before project consent out of the first 28 schema files.

## Bar and terminal surfaces

`bash tests/acceptance.sh slice6a native=bars` runs the Slice 6a CLI and native bar/terminal checks (AT-147 bar part, AT-151 bar part, OU-PORT-001, OU-PORT-004, OU-PORT-006, OU-UI-029, SC-049, SC-064). [bars.mjs](bars.mjs) drives the real `native-test` desktop and `native-test` CLI together on virtual time with synthetic accounts and synthetic Claude Code logs, checking exact value, timestamp and pace agreement, tray preference propagation, independent scoped instances, privacy, zero extra provider reads, and read-only operation after the app closes.
