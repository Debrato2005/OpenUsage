#!/usr/bin/env bash
# Exercise a real v20 writer and reader. Only the trusted repository supplies the baseline.
set -euo pipefail
export ROSTER_HOME
ROSTER_HOME=$(mktemp -d "$OPENUSAGE_NATIVE_FIXTURE_ROOT/r.XXXXXX")
old=$ROSTER_HOME/v20
mkdir "$old"
git -C "$OPENUSAGE_TRUSTED" archive 6bcb6b3848c4e8781d5c7451ca3e22cd3901e664 | tar -x -C "$old"
cp tests/harness/legacy-roster.rs "$old/crates/openusage-storage/tests/profile_removal/legacy.rs"
echo '#[path = "profile_removal/legacy.rs"] mod legacy;' >> "$old/crates/openusage-storage/tests/profile_removal.rs"
storage=(cargo test --offline --locked -p openusage-storage --test profile_removal)
# Distinguish the historical crate in the shared candidate target.
legacy() (cd "$old"; "${storage[@]}" --config 'profile.test.package.openusage-storage.codegen-units=32' "legacy::$1" -- --exact)
cp tests/harness/roster.rs crates/openusage-storage/tests/profile_removal/roster.rs
echo '#[path = "profile_removal/roster.rs"] mod roster;' >> crates/openusage-storage/tests/profile_removal.rs
legacy seed
cp "$ROSTER_HOME/ten" "$ROSTER_HOME/original"
status=0
"${storage[@]}" roster:: -- --test-threads=1 || status=1
legacy refuse || status=1
exit "$status"
