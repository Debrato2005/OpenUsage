# Interrupted Linux exports

OU-SEC-018 requires cleanup of sensitive temporary exports owned by the app.
OU-UI-011 supplies the overwrite rule. AT-31 supplies export context. These tests
compare complete exports against the same synthetic workspace, leaving field
semantics to the existing export suites.

## Path table

[CLI](../../../crates/openusage-cli/tests/export_interrupted.rs) and
[desktop](../../../desktop/src-tauri/tests/export_interrupted.rs) run
[Interrupted.test_matrix](check.py). Each subtest names the selection, format
and whether an existing destination has explicit replacement consent.

| Selection | Backend path | Formats | Destination | Cases |
| --- | --- | --- | --- | --- |
| CLI readings | export → write_atomic_private → write_and_persist | CSV, JSON | New, replace | 4 |
| CLI local | Same writer, local usage | CSV, JSON | New, replace | 4 |
| CLI all | Same writer, combined document | JSON | New, replace | 2 |
| Desktop latest | Workspace::readings_export → readings_export::create → publish | CSV, JSON | Generated | 2 |
| Desktop quota | Workspace::quota_history_export → same create and publish | CSV, JSON | Generated | 2 |
| Desktop activity | Workspace::activity_history_export → same create and publish | CSV, JSON | Generated | 2 |
| Desktop local | export_local_usage → publish_named | CSV, JSON | New, replace | 4 |
| Desktop application | application_export::create → publish → Workspace::write_application_export | JSON | Generated | 1 |

The [tracer](trace.c) follows its own child and threads on Linux x86_64 with
unlimited RLIMIT_FSIZE. At the first sync of a nonempty private file inside the
output directory, it sends SIGXFSZ once to the child PID. The CLI writer and
desktop caller can sync on different threads. A missed injection or timeout
fails the test. The tracer has a 35-second deadline and exit-kill protection.
The existing file-limit and disk-full suites remain separate.

Each case starts with a control, then places an unrelated private copy under a
plausible temporary name. On return or termination, the destination must remain
absent or unchanged unless a complete private export was published. Success
requires publication. Named destinations must reject unconfirmed replacement.
A refused attempt may remove residue but must preserve the destination and
unrelated copy exactly and create no new entries. A fresh process must export
successfully with the same data apart from JSON export time. By then only the
intended exports and the unrelated copy may remain. Directory snapshots include
hidden names, inode, mode, mtime and bytes.

Run the two export_interrupted integration targets with locked offline Cargo,
using native-test for desktop. Requires Python 3, cc, procfs and permission to
trace child processes. Scope excludes the renderer, other signals, actual disk
exhaustion, concurrent path swaps, projects, share images and other platforms.
