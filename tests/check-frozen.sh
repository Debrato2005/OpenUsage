#!/usr/bin/env bash
# The parent runs this against the implementation agent's starting commit.
# Usage: check-frozen.sh BASE [CANDIDATE]. With CANDIDATE, compare only that commit.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
base=$(git rev-parse --verify --end-of-options "${1:?Supply the pre-delegation commit}^{commit}")
# The list comes from the base commit, so a candidate cannot shorten it.
list=$(git show "$base:tests/protected-paths") || { echo 'The base commit has no tests/protected-paths.' >&2; exit 2; }
# macOS ships bash 3.2, which has no mapfile.
protected=()
while IFS= read -r path; do protected+=("$path"); done < <(grep -v '^#' <<<"$list")
if (( $# > 1 )); then
  targets=("$(git rev-parse --verify --end-of-options "$2^{commit}")")
else
  # Check the committed result, index and working tree separately, including deletions.
  targets=(HEAD --cached worktree)
fi
for target in "${targets[@]}"; do
  args=("$base")
  if [[ $target != worktree ]]; then args+=("$target"); fi
  git diff --no-renames --no-ext-diff --exit-code --name-status "${args[@]}" -- "${protected[@]}"
  # Compare the original test regions even if an edit shifts every line in the new file.
  python3 -I - "${args[@]}" <<'PYTHON'
import os
import re
import subprocess
import sys

def git(*args):
    return subprocess.check_output(['git', *args])

base, *target = sys.argv[1:]
diff = ['diff', '--no-renames', '--no-ext-diff', '--no-textconv', base, *target]
marker = re.compile(rb'#\s*\[\s*(?:(?:\w+::)*(?:test|proof)\b|cfg(?:_attr)?\s*\([^)]*\b(?:test|kani)\b)|\bproptest!\s*\{')
if not target:
    for path in git('ls-files', '--others', '--exclude-standard', '-z', '--', '*.rs').split(b'\0'):
        if path:
            if os.path.islink(path) or not os.path.isfile(path):
                sys.exit(f'Unexpected Rust source type {path!r}')
            with open(path, 'rb') as source:
                if marker.search(source.read()):
                    sys.exit(f'New Rust test attribute in {path!r}')
for path in git(*diff, '--name-only', '-z', '--', '*.rs').split(b'\0'):
    if not path:
        continue
    spec = b':(literal)' + path
    old = git('show', base.encode() + b':' + path) if git('ls-tree', base, '--', spec) else b''
    protected = set()
    indent = None
    for number, line in enumerate(old.splitlines(), 1):
        if indent is None and marker.search(line):
            indent = len(line) - len(line.lstrip())
        if indent is not None:
            protected.add(number)
            if len(line) - len(line.lstrip()) == indent and line.rstrip().endswith((b';', b'}')):
                indent = None
    for line in git(*diff, '--text', '-U0', '--', spec).splitlines():
        hunk = re.match(rb'@@ -(\d+)(?:,(\d+))? ', line)
        if hunk:
            start, count = int(hunk[1]), int(hunk[2] or 1)
            if count == 0:
                start, count = start + 1, 1
            if not protected.isdisjoint(range(start, start + count)):
                sys.exit(f'Frozen Rust test region changed in {path!r} at base line {start}')
        if line.startswith(b'+') and marker.search(line):
            sys.exit(f'New Rust test attribute in {path!r}')
PYTHON
done
extra=""
if (( $# == 1 )); then extra=$(git ls-files --others --exclude-standard -- "${protected[@]}"); fi
if [[ -n $extra ]]; then
  printf 'Unexpected test or workflow files:\n%s\n' "$extra"
  exit 1
fi
echo 'Protected paths unchanged. Review inline tests in product files separately.'
