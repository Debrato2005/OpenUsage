# OpenUsage session handoff

This file holds the live step and the standing steps for each slice. Replace a finished step instead of adding below it. Its evidence goes to [implementation status](implementation-status.md) or a dated record in [reviews](reviews/). Evidence up to 22 December is in the [slice evidence record](reviews/2026-12-22-slice-evidence.md).

## Next step

**Two lanes active (owner approved 24 December, 21:47 IST; Prototype 4 target; nothing postponed).** Keep concurrent edits in separate worktrees, serialize heavy builds/tests under `.tools/heavy.lock`, and use distinct Playwright ports/`--output` dirs and `xvfb-run -n` display numbers.

### Lane 1 — Gemini non-UI lane
**Rest of Slice 7 build, step 4b, repair 1** ([queue item 7](task-queue.md#priority-order)). `Slice 7b · review` checked `a3bfe013` on 25 December and rejected it with B1 to B4. Neon hit its limit on `antigravity_3` before it started (back about 06:36), so the stand-in `claudeAgent` · `claude-opus-5-6` (`effort: medium`) repairs them in a new `Slice 7b · build` thread (`mcp:launch:b685078daa02d01625a6b46b25f286800f83d04788f55130d85eed7816c9c5ed`) on the same branch and worktree, `slice7b-build`. Because Claude writes this repair, step 5 goes to a fresh `Slice 7b · review` thread on `antigravity_3` · `gemini-4-neon` (`thought_level: high`), or `claude-opus-5-5` (`thought_level: medium`) there if Neon is still out. `FREEZE_SHA` stays **`7ef82cea`**. Due Fri 25, 14:00 for the merged slice. Next in Lane 1: **Slice 6c** → **Slice 8 backend**.
- **B1:** "Delete all local data" refuses with `local_deletion_unsafe` after a Codex download, because `workspace/companions` and `.openusage-codex-*.tmp` are not managed names.
- **B2:** closing or killing the app during a download leaves the partial archive for good (OU-DIST-003).
- **B3:** signing out of or deleting a key account that is Offline leaves its key in the system key store. An account with a rejected key does the same, which is older than this build.
- **B4, Rust part:** the activity heatmap excludes an Offline account as `not_connected`. The page part is in Lane 2.
- **Reproducer, local only:** `bash .recovery/slice7b-review/run.sh NATIVE_TEST_BINARY` shows B1 to B3 and the page part of B4 in under a minute.
- **Passed on `a3bfe013`:** the frozen check, all `slice7b` groups and the journeys `codex-download`, `reliability`, `linux-env`, `adapters`, `connections`, `limit-insights`, `single-instance`, `weather-votes`, `monitoring` and `background`. A production build downloaded the real Codex 0.163.0 release in 19 seconds with both digests correct. `provider-backoff`, `refresh-cooldown`, `first-account-read`, `provider-lifecycle` and `operational-alerts` fail with the same messages on `7ef82cea`.
- **For the test owner after the merge:** add cases for B1, B2 and B3. The frozen tests do not cover them.
- No UI or styling work in this lane.

### Lane 2 — Claude UI lane
**Slice 10a-2 build waits for its frozen tests** ([queue item 5a](task-queue.md#priority-order), Prototype 4 — [SC-061](srs-clarifications.md#sc-061-machine-prototype-three-is-the-target-design)). **Owner updated Slice 10a on 25 December (03:00 IST) to THREE steps on `claude-opus-5-6` (`effort: xhigh` for all 10a builds, `high` for 10a tests) with exact `source-4` parity and side-by-side screenshot self-check before review:**
- **10a-1 accepted and merged locally on 25 December** (build `3df96f0b`, freeze `8896ed20`). Claude Opus 5.5 (`medium`) reviewed it as the rule 14 stand-in, because `gemini-4-neon` on `antigravity_3` was at its usage limit until about 06:36 IST. Evidence: [implementation status](implementation-status.md#december-25--slice-10a-1-accepted-locally). Not pushed: Slice 10a is not complete.
- **For the test owner (10a-1 review, in a separate change that a reviewer checks):** (1) `tests/renderer/workbench.spec.ts:373` expects `border-radius: 0px` at lines 382, 394 and 405, which contradicts the rounded keys of SC-061 point 1. (2) `tests/renderer/activity-history.spec.ts:264` stays unstable in Chromium on `beeb8371` too. (3) `tests/renderer/ledger.spec.ts:219` races: the poll for more than 200 rows is already true before "1 year" loads, so `count()` can read the temporary 100. Wait for the year to load before reading the count.
- **10a-2 (next):** `Slice 10a-2 · tests` (`Opus 5.6 high`, worktree `slice10a-2-tests`) runs separately. `Slice 10a-2 · build` starts from this merge once those tests freeze. **ALL shared Prototype 4 hardware pieces built ONCE** (framed metal key board with rivets/ticks/unlit dark keys/glowing keycaps/press-push & wipe movement, segmented LED bars, rotary hardware dials, dark recessed amber displays, play button & coloured year scrubber, recessed panels & shared cards) **+ complete Overview (all 10 views, motion, desktop + phone)**. Also left from 10a-1: phone bottom dock and header, the place of the error bar and its "Details" key, the tool list on first run, the loading board, the failed-start picture and sticky table heads. Build runs on **`claude-opus-5-6` (`effort: xhigh`)**, reviewed read-only by `gemini-4-neon` (`xhigh`). Due Fri 25, 13:00.
- **10a-3 (replaces old 10a-3 + 10a-4):** **Accounts, Rank, Settings, sign-in and restore** assembled cleanly from those exact shared Prototype 4 pieces built in 10a-2 (no rebuilt primitives). Build on **`claude-opus-5-6` (`effort: xhigh`)**, reviewed read-only by `gemini-4-neon` (`high`). Due Fri 25, 20:00.
- **Offline accounts on the pages (Slice 7b finding B4, AT-44, OU-DATA-024):** Slice 7b makes the Offline state reachable, and the pages treat every state except `connected` as signed out. In 10a-2, Overview must show Offline and Stale with the saved reading, not "Disconnected", and keep the account in "Least left now". In 10a-3, Accounts must not offer "Sign in" for an Offline account, and must keep "Sign out" and Refresh all. The tests of each step cover it.
- **Safe pipelining (owner, 25 December):** start `10a-(N+1) · tests` when `10a-N · build` hands off to review, and wait for the `10a-N` merge before `10a-(N+1) · build`.
- **Target:** `.tools/machine-prototypes/source-4/*` (`machine-prototype-4.html`, SHA-256 `b9b271c2…`; read `source-4/*` directly, never the 780 KB bundled HTML, and never commit prototype files or real-usage screenshots). Next after 10a-3: **6b → 8 web → 10b**.

**CI on `main`:** Run `51592198393` on `8bf1eb8e` was red only on `background-thirty-days`, where `create_backup` passed the 15-second WebDriver limit while nine journeys started together. Slice 8a gave that journey its own job, `Background thirty days`, with the same timeouts. Check the run of the push of 24 December, about 22:50 IST. If the journey still fails alone, investigate `create_backup` as a product defect. Fix red CI before you accept the next slice (rule 15).

The tray fixture binary bakes in `CARGO_MANIFEST_DIR`, so run tray from the checkout that built it. The Python helpers need the fixture root under `.recovery/tmp` of a short checkout path. On this computer, parallel `xvfb-run -a` calls can share one display, and the first journey to finish closes it for the others. Give each journey its own number with `xvfb-run -n`. Give parallel Playwright runs their own `--output` folder and port.

**Live routing (Helium-first + Neon-protected + Claude-reserved, updated 25 December, 05:35 IST).** Follow [rule 14](engineering-practices.md#routing): use **`antigravity_2` FIRST → `antigravity` SECOND** for **`gemini-helium` (`high` / `xhigh`)** across most non-UI builds, tests, scouts, audits and hourly checks (exhausting their weekly limits thoroughly on 25–27 Dec; `antigravity_2` resets ~06:00 on 26 Dec, `antigravity` ~19:30 on 27 Dec). Protect **`antigravity_3` (`gemini-4-neon`)** strictly for orchestration, hard escalations and **mandatory read-only anti-slop reviews of Opus 5.6 code** (default `high`; `xhigh` rare; never run Helium on `antigravity_3` while `antigravity_2` or `antigravity` has quota). Use **`claudeAgent` (`claude-opus-5-6`)** reservedly for UI/UX (hard rule) and cross-vendor Gemini reviews, always deslopped by Neon. Astra on `codex` is out until ~19:55 on 28 December. `Chain check (hourly)` moves to `antigravity_2` → `antigravity` (`gemini-helium` `high`) as soon as live (currently on `claudeAgent` `claude-opus-5-6` `medium` fallback) and runs zero-rebuild disk hygiene every hour. Run heavy checks as [described below](#heavy-checks).

**For the test owner, outside this slice.** (1) `tests/renderer/activity-history.spec.ts:267` (narrow activity export) failed 10 of 15 Chromium runs on today's page code and none of 15 in WebKit. It times out while it waits for the consent box of the export form. Find out whether the page closes the form or the test acts too early: `bunx playwright test tests/renderer/activity-history.spec.ts:267 --repeat-each=15`. `tests/renderer/activity-race.spec.ts:258` fails 5 of 10 Chromium runs on an idle computer (24 December). It times out while it ticks a consent box too, so look for one cause. (2) **Opus 5.6 completed-slices audit follow-ups (bundle into one quick Lane 1 repair right after Slice 7b merges, before launch):** **H2** (`crates/openusage-cli/src/status.rs:725,778` — print unconfirmed-reset mark ahead of `Stale` when `reset_state == "due"` in `status` & `statusline`, plus `slice6a_bars.rs` assertions & SC-064 line); **H3** (`.github/workflows/ci.yml` — run `cargo test --locked -p openusage-cli --features native-test --test slice6a_bars` and add missing journeys `bars`, `slice8a`, `5a–5d` without overloading one job); **M1** (`docs/install.md:62` — add `"escape": true` to Waybar example config); **M3** (`tests/tools/test-hygiene.test.mjs:64` — fix regex to `/\brev-parse\b|--porcelain\b/`).

Two parallel lanes are approved (owner, 24 December: Claude UI lane + Gemini non-UI lane, nothing postponed). The launch target is Sunday 27 December, and each part has a due time in the [queue](task-queue.md#priority-order). **Owner hard rule (24 December): Neon must never build, edit or style UI/UX; Slice 10a Prototype 4 conversion (`SC-061`) must be built by `claude-opus-5-6` (`claudeAgent`) only** (Neon may review Opus UI builds read-only for spec/IPC/keyboard/frame times). The Design thread makes mockups only and is separate from this chain. The owner talks to it, so do not message it. An hourly scheduled check, "Chain check (hourly)", monitors both lanes and restarts any stalled step (owner, 23 December). Other threads do not need to watch the chain.

The owner explicitly approved resuming the chain on 22 December. Apply [SC-056](srs-clarifications.md#sc-056-personal-usage-weather-and-launch-usability) in the assigned slices. Users should not have to tune internal calculations. Keep sharing and activity opt-in.

**Hand-off.** Read [rule 14](engineering-practices.md#routing) on local main for each new assignment. Route bounded performance investigations to Helium first and pass the evidence to the independent reviewer. At the end of a step, commit the work together with its update to this section, then hand over the next step. Each slice or repair has [three threads](#steps-for-each-slice): tests, review and build. Start each one once, as a new top-level thread with `t3_thread_launch`. The message is `next` unless rule 14 gives a brief. After that, continue the same thread with `t3_thread_send` and give it the commit and the findings. Never end a turn with findings that no thread has received. New slice work is titled "Slice N · tests", "Slice N · review" or "Slice N · build". A fix to work that was already accepted is titled "Repair · subject · tests" and so on, for example "Repair · Codex refresh · build", so it does not look like the slice restarted. A build uses `workspaceStrategy` worktree from local `main` (`startFromOrigin: false`). Other steps use the main checkout. [A question never stops the chain](engineering-practices.md#routing): take the recommended option when it is reversible, otherwise leave that part open and start the next queue item that does not depend on it. Do the same after an SRS conflict or three failed attempts at one defect. The chain stops only when no model in rule 14 is available or the owner pauses it. If only one model is out, its stand-in takes the step. If a thread cannot launch, end the reply with "Next: write `next` in the THREAD thread." The owner can write `next` or any other prompt in any thread.

### Refresh repairs

All four items are accepted locally. See the [December 23 results](implementation-status.md#december-23--codex-refresh-accepted-locally) and [frozen cases](acceptance-traceability.md#december-22--refresh-repair-tests-frozen-at-1c0efc17). Pause persists through a restart since Slice 8a (SC-065), and the owner can still reverse that.

**For the test owner** (SC-048). Run the unchanged native journeys in a clean checkout with the matching binaries and private homes.

- [collection.mjs:209](../tests/native/collection.mjs#L209) compares cached readings across restart. Pace evaluation time changes between calls on both builds (OU-FLEET-003). Monitoring also changes from running to stopped without a reviewed program on the candidate (SC-057). Check persisted values and assert runtime fields separately. Later steps remain unverified.
- [account-signout.mjs:98](../tests/native/account-signout.mjs#L98) rejects both local verifier binaries at its pinned digest before launching the app. Check the verifier provenance and pin under OU-ENG-013.
- These journeys now get past "Add account" and stop later. None is a CI step. `activity-history` and `activity-history-export` expect monitoring `stopped` where it now runs (probably SC-057). `quota-history.mjs:185` finds one extra automatic reading (probably SC-057). `application-export` times out at the enabled "Manage profile" action, cause unknown. `provider-keyring` needs the `openusage-codex` companion beside the binary.
- Five more stop at the same step on an app from 22 December and on the Slice 5d merge (24 December). `subscriptions` presses a Settings control that is not there. `quota-read` does not expect the `audit` field. `operational-alerts` compares the pace evaluation time, like `collection`. `share-images` waits for visible usage after Gemini is added. `daily-chart` waits for the saved daily totals on Accounts.
- `owned-shutdown` stops at `begin_profile_collection_read` with `provider_collection_in_progress` (probably SC-057, seen on 24 December).
- The older removal mode of `monitoring` and `limit-insights` allow 45 and 60 seconds for a five-minute read. Manual approval alone in `first-account-read` should still leave monitoring stopped.

### Page repairs

Accepted locally on 23 December. See the [integrated results](implementation-status.md#december-23--page-repairs-accepted-locally). The original `page-repairs` branch remains intact.

## Instruction review, 22 December

Finished. See the [record](reviews/2026-12-22-instruction-review.md).

## Steps for each slice

Slices and repairs both use three threads: tests, review and build. [Rule 14](engineering-practices.md#routing) picks the model for each. If the tests are already frozen, start at step 4.

| Step | Thread | Does | Next |
|---|---|---|---|
| 1 Tests | Slice N tests | Writes one journey for each main user flow from the SRS. Uses unit or property tests only for arithmetic, parsers and state machines. Runs the cases and records the red list with reasons. For a rule that several paths share, covers every path. | 2 |
| 2 Review | Slice N review | Reviews once. Records blocking findings as R1, R2 and so on, each with the exact change. With no blocking finding, records the freeze commit. | 3 in the tests thread, or 4 with no finding |
| 3 Fix | Slice N tests | Makes each listed change and records the freeze commit. No second review. | 4 |
| 4 Build | Slice N build | Follows the build rules below on its own branch. | 5 |
| 5 Check | Slice N review, the same thread as step 2 | Runs `bash tests/check-frozen.sh FREEZE_SHA` and the slice groups, reviews the product diff for inline tests or bypasses, and merges the build branch into local `main`. | Accepted: step 1 of the next queue item. Rejected: 4 in the same build thread, with all findings in one list |

- A finding blocks the freeze only for a test that fails on a correct build, a test that passes on a likely wrong build, or a broken test rule: real data, secrets, sleeps, wall clock or retries. Record other notes without a block.
- Reuse `native_test_step` and its operations. Add a test-only operation only when no journey can reach the state in another way.
- If the build reports a test defect, step 5 confirms it. The test writer fixes it in a separate commit, and the reviewer checks that commit in its thread.
- The build thread works in a worktree. The tests and review threads work in the main checkout. Before the check, the review thread finds the branch that holds the freeze commit and has newer commits.
- After a merge, settle the item's three threads with `t3_thread_organize`, so the owner's list shows only live work.
- `/tmp` is a RAM disk. Delete your own temporary files at the end of a step.
- If a thread gets long, update "Next step" and launch a new thread with the same name and `next` to finish the step.

### Heavy checks

```sh
R=/home/debrato/Projects/OpenUsage
flock -o -w 3600 -E 75 $R/.tools/heavy.lock env CARGO_BUILD_JOBS=4 timeout SECONDS COMMAND > LOG 2>&1; echo "exit $?"; tail -n 40 LOG
```

- Run it in the background. It waits up to an hour for the other lane. Exit 75 means the lock stayed busy and nothing ran. `timeout` counts only your command. Keep a build and its tests under one lock.
- Always send build and test output to a file and print the tail. Commits before `be3c95d4` (24 December) repeat one `sqlcipher_mlock` warning for gigabytes, so pipe those through `grep -av sqlcipher_mlock`.
- Add `OPENUSAGE_GROUP_TIMEOUT=1200` when `acceptance.sh` runs `monitoring` (over 611 seconds) or `background` (about 765). The default of 300 stops them, which is not a product failure.
- Two worktrees share `.tools/build-target`, and Cargo compares file times only. Before a build there, run these under the same lock:
  - `git ls-files -z ':!vendor' | xargs -0 touch -c`, so Cargo rebuilds your sources and not the other worktree's.
  - `git diff --quiet main -- vendor && git ls-files -z vendor | xargs -0 touch -c -d 2026-01-01`. A new worktree gives `vendor/` new times, and that alone rebuilds GTK and Tauri. Never backdate a changed `vendor/`, because Cargo would keep the old build.
- **Planned checks.** `python3 scripts/engineering.py verify --base FREEZE_SHA` only prints the plan. Without `--base` it sees no committed change, and it exits 0 both times.
  - In a worktree, run each printed command with `PATH=$R/.tools/rust/install/bin:$PATH CARGO_HOME=$R/.tools/cargo-home CARGO_TARGET_DIR=$R/.tools/build-target CARGO_INCREMENTAL=0`. Do not add `--run` there. A worktree has no `.tools/rust`, so it would use the system compiler and start a cold build.
  - In the main checkout, after the local merge and before the push, run `python3 scripts/engineering.py verify --base FREEZE_SHA --run --timeout 2400` with `SECONDS` at 2700. Accept only `"status": "checks_passed"`.

**Build rules (step 4).** Take the slice and the freeze commit from "Next step".

1. Read AGENTS.md, the red list for the slice and its rows in docs/task-queue.md. Read each SRS ID in docs/SRS.md before you change code.
2. Change product files only. Never add, edit, skip, weaken or delete a test, fixture, clock, evidence check, test command or CI file, including inline tests. tests/protected-paths lists the protected files.
3. Work one red case at a time: reproduce it, change product code, and run the affected cases through tests/acceptance.sh.
4. If a test looks wrong, do not change it. Report the SRS ID and a reproducer, and go to the next case. Build any test interface that the frozen tests define.
5. Rust owns secrets, provider sessions, processes, storage and exact arithmetic. Use synthetic data in private temporary homes only.

After three failed attempts at one defect, stop and report. The build is done when every case of the slice passes, `bash tests/check-frozen.sh FREEZE_SHA` passes and the [planned checks](#heavy-checks) pass. Commit each part locally with exact paths, product files only. The review thread updates docs/implementation-status.md and this file when it accepts the build. A build thread does not push.

## Context

T0 is done except the items under "Left from T0". [Baseline 3.5](SRS.md) and the [slice table](task-queue.md#slices-for-srs-35) govern. [SC-048](srs-clarifications.md#sc-048-observe-only-scope-provider-access-and-test-ownership) records the owner decisions. Slice 1 is done. Local `main` holds all work. [Publishing](../AGENTS.md#publishing) says when to push. Deployments and releases need owner approval.

## Brief for the test sessions

**Goal.** Each of Slices 2–9 gets a deterministic acceptance suite. It fails on the current code where behavior is missing. An implementer can run it but cannot change it.

**Roles.** [Rule 14](engineering-practices.md#routing) says who writes, reviews, builds and checks.

**Owner rules for tests** (Audit implementation against requirements, 19 December, and Deterministic quota tests, 20 December):

- Write each test from the SRS requirement, not from the code. Read the requirement first and the implementation last.
- Journeys on the built app come first. Use property, bounded and proof checks only for pure arithmetic, parsers and state machines. No brittle unit tests, such as the old Privacy and Terms contact check.
- Assert what a person sees and what the app stores. Do not assert internal names, environment variables, thread settings, timing or DOM structure. Use accessible roles and labels. Commits `026b777` and `5beaf48` show the coupling to avoid.
- A frozen test changes only for a proven defect against the SRS, or a check that slows the loop without adding coverage.
- The test suite must get smaller and stable, not larger. Confidence per test counts, not the number of tests.

**Sessions.** Tests for a slice freeze before its implementation starts. [Steps for each slice](#steps-for-each-slice) gives the threads.

**Left from T0** (finished on 20 December, with the results in the [record](reviews/2026-12-22-slice-evidence.md)):

- Local synthetic provider servers and provider contracts recorded from public documents. Build them in the Slice 3a session, because 3a defines the adapter contract.
- A fixed clock for native journeys. The app has no test clock. Slice 2b defines the interface for Claude review. The implementer builds it.
- The 30-second and 2-minute targets. Measure them on the core suite after the merges.
- A page clock in the 20 renderer specs that still lack one. Add it when a slice session works on the spec.

**Verification layers.**

| Layer | Use for | Runs |
|---|---|---|
| Journeys on the built app | Everything a person sees and does | Fast loop, affected cases only |
| Property tests | Exact arithmetic, parsers, deduplication (idempotence, order independence) | Fast loop |
| Bounded exhaustive checks | Reset confirmation, consent, scheduler, sync and sign-in state machines | Fast loop |
| Kani proofs | Reset rule, exact token sums without overflow, pace and percentage integer arithmetic, cache hit ratio bounds | Milestone gate. Use bounded enumeration where Kani cannot model the code |
| Mutation testing | Proof that the tests catch the agreed fault set | Milestone gate, `cargo-mutants --in-diff` while fixing |

**Agreed fault set.** Each fault must fail at least one test: a double-counted observation, zero for missing quota, a reset confirmed by time alone, a replayed reset, a reading on the wrong account, a scan after revoked consent, an accepted observation lost after restart, reordered snapshots, a partial sync revision shown as complete, a deletion that touches another account, a private field in an export, a stale value that starts a live alert, an overflow, a rounding error, an inclusive cache count added twice, a collection faster than the interval, bypassed backoff, a key sent to an undeclared host, and a cookie or another tool's credential read. Seed by hand each fault that `cargo-mutants` cannot generate.

**Done for the test system.** Zero test changes by implementers. Zero retries. Zero uncontrolled wall clock in journeys. The full fault set detected. Affected checks under 30 seconds and the core deterministic suite under 2 minutes on a warm build. Measure these before the targets freeze. Resource soaks and live provider checks run outside the 2-minute suite.

**Loop for implementers.** Frozen test, reproduce the failure, change product code, run the affected checks, then independent verification and `tests/check-frozen.sh BASE_SHA`. After three failed attempts at one fix, stop and report.

**Ruled out.** TLA+. Inline tests as acceptance. Unit tests outside arithmetic, parsers and state machines. Real accounts, credential homes or other tools' logs. Network in CI. Sleeps. Weakened assertions.

**Decisions to apply (SC-048).** Observe only, so AT-140 is retired. Keys that the user creates go to the OS credential store. Cookies and another tool's credentials stay prohibited. Automatic refresh is fixed at five minutes (SC-055). Compact surfaces are Waybar, tmux, a Plasma 6 widget, a GNOME entry, a floating widget, the tray and icon-only use. The background has no web view and targets 30 MiB PSS. The 19 December tray measured 41.78 MiB with no web view, so this needs a separate small background process. The open window targets 200 MiB (SC-056). OpenUsage's own installed files stay at most 48 MiB. Codex is not bundled (OU-DIST-003). Credential owners follow the OU-SRC-008 table. Scheduling precedence follows OU-MON-002. OQ-1 and OQ-5 are decided. The name stays OpenUsage.

**Decisions to apply (SC-049).** Antigravity refresh runs by hand only, with no gate for agy issue 1884 (3b). Approval wait duration stays deferred. Notification snooze and test, and preview sample states (6b). Pace state, even-pace mark and projection on every surface, each with a show or hide setting (4, 6a, 6b, 8).

**Known defects for the red list.** The [review of 22 December](reviews/2026-12-22-all-slices-review.md) checked the older lists. Still open: a second instance starts with a long socket path (7a), adapter reads and the Copilot sign-in poll hold the workspace lock (step 3 and 2c), the cost panel (5b), and no code for Stop all sharing (8), project attribution (5d) or MCP (6c). Not confirmed: a backup kept after a password mismatch (9) and one WebKit date input failure.

## What to keep

- Use the single checkout on `main`. The original 31 worktree registrations are down to one. Older agent branches include patch-equivalent and superseded changes. Do not merge them in bulk.
- The private recovery directory `.recovery/retired-20261220/final-five/` holds verified patches, the original deployment values and the local Leagues databases. The corresponding base commits have local refs under `refs/archive/reconciliation-20261220/`. Keep these files local. The size-budget linter experiment and earlier web alternatives remain in separate stashes.
- Keep the installed release, offline Cargo home and frontend bundle. Run `bun run build` before compiling Tauri if the bundle is missing or stale. Use the shared target and private synthetic homes described in the [engineering workflow](engineering-workflow.md).
- The app now exposes the existing exclusion for League standings in Website settings. The history journey selects the intended account and checks visible rows against an independently read encrypted copy.
