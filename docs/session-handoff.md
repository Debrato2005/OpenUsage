# OpenUsage session handoff · 20 December 2026

**Next session: write the frozen acceptance tests. No product code.** [Baseline 3.5](SRS.md) and the [slice table](task-queue.md#slices-for-srs-35) govern. [SC-048](srs-clarifications.md#sc-048-observe-only-scope-provider-access-and-test-ownership) records the owner decisions. Slice 1 is done. Local `main` holds all work. No push, deployment or release without owner approval.

## Brief for the test sessions

**Goal.** Each of Slices 2–9 gets a deterministic acceptance suite. It fails on the current code where behavior is missing. An implementer can run it but cannot change it.

**Owner.** Claude writes the tests. Astra 6.3 medium reviews them against the SRS before they freeze. The owner chooses the implementer later.

**Sessions.** One fresh session for each step. Tests for a slice freeze before its implementation starts.

1. **T0, map and harness.** Map every active AT case to one slice in the [traceability matrix](acceptance-traceability.md). Mark each Covered (cite the test), Open or Retired. Then build the harness:
   - A fixed clock for renderer and native journeys. Remove `Date.now()` from fixtures, for example `tests/renderer/accounts.spec.ts:19`.
   - Synthetic private homes and local synthetic provider servers. Record each provider contract from its public documents.
   - Protected directories for property, bounded and proof checks, for example `tests/properties/` and `tests/proofs/`. Add them to `tests/check-frozen.sh`.
   - Tools: `proptest` and `proptest-state-machine` as Rust dev-dependencies, `kani-verifier` and `cargo-mutants` installed locally. No change to `package.json` or `scripts/lint.mjs`.
2. **T2 to T9, one slice each.** Write the slice's cases. Run them on the current build. Record the expected red list. Get Astra's review. Commit and freeze.

**Verification layers.**

| Layer | Use for | Runs |
|---|---|---|
| Journeys on the built app | Everything a person sees and does | Fast loop, affected cases only |
| Property tests | Exact arithmetic, parsers, deduplication (idempotence, order independence) | Fast loop |
| Bounded exhaustive checks | Reset confirmation, consent, scheduler, sync and sign-in state machines | Fast loop |
| Kani proofs | Reset rule, exact token sums without overflow, pace and percentage integer arithmetic, cache hit ratio bounds | Milestone gate. Use bounded enumeration where Kani cannot model the code |
| Mutation testing | Proof that the tests catch the agreed fault set | Milestone gate, `cargo-mutants --in-diff` while fixing |

**Agreed fault set.** Each fault must fail at least one test: a double-counted observation, zero for missing quota, a reset confirmed by time alone, a reading on the wrong account, a scan after revoked consent, an accepted observation lost after restart, a collection faster than the interval, a key sent to an undeclared host, and a cookie or another tool's credential read.

**Done for the test system.** Zero test changes by implementers. Zero retries. Zero uncontrolled wall clock in journeys. The full fault set detected. Affected checks under 30 seconds and the core deterministic suite under 2 minutes on a warm build. Measure these before the targets freeze.

**Loop for implementers.** Frozen test, reproduce the failure, change product code, run the affected checks, then independent verification and `tests/check-frozen.sh BASE_SHA`. After three failed attempts at one fix, stop and report.

**Ruled out.** TLA+. Inline tests as acceptance. Unit tests outside arithmetic, parsers and state machines. Real accounts, credential homes or other tools' logs. Network in CI. Sleeps. Weakened assertions.

**Decisions to apply (SC-048).** Observe only, so AT-140 is retired. Keys that the user creates go to the OS credential store. Cookies and another tool's credentials stay prohibited. The refresh interval is 1 to 60 minutes, default 5. Compact surfaces are Waybar, tmux, a Plasma 6 widget, a GNOME entry, a floating widget, the tray and icon-only use. The background has no web view and stays at most 30 MiB PSS. The window stays at most 200 MiB and the package at most 40 MiB. The name stays OpenUsage.

**Known defects for the red list.** `desktop/src/profiles.tsx:361` refreshes Codex profiles only. The ten-profile cap remains in `accounts.tsx:193`, `profiles.rs:366` and the `schema.sql` triggers. Frozen CP-01 expects the eleventh profile to fail and needs reconciliation by the test owner first. No code exists for Stop all sharing, project attribution, cache hit rate, MCP, generation speed or Overview card order.

## What to keep

- Use the single checkout on `main`. The original 31 worktree registrations are down to one. Older agent branches include patch-equivalent and superseded changes. Do not merge them in bulk.
- The private recovery directory `.recovery/retired-20261220/final-five/` holds verified patches, the original deployment values and the local Leagues databases. The corresponding base commits have local refs under `refs/archive/reconciliation-20261220/`. Keep these files local. The size-budget linter experiment and earlier web alternatives remain in separate stashes.
- Keep the installed release, offline Cargo home and frontend bundle. Run `bun run build` before compiling Tauri if the bundle is missing or stale. Use the shared target and private synthetic homes described in the [engineering workflow](engineering-workflow.md).
- The app now exposes the existing exclusion for League standings in Website settings. The history journey selects the intended account and checks visible rows against an independently read encrypted copy.

## Evidence and limits

On Linux with synthetic data, both Rust workspaces passed formatting. All-target Clippy passed for desktop, storage, CLI, Codex and local logs. The affected consent and sync checks passed, including 14 Chromium and WebKit cases, 24 Worker cases and 10 targeted Rust checks. Native startup, persistence, backup verification and activity history passed. History covered 22 distinct readings across two pages, two isolated accounts, rejected cursors, exact values and an archived restart. Private evidence is in `.recovery/retired-20261220/acceptance-archived-history/result.json`.

The full renderer run passed 823 of 826. All three failures passed in a 48-case follow-up. Rust checks passed in stages after correcting the scanner fixture. Native startup, persistence, local log consent including cached restart and manual scan, and reset notifications passed. Physical suspend and a failed delivery during wake were not exercised. This is not full release acceptance. Live providers, hosted deployment and other operating systems remain unverified here.

**OU-LOG-022 / AT-112.** The owner confirmed there is no old workspace to recover during development. Verify that unrelated saves preserve tool choices, new tools default on and explicit opt-outs survive restart. Do not infer consent from timestamps. See [consent and evidence compatibility](srs-clarifications.md#december-20-2026--consent-and-evidence-compatibility).
