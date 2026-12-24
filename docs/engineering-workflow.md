# Bounded engineering workflow

Follow [AGENTS.md](../AGENTS.md) for scope, permissions and stopping. Name the outcome and checks before editing. When delegation is authorized, the primary agent owns shared contracts, migrations, storage, security and review. Assign independent files only. Workers do not delegate or interpret requirements. The primary agent serializes Cargo builds with `CARGO_TARGET_DIR=.tools/build-target`, `CARGO_HOME=.tools/cargo-home` and `CARGO_INCREMENTAL=0`.

Prefer end-to-end tests of behavior. For UI changes, run the affected renderer specs in Chromium and WebKit while fixing and the full renderer suite in both at the milestone. Inspect light and dark screenshots at 720 px height with empty, populated and error states. Check for clipping, repeated content, keyboard access, visible focus and reduced motion. Run the full Rust workspace at the integration milestone. Run affected native and security checks separately.

## Commands

Use Python 3.12 and Git on Linux, macOS or Windows. Windows uses `python` instead of `python3`. No extra Python package, service or AI API is required.

```sh
python3 scripts/engineering.py doctor
python3 scripts/engineering.py verify
python3 scripts/engineering.py verify --desktop --run
python3 scripts/engineering.py verify --run --timeout 600
python3 scripts/engineering.py verify --renderer-test tests/renderer/overview.spec.ts --run
python3 scripts/engineering.py verify --base main --milestone
python3 scripts/engineering.py trace /absolute/path/to/selected-session.jsonl
```

`doctor` reports tool versions, the pinned Node match, Linux native dependencies and configuration flags. It does not install software, inspect credentials or prove native readiness. Activate the required Node version before renderer checks.

Use `bun run build` to bundle the desktop UI without running tests or type checking. Use `bun run dev:native` to build and open Tauri. Release builds and CI run `bun run typecheck` separately.

For routine Linux desktop work, `bun run check` (or `python3 scripts/engineering.py verify --desktop --run`) builds the embedded assets and one Tauri binary with `native-test`. It runs [startup and persistence](../tests/native/README.md) under Xvfb, using private homes and a private session bus. It skips unrelated changes and unit suites. The same two journeys run by default when the desktop is the only Rust package changed. Use `--milestone` separately for workspace tests, formatting and Clippy.

The runner uses `.tools/cargo-home` for Cargo downloads and `.tools/build-target` for build output. It puts the bundled Rust tools first on PATH. Direct Cargo commands must use the same environment. Shared build and cache directories cannot be links.

Finish all Cargo commands before a native journey that uses an executable from the shared target.
Workspace tests can replace desktop binaries. Rebuild the required feature mode after those checks.
Keep Cargo idle until the native journey ends.

When `.tools/playwright-runtime/browsers` exists, the runner uses that browser cache unless `PLAYWRIGHT_BROWSERS_PATH` is already set. This keeps the project's runtime libraries with its browsers. It does not install or change a system browser.

`verify` defaults to a JSON plan for committed-to-working-tree changes and untracked files. Use `--staged` for the index, or `--base REF` for branch changes. Plans select tool tests, renderer specs and affected Rust packages. Unknown changes retain a manual gate. Compare, Accounts, local logs, local usage and quota history automatically select related browser specs. An explicit `--renderer-test` limits browser selection during a fix. Review the plan before `--run`.

The plan covers every Rust workspace member, including the CLI, keys, and local logs. A member manifest also selects the dependency-policy check. A regression test compares this coverage with the workspace manifest. A source change in an unknown crate keeps an explicit manual gate.

Changes under `tests/`, storage migrations or pin manifests select the test hygiene rules in `tests/tools/test-hygiene.test.mjs` and `tests/tools/native-driver-stop.test.mjs`. Browser suites run the Playwright page clock instead of `waitForTimeout`. Native journeys take the schema version and table count from `tests/native/schema.mjs`, which reads the storage migration list. They take pinned digests from their manifests. `NativeDriver.stop()` waits until the driver process group exits. `tests/DEFINITION_OF_DONE.md` lists these acceptance tests and the open findings.

Leaderboard source, tests, migrations, and configuration select `bun run test:leaderboard`. These tests use SQLite with a local D1 stand-in and a GitHub stub. Hosted D1 and deployment remain separate checks.

The web build uses the [Rust wasm32-unknown-unknown target](https://doc.rust-lang.org/rustc/platform-support/wasm32-unknown-unknown.html) for exact period comparisons. Install it with `rustup target add wasm32-unknown-unknown` on the active compiler. The local standalone toolchain can use the matching standard library under `.tools/rust-wasm/lib/rustlib`. Vite compiles the calculator into a private temporary directory in the shared target, rejects host imports and bundles the bytes. No extra runtime download is needed.

Web source and private sync service changes select `bun run build:web` and `bun run test:web`. Browser checks use Chromium and WebKit, local HTTPS, and an ephemeral OpenSSL certificate. The [service verification scope](../website/private-sync/README.md#verification-and-hosting) lists the stand-ins.

The runner stops at the first failure. One total deadline covers all checks, followed by bounded child cleanup. It never retries. It uses one Cargo target with incremental builds disabled. Use `--renderer-test` to request specific Playwright specs. Use `--milestone` for applicable full renderer/workspace regression. Native acceptance, SQLCipher/restore, authentication isolation and SRS gates remain separate requirements.

The runner records each completed check before the next command starts.
On SIGINT or SIGTERM, the runner stops the active child group, preserves
completed checks, and returns an interrupted summary. Interruption never
counts as acceptance. A forced termination can still leave an incomplete record.

Logs retain commands, timing, exit codes and fixed diagnostic counters. They discard raw child output. For full diagnostics, rerun the indicated command locally. Logs remain ignored and use the existing ownership-controlled retention: three completed runs, seven days, 16 MiB. No executable copies are retained.

`trace` reads only the selected regular JSONL file. It emits counts and owner-scoped token high-water marks without messages, arguments, identifiers or raw outputs. Copied parent history is flagged. Do not add token snapshots or interpret them as billing. Repeats and category matches indicate review candidates, not proven waste.

`scripts/dependency-policy.py` checks offline that every locked crate comes from crates.io with a checksum and every package in `bun.lock` from registry.npmjs.org with a sha512 integrity. Bun leaves the registry field empty only for that default registry. Any other lockfile, such as `package-lock.json`, fails the check. Registry or scope overrides in `bunfig.toml` or `.npmrc`, and non-registry specs in `package.json`, fail as well. Local crates must be workspace members, the patched glib or a lock's own crate. `verify` runs it when a manifest or lockfile changes, and runs `cargo fmt --all --check` when Rust changes.

The `CI` workflow in `.github/workflows/ci.yml` runs the required checks on Linux for pull requests and `main` in three parallel jobs of at most 60 minutes. Linux checks runs dependency policy, whitespace, tool tests, Git safety, renderer build and TypeScript check, IPC contracts, Rust format, Clippy and workspace tests, and native oracle tests. Renderer checks startup and accessibility in Chromium. A manual CI run adds the full Chromium and WebKit matrix. Run `bun run check:renderer` locally for the desktop renderer suite. Apt retries stalled downloads, because the runner's package mirror alone once took 74 minutes. It installs Rust 1.99.1, Node 22.23.2, Bun 1.3.14 and Gitleaks 8.30.1 from their official archives and checks their pinned digests. The Git safety tests and hooks find Gitleaks through `GITLEAKS_BIN`. Bun installs the frozen lockfile and runs package scripts; Vite, Playwright and the contract tests still run on Node. `package.json` names `playwright-core` at the same version as `@playwright/test`, so the axe checks and the test runner share one Playwright. An empty `trustedDependencies` keeps dependency lifecycle scripts blocked, as `ignore-scripts` did under npm. Launch journey builds the `native-test` desktop and runs two real-app journeys under Xvfb: the [startup smoke](../tests/native/README.md) and [first launch with synthetic Claude Code logs](../tests/native/README.md#native-local-log-consent), which checks the exact Overview total and a restart. Other native GUI journeys stay a local gate.

The preview CLI job uses Rust 1.99.1 on hosted Windows x64 and on both Mac
architectures. It stages the preview sidecars and checks the scanner with
synthetic logs. It also checks the Rust host tuple.
It builds with `Cargo.lock` and runs the two public CLI process tests with
private temporary homes. On Windows it also runs the compiled process-ownership fixture with `cargo test --locked -p openusage-codex --test windows_process`. The fixture exercises only its own processes. The Windows job checks native Perl and the modules
needed to build vendored OpenSSL.
The job then checks the desktop Rust target in Tauri development mode. That
compile check uses a loopback development URL and needs no frontend assets.
The workflow produces no release package. App scanner integration and
real-account acceptance run separately.

`python scripts/provision-preview-sidecars.py --target TARGET --out PATH`
stages the two executables with their Tauri filenames. Use a new directory
under an existing parent. Add `--archive-dir PATH` to use local archives.
The script checks archive and executable sizes and hashes before it exposes
the output directory. Staging runs neither executable. The
[preview manifest](../packaging/preview-sidecars.json) holds the build pins.

The [scanner check](../tests/tools/preview_scanner.py) checks the executable
pin again. It runs one offline daily report per tool in private homes. The
reports must match the recorded Claude Code and Codex counts. The copied logs
must keep their hashes. The check covers the scanner itself. App integration,
cancellation, and the Codex account companion need separate checks.

CI tests the combined Codex and Pi qualification features. It does not run the
private candidate executable or native GUI journeys. The native Codex journey
and its ordinary-build check remain local gates.

Reuse `scripts/storage.py check` and `clean` for storage measurement and bounded cleanup. Cleanup previews by default. Existing secret hooks remain mandatory. CI runs Python tool tests, whitespace and tracked-ignore checks with a five-minute deadline. Hosted Windows/macOS results remain unverified until CI runs.

## Trusted acceptance runner

The test owner runs `bash tests/acceptance.sh --freeze FREEZE_SHA --candidate CANDIDATE_SHA [GROUP...]` from the owner's checkout on Linux. Both revisions default to HEAD. The candidate must be a commit in that checkout. The runner works in four steps:

1. It copies every path in [`tests/protected-paths`](../tests/protected-paths) from the freeze commit to a short private directory under `/tmp`, and runs that copy of itself.
2. It runs the frozen copy of `tests/check-frozen.sh` on the two commits. A changed protected path or a changed or new inline Rust test stops the run with exit status 3.
3. It extracts the candidate commit to `/tmp/ou-cand`, replaces every protected path with its frozen copy, and builds there. The build target is `.tools/build-target-candidate`, never the shared target.
4. It writes logs and `summary.json` to `.recovery/acceptance/`, outside the candidate.

`--check-only` stops after step 2. The `slice2a` group runs the protected v20 migration and roster renderer checks. It requires the historical local commit `a2a4285` and pairs with `native=profiles`. Other groups are `cli`, `catalog`, `hook`, `workers`, `renderer`, `web` and `native=JOURNEY,...`. The default is `cli catalog workers renderer`. Run `web` for website changes and at release qualification. The native group builds the desktop and the frozen verifiers, then runs each journey on its own display. Native fixture homes go under the short private directory, so the D-Bus socket stays under the 108-byte limit. Set `OPENUSAGE_NATIVE_FIXTURE_ROOT` to a short directory when you run a journey by hand from a long checkout path.

`node --test tests/harness/trusted-runner.test.mjs` checks the refusal part of AT-149 in a private clone in about one second. The [case map](acceptance-traceability.md#srs-35-case-map) gives each case its slice. The [test inventory](test-inventory.md) gives each existing test its disposition.

For AT-52 and AT-125 on Linux, build the stock release app and CLI (`bun run build`, then `cargo build --release --locked --offline -p openusage-desktop -p openusage-cli`) and stage `openusage-ccusage` beside them. Build the `openusage-native-tray-fixture` helper from the backup verifier crate. Set `OPENUSAGE_NATIVE_BINARY`, `OPENUSAGE_NATIVE_TRAY_FIXTURE`, `OPENUSAGE_NATIVE_DISPLAY` and a fresh private `OPENUSAGE_NATIVE_EVIDENCE` folder. `.tools/native-tools/bin/openusage-native-run node tests/native/idle-budget.mjs --preflight` checks the setup in about one minute. Its processor and memory results do not count. Without `--preflight` the soak takes about 25 minutes and writes `idle-budget.json` with the digest of the app. Run it alone: another app with a web view shares pages with OpenUsage and lowers its memory result. It compares with [idle-baseline.json](../tests/native/idle-baseline.json), which the test owner replaces after an accepted release build. The other parts of AT-125 are in `background.mjs` and need no soak. It waits for one real five-minute read, so give it 1,200 seconds, in `acceptance.sh` with `OPENUSAGE_GROUP_TIMEOUT=1200`.

Before an implementation assignment, record its clean starting commit. Run the guard from the trusted starting revision in the implementation checkout before accepting the result. Set `BASE_SHA` to the recorded commit and run `git show "$BASE_SHA:tests/check-frozen.sh" | bash -s -- "$BASE_SHA"` with pipefail enabled. This keeps a replacement checker in the candidate checkout from approving itself. The guard reads the protected list from `BASE_SHA`. It compares protected paths in HEAD, the index and the working tree with the recorded commit and flags untracked test files. Add a candidate commit as the second argument to compare only that commit. The guard also checks common Rust test attributes and their indented regions, package commands, build scripts and dependency manifests. Macro expansion and unusual formatting require manual inspection. Review the entire remaining diff, especially embedded Rust tests and code that could bypass checks. Reject changes to test behavior. This check detects changes and does not provide filesystem isolation.

The test owner records a failing reproduction before handing off a fix. The implementer runs only the affected cases while fixing. For acceptance, the independent reviewer repeats the original failing journey and its neighboring controls independently on the candidate build. Record build, platform, fixture, steps, expected and observed results, and screenshot where applicable. Mark a requirement complete only after all of its applicable SRS journeys pass, including separate real-account, native and hosted checks where required. A failure to start a test is a verification gap.

## Pi candidate integration

On Linux, set `OPENUSAGE_PI_QUALIFICATION_BIN` to the absolute path of the
[observation candidate](reviews/2026-11-10-pi-observations-candidate.md#build-and-remaining-gates).
Set `OPENUSAGE_PI_PRODUCER_SOURCE` to the absolute path of the
[pinned writer source](../tests/tools/fixtures/pi-producer/README.md).
Run as an unprivileged user. The test needs Node, Python, and Bubblewrap.

```sh
timeout 180 cargo test --locked -p openusage-storage --features pi-qualification --test pi_grouped -- --ignored
```

Use the shared Cargo target. The test checks the candidate digest and the
writer source pins. It runs the writer offline in private fixtures. The
feature exposes the grouped runner only for Pi qualification. The desktop and
CLI use the normal catalog gate.

The separate [native qualification build](../tests/native/README.md#native-pi-candidate)
uses the bounded release candidate through the application. Production support
stays unchanged.

### Pi scale test

Use the same candidate and writer paths. Run from the project root with the
shared Cargo target.

```sh
timeout 600 python3 tests/tools/pi_scale.py
```

The test writes three samples per workload. It checks exact totals through the
grouped scanner and SQLCipher, then checks refusal at the selected limits.
Only run metadata remains in the private diagnostic directory.

### Pi large-history experiment

Use the same candidate and writer paths. The private fixture uses 1 GiB of
logical source bytes. Run from the project root.

```sh
timeout 180 python3 tests/tools/pi_large_history.py
```

The experiment checks the joint byte limit and compares copy, conflict, and
fork outcomes across root selections. It retains only run metadata.

### Pi bounded capture prototype

Set `OPENUSAGE_PI_OBSERVATION_BIN` to the observation candidate. Set
`OPENUSAGE_PI_QUALIFICATION_BIN` to the [bounded prototype](reviews/2026-11-11-pi-bounded-capture.md).
Use the same pinned writer path and shared Cargo target. Run from the project
root on Linux.

```sh
timeout 450 python3 tests/tools/pi_bounded_capture.py
```

The harness checks both digests. It compares the complete reports and child
memory on a shared fixture. It also checks two 1 GiB histories and uses the
grouped scanner to save one in SQLCipher. Only run metadata remains.

Use `OPENUSAGE_PI_QUALIFICATION_VARIANT=bounded` for the grouped integration
test with the prototype. Leave this variable unset for the observation candidate.

### Release local-history measurements

Build the bounded Pi source with `--release` and
`CCUSAGE_VERSION=20.0.48-openusage.pi-bounded-release.1`. Use the same verified
pricing input and shared target. Set `OPENUSAGE_PI_QUALIFICATION_BIN` to that
binary and keep the pinned writer path.

```sh
timeout 600 python3 tests/tools/pi_release_capture.py
```

The harness checks the release digest, limits CPU affinity to four slots, and
collects three samples for each 1 GiB workload. It runs the grouped storage
test in release mode and checks refusal after one added byte.

The [native benchmark](../tests/native/README.md#native-local-history-performance)
measures first history through the enabled Claude Code consent path.

## Shared candidate comparison


Set `OPENUSAGE_SHARED_CANDIDATE` to the bounded Pi release candidate.
Set `OPENUSAGE_SHARED_CANDIDATE_RESULTS` to a new private JSON path.
The test refuses an existing result file and an executable off its pin.
Run the command from the project root:

```sh
python3 -m unittest discover -s tests/tools -p test_ccusage_shared_candidate.py -v
```

The live test uses private synthetic input. Its seven harness checks also run
without an executable. A successful comparison means the two artifacts match
within this matrix. It does not mean either scanner meets every independent
expectation. The [compatibility record](reviews/2026-11-12-shared-scanner-compatibility.md) holds those disagreements.

## Codex producer capture


On Linux, run the producer harness with the reviewed Codex executable and
Bubblewrap available. Select a new private output path.

```sh
python3 tests/tools/codex_producer.py --mode contract --output /absolute/private/new-capture.json
```

This starts a local synthetic Responses fixture inside an isolated network
namespace. It uses fresh homes and no real provider account. The output holds
raw synthetic rollouts and must stay private. A new capture needs a reviewed
projection before the scanner comparison can use it.

The historical comparison needs the exact private receipt referenced by
`tests/tools/fixtures/codex-producer/capture.json`. Set
`OPENUSAGE_CODEX_CAPTURE_RECEIPT` to that receipt. Set
`OPENUSAGE_CODEX_CAPTURE_RESULTS` to a new private results path. Then run:

```sh
python3 -m unittest discover -s tests/tools -p test_codex_producer.py -v
```

Without those variables, the source and projection checks still run. The live
scanner comparison stays skipped. The [producer contract record](reviews/2026-11-12-codex-producer-contract.md) owns the
executed scope and remaining gates.

## Codex record candidate checks

Set `OPENUSAGE_CODEX_RECORD_CANDIDATE` to the absolute candidate oracle path from
its [fixture pin](../tests/tools/fixtures/codex-records-candidate/pin.json).
The tests check its digest before execution. For raw producer comparisons,
set `OPENUSAGE_CODEX_CAPTURE_RECEIPT` to the exact private receipt referenced by
the producer fixture. Select new private result paths with
`OPENUSAGE_CODEX_RECORD_RESULTS` and `OPENUSAGE_CODEX_COMPAT_RESULTS`.

```sh
python3 -m unittest discover -s tests/tools -p test_ccusage_codex_candidate.py -v
```

Without the executable variable, only pin checks run. Without the receipt,
the raw capture comparison stays skipped. The [candidate record](reviews/2026-11-12-codex-record-identity-candidate.md)
owns executed results and the missing-parent decision. The command qualifies
individual captures. It does not establish joint capture across two invocations.

## Codex combined capture checks

Set `OPENUSAGE_CODEX_SNAPSHOT_CANDIDATE` to the absolute oracle path from its
[fixture pin](../tests/tools/fixtures/codex-snapshot-candidate/pin.json).
Set `OPENUSAGE_CODEX_CAPTURE_RECEIPT` to the exact private producer receipt for
raw capture comparisons. Select a new private output path with
`OPENUSAGE_CODEX_SNAPSHOT_RESULTS`.

```sh
python3 -m unittest discover -s tests/tools -p test_ccusage_codex_snapshot.py -v
```

The controlled trace runs on Linux x86_64 and needs permission to trace its own
private child. Without the executable variable, only pin checks run. Without
the receipt, the raw producer comparison stays skipped. These checks qualify
the isolated scanner command. The [record](reviews/2026-11-12-codex-combined-capture.md)
owns its executed scope and remaining application gates.

## Codex consumer fixtures

The [fixture generator](../tests/tools/codex_snapshot_fixture.py) uses the pinned
snapshot oracle and the exact private producer receipt. Select a new private
output path. It checks independent totals, source fingerprints, and the oracle
before it writes report projections.

```sh
python3 tests/tools/codex_snapshot_fixture.py --capture-receipt /absolute/private/capture.json --output /absolute/private/new-reports.json
```

Review the output before replacing the tracked Rust fixture. The default Python
suite checks its scanner, producer, and generator pins and excludes message
bodies. Rust tests preserve original report bytes for decimal and duplicate-field
checks. The [consumer record](reviews/2026-11-12-codex-snapshot-consumer.md)
owns executed evidence. These tests do not activate application scanning.

## Claude JSON candidate checks

Set `OPENUSAGE_CLAUDE_JSON_CANDIDATE` to the absolute read-only oracle path in
its [pin](../tests/tools/fixtures/claude-json-candidate/pin.json).
Set `OPENUSAGE_CLAUDE_JSON_RESULTS` to a new private JSON path.
Run from the project root:

```sh
python3 -m unittest discover -s tests/tools -p test_ccusage_claude_json.py -v
```

The tests check the executable digest before running. All inputs and homes are
private and synthetic. Without an executable selection, source and harness
checks still run. The live cases stay skipped. The new matrix permits only the
three expected Claude whitespace improvements. It records remaining independent
failures separately. The [candidate record](reviews/2026-11-12-claude-json-candidate.md)
owns executed results and limits.

The older Codex mixed-tool equality method expects unchanged Claude reports.
It is a historical diagnostic for its own artifact. Keep its test and pins
unchanged. The new matrix covers the changed Claude contract. A final Codex
selection retains all record and pin checks and the raw-receipt skip.

## Scanner candidate builds

Run Cargo from the candidate source root so its `.cargo/config.toml` applies.
Prefix `PATH` and set `RUSTC` to the pinned toolchain in `.tools/rust/install/bin`.
Keep the shared Cargo target and verified pricing input. Record the compiler's
verbose version, including LLVM, with the build receipt.

The pinned `sqlite3-src` 0.7.1 reads `SQLITE_*` settings without declaring them
as Cargo inputs. A change of those settings can leave a stale native library.
After such a change, run this command from the candidate source root with the
pinned environment:

```sh
cargo clean --release -p sqlite3-src -p sqlite3-sys --manifest-path rust/Cargo.toml
```

This removes generated SQLite outputs only. Then build with the corrected
inputs and check the expected binary digest. A November 11 rebuild reproduced
the qualified digest after this targeted cleanup. The
[producer qualification record](reviews/2026-11-11-opencode-runtime-qualification.md)
records the source and execution scope.

The pinned Pi bounded release used a different build boundary. Run Cargo from
the OpenUsage root with the candidate's absolute manifest path. The historical
build omitted the 47 `SQLITE_OMIT_*` settings in the candidate source config.
This reproduces the existing bounded release digest. A source-root build with
those settings produces a different binary and must not replace the pin.

Before another source-root scanner build, remove the generated release outputs
for `sqlite3-src` and `sqlite3-sys` with the command above. Keep source, prices,
and the required Pi oracle. Record the working directory and effective SQLite
settings with each receipt.

### Slice 2 native clock contract

Run `bash tests/acceptance.sh native=interval`. [The fixture](../tests/native/slice-fixture.mjs) and [the journey](../tests/native/interval.mjs) fix the interface for the implementer. The application must expose it only in a local `native-test` build in a private synthetic home. Production must ignore both inputs and have no test command. Never use real adapters, credentials or network for these runs.

- At launch `OPENUSAGE_NATIVE_CLOCK=2026-12-19T01:00:00Z` pins UTC and starts monotonic time at zero. `OPENUSAGE_NATIVE_SEED=138` seeds jitter. The scheduler, UI, cooldowns, timeouts and persisted observation times share this clock. Only explicit steps move time.
- Invoke `native_test_step` with one `input` object. Each reply follows all due work and visible updates, including immediate starts and writes. `op: settle` drains without advancing. `op: advance` takes nonnegative integer `ms`, processes each deadline through the target, completes reads before dispatch at ties and leaves later work pending.
- `op: setup` replaces the synthetic scenario, resets elapsed time, events, defaults and seed, then starts monitoring. The interval is fixed at 5 minutes (SC-055). Each account supplies a UUID, label, plan, synthetic provider group, durationMs and a prior saved quota with usedPercent. Default to eligible and due at zero. Honor archived, blocked and floorMs. Adapter outcomes in order are success by default, transient, offline, invalid_auth or an absolute retryAtMs object. Simulate only the provider boundary. Use real storage, dispatch, backoff, cancellation and renderer updates.
- `op: event` takes kind and profile id. Inject manual refresh, provider update or reconnect. For wake and restart, jump gapMs with no ticks, then resume or recreate the scheduler from persisted state. Keep the trace across the jump.
- Return nowMs, pending (UUIDs including any duplicates), retryAtMs by UUID (actual backoff deadline before the routine floor) and cumulative events. Each event has kind start or finish, id and atMs, captured at the adapter boundary. No expected order, times or results come from the test input.
- Slice 2c adds four ops in [the connections journey](../tests/native/connections.mjs). `op: routes` takes `declared` and `redirect` base URLs on `127.0.0.1` ports that the test owns. It installs three synthetic providers: Fixture API (an API key sent to the declared URL, which answers `{"usedPercent": N}` or a redirect), Fixture Device (device sign-in, provider id `fixture_device`) and Fixture Unsupported (no permitted route). `op: authorize` takes a profile `id` and a `token` and completes that device sign-in. `op: occupy` takes `durationMs` and fills both collection slots. `op: audit` takes a profile `id` and returns `sync`, the SHA-256 digests of outgoing sync payloads. The test observes every other channel itself: files under the fixture root, a real export, the decrypted entries of a real backup, the secret of every item in the fixture Secret Service, the app output, renderer replies and the requests that reach its servers. The test-owned `openusage-native-backup-scan` helper decrypts the backup with its passphrase. It fails unless the backup holds one nonempty `records.sqlite` snapshot that reads in memory with the manifest schema version.
- `fixture.clock` sets another start time for the next launch. `null` leaves the app on real time. [The Codex journeys](../tests/native/codex-refresh.mjs) need that, because the virtual clock stops the production worker and never starts a Codex process. They wait for events and use the test interface of [SC-057](srs-clarifications.md#sc-057-codex-refreshes-by-itself-after-a-sign-in-and-after-a-restart).
- The fixture gives every journey a private `HOME` and a `PATH` without Codex, because the app looks for a Codex program at launch.
- Each launch, stop and app call in a journey has a deadline. A failure names the step, for example `native_test_step settle` or `driver openProfileReadings`.
