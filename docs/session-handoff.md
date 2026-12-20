# OpenUsage session handoff · 20 December 2026

**Stop after Slice 1.** Wait for the owner to start Slice 2. Local `main` contains the reconciliation and the [December 20 fixes](implementation-status.md#december-20-follow-up). No push, deployment or release occurred.

Baseline 3.4 governs the [combined launch](requirements/monitoring-launch.md). The slice boundary below concerns engineering order only. Use the [current case inventory](acceptance-traceability.md#srs-34-case-inventory) for qualification.

[SC-047](srs-clarifications.md#sc-047-independent-monitoring-and-control-scope) requires independent compact surfaces. Control operations await the owner’s list. The [competitor inventory](requirements/monitoring-launch.md#competitor-coverage-and-license-inventory) maps each named reference to a launch check.

## What to keep

- Use the single checkout on `main`. The original 31 worktree registrations are down to one. Older agent branches include patch-equivalent and superseded changes. Do not merge them in bulk.
- The private recovery directory `.recovery/retired-20261220/final-five/` holds verified patches, the original deployment values and the local Leagues databases. The corresponding base commits have local refs under `refs/archive/reconciliation-20261220/`. Keep these files local. The size-budget linter experiment and earlier web alternatives remain in separate stashes.
- Keep the installed release, offline Cargo home and frontend bundle. Run `bun run build` before compiling Tauri if the bundle is missing or stale. Use the shared target and private synthetic homes described in the [engineering workflow](engineering-workflow.md).
- The app now exposes the existing exclusion for League standings in Website settings. The history journey selects the intended account and checks visible rows against an independently read encrypted copy.

## Evidence and limits

On Linux with synthetic data, both Rust workspaces passed formatting. All-target Clippy passed for desktop, storage, CLI, Codex and local logs. The affected consent and sync checks passed, including 14 Chromium and WebKit cases, 24 Worker cases and 10 targeted Rust checks. Native startup, persistence, backup verification and activity history passed. History covered 22 distinct readings across two pages, two isolated accounts, rejected cursors, exact values and an archived restart. Private evidence is in `.recovery/retired-20261220/acceptance-archived-history/result.json`.

The full renderer run passed 823 of 826. All three failures passed in a 48-case follow-up. Rust checks passed in stages after correcting the scanner fixture. Native startup, persistence, local log consent including cached restart and manual scan, and reset notifications passed. Physical suspend and a failed delivery during wake were not exercised. This is not full release acceptance. Live providers, hosted deployment and other operating systems remain unverified here.

**OU-LOG-022 / AT-112.** The owner confirmed there is no old workspace to recover during development. Verify that unrelated saves preserve tool choices, new tools default on and explicit opt-outs survive restart. Do not infer consent from timestamps. See [consent and evidence compatibility](srs-clarifications.md#december-20-2026--consent-and-evidence-compatibility).

## Next brief when authorized

**Slice 2 covers multi-provider accounts.** Start with [SC-042](srs-clarifications.md#sc-042-several-accounts-per-tool-and-how-tools-sign-in), [SRS §19](SRS.md#19-acceptance-tests) and the [acceptance matrix](acceptance-traceability.md). Reproduce the first missing behavior on the built app before editing.

- **AT-118.** Verify official sign-in routing, two isolated Codex homes, provider attribution and deletion of only the selected profile's data. Track capacity separately under AT-02–04 and AT-137–138. Eleven must succeed after restart. The frozen refusal is a 3.3 blocker. Reconcile it independently before product changes.
- **AT-119.** Verify Claude hook chaining, missing CLI fallback, original exit status and exact restoration on Undo.
- **Entry points.** Start with `desktop/src-tauri/src/provider/multi.rs`, `desktop/src-tauri/src/workspace/multi_provider.rs`, `desktop/src/accounts/` and `tests/renderer/multi-provider-accounts.spec.ts`.
- **Boundaries.** Prefer affected native journeys and regressions. Preserve frozen tests. No new unit tests except necessary arithmetic or parser coverage. No real credential homes, logs or external publication without explicit approval.
