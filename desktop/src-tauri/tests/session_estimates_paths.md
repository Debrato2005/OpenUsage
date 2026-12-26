# SC-071 device session estimates

Step 3 corrections to `3d79adbd`, based on `1faeebafb18e979ff697dc698fe92f23fcdcba1d`. [Tests](session_estimates.rs) for the [local estimate decision](../../../docs/identity-contract.md#account-and-project-breakdowns). The verified attribution experiments on `c959c9b2` remain separate.

The former [log-attribution journey](../../../tests/native/log-parity.mjs#L180) assigned 4,600 of 19,000 tokens because a creator matched the [synthetic official profile](../src/workspace/monitoring/virtual_time.rs#L365). That contradicts SC-071, OU-ID-013 and OQ-1. Separate SC-048 correction `4f954b21` requires all 19,000 unassigned. This supersedes the “retains its original oracle” statement in the path table at `c959c9b2`. The correction needs independent review before refreeze.

## Paths for independent review

| Production route | Test | Expected evidence |
| --- | --- | --- |
| Consent → pinned daily and session scanner → encrypted storage → combined and individual source reads | `native_scopes_and_unknowns` | Codex creator matches 17 of 40. Claude matches 31 of 125. Equal owner bytes across tools yield distinct aliases. Missing creator and foreign session marker stay Unknown. Repeated identical evidence agrees. Conflicting markers leave 53 Mixed. |
| Codex metadata, including a second header after usage | `codex_conflicting_metadata` | All 47 Mixed. Neither first nor last wins. |
| Claude request and message replay in two folders → owner change on one copy → forced rescan | `duplicate_copy_and_changed_owner` | Count 61 once throughout. A conflicting copy changes the estimate to Mixed and replay preserves it. |
| Codex cumulative and last counts on resume at Kolkata midnight | `resumed_across_local_midnight` | One alias, 37 before and 63 after, 100 together. |
| Claude owner after first message, second request after Kolkata midnight | `late_claude_marker_and_local_midnight` | One alias, 13 and 67 on their own dates, 80 together. |
| Saved daily counts with two end-only legacy sessions and no event partition | `legacy_session_end_cannot_partition_daily_usage` | Keep 37 and 63 Unknown. The 70 and 30 session totals cannot determine either day's split. |
| Claude project switch → reread unchanged logs → project report IDs → revoke → delete → rescan | `project_matrix_and_revocation` | One project has 11, 19 and 7 Unknown. Another has 29 from the first alias. Reverse totals are 40, 19 and 7. Outside consent retain totals without project IDs or names. The opted-in JSON export contains just the project, tool list and total per row. SC-060 supplies no Codex project switch. |
| Persisted presentation setting on the same workspace | `presentation_hides_device_aliases` | Hide the alias and project ID in the estimate, preserve the label, estimated row and 43 of 43 coverage, then restore the original breakdown. |
| Selected day without observations | `missing_denominator` | No estimate rows or invented zero coverage. |
| Gzip with duplicate usage and an 8 MiB oversized record, then invalid Zstandard, then unreadable JSONL | `omitted_history_and_unreadable_input` | Each degraded read keeps 37 of 37 and marks incomplete. No duplicate credit or attribution from unsafe history. |
| Grouped storage → Gemini scope and combined usage | `unsupported_grouped_source_stays_unknown` | Preserve 9,007,199,254,740,993 as decimal text across ten days, all Unknown. |
| Readable gzip copy with a different Codex creator | `readable_archive_conflict_is_mixed` | One session, 37 Mixed after rescan. A valid compressed copy contributes owner evidence without adding tokens twice. |
| Claude login marker matching a verified Claude profile | `claude_owner_collision_stays_unassigned` | Confirm the matching key exists and all 59 remain unassigned in both workspace and device allocations. |
| OU-LOG-011 delete Claude transcript → rescan → reopen encrypted workspace | `saved_estimates_survive_deletion_and_reopen` | Retain the same estimated alias and 43 tokens, with consistent coverage after reopen. |
| Synthetic official key collision → workspace identities, quota and usage | `creator_collision_does_not_allocate_or_change_quota` | Keep 71 estimated and unassigned in both allocation reads. Preserve account grouping, verified activity and the independent 38% Claude quota. |

## Proposed Rust read contract

These field names are test-owner choices for review. Use a separate typed `sessionEstimates` array on the local usage result, empty without a denominator. Per tool return `tool`, `label` (“Estimated by session account”), decimal strings `matchedTokens` and `recordedTokens`, boolean `incomplete` and `rows`. Each row carries `kind` (estimated, unknown or mixed), decimal `tokens`, an opaque local `alias` only for estimated rows and an optional consented `projectId`. The same matrix supports both directions. Only estimated rows contribute to matched tokens. All rows reconcile to the recorded total. Set `incomplete` when any recorded tokens are Unknown or Mixed, or when sources are omitted, unreadable or unsafe to process, even with every readable token matched. No profile keys, raw owner identifiers or quota fields belong in the estimate.

The Claude synthetic login marker uses nested `owner.accountUuid`, `owner.organizationUuid` and `owner.via` with top-level `sessionId` as in this [public transcript example](https://startdebugging.net/2026/12/fix-claude-p-this-session-was-started-with-another-account-or-api-key/). This is a test input only. Live compatibility remains unqualified.

## Reproduction

Linux x86_64, unprivileged user, private temporary homes, SQLCipher, existing native-test clock and pinned ccusage 20.0.48 via `OPENUSAGE_NATIVE_CCUSAGE`. Use the shared build environment with the existing frontend distribution mapped by `TAURI_CONFIG`. Run under the heavy lock with a deadline.

```sh
cargo test -q --locked --offline -p openusage-desktop --features native-test --test session_estimates
```

Step 3 baseline exit 101, 15 red. Thirteen journeys reached the missing estimate field. The empty day lacked the explicit array. The collision assigned all 71 to the matching profile after the independent quota and verified activity checks passed. The scanner passes creator metadata into the session account map in [local_logs.rs](../src/local_logs.rs#L1159), and the [allocation query](../../../crates/openusage-storage/src/identity.rs#L510) joins it to active verified IDs.

The [renderer validator](../src/contracts.ts#L814) rejects unexpected keys. Coordinate the typed contract change with the renderer before exposing the field to existing clients. UI acceptance remains separate.

Review the typed boundary, bounded streaming and cancellation, stale-grant handling and exclusion from other exports, sync, alerts and public views in the build diff. A timed scanner journey alone cannot prove a memory ceiling. No live data, UI acceptance, verified provider qualification or other platform is covered here.
