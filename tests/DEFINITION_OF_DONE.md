# Definition of done: deterministic journeys

These acceptance tests came from the test audit of 2026-12-18. They are frozen. Do not edit, loosen or delete them to make a change pass. If one contradicts `docs/SRS.md`, stop and log the conflict in `docs/srs-clarifications.md`.

The rule they prove is the SC-041 definition of done: deterministic feedback with fixed clocks, synthetic data and no network, and no configuration snapshots.

## Acceptance tests

| Test | Command | Proves | State at freeze |
|---|---|---|---|
| Browser suites use the page clock | `node --test tests/tools/test-hygiene.test.mjs` | SC-041 fixed clocks | Red: `tests/renderer/stage.spec.ts` sleeps on the wall clock at six places |
| Schema version from the migration list | `node --test tests/tools/test-hygiene.test.mjs` | SC-041 no configuration snapshots (70ec438) | Red: `tests/native/schema.mjs` and two Rust fixtures hold literal numbers |
| Pinned digests from their manifest | `node --test tests/tools/test-hygiene.test.mjs` | SC-041 no configuration snapshots (2056ba5) | Red: three journeys copy the Codex companion digest |
| Driver stop lets the driver group finish | `node --test tests/tools/native-driver-stop.test.mjs` | SC-041 deterministic feedback (fb4173c) | Red: `NativeDriver.stop()` sends SIGKILL after 200 ms |
| Launch scan reads later Codex logs | `node tests/native/local-log-consent.mjs` (native, see `tests/native/README.md`) | OU-LOG-001, OU-LOG-002, NATIVE-LOCAL-LOG-CONSENT-001 | Green since 1fa27a7 |
| League reads wait behind a running read | `node tests/native/leagues.mjs` (native) | WB-28, SC-041 | Green since f4e257e. A 400 ms Rank service made the old build fail at the first read |

The frozen paths are `tests/tools/test-hygiene.test.mjs`, `tests/tools/native-driver-stop.test.mjs`, `tests/tools/fixtures/slow-native-driver.mjs`, `tests/native/local-log-consent.mjs`, `tests/native/leagues.mjs` and this file.

## Open

These findings are real but lower in flake or speed impact. They are not fixed in this change.

1. `tests/native/reset-notifications.mjs` (three places) and `tests/native/operational-alerts.mjs` wait 11 s of wall-clock time to prove that no alert reaches the system in quiet hours. A fix needs an observable dispatcher pass in native-test builds, from the 10 s timer in `desktop/src-tauri/src/monitoring.rs`. Cost: 44 s for each run.
2. `tests/native/tray-journey.mjs` waits 1 s after each window close and 5 s before it measures memory. On WebKitGTK 2.54.4 two web processes stay after both windows close, so the journey fails locally at "web views destroyed". CI passes on its older WebKitGTK. Find out if the web process cache or the WebDriver session keeps them.
3. The CI Launch job runs five native journeys one after the other. Each journey has a private home and display, so they can run in parallel.
4. `tests/native/monitoring.mjs` waits 1 s for diagnostic IPC results after a failure. This affects evidence only.
5. 62 native journeys repeat the same fixture removal. A shared helper in `tests/native/private-fixture.mjs` would remove duplicate setup.
6. The private D-Bus socket path grows with the checkout path. A long worktree path fails with "Socket name too long".
7. The Overview and Settings show a newly scanned tool only after navigation. `useLocalLogs` does not reload after a background scan.
8. Journeys build dates from the real clock, for example `new Date()` in `local-log-consent.mjs` and `today` in `leagues.mjs`. The product has no injected clock. The risk is low because every date is relative.
