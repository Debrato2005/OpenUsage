#!/usr/bin/env bash
# Trusted acceptance runner (OU-ENG-013, OU-ENG-014, AT-149). Run it from the test owner's checkout.
#   bash tests/acceptance.sh [--freeze REV] [--candidate REV] [--check-only] [GROUP...]
# Groups: slice2a slice2c slice3a slice3b slice4 slice6a slice6b slice6c slice7b slice8a slice8b slice10a1 slice10a2 slice10a3 slice10b slice10b-versions post10b audit2-ui codexbar dispatch cli catalog hook workers renderer web native=JOURNEY[,JOURNEY...]
# Default groups: cli catalog workers renderer. Default revisions: HEAD for both.
# The runner takes the tests, fixtures and runner scripts from the freeze commit. It never runs the
# candidate's own copies. It refuses a candidate that changes a protected path. It builds a clean copy
# of the candidate commit and writes evidence outside that copy.
set -euo pipefail

die() { printf 'acceptance: %s\n' "$*" >&2; exit "${code:-2}"; }
# Files of a commit that match the protected pathspecs. A diff against the empty tree accepts glob magic.
files_in() { git -C "$trusted" diff --no-renames --name-only -z "$(git -C "$trusted" hash-object -t tree /dev/null)" "$1" -- "${protected[@]}"; }
trusted=${OPENUSAGE_TRUSTED:-$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)}
freeze=HEAD candidate=HEAD check_only=0 groups=()
while (( $# )); do
  case "$1" in
    --freeze) freeze=${2:?}; shift 2 ;;
    --candidate) candidate=${2:?}; shift 2 ;;
    --check-only) check_only=1; shift ;;
    -*) die "unknown option $1" ;;
    *) groups+=("$1"); shift ;;
  esac
done
freeze=$(git -C "$trusted" rev-parse --verify --end-of-options "$freeze^{commit}") || die 'freeze revision not found'
candidate=$(git -C "$trusted" rev-parse --verify --end-of-options "$candidate^{commit}") || die 'candidate revision not found'

if [[ ${OPENUSAGE_ACCEPTANCE_STAGE:-} != frozen ]]; then
  # Stage 1: copy the protected files of the freeze commit and run that copy of this script.
  # A short root keeps private D-Bus sockets under the Unix path limit (108 bytes).
  root=$(mktemp -d /tmp/ou-XXXXXX)
  trap 'rm -rf "$root"' EXIT
  chmod 700 "$root"
  list=$(git -C "$trusted" show "$freeze:tests/protected-paths" 2>/dev/null) || die 'the freeze commit has no tests/protected-paths'
  mapfile -t protected < <(grep -v '^#' <<<"$list")
  mkdir "$root/f"
  # git archive refuses a pathspec that matches nothing, so tar selects the listed members instead.
  files_in "$freeze" > "$root/frozen-files"
  git -C "$trusted" archive --format=tar "$freeze" | tar -x -C "$root/f" --null --verbatim-files-from -T "$root/frozen-files"
  grep -q OPENUSAGE_ACCEPTANCE_STAGE "$root/f/tests/acceptance.sh" || die 'the freeze commit predates the trusted runner'
  args=(--freeze "$freeze" --candidate "$candidate")
  if (( check_only )); then args+=(--check-only); fi
  exec env OPENUSAGE_ACCEPTANCE_STAGE=frozen OPENUSAGE_ACCEPTANCE_ROOT="$root" OPENUSAGE_TRUSTED="$trusted" \
    bash "$root/f/tests/acceptance.sh" "${args[@]}" "${groups[@]}"
fi

# Stage 2: this is the frozen copy.
root=${OPENUSAGE_ACCEPTANCE_ROOT:?}
frozen=$root/f
# Keep evidence and the build target. Remove the frozen copy and the candidate tree.
trap 'rm -rf "$root" ${cand:+"$cand"}' EXIT
mapfile -t protected < <(grep -v '^#' "$frozen/tests/protected-paths")
printf 'Freeze %s | candidate %s | %s | synthetic | UTC\n' "$freeze" "$candidate" "$(uname -sm)"

# The frozen guard compares the two commits, including inline Rust test regions.
if ! (cd "$trusted" && bash "$frozen/tests/check-frozen.sh" "$freeze" "$candidate"); then
  code=3 die 'REJECTED: the candidate changes a protected path or a frozen inline test'
fi
if (( check_only )); then echo 'Protected paths match the freeze commit.'; exit 0; fi

if (( ${#groups[@]} == 0 )); then groups=(cli catalog workers renderer); fi
journeys=""
for group in "${groups[@]}"; do
  case "$group" in
    cli|catalog|workers|renderer|web|hook|slice2a|slice2c|slice3a|slice3b|slice4|slice6a|slice6b|slice6c|slice7b|slice8a|slice8b|slice10a1|slice10a2|slice10a3|slice10b|slice10b-versions|post10b|audit2-ui|codexbar|dispatch) ;;
    native=*) journeys=${group#native=} ;;
    *) die 'choose groups from slice2a slice2c slice3a slice3b slice4 slice6a slice6b slice6c slice7b slice8a slice8b slice10a1 slice10a2 slice10a3 slice10b slice10b-versions post10b audit2-ui codexbar dispatch cli catalog hook workers renderer web native=JOURNEY,...' ;;
  esac
done

# Clean candidate tree: the candidate commit with every protected path replaced by its frozen copy.
# A fixed path keeps the separate build target warm. tar -m stamps every file now, so Cargo rebuilds
# the workspace crates and never reuses an older candidate's build.
cand=${OPENUSAGE_CANDIDATE_DIR:-/tmp/ou-cand}
exec 9>"$cand.lock"
flock -n 9 || die "another acceptance run holds $cand.lock"
rm -rf "$cand"
mkdir -m 700 "$cand"
git -C "$trusted" archive --format=tar "$candidate" | tar -x -m -C "$cand"
while IFS= read -r -d '' path; do rm -f "$cand/$path"; done < <(files_in "$candidate")
(cd "$frozen" && tar -c .) | tar -x -m -C "$cand"
# Dependencies are protected paths, so the trusted install matches the frozen lock files.
ln -s "$trusted/node_modules" "$cand/node_modules"

stamp=$(date -u +%Y%m%dT%H%M%SZ)
evidence=${OPENUSAGE_EVIDENCE_ROOT:-$trusted/.recovery/acceptance}/$stamp-${candidate:0:12}
mkdir -p "$evidence"
chmod 700 "$evidence"

export OPENUSAGE_ACCEPTANCE_COMMIT=$candidate
export TZ=UTC LC_ALL=C.UTF-8 CARGO_INCREMENTAL=0 CARGO_BUILD_JOBS=${CARGO_BUILD_JOBS:-4}
export CARGO_TERM_PROGRESS_WHEN=${CARGO_TERM_PROGRESS_WHEN:-never}
if [[ $(uname -s) == Linux ]] && command -v ld.lld >/dev/null 2>&1 && [[ ${RUSTFLAGS:-} != *-fuse-ld=* && -z ${CARGO_ENCODED_RUSTFLAGS:-} ]]; then
  export RUSTFLAGS="${RUSTFLAGS:+$RUSTFLAGS }-C link-arg=-fuse-ld=lld"
fi
export CARGO_HOME=$trusted/.tools/cargo-home
# Never share the main target: one crate name from two trees overwrites the other.
export CARGO_TARGET_DIR=${OPENUSAGE_CANDIDATE_TARGET:-$trusted/.tools/build-target-candidate}
# New file times on vendor/ rebuild GTK and Tauri. While its tree is the one this target last built, it
# keeps the time of that record. Any other tree gets a new record, so Cargo rebuilds it.
vendor=$(git -C "$trusted" rev-parse "$candidate:vendor") record=$CARGO_TARGET_DIR/.vendor-tree
mkdir -p "$CARGO_TARGET_DIR"
if [[ $(cat "$record" 2>/dev/null) != "$vendor" ]]; then echo "$vendor" > "$record"; fi
find "$cand/vendor" -type f -exec touch -r "$record" {} +
export OPENUSAGE_NATIVE_FIXTURE_ROOT=$root/n
mkdir -m 700 "$OPENUSAGE_NATIVE_FIXTURE_ROOT"
if [[ -d $trusted/.tools/playwright-runtime/browsers ]]; then
  export PLAYWRIGHT_BROWSERS_PATH=${PLAYWRIGHT_BROWSERS_PATH:-$trusted/.tools/playwright-runtime/browsers}
fi
if [[ -x $trusted/.tools/rust/install/bin/rustc ]]; then export PATH="$trusted/.tools/rust/install/bin:$PATH"; fi
libs=$trusted/.tools/playwright-runtime/host-libs/ubuntu-noble
cd "$cand"

status=0 results=()
check() {
  local name=$1; shift
  printf '\nRunning %s: %s\n' "$name" "$*"
  local rc=0
  timeout -k 10s "${OPENUSAGE_GROUP_TIMEOUT:-${limit:-300}}s" "$@" > "$evidence/$name.log" 2>&1 || rc=$?
  if (( rc == 0 )); then
    tail -n 5 "$evidence/$name.log"
    echo PASS
  else
    tail -n 40 "$evidence/$name.log"
    echo "Log: $evidence/$name.log"
    echo "FAIL (exit $rc)"
    status=1
  fi
  results+=("$name=$rc")
}
has() { local g; for g in "${groups[@]}"; do [[ $g == "$1" ]] && return 0; done; return 1; }

if has cli; then check cli cargo test --offline --locked -p openusage-cli --test acceptance_33; fi
if has slice3a; then check slice3a cargo test --offline --locked -p openusage-cli --test slice3a_capabilities; fi
if has slice3b; then check slice3b cargo test --offline --locked -p openusage-cli --test slice3b_fixtures; fi
if has slice4; then
  check slice4-pace cargo test --offline --locked -p openusage-storage --test slice4_pace
  check slice4-insights cargo test --offline --locked -p openusage-storage --test slice4_insights
  check slice4-weather cargo test --offline --locked -p openusage-storage --test slice4_weather
fi
if has slice6a; then
  check slice6a-unit cargo test --offline --locked -p openusage-cli --bin openusage
  check slice6a-prod cargo test --offline --locked -p openusage-cli --test slice6a_bars
  check slice6a cargo test --offline --locked -p openusage-cli --features native-test --test slice6a_bars
fi
if has slice6b; then
  check slice6b-build bun run build
  check slice6b-desktop cargo test --offline --locked -p openusage-desktop --test slice6b_surfaces
  check slice6b-renderer bun run test:renderer tests/renderer/slice6b-surfaces.spec.ts --workers=2 --output="$evidence/6b"
fi
if has slice6c; then
  check slice6c-storage cargo test --offline --locked -p openusage-storage --test slice6c_export
  check slice6c-prod cargo test --offline --locked -p openusage-cli --test slice6c_export_mcp
  check slice6c-cli cargo test --offline --locked -p openusage-cli --features native-test --test slice6c_export_mcp
fi
if has slice7b; then
  check slice7b-build bun run build
  check slice7b-prod cargo test --offline --locked -p openusage-desktop --test slice7b_linux
  check slice7b-desktop cargo test --offline --locked -p openusage-desktop --features native-test --test slice7b_linux
  check slice7b-cli-unit cargo test --offline --locked -p openusage-cli --bin openusage offline_commands_show_connection_and_last_observation_without_writes
  check slice7b-cli-bars cargo test --offline --locked -p openusage-cli --features native-test --test slice6a_bars history_warned_pace_agrees_with_desktop_sc058
fi
if has slice8a; then
  check slice8a-storage cargo test --offline --locked -p openusage-storage --test slice8a_restore_layout
  check slice8a-contract bun run test:contract
  check slice8a-harness node --test tests/tools/test-hygiene.test.mjs
fi
if has slice8b; then
  check slice8b-web-build bun run build:web
  check slice8b-workers node --test website/leaderboard/test/slice8-backend.test.mjs website/private-sync/test/slice8-multipart.test.mjs
  check slice8b-storage cargo test --offline --locked -p openusage-storage --test slice8_privacy_and_sync
  check slice8b-build bun run build
  check slice8b-desktop-prod cargo test --offline --locked -p openusage-desktop --test slice8_backend
  check slice8b-desktop-native cargo test --offline --locked -p openusage-desktop --features native-test --test slice8_backend
fi
# R1: the production worker with injected time. A missing private bus keeps keys off every keyring.
# The group fails unless exactly the one R1 test runs and passes.
if has dispatch; then
  check dispatch-build bun run build
  check dispatch env DBUS_SESSION_BUS_ADDRESS="unix:path=$root/no-session-bus" bash -c 'out=$(cargo test --offline --locked -p openusage-desktop --features native-test -- --ignored --exact workspace::tests::adapter_dispatch::r1_production_worker_staggers_and_repeats_adapter_reads 2>&1); rc=$?; printf "%s\n" "$out"; (( rc == 0 )) && grep -q "test result: ok. 1 passed" <<<"$out"'
fi
if has catalog; then check catalog cargo test --offline --locked -p openusage-locallogs --test catalog_discovery; fi
if has hook; then
  check hook-build bun run build
  check hook cargo test --offline --locked -p openusage-desktop --features native-test at119_installed_wrapper
fi
if has workers; then
  check workers node --test website/leaderboard/test/retention.test.mjs website/leaderboard/test/account-lifecycle.test.mjs website/private-sync/test/retention.test.mjs
fi
if [[ -d $libs ]]; then export LD_LIBRARY_PATH="$libs${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"; fi
if has slice2c; then
  check slice2c bun run test:renderer tests/renderer/multi-provider-accounts.spec.ts --grep "AT-118|CP-06|unified Add account" --workers=1 --output="$evidence/2c"
fi
if has slice2a; then
  check roster bash tests/harness/roster.sh
  check slice2a bun run test:renderer tests/renderer/multi-provider-accounts.spec.ts --grep "CP-01|AT-137|AT-04" --workers=1 --output="$evidence/2a"
fi
if has slice4; then
  check slice4-roster bun run test:renderer tests/renderer/roster.spec.ts --workers=1 --output="$evidence/4"
  check slice4-workbench bun run test:renderer tests/renderer/workbench.spec.ts --workers=1 --output="$evidence/4-workbench"
fi
if has slice10a1; then
  check slice10a1 bun run test:renderer tests/renderer/machine-foundation.spec.ts --workers=2 --output="$evidence/10a1"
  check slice10a1-first-open node tests/tools/first-open.mjs
fi
if has slice10a2; then
  check slice10a2 bun run test:renderer tests/renderer/machine-overview.spec.ts tests/renderer/stage.spec.ts tests/renderer/workbench.spec.ts tests/renderer/art.spec.ts --workers=2 --output="$evidence/10a2"
  check slice10a2-speed node tests/tools/first-open.mjs --views --max-ratio 0.5
fi
if has slice10a3; then
  check slice10a3 bun run test:renderer tests/renderer/machine-accounts.spec.ts tests/renderer/machine-rank.spec.ts tests/renderer/machine-settings.spec.ts tests/renderer/machine-missing.spec.ts tests/renderer/machine-foundation.spec.ts tests/renderer/activity-history.spec.ts --workers=2 --output="$evidence/10a3"
fi
if has slice10b; then
  check slice10b-contract bun run test:contract
  check slice10b bun run test:renderer tests/renderer/slice10b-screens.spec.ts tests/renderer/diagnostics.spec.ts --workers=2 --output="$evidence/10b"
  check slice10b-speed node tests/tools/first-open.mjs --views --max-ratio 0.5
fi
if has slice10b-versions; then
  check slice10b-versions bun run test:renderer tests/renderer/slice10b-versions.spec.ts --workers=1 --output="$evidence/10b-versions"
fi
if has post10b; then
  check post10b-build bun run build
  check post10b-web-build bun run build:web
  check post10b-workers node --test website/private-sync/test/worker.test.mjs website/private-sync/test/slice8-multipart.test.mjs
  check post10b-sync cargo test --offline --locked -p openusage-sync
  check post10b-desktop cargo test --offline --locked -p openusage-desktop --features native-test --test refresh_proof
  check post10b bun run test:renderer tests/renderer/post10b-repairs.spec.ts --workers=2 --output="$evidence/post10b"
fi
if has audit2-ui; then
  check audit2-ui-build bun run build
  check audit2-ui bun run test:renderer tests/renderer/audit2-ui.spec.ts --workers=2 --output="$evidence/audit2-ui"
fi
if has codexbar; then
  check codexbar-plasma node --test tests/plasma/widget.test.mjs
  check codexbar bun run test:renderer tests/renderer/codexbar-repairs.spec.ts tests/renderer/machine-settings.spec.ts --workers=2 --output="$evidence/codexbar"
fi
if has renderer; then
  check renderer bun run test:renderer tests/renderer/consent-refresh.spec.ts tests/renderer/diagnostics.spec.ts tests/renderer/catalog-consent.spec.ts --workers=1 --output="$evidence/renderer-results"
fi
if has web; then
  check web-build bun run build:web
  check web bun run test:web disclosures.spec.mjs --workers=1 --output="$evidence/web-results"
  check slice8-web bun run test:web workspace.spec.mjs slice8-public.spec.mjs --workers=1 --output="$evidence/slice8-web-results"
fi
if [[ -n $journeys ]]; then
  IFS=, read -r -a list <<<"$journeys"
  native_jobs=${OPENUSAGE_NATIVE_JOBS:-1}
  [[ $native_jobs =~ ^[1-9][0-9]*$ ]] || die 'OPENUSAGE_NATIVE_JOBS must be a positive integer'
  verifier_all=0
  verifier_bins=()
  declare -A verifier_seen=()
  add_verifier_bins() {
    local b
    for b in "$@"; do
      if [[ -z ${verifier_seen[$b]:-} ]]; then
        verifier_seen[$b]=1
        verifier_bins+=("$b")
      fi
    done
  }
  for journey in "${list[@]}"; do
    [[ $journey =~ ^[a-z0-9-]+$ && -f tests/native/$journey.mjs ]] || continue
    case $journey in
      activity-dashboard|adapters|agent-activity|bars|board-cli|board-vault|browser-login|cache-cost|capabilities|cli-status|clipboard|codex-download|codexbar-repairs|codex-refresh|companion-onboarding|daily-chart|deletion-key-store-recovery|device-login-timeout|direct-spacing|export-mcp|first-account-read|heatmap-window|leaderboard|leagues|linux-env|local-data-deletion|local-log-performance|navigation|official-provider|onboarding-discovery|overview-workspace|persistence|profile-options|profiles|provider-backoff|provider-discovery|provider-keyring|provider-lifecycle|provider-source-gate|quota-chart|reference-visual|refresh-cooldown|reliability|reset-countdown|roster|secret-service|share-images|single-instance|slice7b-regressions|slice8-sharing|slice8-sync|slice8a|smoke|summary-details|theme-select|token-rate|viewport|visual|weather-board|weather-votes) ;;
      activity-history-export|activity-history|application-export) add_verifier_bins openusage-native-activity-history-fixture openusage-native-activity-verifier ;;
      account-signout|activity-persistence|codex-qualification|collection|device-login|local-log-consent|log-parity|monitoring|operational-alerts|owned-shutdown|pi-qualification|quota-read|subscriptions) add_verifier_bins openusage-native-activity-verifier ;;
      alert-history|alert-levels|reset-notifications) add_verifier_bins openusage-native-activity-verifier openusage-native-alert-fixture ;;
      projects) add_verifier_bins openusage-native-activity-verifier openusage-native-projects-fixture ;;
      backup-inspection) add_verifier_bins openusage-native-backup-fixtures ;;
      restore-preview) add_verifier_bins openusage-native-backup-fixtures openusage-native-checkpoint-verifier ;;
      restore-apply|restore-checkpoint) add_verifier_bins openusage-native-backup-fixtures openusage-native-checkpoint-verifier openusage-native-live-verifier ;;
      connections) add_verifier_bins openusage-native-backup-scan ;;
      backup) add_verifier_bins openusage-native-backup-verifier ;;
      background|limit-insights) add_verifier_bins openusage-native-insights-fixture ;;
      quota-history) add_verifier_bins openusage-native-quota-history-fixture ;;
      idle-budget|tray-journey) add_verifier_bins openusage-native-tray-fixture ;;
      slice6b-surfaces) add_verifier_bins openusage-native-activity-verifier openusage-native-tray-fixture ;;
      *) verifier_all=1 ;;
    esac
  done
  verifier_args=()
  if (( verifier_all )); then
    verifier_args=(--bins)
  else
    for b in "${verifier_bins[@]}"; do verifier_args+=(--bin "$b"); done
  fi
  check native-build bash -c 'bun run build && cargo build --offline --locked -p openusage-desktop --features native-test && if (( $# > 0 )); then cargo build --offline --locked --manifest-path tests/native/backup-verifier/Cargo.toml --features native-test "$@"; fi' _ "${verifier_args[@]}"
  bin=$CARGO_TARGET_DIR/debug
  # The pinned scanner is an untracked build output. Journeys check its digest against packaging/ccusage-build.json.
  scanner=$trusted/desktop/src-tauri/binaries/openusage-ccusage-x86_64-unknown-linux-gnu
  if [[ -x $scanner ]]; then export OPENUSAGE_NATIVE_CCUSAGE=$scanner; fi
  if [[ ,$journeys, == *,log-parity,* ]]; then
    check session-estimates cargo test --offline --locked -p openusage-desktop --features native-test --test session_estimates
  fi
  if [[ ,$journeys, == *,connections,* || ,$journeys, == *,capabilities,* || ,$journeys, == *,adapters,* || ,$journeys, == *,agent-activity,* || ,$journeys, == *,projects,* || ,$journeys, == *,background,* || ,$journeys, == *,single-instance,* ]]; then check capture-build cargo build --offline --locked -p openusage-cli --bin openusage; fi
  if [[ ,$journeys, == *,bars,* || ,$journeys, == *,export-mcp,* || ,$journeys, == *,reliability,* || ,$journeys, == *,linux-env,* || ,$journeys, == *,slice6b-surfaces,* || ,$journeys, == *,tray-journey,* || ,$journeys, == *,codexbar-repairs,* ]]; then check cli-native-build cargo build --offline --locked -p openusage-cli --features native-test --bin openusage; fi
  # The verifiers come from frozen sources in this tree, so their digests are pinned here per run.
  export OPENUSAGE_NATIVE_BINARY=$bin/openusage-desktop OPENUSAGE_NATIVE_CLI=$bin/openusage OPENUSAGE_CLI_BINARY=$bin/openusage OPENUSAGE_NATIVE_SOURCE_ROOT=$cand \
    OPENUSAGE_BACKUP_VERIFIER=$bin/openusage-native-backup-verifier OPENUSAGE_BACKUP_SCANNER=$bin/openusage-native-backup-scan \
    OPENUSAGE_ACTIVITY_VERIFIER=$bin/openusage-native-activity-verifier \
    OPENUSAGE_LOGIN_VERIFIER=$bin/openusage-native-activity-verifier OPENUSAGE_LIVE_VERIFIER=$bin/openusage-native-live-verifier \
    OPENUSAGE_CHECKPOINT_VERIFIER=$bin/openusage-native-checkpoint-verifier \
    OPENUSAGE_NATIVE_ACTIVITY_HISTORY_FIXTURE=$bin/openusage-native-activity-history-fixture \
    OPENUSAGE_NATIVE_HISTORY_FIXTURE=$bin/openusage-native-quota-history-fixture OPENUSAGE_NATIVE_ALERT_FIXTURE=$bin/openusage-native-alert-fixture \
    OPENUSAGE_NATIVE_PROJECTS_FIXTURE=$bin/openusage-native-projects-fixture \
    OPENUSAGE_NATIVE_TRAY_FIXTURE=$bin/openusage-native-tray-fixture \
    OPENUSAGE_NATIVE_INSIGHTS_FIXTURE=$bin/openusage-native-insights-fixture \
    OPENUSAGE_BACKUP_FIXTURE_GENERATOR=$bin/openusage-native-backup-fixtures OPENUSAGE_NATIVE_PRIVATE_XVFB=1
  if [[ -x $bin/openusage-native-activity-verifier ]]; then
    OPENUSAGE_LOGIN_VERIFIER_SHA256=$(sha256sum "$bin/openusage-native-activity-verifier" | cut -d' ' -f1)
    export OPENUSAGE_LOGIN_VERIFIER_SHA256
  fi
  if [[ -d $trusted/.tools/secret-service-sdk ]]; then export OPENUSAGE_SECRET_SERVICE_SDK=$trusted/.tools/secret-service-sdk; fi
  run=$trusted/.tools/native-tools/bin/openusage-native-run
  [[ -x $run ]] || run=""
  display=${OPENUSAGE_DISPLAY_BASE:-300}
  if (( native_jobs == 1 )); then
    for journey in "${list[@]}"; do
      [[ $journey =~ ^[a-z0-9-]+$ && -f tests/native/$journey.mjs ]] || { echo "Unknown journey $journey"; status=1; results+=("native:$journey=2"); continue; }
      display=$((display + 1))
      mkdir -m 700 "$evidence/native-$journey"
      export OPENUSAGE_NATIVE_DISPLAY=$display OPENUSAGE_NATIVE_EVIDENCE=$evidence/native-$journey
      # These two wait for real five-minute reads.
      case $journey in monitoring|background) limit=1200 ;; *) limit=300 ;; esac
      check "native-$journey" ${run:+"$run"} node "tests/native/$journey.mjs"
    done
  else
    active_pids=()
    declare -A pid_journey=()
    serial_journeys=()
    reap_one() {
      local done_pid="" rc=0
      if (( BASH_VERSINFO[0] > 5 || (BASH_VERSINFO[0] == 5 && BASH_VERSINFO[1] >= 1) )); then
        wait -n -p done_pid "${active_pids[@]}" || rc=$?
      else
        done_pid=${active_pids[0]}
        wait "$done_pid" || rc=$?
      fi
      local finished=${pid_journey[$done_pid]} next_pids=() p
      for p in "${active_pids[@]}"; do [[ $p == "$done_pid" ]] || next_pids+=("$p"); done
      active_pids=("${next_pids[@]}")
      unset 'pid_journey[$done_pid]'
      local name="native-$finished"
      printf '\nFinished %s\n' "$name"
      if (( rc == 0 )); then
        tail -n 5 "$evidence/$name.log"
        echo PASS
      else
        tail -n 40 "$evidence/$name.log"
        echo "Log: $evidence/$name.log"
        echo "FAIL (exit $rc)"
        status=1
      fi
      results+=("$name=$rc")
    }
    for journey in "${list[@]}"; do
      [[ $journey =~ ^[a-z0-9-]+$ && -f tests/native/$journey.mjs ]] || { echo "Unknown journey $journey"; status=1; results+=("native:$journey=2"); continue; }
      if [[ $journey == idle-budget ]]; then
        serial_journeys+=("$journey")
        continue
      fi
      while (( ${#active_pids[@]} >= native_jobs )); do reap_one; done
      display=$((display + 1))
      mkdir -m 700 "$evidence/native-$journey"
      case $journey in monitoring|background) limit=1200 ;; *) limit=300 ;; esac
      printf '\nRunning native-%s: %s\n' "$journey" "${run:+$run }node tests/native/$journey.mjs"
      (
        OPENUSAGE_NATIVE_DISPLAY=$display OPENUSAGE_NATIVE_EVIDENCE=$evidence/native-$journey \
          timeout -k 10s "${OPENUSAGE_GROUP_TIMEOUT:-${limit:-300}}s" \
          ${run:+"$run"} node "tests/native/$journey.mjs" > "$evidence/native-$journey.log" 2>&1
      ) &
      pid=$!
      active_pids+=("$pid")
      pid_journey[$pid]=$journey
    done
    while (( ${#active_pids[@]} > 0 )); do reap_one; done
    # idle-budget always runs alone because another WebView lowers its shared-page memory reading.
    for journey in "${serial_journeys[@]}"; do
      display=$((display + 1))
      mkdir -m 700 "$evidence/native-$journey"
      export OPENUSAGE_NATIVE_DISPLAY=$display OPENUSAGE_NATIVE_EVIDENCE=$evidence/native-$journey
      limit=300
      check "native-$journey" ${run:+"$run"} node "tests/native/$journey.mjs"
    done
  fi
fi

python3 -I - "$evidence/summary.json" "$freeze" "$candidate" "$(git -C "$trusted" rev-parse "$freeze^{tree}")" "$(uname -sm)" "$status" "${results[@]}" <<'PYTHON'
import json, sys
out, freeze, candidate, tree, platform, status, *results = sys.argv[1:]
record = {'freeze': freeze, 'candidate': candidate, 'frozenTree': tree, 'platform': platform, 'data': 'synthetic',
          'timeZone': 'UTC', 'groups': {k: int(v) for k, v in (r.split('=', 1) for r in results)}, 'passed': status == '0'}
with open(out, 'w') as handle:
    json.dump(record, handle, indent=2)
PYTHON
printf '\nEvidence: %s\n' "$evidence"
exit "$status"
