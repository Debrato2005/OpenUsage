#!/usr/bin/env bash
# The parent runs this against the implementation agent's starting commit.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
base=$(git rev-parse --verify --end-of-options "${1:?Supply the pre-delegation commit}^{commit}")
protected=(tests ':(glob)**/tests/**' ':(glob)**/test/**' ':(glob)**/*.spec.*'
  ':(glob)**/*.test.*' ':(glob)**/fixtures/**' ':(glob)**/playwright.config.*'
  .github/workflows .githooks scripts/engineering.py scripts/perf-gate.mjs
  AGENTS.md CLAUDE.md docs/SRS.md docs/engineering-practices.md docs/acceptance-traceability.md docs/engineering-workflow.md)
# Check the committed result, index and working tree separately, including deletions.
for target in HEAD --cached worktree; do
  args=("$base")
  if [[ $target != worktree ]]; then args+=("$target"); fi
  git diff --no-ext-diff --exit-code --name-status "${args[@]}" -- "${protected[@]}"
done
extra=$(git ls-files --others --exclude-standard -- "${protected[@]}")
if [[ -n $extra ]]; then
  printf 'Unexpected test or workflow files:\n%s\n' "$extra"
  exit 1
fi
echo 'Protected paths unchanged. Review inline tests in product files separately.'
