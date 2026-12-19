#!/usr/bin/env bash
# Linux SRS 3.3 regression checks. Run from the repository root.
set -euo pipefail
export TZ=UTC CARGO_INCREMENTAL=0 CARGO_BUILD_JOBS=1
export CARGO_HOME="$PWD/.tools/cargo-home" CARGO_TARGET_DIR="$PWD/.tools/build-target"
if [[ -d .tools/playwright-runtime/browsers ]]; then
  export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$PWD/.tools/playwright-runtime/browsers}"
fi
base=$(git rev-parse HEAD)
printf 'Build %s | %s | synthetic | UTC\n' "$base" "$(uname -sm)"
git status --short
status=0
check() {
  printf '\nRunning %s\n' "$*"
  if timeout -k 10s 300s "$@"; then
    echo PASS
  else
    echo "FAIL (exit $?)"
    status=1
  fi
}
check cargo test --offline --locked -p openusage-cli --test acceptance_33
check node --test website/leaderboard/test/retention.test.mjs website/private-sync/test/retention.test.mjs
renderer=(bun run test:renderer tests/renderer/consent-refresh.spec.ts tests/renderer/diagnostics.spec.ts tests/renderer/catalog-consent.spec.ts --workers=1 --output=test-results/acceptance-33)
libs="$PWD/.tools/playwright-runtime/host-libs/ubuntu-noble"
if [[ -d $libs ]]; then export LD_LIBRARY_PATH="$libs${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"; fi
check "${renderer[@]}"
if timeout -k 10s 300s bun run build:web; then
  check bun run test:web disclosures.spec.mjs --workers=1 --output=test-results/acceptance-33-web
else
  echo "FAIL building web workspace"
  status=1
fi
if [[ $(git rev-parse HEAD) != "$base" ]]; then
  echo 'HEAD changed during verification. Evidence spans multiple builds.'
  exit 1
fi
exit "$status"
