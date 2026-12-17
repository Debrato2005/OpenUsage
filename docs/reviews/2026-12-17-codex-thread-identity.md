# Ordinary Codex thread identity

December 17, 2026 · L-1f11av, continues L-1f11at · Private synthetic Linux x86_64 input.

The [patch](../../patches/ccusage/20.0.48-codex-thread-identity.patch) corrects the two
ordinary count defects that the [snapshot candidate](2026-11-15-legacy-snapshot-compatibility.md)
retained. It keeps ordinary routing, selectors, session keys, and every supported legacy
shape that the [identity experiment](2026-11-13-legacy-codex-identity.md) rejected. The
production pin and enabled tools are unchanged.

| Case | Parent | Candidate |
|---|---:|---:|
| Renamed copy, session report | 9,200 | 4,600 |
| Distinct threads with equal usage, daily report | 4,600 | 9,200 |

## Identity boundary

A file proves its thread when its first line is a `session_meta` record with a non-empty
`payload.id` and no `forked_from_id` or `source.subagent`. Equal usage counts once inside
one proven thread. Two proven threads never merge, even with equal timestamps and counts.

A file without that proof keeps the parent content rule. Its usage matches equal usage in
any thread, so headerless copies, forks, and subagent files count as before. The cost is
one retained limit: an unproven copy that is read before two distinct threads with equal
usage still merges them.

Session rows keep their path keys. A renamed copy adds no row and the earliest file keeps
its label, also when parallel workers finish in reverse. No saved session gains a second
key, so this change needs no saved-session migration. Compaction usage still matches by
response ID. The strict `codex legacy-snapshot` command is unchanged.

## Executed checks

The [pin](../../tests/tools/fixtures/codex-thread-identity-candidate/pin.json) records the
patch order, both executable digests, and the build inputs. Both builds used Rust 1.97.1,
the locked workspace, and LiteLLM pricing at `1046716b`. They do not match the Rust 1.99.1
oracle digests in earlier pins.

| Check executed on December 17 | Result |
|---|---|
| Codex adapter tests | 171 pass, including eight new identity tests |
| Codex CLI integration tests | 7 pass. Claude CLI tests 16 pass |
| Formatting and scoped no-deps Clippy with warnings denied | Exit 0 |
| [Candidate suite](../../tests/tools/test_ccusage_codex_thread_identity.py) | 9 tests pass |
| Shared matrix | All 47 reports meet independent counts. Only the two named reports differ from the parent |
| Corrected counts | Hold on `codex daily`, `daily --by-agent`, and `codex session`, with and without date bounds |
| Parent compatibility | Nine legacy shapes, three unproven copies, and five session selectors match the parent byte for byte |
| Same suite against the parent build | Fails the corrected cases, as expected |

The `ccusage` binary and `ccusage-adapter-all` suites have 1 and 16 Pi failures. The parent
stack fails the same tests without this patch.

## Remaining work

L-1f11at stays open for production use. The candidate needs a Rust 1.99.1 oracle build,
producer qualification against real 0.163.0 legacy histories, and a production pin decision.
Other platforms and reference performance remain unverified.

Reproduce with the two builds and a checkout of the parent source:

```sh
OPENUSAGE_CODEX_THREAD_IDENTITY_CANDIDATE=/path/to/candidate \
OPENUSAGE_CODEX_THREAD_IDENTITY_PARENT=/path/to/parent \
OPENUSAGE_CODEX_THREAD_IDENTITY_PARENT_SOURCE=/path/to/parent-source \
timeout 600s python3 -m unittest discover -s tests/tools -p test_ccusage_codex_thread_identity.py -v
```
