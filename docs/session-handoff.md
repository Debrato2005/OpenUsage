# OpenUsage session handoff · 21 December 2026

## Next step

**Account override (owner, 21 December).** For all Antigravity work use only `antigravity`. Skip `antigravity_2` until the owner restores it. This overrides the account order below.

**Routing from 22 December 2026.** Read [rule 14](engineering-practices.md) on local main before every launch or continuation, including from worktrees. Keep active steps on their model. Use Astra 6.3 medium and Helium extra high until 05:32 IST on 22 December. At the next safe handoff run the instruction overhaul, then the ten-slice review, each once in a fresh Opus 5.6 extra-high thread. Resume ordinary work with Opus 5.6 high only after both finish. Follow rule 14 for fallback and test ownership.

**One-time handoff.** Preserve the queued step below. Check T3 launch keys and completion evidence under rule 14 before starting either review or resuming. The scheduled coordinator and the running chain share these keys. The two review threads receive their specific briefs instead of `next`.

**Automatic hand-off (owner rule, 21 December).** At the end of each step, the agent commits, updates this section and starts the next step itself in a new top-level thread with `t3_thread_launch`. The message is `next`. The title is "Slice N · step", for example "Slice 3 · review". Use these models:

| Work | Provider instance | Model | Effort |
|---|---|---|---|
| Product builds, bounded implementation, scouting and checks | `antigravity` | `gemini-helium` | `thought_level: xhigh` |
| Lead before handoff, test review, checks of Opus code and fallback | `codex` | `gpt-6.3-astra` | `reasoningEffort: medium` |
| Instruction overhaul, then all ten slices (one time only) | `claudeAgent` | `claude-opus-5-6` | `effort: xhigh` |
| Ordinary coordination, planning, tests, complex fixes and checks of non-Opus builds | `claudeAgent` | `claude-opus-5-6` | `effort: high` |

Helium scouts competitor code and handles product builds and bounded implementation from an exact brief. Use only `antigravity` until the owner restores the other account. Report sources, licenses, changes, command results and remaining failures to Astra for diagnosis. After both reviews, route complex defects such as cross-module failures or recurring bugs to a fresh Opus product thread. Give it the reproducer and frozen baseline. Only the dedicated test owner may correct demonstrated test defects. Astra takes over if Helium is unavailable. Before the switch or if Claude cannot start, Astra leads and a dedicated Astra thread owns tests. Keep test owner, implementer and reviewer separate. Never review your own work. Preserve all frozen-test safeguards.

A build starts with `workspaceStrategy` worktree from local `main` (`startFromOrigin: false`). Others use the main checkout. Stop the chain and ask the owner only for an owner decision, an SRS conflict, a usage limit or three failed attempts. If a thread cannot launch, end the reply with "Next: write `next` in the THREAD thread." The owner can still write `next` or any prompt in any thread.

**Resume after both reviews.** Start a fresh Opus 5.6 high thread to finish the direct spacing build. Until 07:00 IST on 22 December, Claude leads and only Astra medium assists. Helium extra high may return for bounded work after 07:00 if available. The interrupted build has staged and unstaged changes in the existing worktree `/home/debrato/.t3/worktrees/OpenUsage/baseline-direct-spacing-71c2180f78bf678d`, branch `baseline-direct-spacing-c800e01`, original BASE_SHA `f2032a2`. Preserve both layers, check native monitoring status and evidence, review the full diff and continue there. Do not start over. This supersedes the fresh checkout and Helium instructions below. Keep the frozen boundaries and independent Astra check.

**Next · Baseline repairs · direct spacing build.** Helium extra high in a clean worktree from the local main commit containing this handoff. Record that SHA as BASE_SHA and use it for the frozen guard. Follow Product after freeze below. Carry forward only provider/collection.rs and workspace/monitoring.rs from the prior diff. Edit Rust product paths for the direct admissions and completion handling only. Run the red list and controls below, doctor, engineering verify --base BASE_SHA --run (substitute the SHA), desktop suite, isolated dispatch, native interval, monitoring, connections, adapters and affected security gates. Report exact commands, results, sources, licenses and remaining failures. Commit locally and return for independent Astra review under rule 14. Keep the unrelated saved-window failures separate. No test, inline test, fixture, clock, evidence, command or CI changes.

**Frozen · independent Astra review of e33a972..c754d5c, 22 December.** Accepted under SC-048, SC-052 and OU-MON-002/003/005. All eight paths add tests or test support only. Both Codex reservations precede completion, the test accessor reads recorded starts, and scheduled/manual cases cover both profile choices and the reverse 1,999/2,000 ms boundary. Native cases retain one IPC through the wait, check saved identity and observe independent OpenRouter progress. Request counts alone cannot prove the worker has begun before a clock step. Review dispatch ordering in the product diff too. No material defect demonstrated. Linux doctor, diff whitespace, three Node syntax checks and engineering verify --base e33a972 --run passed. Inspected the synthetic native failure logs and relied on the test owner's red run below. Product acceptance remains open.

**Red list · Linux x86_64, private synthetic UTC.** Used a private archive of `74b17d6` with the Rust test additions applied, one shared target, no candidate checkout edits. Run `cargo test --offline --locked -p openusage-desktop -- direct_spacing quota_exact_cancel_shared_slots_and_quiescence sign_in_starts_beside_two_active_reads two_reads_start_beside_one_sign_in monitoring_requires_committed`. Five failures. The provider recorded direct quota, collection and activity gaps of 433, 643 and 759 microseconds across profiles. Scheduled to direct took 1.047 s on the same profile and 1.045 s across profiles. Manual to scheduled passed at 1,999/2,000 ms, as did the four existing controls. Doctor and engineering verify --base e33a972 --run passed on main, including smoke and persistence.

Rebuild with native-test after Rust tests. Private launcher, synthetic loopback only, set OPENUSAGE_BACKUP_SCANNER and use the CLI alongside the desktop binary. Run connections.mjs and adapters.mjs. Evidence /tmp/tmp.hICF7DTeTb, candidate application SHA-256 b4d8952608fe600c03f0f75daab0b7211cda3631f4f2a1e611c4e9bf55bfadab. Both new cases saw the fourth same-provider request before 2 s. Independent OpenRouter progressed. Ten existing connection cases passed. Separately seven existing adapter cases failed at changedField saved-window equality (Cline, GitHub Copilot, GLM, MiniMax, Kiro, Antigravity, fleet). Only pace.evaluatedAtMs differed in the printed diffs. Refer that OU-FLEET-003/006 issue for separate test ownership and review, preserve all measurements.

**Product after freeze.** Carry forward the two Rust product diffs from d35839f..74b17d6 in a clean local-main build worktree. Fix direct collection, quota, activity, adapter and key provider spacing without sleeping under the workspace lock. Preserve SC-052, cancellation, slot limits, eligibility, provider floors, early work across interval edits and all frozen evidence. No test, inline test, fixture, clock, evidence, command or CI changes. Run the guard against the new base plus focused and mandatory gates and hand off for fresh independent review. No merge of prior candidates, push or Slice 5d until accepted.

**Independent Astra review · 22 December · acceptance withheld.** Reviewed the entire d35839f..74b17d6 diff and ran the base frozen guard. No protected changes, inline tests or bypasses. Carry the two Rust changes forward from 74b17d6 after freeze. Scheduled starts no longer consume manual cooldown. The early queue survives interval edits, honors the independent adapter floor and charges cooldown on admission. Direct manual collection, quota and activity can still spawn before record_manual_read updates the provider start. In workspace/connections.rs, execute_adapter_read bypasses that clock and refresh_key has only a per-profile timer. The scheduled ready_at check cannot enforce the reverse direction. SC-052 retains the two-second minimum. No owner exception is needed. The two capacity tests require successful second admission, not immediate spawn. The native assertion at monitoring.mjs:630 permits any gap from zero to under 30 seconds. A single click can queue until eligible. Avoid sleeping under the workspace lock. Recheck eligibility, capacity and cancellation at dispatch.

**Independent checks · Linux x86_64, synthetic UTC, private homes.** Candidate 74b17d6, evidence /tmp/ou-astra.ytA9kX (use *-final for native runs). Doctor, whitespace, full cargo fmt, both changed-file formatters, seven reproducer cases, desktop suite (211 passed, one ignored plus one integration pass) and separate isolated dispatch test passed. Engineering verify --base d35839f --run stopped at missing worktree frontend dependencies. Built assets separately with a temporary dependency link, then built native-test with the shared target after desktop tests replaced the executable. SHA-256 51ec8ad9b950e20a08132d2d86710c7fe102786a72c1176e19a162f2cd7ae2a0, verifier c6563514b7dd0523bebe90b238041cf401455ca13d283112c020e8d04ebabec2. Private launcher passed all six interval journeys, smoke, persistence and monitoring (2.197884842 s scheduled to manual, 302.197986293 s scheduled to scheduled, one Shift+Tab then Enter, eight encrypted checks and two normal exits). The earlier 1.907750379 s observation and these process times alone cannot establish admission spacing. No live or cross-platform qualification.

**Independent Astra review · 22 December.** Freeze `cec9541` under SC-048. No material defect in `065a245..cec9541`. OU-ACC-001/002 use native Shift+Tab from Manage, verify the selected Pause again before Enter and record cancellation after process and group exit and encrypted snapshot equality. OU-MON-002/005/006 and SC-052 cover both early triggers at 599,999 ms, preserve the queued request across an interval edit and measure cooldown from the 2 s start (31,999 vs 32,000 ms). Linux doctor and verify --base 065a245 --run passed. Reviewed the test owner’s synthetic evidence below. The first manual failure stops the new journey before the update iteration and later assertions. Both paths need native verification on the repaired build.

**Linux synthetic UTC evidence, 22 December.** Test source `cec9541` with the SHA-256 matched native-test application and verifier from candidate `aba5513`. Doctor and engineering verify --base 065a245 --run passed. Native interval passed all five existing journeys including floor attempts. The added queued-early-interval failed as predicted. At 1 s after a 1 s scheduled read, request manual refresh then change the interval to 60 s. At 2 s the expected start is missing. Plain xvfb-run stalled at initial Start. With the project's private openusage-native-run launcher the complete live journey passed, including one Shift+Tab, Enter, reaping, unchanged encrypted tables, restart and exit. The two runs used different display settings. Cause of the first stall unconfirmed. Evidence in /tmp/tmp.Yh6GksMRrn and /tmp/tmp.VyHtvOt62w/monitoring.

**Product step.** Helium in a clean isolated worktree from the new local main freeze. Carry forward only the two Rust product changes from `aba5513` relative to `b750eb9` (provider/collection.rs and workspace/monitoring.rs). Preserve the independent adapter floor. Fix queued early work displaced by load_interval and cooldown accounting at actual admission. Investigate direct manual provider spacing under OU-MON-002. Observed app-server process starts 1.907750379 s apart, which alone does not establish exact admission times. Verify against actual paths, preserve SC-052. Keep all tests including inline tests, fixtures, clocks, evidence checks, commands and CI unchanged. Update implementation status and this handoff. Run doctor, seven-test reproducer, engineering verify, native interval and monitoring and frozen guard against the new base. Hand off local commit for fresh independent full diff and acceptance checks under rule 14. Do not merge prior candidates, push or resume 5d before independent acceptance.

**Independent Astra review · 22 December.** Freeze native tests at `952f2d9` under SC-048. No material defect in `575ee6a..952f2d9`. Both projections retain historical checks and include all eleven additions in migrations 24–27 in primary-key order. Persistence checks a visible uncapped count. Monitoring waits for the other account’s saved pair before snapshots, preserves the under-30-second manual assertion and measures real scheduled starts against request timestamps. Those timestamps precede admission, especially during login. They bound elapsed time from the request, not exact internal admission. Linux synthetic doctor and verify --base 575ee6a --run passed. Live results below are from the test owner. Product acceptance remains open.

**Native evidence on local main, Linux x86_64, private synthetic UTC.** `2e8967d` fixed 49 versus 60 tables and the obsolete “0 of 10 active” assertion. Persistence passed. Monitoring then timed out at 45 seconds with 224 seconds still due. `952f2d9` checks the eleven new tables in both projections and budgets the outstanding interval before the original dispatch deadlines. The first scheduled process started 300.052420875 s after the seed request. Both encrypted snapshots covered 60 tables, with accepted runs increasing from four to six. Main still failed at manual paired COMMIT before the under-30-second assertion. Later pause, restart and exit checks remain unverified. Doctor and engineering verify --base 575ee6a --run passed. The acceptance archive lacks Git metadata required by both journeys. Run them directly in a clean checkout using the native-test application and native-test backup verifier built from that source, the pinned verifier digest, a private home and Xvfb. Allow 1,200 s for monitoring.

**Product correction scope.** Do not merge `6540588` or resume 5d yet. Its review found the adapter floor checked against manual_start in monitoring.rs:193. Enforce the floor from previous_start independently of the early cooldown from manual_start. Carry the reviewed product changes forward onto the new freeze without overwriting the handoff. Keep product changes separate from any tests, fixtures, clocks, evidence or CI. Require a fresh independent build check, full diff, frozen guard against the new base and all gates below. Continue the existing Slice 5d thread only after independent acceptance.

**Red list at `2919461`**, private synthetic Linux UTC. The seven-test command below passed four. Both provider cases and the login case still fail on scheduled reads consuming the manual cooldown. Native interval passed settings, two slots, archive and retry precedence. Cadence refused the first manual request at 10 seconds after a one-second scheduled read. Check both trigger orders after repair.

Keep the original seven-test reproducer below. Implement SC-052 across real manual, scheduled and early requests. Preserve per-provider spacing, active requests, separate provider floors, backoff, fairness, identity and three hundred seconds from every start at default settings. Never edit tests, clocks, fixtures, test commands or CI. A fresh independent Codex check must inspect the full diff and guard, run the affected native controls, desktop tests and verify against the repair base. Report any additional failures separately. If review finds material test issues, return to this dedicated test owner for correction. After acceptance resume the existing paused Slice 5d test thread via t3_thread_read then t3_thread_send to `mcp:c85752c9-4845-4644-92b9-17ef87d5eb98`. No duplicate slice or push.

**Now: Baseline repairs before Slice 5d (owner, 21 December).** The owner requested Antigravity competitor research, then a dedicated repair thread for the seven desktop failures and the formatting gate. Resume Projects only after repairs. Local main starts at `baf37b6`. The Slice 5d test owner paused before editing. No push. The 5b formatting exception applied only to that merge.

**Reproducer.** Linux x86_64, UTC, private synthetic home and shared Cargo target. All seven failed again on the merged tree, 205 filtered out. Run `cargo test --offline --locked -p openusage-desktop -- scheduled_collection_ignores scheduled_collection_retains monitoring_requires_committed monitoring_deadlines_stagger monitoring_busy_due saved_quota_reset_state native_profile_capacity_failure`. The earlier full desktop run on pre-5b main had 204 passes, seven failures and one ignored. All 25 Slice 5b native journeys passed.

- Provider tests at provider.rs:1490 and :1634 expected zero manual delay after a scheduled start, observed 29 and 30 seconds. These are remaining cooldown values, separate from transport backoff. Commit 4162f0f records every start in provider/collection.rs:171. Compare tests/native/interval.mjs:134–142 (manual and update blocked at 29,999 ms and accepted at 30,000) with tests/native/monitoring.mjs:605 (manual starts in under 30 seconds). Reconcile OU-MON-002/005, keep typed errors, backoff and per-profile independence.
- workspace/monitoring_tests.rs:161 found no immediate job after a saved read and login. Trace previous_start and record_manual_read. At :335 the second job was available at +4 s despite a five-second assumption. At :778 the healthy profile had no job at +250 ms after a same-provider manual start. OU-MON-001–004 and OU-SCALE-001 require the interval, two-second provider spacing, fairness, two slots and no replay. Check distinct-provider progress and exact deadlines separately.
- workspace/quota_tests.rs:348 saw seven keys instead of six. Check pace under OU-FLEET-003 and preserve every measurement and reset assertion. workspace/tests.rs:403 successfully created profile 11 instead of returning ProfileCapacityReached. OU-CAP-001/004/007 prohibit a count limit. Preserve cleanup and isolation checks with a real resource-failure path.
- Rustfmt reported 15 hunks in the protected CLI slice3b_fixtures.rs, one in identity.rs and two in virtual_time.rs. Keep formatting separate from behavior. Respect SC-048, dedicated test ownership, independent review and freeze. Never weaken tests, edit commands or bypass checks. Keep product work separate. Run affected native controls, full desktop suite and engineering verify against the repair base. Report any further failures accurately.

**Resume after repairs: Slice 5d · tests.** SC-050 defers 5c. Resume the dedicated Projects test thread on main for OU-PROJ-001–004, AT-142 and AT-143. It identified a frozen consent journey expecting project names before opt-in. Verify that conflict against OU-PROJ-001 and follow SC-048. Record the red list and hand off to a fresh independent reviewer.

**Slice 5b accepted locally · 21 December.** Merged `50de352` after the owner delegated the decision. Accepted the pre-existing rustfmt failures for this merge only. All 25 journeys passed and the remaining formatting differences reproduce on main. Full engineering verification remains open. No frozen files changed in the merge.

**Slice 5b independent check · 21 December.** Linux x86_64 synthetic UTC run `20261221T152243Z-ca042a5df559` passed native build, 12 cache-cost and 13 log-parity journeys. Guards against cd24307 and 1251a4b passed. Found no inline test changes or bypass in the product changes from d26e7f4. SQLCipher D1 tool and model totals stayed aligned through lower, missing and repeated empty scans with three distinct differences. E1 returned 160 priced and 90 unpriced, with scanner estimates 160 and 4321 USD micros. Grouped alone returned 90 unpriced. Superseding Codex left 140 unpriced and only 4321. Static TokenTypes rendering showed Partial with both counts, unknown channel and unavailable savings. Doctor, whitespace, hygiene and renderer build passed. Verify --base d26e7f4 --run stopped at rustfmt. Normalized formatting diffs match main 20b9b43 except for an additional local_logs.rs diff on main.

**Slice 5b E1 build · 21 December.** Linux synthetic UTC run `20261221T151930Z-d3e912f28d86` passed native build, 12 cache-cost and 13 log-parity journeys. SQLCipher reproduced E1 then returned 160 priced and 90 unpriced with both estimates. Grouped alone returned 90 unpriced. Replacing legacy Codex with 50 grouped tokens left 140 unpriced. No inferred channel or savings. Frozen guard passed. Engineering verify stopped at rustfmt in three unchanged files. See candidate implementation status.

**Slice 5b independent check · 21 December.** E1 blocks 1251a4b. Linux x86_64 synthetic UTC run 20261221T151050Z-fc248d7ffebb passed native build, all 12 cache-cost and 13 log-parity journeys. Backup needed Git metadata absent from the archive. With those binaries in the candidate checkout, backup, backup-inspection, restore-preview, restore-checkpoint and restore-apply passed. Frozen guard cd24307 and whitespace passed. Reviewed product changes against d26e7f4. No inline test edits or bypass found. The virtual time change parses the frozen usageEvidence input. D1 passed a fresh SQLCipher scan sequence and static ToolDetails rendering from probe values. Tool and model agreed at 100, 120, 140 and 160. Missing estimates stayed unavailable and the three distinct differences remained visible.

- **E1 (OU-COST-001).** On 2026-11-02 UTC, combine the final D1 Codex row (154 input, 6 output, zero reads and writes, scanner estimate 160 USD micros) with one granted OpenCode source. Save a grouped day via save_grouped_local_scan with 90 tokens, default TokenDetails, no models or sessions and estimated_value_micros Some(4321). local_usage_read returns the 90 and 4321. scoped_usage_evidence for combined with the selected legacy Codex ID returns 160 priced, 0 unpriced and only the 160 estimate. The combined view has 250 tokens. local_usage/scopes.rs adds grouped tools but assigns cost from legacy evidence alone. token-types.tsx therefore shows no Partial mark. Include selected grouped usage exactly once in Rust cost coverage. Expect 160 priced and 90 unpriced with both estimates available, no inferred channel or unsupported savings. Verify the separate grouped selection and exclude superseded legacy rows. Keep the input cache calculation and D1 intact.
- **Baseline.** Candidate doctor passed. Engineering verify --base d26e7f4 --run passed whitespace, hygiene and renderer build before rustfmt stopped it. The three files produce identical formatting diffs on main after removing paths and line numbers. Main 7e432bf has identical product sources to d26e7f4. Its desktop suite reproduced the same seven failures listed below, 204 passes and one ignored. Main change-based verify passed including native oracle tests. These existing failures remain open.

**Slice 5b D1 build · 21 December.** 1251a4b derives model totals and USD estimates from the same selected observations and uncovered days as tool totals. Linux x86_64 synthetic UTC SQLCipher probes kept 100 after both lower scans, raised 120 to 140 without stale estimates, preserved differences across repeated empty scans and restored pricing at 160. A separate uncovered day with a zero price gave partial tool coverage and an unknown model estimate. React static rendering of ToolDetails with synthetic props showed differences and unavailable values. No end-to-end native journeys rerun here. Doctor, native-test build, eight local_logs storage tests, frozen paths, changed-file rustfmt, whitespace, hygiene and staged secret scan passed. Engineering verify --run stopped at workspace formatting in slice3b_fixtures.rs, identity.rs and virtual_time.rs. Direct cargo test --locked -p openusage-desktop -p openusage-storage stopped after desktop (204 passed, seven failed, one ignored). Failures at provider.rs:1490,1634, workspace/monitoring_tests.rs:161,335,778, workspace/quota_tests.rs:348 and workspace/tests.rs:403. Baseline not established.

**Slice 5b independent settings review · 21 December.** Approved cd24307 against f4b1217. The eight original settings columns plus schema_v22.sql give nine. The fixture changes theme and retains the OU-MON-001 default of 300 seconds. The added integer check requires five minutes. All other assertions remain intact. Linux x86_64 synthetic UTC focused current_schema_verifiers passed, as did doctor and verify --base f4b1217 --run (whitespace, hygiene and native oracle tests). No native journeys rerun. Original freeze 018819d2d615805ea1f0ac47804337395079e591 passed against 930aedb. Build baseline a3679f6 carries the approved corrections and matches cd24307 across tests and protected paths. D1 still blocks merge.

**Slice 5b settings test owner · 21 December.** On Linux x86_64 with synthetic data in UTC, cargo test --locked --manifest-path tests/native/backup-verifier/Cargo.toml --test current_schema_verifiers reproduced line 375 (9 versus 8) on f4b1217 and passed with cd24307. Doctor completed. Engineering verify --base 699a770 --run passed whitespace, test hygiene and native oracle tests. No native journeys rerun for this test-only change. D1 still blocks merge.

**Slice 5b independent test review · 21 December.** Approved 2dd6011 and f1c0f26 under OU-BACKUP-008. Both verifiers read provider and auth_mode directly from storage using the same strings as list_profiles, retain ID ordering and exact JSON equality, and match create_profile defaults for this synthetic nonduplicate profile. Linux x86_64 synthetic UTC check on 699a770 passed both profile comparisons. Doctor, whitespace and hygiene passed. Verify --base cc483f5 --run failed in native_oracle_tests. Independently reproduced line 375 (actual 9, expected 8) with the command below. The original eight settings columns plus schema_v22.sql collection_minutes are correct under OU-MON-001 (300 seconds by default). The fixture leaves that default intact. D1 still blocks merge.


**Slice 5b test owner · 21 December.** 2dd6011 shares the seven-field profile query across checkpoint and live verifiers. Storage writes the same enum strings as list_profiles. f1c0f26 supplies the two missing expected fields for create_profile in current_schema_verifiers. The unmodified preview, checkpoint and apply journeys all passed with candidate 930aedb in its Git checkout, rebuilt candidate verifiers, Linux x86_64 UTC, Xvfb and private synthetic homes. Evidence under /tmp/ou.nrC2td/{preview,checkpoint,apply}. Doctor, whitespace, hygiene and secret scans passed. Engineering verify --base cc483f5 --run failed in native_oracle_tests. Reproduce with cargo test --locked --manifest-path tests/native/backup-verifier/Cargo.toml --test current_schema_verifiers. Before f1c0f26 the profile expectation failed at line 174. Now both profile checks pass and line 375 expects eight settings columns but finds nine. Check schema_v22.sql collection_minutes. Settings assertion unchanged. D1 still blocks merge.

**Slice 5b independent check · 21 December.** Merge blocked at `930aedb` (product `347bbd4`, base `d26e7f4`, freeze `018819d2d615805ea1f0ac47804337395079e591`). Linux x86_64 synthetic UTC run `20261221T144908Z-570750091fad` passed the native build, 12 cache-cost and 13 log-parity journeys. Frozen paths and whitespace passed. Product diff review found no inline test changes or bypass. Doctor passed. Engineering verify --base d26e7f4 --run passed hygiene and renderer build then stopped at workspace rustfmt. C2 is fixed. Only pre-existing virtual_time.rs hunks remain in changed Rust files.

- **C1 and D1 (OU-LOG-011, OU-LOG-017).** Private schema 28 SQLCipher probe, one granted Codex source, UTC, 2026-11-02, gpt-5-codex, output 6, zero writes. Use mark_log_source_scanned_with_observations for missing input and reads, save_complete_local_scan_with_evidence for ordinary input equal to total minus 6 and zero reads. Missing 100, missing 40, ordinary 40 kept 100 with one difference. Ordinary 120 then missing 140 raised usage_evidence_summary to 140 but local_usage_days stayed at 120. Ordinary 130 then two empty scans kept 140 and added one difference each for 130 and 0. Ordinary 160 recovered. Detail differences flow through source_tools into ToolDetails by inspection. **D1 blocks merge.** local_usage.rs builds models from complete days only. scopes.rs:239–290 replaces tool totals and buckets without updating models or estimates. The single model therefore shows 120 against 140, or disappears for missing-only 100. Build model totals and corresponding estimates from the same selected accepted evidence and uncovered days. Preserve missing splits and difference visibility. Verify both transitions and the rendered detail panel.
- **Confirmed test defect (OU-BACKUP-008).** Independently ran unchanged restore-preview.mjs in the candidate Git checkout with the acceptance binaries. It failed at :204 in openusage-native-checkpoint-verifier.rs:98. Expected state at :24 uses list_profiles. workspace.rs ProfileRecord always serializes provider and authMode. The verifier at :96 constructs only id, label, archived, environment and connectionState before exact equality. The live verifier at :182–185 has the same projection. This mismatch prevents checkpoint verification even for matching records. Restore correctness remains open.

**Slice 5b C1/C2 build · 21 December.** Linux synthetic UTC run `20261221T144304Z-d0a8bea28692` passed native build and all 25 journeys. SQLCipher probes kept 100 and one difference after repeated 40, preserved other days, tracked disappearances and validated snapshots. Backup inspection passed. Verify stopped at workspace formatting. Three unchanged native restore journeys run from the Git checkout failed in openusage-native-checkpoint-verifier.rs:98. Under OU-BACKUP-008 compare restore-preview.mjs:24 and :204 with the verifier at :96. Expected profile objects include provider and authMode, actual objects omit both. See branch implementation status. Frozen paths unchanged.

**Slice 5b independent check · 21 December.** Merge blocked at `d20d70b`. Linux x86_64 synthetic UTC run `20261221T142752Z-923a1cbfeb92` passed native build, 12 cache-cost and 13 log-parity journeys. Reviewed the product diff against `d26e7f4` including R1–R5 and B1–B3. Frozen paths and whitespace passed. No inline test change or bypass found. B1 and B2 look resolved by inspection. For B3 the candidate storage library priced 6 output tokens on Nov 2 and zero on Nov 3 for the same model. This verifies date filtering only. Doctor passed. Verify with --base d26e7f4 --run passed hygiene and renderer build then stopped at workspace rustfmt.

- **C1 (OU-LOG-011, R1).** In a private synthetic database grant Codex a source. Call mark_log_source_scanned_with_observations twice an hour apart for that source, UTC, gpt-5-codex, 2026-11-02, missing_input, absent input and reads, zero writes, output 6, totals 100 then 40. Repeated for Nov 3. Each time usage_evidence_summary kept 100 but local_usage_differences returned zero rows. desktop/src-tauri/src/local_logs.rs:998–1017 returns early for the entire source when any gap exists. usage_evidence.rs:665 silently skips lower totals. Record the 100 to 40 difference atomically and expose it in detail. Reconcile across ordinary and missing-input scans, including disappearing rows, without duplicate differences or lost unaffected rows.
- **C2 (R5).** Both rustfmt 1.99.1 and 1.100.1 with --edition 2024 --config skip_children=true --check report the new parse_usage_evidence signature at virtual_time.rs:155. Format that signature only. Other hunks at 324 and 331 predate the change.

**Slice 5b build fixes · 21 December.** Linux synthetic UTC run `20261221T142421Z-a6d3f0b9b9cf` passed native build and all 25 journeys. Private native probes returned 90% combined, 16 total and 6 output for the last-only copy, and 4,600 priced tokens on the pinned snapshot date versus none priced the next day with the same scanner estimate. Check snapshot date scope independently. Branch implementation status records outstanding workspace formatting and frozen roster type errors.

**Slice 5b independent recheck · 21 December.** Merge blocked at `5c2a8d1`. Linux x86_64 synthetic UTC run `20261221T141944Z-7389e5f6eed8` from main passed native build, 12 cache-cost and 13 log-parity journeys. Frozen paths, whitespace and changed Rust file formatting passed. Reviewed the product diff against `d26e7f4`. No inline test edits or bypass found. Doctor passed. Verify passed hygiene and renderer build and stopped at workspace rustfmt. Prior R1 and R4 changes look sound on inspection. Workspace Clippy and backup results remain as recorded by the builder.

- **B1 (OU-CACHE-002).** Ran the candidate’s `cacheSummary` in Bun with two tools. Both have output 6 and zero writes. One has zero input and reads with the Rust reason “No input tokens”. The other has 1 uncached and 9 reads. All tools returned that reason and null instead of 90%. Compute the selected ratio in Rust from summed counts. Only apply zero denominator to the selection. Preserve genuine missing or incompatible reasons.
- **B2 (OU-LOG-001, OU-CACHE-001, prior R2).** In a private synthetic home, copy the 16-token missing-input Codex event to archived_sessions with another rollout name and the same session ID. Keep only last_token_usage (3 cached, 6 output, 2 reasoning, 16 total). The hash-checked scanner returned 16 total and 6 output, as it did with both counters. By inspection local_logs.rs:1320–1341 deduplicates only cumulative snapshots. Last-only copies add two gaps of 10. report.rs:277 then compares 16 with 26 and rejects the scan. Match scanner deduplication for last-only events, preserve distinct repeated events and keep strict reconciliation.
- **B3 (OU-COST-001, prior R3).** Verified the pinned LiteLLM file SHA-256 and all five standard input/read/output rates. Its entries give deprecation dates and no effective starts. usage_evidence.rs:680 assigns model availability dates as price starts and extends rates indefinitely. Use supported dated price evidence and leave unsupported periods unpriced, retaining the scanner estimate. Keep the ordinary scan route and separate currencies.

**Slice 5b independent check · 21 December.** Merge blocked. Linux x86_64 synthetic UTC run `20261221T140808Z-86a1978c6101` passed native build and all 12 cache-cost journeys. Frozen paths and whitespace passed. Full diff reviewed. No inline test edits or deliberate bypass found. Currency totals stay separate and the contract rejects non-null combinedMicros. R1, R3 and R4 include separate synthetic probes of the candidate storage library. Other observations come from code review unless stated.

- **R1 (OU-LOG-011, OU-CACHE-002).** Call `replace_scan_usage_observations` twice for Codex model m on 2026-12-18, inclusive input equal to total, 10 reads, zero writes and output. For 100 then 40 tokens, `usage_evidence_summary` returned 100 at 10% then 40 at 25%. The saved day keeps 100 but scopes.rs overwrites the tool with 40. Two sources on that date also overwrite each other. Persist evidence atomically with the accepted source/day/model rows, retain higher totals and honor selected sources. Keep prior days without evidence. For evidence-only Dec 17 and 18 in one monthly bucket, bucket_keys drops day two. Aggregate both days before bucketing and compute records from daily values.
- **R2 (OU-CACHE-001–002, OU-LOG-001, OU-LOG-003).** Copy the missing-input journey's 16-token JSONL into archived_sessions under another name. On an inconsistent report the fallback sums both copies (32), including cumulative snapshots as independent events. Preserve scanner deduplication and reconciliation, and reject unrelated inconsistencies. On the ordinary path put a line over 1 MiB before a missing-reads event. Inspection stops but build_codex_observations ignores incomplete evidence and can assert measured zero. Fail closed on uncertain splits. Keep consent and cancellation checks before traversal, opens, reads and save. Full serde_json::Value parsing materializes unrelated message bodies despite the metadata-only claim. Use a narrow projection and correct the claim.
- **R3 (OU-COST-001).** Supply usageEvidence with one m observation on 2026-12-18, total 106, inclusive input 100, reads absent, writes 0, output 6, no reasoning, only output priced at USD 1000000 micros per million. Storage returned 6 priced and 0 unpriced. Account for all 100 unresolved tokens as unpriced and withhold unsupported savings. Verify a normal product route for dated pricing. The only caller supplying prices is currently virtual_time.rs and ordinary scan observations always set scanner_estimate to None. Keep original estimates accessible. SC-050 defers overrides and FX.
- **R4 (OU-CACHE-002, exact arithmetic and restore).** `compute_cache_hit_rate(Some(0), Some(u128::MAX), Some(0), None)` returned (None, None) instead of 100%. Two same-day totals MAX and 1 overflow day_totals += while the tool saturates. Reject unrepresentable aggregates consistently. A 39-digit all-nines total passes schema_v27 and read_observation turns it into zero before backup validation. Reject invalid numbers before conversion, including out-of-range IPC money. Preserve strict keys and legacy compatibility.
- **R5 (desktop lint).** After bun run build, `/usr/bin/cargo-clippy clippy --offline --locked -p openusage-desktop --no-deps --message-format short -- -D warnings` on Linux 1.100.1 reported eight errors. New issues include local_logs.rs:1123,1334 unnecessary closures, workspace/local_logs.rs:237 too many arguments and the newly unused with_accounts wrapper. Address changed code only. Check formatting of changed Rust files. Workspace fmt also reports unrelated frozen files.

**Slice 5b freeze · 21 December.** R1–R3 corrected in `d5a92e2`. Linux synthetic UTC run `20261221T134832Z-559b7a136dd4` passed native build. All 12 journeys failed before visible checks. Mixed missing reads retained 112 tokens but returned a split of 91 and 9. Four journeys still need native-test input support.

**Slice 5b independent review · 21 December.** Freeze blocked at `454ce5d`. Raw observations and dated bundled prices are suitable only through native-test setup with production normalization, persistence and pricing. Keep restart and ordinary IPC readback. Weighted rates, channel arithmetic and partial coverage are correct. SC-050 defers price overrides and FX.

- **R1 (AT-144, AT-145, lines 48–54, 71–73, 153–158).** IPC reads do not select Overview dates. A view stuck on all history passes. Select or verify a range covering both fixture days in Overview, then select Dec 18 alone through the UI. Wait for the selected range and rendered values. Require 18% then 10% for both tools and direct USD 5 then USD 3.25 for cost.
- **R2 (OU-CACHE-001–002, lines 82–101).** With missing reads, reporting all 10 input tokens as uncached passes. Require null uncached input too. Add a mixed selection using Codex [10, 9] then [90, missing]. Require retained total 112, unavailable split and rate with a visible missing-reads reason, never 9% or 90%. Check the complete day alone still gives 90%.
- **R3 (OU-COST-001, AT-145, lines 155–174).** Section-wide matches accept swapped channel amounts, omit the subscription API row and accept USD 5.99 for USD 5. Assert complete numeric values within labelled visible channel/category rows, allowing equivalent decimal formatting. Check direct EUR 1 and USD 5, each other channel including subscription and unknown EUR 0.50 and USD 3.25, and corresponding USD savings 1 and 0.75. Reject a visible combined currency total. Bind the partial USD 2 and coverage to direct and require absent or unavailable savings there.

**Slice 5b tests · 21 December.** Started at `62f3c31`. Linux synthetic UTC run `20261221T134405Z-a8e7325df817` passed native build. [All 11 journeys failed](acceptance-traceability.md#slice-5b-cache-and-cost-journeys), four at the missing native input operation. No product edits.

**Slice 5a accepted · 21 December.** Merged `slice5a-build` at `30978e0` after independent review. Linux synthetic UTC run `20261221T132519Z-5d61d06a3ff3` passed the native build and all 13 log-parity journeys. The oversized archive conflict left all 4,600 tokens Unattributed in storage and Overview.

**Slice 5a freeze · 21 December.** R1–R3 corrected in `165e5c8`. Linux synthetic UTC run `20261221T123906Z-a352aa172ffa` passed native build, daily parity, copy, fork, replay and compaction. All eight failures below remain. See [the corrected expectations](acceptance-traceability.md#slice-5a-native-log-journeys).

**Slice 5a review · 21 December.** Freeze blocked at `815d58c` after review from `90bfad9`.

- R1 (AT-07, AT-63, OU-DUP-001–002, lines 140–152). Keeping only the first activity reading returns 271 and grouping all accounts by provider passes the sources check. Add a distinct verified OpenAI identity with the same email and 113 tokens alongside the two alpha readings. Require 384 combined tokens in AT-07 and a separate one-source OpenAI group in AT-63. Keep the other-provider alpha control.
- R2 (AT-64, lines 163–167). One merged row containing both aliases and one Duplicate? passes both searches. Require two distinct visible account rows, each with its own alias and mark, for both ID cases.
- R3 (OU-LOG-027, lines 99–101). The body regex accepts “Codex” followed by a newline and “Claude Code Incomplete”, and rejects a Codex row with a status on a separate line after another field. Scope the visible mark to the Codex tool entry in both journeys, independent of line breaks.

**Slice 5a tests · 21 December.** Run `bash tests/acceptance.sh native=log-parity`. Linux synthetic UTC run `20261221T123203Z-494de622bebf` passed native build, daily parity and four Codex transformations. Eight red cases. Compressed archive and unreadable file lack Incomplete. The 30-day chart retains 4.6K beside Folder changed. Neither pair of same-email profiles has Duplicate? in Compare. The native adapter lacks verified activity, grouped sources and saved allocation results, so AT-07, AT-63 and OQ-1 cannot yet establish those outcomes. The Codex total before allocation was 19,000. After this run AT-64 was tightened to require the mark on each visible account. See [evidence and scope](acceptance-traceability.md#slice-5a-native-log-journeys).

**Slice 4 accepted · 21 December.** Independent check of `3761eea` against `b2addcc` (frozen tests from `452a3ca`) passed. No bypasses or inline tests. Only implementation status changed after `94b030f`. Cached pace and High burn use the same translated reset deadline on timer and resume. Linux synthetic UTC run `20261221T122401Z-c2f10e71d050` passed all 18 pace and 18 browser cases, native build and roster. Existing SC-048 follow-ups below remain separate.

**Independent review of 21fe812.** Full product diff from b2addcc reviewed. No inline tests or bypasses. Frozen paths and whitespace passed. Only practices and handoff changed since freeze up to base. Linux synthetic UTC evidence `20261221T120129Z-e1ac30a2fc5a` covers 294b501, followed only by implementation status. All 18 arithmetic and 18 browser cases, native build and roster passed. Exact classification before rounding and expiry on load are correct. SC-048 separate test-owner follow-up for OU-FLEET-002–003: quota_tests.rs:348 expects six saved keys but pace adds a seventh. multi-provider-accounts.spec.ts:680–703 refreshes outside the revision flow and expects alias-only row headers despite observation time and controls. The direct refresh can leave cached data unchanged. workspace-design.spec.ts:358 checks data cells, unaffected by row-header controls, and has no demonstrated defect.

**Slice 4 fix · 21 December.** Claude fixed R1–R7 in `452a3ca`. That is the freeze. No second review.

- R1: each fixed window ends at its observation plus its time left. Time left is the duration × (1 − even-pace mark). The renderer clock is fixed at `2026-10-20T00:00Z`. Codex primaries are four-hour windows, so 60% + 25 × 2 h = 110% and 80% + 10 × 2 h = 100%. Every other projection agrees with its rate and end. The two stale rows have no forecast.
- R2: Work (row 0) has a 40%-left primary and exactly 25% left on the secondary. Work (row 1) has two low windows. Low is rows 0, 1 and 6 in both directions, with count 3. Row 0 is now excluded from Nominal.
- R3: the query is `  oR `. Row 4 is now "Old work", so the status filter removes the stale row from the intersection. Each Choose accounts checkbox has the profile id as its `value`. This is a new contract item. Deselecting row 0 changes the result to row 1 only. Reset filters restores all 14 rows in order, the checkbox and the Used direction.
- R4: Paused (row 10) and Unknown span (row 13) each have a Claude `Session` window with unknown duration, at 65% and 85% left. Each value is only in its own column.
- R5: the order journey removes fast evidence from Codex and puts it on Team A and Team B. High burn is exactly those two rows, and the order stays the same.
- R6: two new cases in `slice4_pace.rs`, now 18 cases. The case with a change before the last 30 minutes requires 6000 bp/hour and 18000 bp. The slowdown case requires no projection.
- R7: the native check finds the one percentage in the projection element, decimals included. The value must be within one percentage point of the independent projection.

Red list on `452a3ca`, evidence `20261221T111449Z-d2e160254b6e`, Linux x86_64, synthetic, UTC. Native build passed.

- `slice4-pace` does not compile: `openusage_storage::pace` does not exist.
- `slice4-roster`: 0 of 18 pass. The order case now fails too, because the High burn count does not exist. The window parser rejects `pace`, so each row shows "Could not load saved quota".
- `native-roster` fails at `native_test_step setup` with `invalid_arguments`.

Test-owner notes, no block. Row 10 has the alias "Paused", so its `Paused` text check also matches the alias. `tsc` reports `saved(page, () => direction(page).selectOption(...))` in the hide journey, because `selectOption` returns `string[]`. Playwright runs the file without the type check. Correct both in a later reviewed change.

**Slice 4 review · 21 December.** Astra reviewed all 16 arithmetic cases, nine renderer journeys and the native journey at `a3e82c8`. Freeze blocked. Keep the three count readings below and the SC-050 deferrals.

- R1 (OU-FLEET-002–003, AT-152). In `tests/renderer/roster.spec.ts`, five-hour resets precede observation by days. Even with corrected dates, 60% plus 25 points/hour for half of five hours projects 122.5%, not 110%. Derive fixed ends from observation and time left. Use four hours at halfway for the 110% and 100% examples. Make every other supplied mark, rate and projection agree with its duration and end. Keep stale readings separate. A renderer rejecting expired forecasts must pass.
- R2 (OU-FLEET-002, AT-139). Low currently passes with a strict threshold or primary-only scan. Give a fresh account a non-low primary and exactly 25% left on the secondary, and give another two low windows. Assert exact deduplicated membership in both directions and update nominal exclusions.
- R3 (OU-FLEET-001, AT-139). Replace the whole-word WORK query with a padded mixed-case interior substring such as ` oR `. With provider and status still applied, deselect a matching account and assert the intersection changes, then reset and verify restored rows and direction. Equality-only search and ignoring selection must fail.
- R4 (OU-FLEET-003, AT-139). One unknown span cannot detect alignment by label. Supply two unknown windows on separate accounts with the same provider, limit ID and label but different values. Assert distinct column positions and the correct value only in each account’s own column.
- R5 (OU-FLEET-003, AT-152). The fast account and its provider already come first. Run the order journey with fast evidence on a later row in the second provider and none in the first. Assert unchanged provider and row order and exact High burn membership. Sorting fast first must fail.
- R6 (OU-FLEET-003, OU-INS-003, AT-152). In `slice4_pace.rs` all positive examples have constant slopes. Add a fixed four-hour halfway case with samples every three minutes, rising 10 points per step from 0 to 30 in the first nine minutes, then 3 per step for the last 30 minutes to 60. Require 6000 bp/hour and 18000 bp projected. Also test a greater-than-twofold slowdown with continuous coverage and require no projection. Whole-history averaging and one-sided suppression currently pass.
- R7 (AT-152). In `tests/native/roster.mjs` the whole-percent regex rejects a correct fractional display such as 119.99% and accepts unrelated suffix matches. Parse the displayed percent including decimals and compare with the independently computed projection within one percentage point.

OU-UI-005 note. The no-@ assertion has no returned email to search. It provides no evidence for local account-management email search or exclusion of an available email from Compare. Keep that coverage open in traceability. The native restart sequence and the remaining arithmetic expectations raised no further blockers.

**Slice 4 tests · 21 December.** Claude wrote the tests in `a3e82c8`. Run `bash tests/acceptance.sh slice4 native=roster`.

- `crates/openusage-storage/tests/slice4_pace.rs`: 16 cases of AT-152 arithmetic. They define `openusage_storage::pace::window_pace`, the one Rust pace calculation (SC-049). Values are in basis points. Every case is exact, so the tests set no rounding rule.
- `tests/renderer/roster.spec.ts`: 9 journeys of AT-139 with 14 accounts and synthetic IPC. They cover counts and their members, intersecting filters, separate states, Sign in, Reconnect and Retry, shared pools, unknown durations, direction, the pace display, hide, reorder, saved layout across reload and Reset layout. The file header defines the contract: an optional `pace` on each saved quota window, `load_roster_layout`, `save_roster_layout`, and the `data-roster-count`, `data-pace`, `data-even-pace`, `data-projection` and `data-pace-rate` attributes.
- `tests/native/roster.mjs`: one journey. Rust pace reaches `load_profile_quota` and the Compare view, and a layout survives a restart. It adds `windowMins`, `resetAtMs` and `{ usedPercent }` outcomes to the existing `setup` operation. It adds no new operation.
- Not in Slice 4: compact view and page cycling go to Slice 6b (SC-050 item 7). User-defined groups are deferred (SC-050 item 10). The live alert part of "stale low" stays with `historical_stale_and_disabled_crossings_never_replay_after_a_dip` in `threshold_alert_tests.rs`.
- Open readings for the review: a failed load is not counted as Missing, because OU-FLEET-002 separates failed and missing states. Counts describe the whole roster, not the current filter. Hiding an account keeps it in Active and in the provider total.

Red list on `a3e82c8`, evidence `20261221T105843Z-316c8c277f94`, Linux x86_64, synthetic, UTC. Native build passed.

- `slice4-pace` does not compile: `openusage_storage::pace` does not exist.
- `slice4-roster`: 2 of 18 pass (pace never reorders accounts, in Chromium and WebKit). 16 fail. The current window parser rejects the `pace` key, so each row shows "Could not load saved quota". The count buttons, group counts, Move buttons and Reset layout do not exist.
- `native-roster` fails at `native_test_step setup` with `invalid_arguments`, because `setup` does not accept a `{ usedPercent }` outcome.

**Slice 3 check · 21 December.** Claude accepted `slice3-build` at `5307d07` and merged it into local `main`. Freeze `c5cf7a4`.

- `bash tests/acceptance.sh --freeze c5cf7a4 --candidate slice3-build dispatch slice3a slice3b native=capabilities,adapters` passed every group: the frozen guard, R1, both CLI groups, native builds, capabilities and all ten adapter journeys. Evidence `20261221T102201Z-30184addc8e0`, Linux x86_64, synthetic, UTC.
- The product diff adds no inline tests or bypasses. The loopback transport runs only with the test clock and a test origin. Production uses the TLS client in `openusage-board`.
- Both previous findings are fixed. `next_scheduled_collection_at` dispatches adapter entries through `admitted`, and key creation queues the first read. Copilot uses the registered public client ID `Ov23liLbT0NvBuBsQEJE` and accepts only `read:user` or no scope.
- Note, no block: `next_scheduled_collection_at` calls `poll_due_device_flows`, which makes a blocking HTTP request while the worker holds the workspace lock. During a Copilot sign-in, each poll can block all IPC for up to the transport timeout. Move the poll outside the lock in a later fix.
- Not verified: live Copilot device authorization and `copilot_internal/user` with a real account (OU-AUD-006, task-queue item 7).
- In the merge, Claude ran `rustfmt` on six product files and fixed four clippy errors in the build code: the argument count lint on `official_adapter`, the unused `adapter_routes`, a nested `if` in `fetch_deepseek` and a boxed `PendingRead::Cli`. After these changes clippy passed and R1 passed again.
- Test-owner work, no block. These old tests fail on `cff7f1a`, before Slice 3, and they fail the same way after the merge:
  - `workspace-design.spec.ts:245` expects "Add OpenAI account". OU-ACCT-021 and AT-118 now offer every provider.
  - `workspace::tests::native_profile_capacity_failure_removes_only_the_new_empty_home` expects the ten-account cap that OU-CAP-001 removed.
  - Five scheduling tests expect the rules from before Slice 2b: `provider::tests::scheduled_collection_ignores_and_does_not_consume_or_extend_manual_cooldown`, `provider::tests::scheduled_collection_retains_typed_auth_identity_and_conflict_failures_without_backoff` and the `monitoring_tests` cases `busy_due_profile_does_not_starve_another_eligible_profile`, `deadlines_stagger_and_skip_missed_intervals_without_replay` and `requires_committed_runtime_login_then_saves_both_and_keeps_manual_admission_independent`.
  - `crates/openusage-cli/tests/slice3b_fixtures.rs` fails `cargo fmt --check`.
  - The test owner corrects these in a separate change that Astra reviews.

**Build fixes · 21 December.** Production dispatch and device polling landed in `792adcf`. The owner identified the existing OpenUsage OAuth registration in local build records. `89a747b` uses that public ID without requesting extra permissions. `72535bf` requests JSON on the production transport. The frozen Copilot response grants `read:user`. Live device authorization, the unscoped token and `copilot_internal/user` still need OU-AUD-006 qualification.

On `72535bf` the frozen guard, R1, both CLI groups, native builds, capabilities and all ten adapter journeys passed on Linux x86_64 with synthetic data in UTC. Evidence `20261221T101839Z-335612927277`. Plain engineering verify returned a clean-checkout plan only.

**R1 freeze · 21 December.** Claude added R1 in `940268c` and fixed its group in `c5cf7a4`. The new freeze is `c5cf7a4`. No second review.

- R1 is `desktop/src-tauri/src/workspace/tests/adapter_dispatch.rs`, wired from the protected `workspace/tests.rs`. Group `dispatch` runs it with a missing session bus, so no synthetic key reaches a keyring. The group fails unless exactly one test runs and passes.
- R1 makes the production worker calls with an injected clock: `next_scheduled_collection_at(now)`, `job.run` and `next_scheduled_wait(now)`. A private loopback server answers the DeepSeek and OpenRouter fixtures through `connections.adapter_origin`. The file header lists this seam. The fix keeps these names.
- It creates two DeepSeek key profiles together and then a queued OpenRouter profile. It asserts that DeepSeek starts are at least 2 seconds apart, that each profile reads again at its interval, and that Main saves the updated balance 95.50 CNY.
- On the unreferenced merge `96d5160` (`fda06f9` with `c5cf7a4`), `check-frozen.sh` passed. `slice3a`, `slice3b` and `dispatch-build` passed. `dispatch` failed as expected: all three profiles read only at creation, at 0 ms, and no scheduled read started within 610 s (evidence `20261221T095315Z-96d51608f673`, Linux x86_64, synthetic, UTC).
- A throwaway probe in a scratch copy showed that the test can pass. The probe dispatched adapters in `next_scheduled_collection_at` and removed the creation read. It is not in any commit.

**Astra review · 21 December.** Both corrections in `b8e4821` pass review. The OU-SRC-007 / AT-62 watch stays active and the AT-59 evidence scan remains in place. Astra asked for R1 before the freeze.

**Slice 3 check · 21 December.** Claude confirmed both suspected defects and corrected them in `b8e4821`. That commit changes only `tests/native/adapters.mjs`.

- OU-MON-002 requires a 2-second gap between starts for one provider, and `settle` advances no time. Main starts at the instant that Gone or Expired is created. Now `addProfile` advances one 2-second stagger for each other profile of the provider. The stagger stays.
- A private synthetic `config/gh/hosts.yml` under `access-watch.py`, read with Node `readFile`, gave one `open` and one `access` event. Now the AT-59 file scan skips the watched files. An app write to a watched file needs an open, so the AT-62 watch still sees it.

Results on the unreferenced merge `7e0e098` (`fda06f9` with `b8e4821`), freeze `b8e4821`, Linux x86_64, synthetic, UTC. No branch moved.

- `bash tests/check-frozen.sh b8e4821 7e0e098` passed.
- Native builds, `capabilities` and all ten `adapters` journeys passed (evidence `20261221T093347Z-7e0e098427c9`).
- `slice3a` and `slice3b` passed (evidence `20261221T093620Z-7e0e098427c9`).
- `python3 scripts/engineering.py verify` did not run. Step 4 runs it after the fixes.

Findings in the product code. The build is not accepted.

1. Production dispatch. `Entry::adapter` has no `eligibility`. In the real worker, `next_scheduled_collection_at` (`workspace/monitoring.rs:603`) takes the earliest due entry and returns `None` for an adapter entry. It does not admit the entry. Thus an adapter profile gets no scheduled read after its first read. The due entry stays the earliest, so no other profile gets a scheduled read. Only `monitoring/virtual_time.rs:329` dispatches live adapters. Outside the clock, `add_adapter_key_profile` reads at once without `admitted`, so that read skips the stagger and the interval record.
2. `COPILOT_CLIENT_ID` in `provider/adapters.rs:23` is the placeholder `openusage-github-copilot-app`. GitHub rejects an unregistered client ID. Owner action: register an OpenUsage GitHub OAuth app with device flow on, and give its client ID. A client ID is public, so it can be in source. The token check against `copilot_internal/user` still needs a real account under OU-AUD-006.

**Second build pass · 21 December.** Run from main with `bash tests/acceptance.sh --freeze 4f07e7d --candidate fda06f9 slice3a slice3b native=capabilities,adapters`. Linux x86_64, synthetic, UTC. Both CLI groups passed on `72c6118`. Native builds, capabilities and fleet passed on `a75cf3e` (evidence `20261221T092834Z-0fdc9a6d14b8`). Frozen guard and whitespace passed at `fda06f9`. The runner rejected an intermediate build script edit in `8f3d8a5`. It was restored in `72c6118`, which uses standalone Tauri permissions. No frozen test or clock was edited in this pass.

1. OU-MON-002, AT-46 and AT-141. Six key adapters and Kiro report null instead of unsupported for Gone. In tests/native/adapters.mjs:416–441, Main starts at the end of the last advance (for HTTP, retryAt plus one interval). Gone is created at that instant. addProfile calls settle with zero elapsed time, then check expects the result immediately. The provider's next legal start is 2,000 ms later. Check Expired for the same issue. Do not remove the stagger.
2. OU-SRC-007, AT-62 and AT-59. GitHub Copilot and Antigravity fail forbiddenOpens. canaryFree at tests/native/adapters.mjs:355–363 recursively reads f.dirs.config while access-watch.py watches six files there. Reproduce without the app by watching a private synthetic config/gh/hosts.yml with that script, waiting for its ready marker, then calling Node fs.promises.readFile on it. This produced both open and access. Preserve detection of app reads and the canary scan.
3. Review the first pass beyond replay. Only monitoring/virtual_time.rs calls poll_due_device_flows and dispatches scheduled live adapters. Check the normal monitoring path and the literal COPILOT_CLIENT_ID. Real accounts were not used.

**Slice 3 first build pass · 21 December.** Gemini Helium made three commits: `7e004ab`, `6d9eeb4` and `7cd2b2b`. The worktree is clean. On `7cd2b2b`, `bash tests/check-frozen.sh 4f07e7d` passed, and the product diff adds no inline tests.

Red list, Linux x86_64, synthetic, UTC:

- `slice3a` and `slice3b` passed on `7e004ab` (evidence `20261221T021145Z-8ea9f49c9026`). The two later commits change only native Rust.
- Evidence `20261221T021434Z-372dafa83352`: both native builds passed. `native=capabilities` and all ten `adapters` journeys fail.
- `capabilities` times out at "one Provider capabilities table in Settings".
- DeepSeek, Kimi and OpenRouter fail because the app does not register the `load_profile_balance` command.
- Cline, GitHub Copilot, GLM, MiniMax, Kiro and the fleet time out at the "Use PROVIDER" choice in Add account.
- Antigravity fails at `openProfileReadings` because the driver finds no element.

**Slice 3 test corrections · 21 December.** Claude corrected the six defects from Astra's review of `d54e930` in `4f07e7d`. No second review (rule 13).

1. OU-SRC-007, AT-141. `assertTrace` reads the credential in the declared scheme on each keyed request. It must be the key of a profile in the journey. GLM takes Bearer or the raw key, and GitHub takes `token` or `Bearer`. The first read of Main, Gone and Expired must send that profile's own key. In the fleet each provider has one key.
2. OU-MON-002. The fleet checks spacing at each profile's own effective interval. The longest interval still advances the clock.
3. OU-MON-002. The schedule is `interval`, `manual`, `passive` or `local_scan`. Only interval and manual adapters declare a floor. Local log adapters use `local_scan`, and the status line adapter uses `passive`. Only agy is manual (SC-049).
4. OU-FLEET-005, AT-141. An available capability must be a metric of its adapter. In 3b each metric of the valid replay must be available through the fixture's adapter.
5. OU-FLEET-006, AT-57. An unchanged reading keeps its windows, balance and quota history. The disablement check requires history first. The new empty reading `NONE` also matches a profile without a reading, so the Kimi `expired` check no longer compares `null` with an empty stamp.
6. SC-051. Qwen quota must be `not_available` with evidence `docs/srs-clarifications.md#sc-051…`. Local logs stay free.

Red list on `4f07e7d`, evidence `20261221T015826Z-2df9e67f6d94`, Linux x86_64, synthetic, UTC: unchanged from `4f8fc0a`. `slice3a` fails 6 of 6 and `slice3b` 2 of 6 because `openusage capabilities --json` exits 2. Native `capabilities` fails at the same command, and all ten `adapters` journeys fail at `native_test_step` op `adapters`. The new assertions run only after the build supplies these interfaces.

**Previous test work.**

- 3a tests: `77e44ed`. 3b tests and SC-051: `4f8fc0a`.
- `tests/contract/adapters/` has one fixture for each of nine adapters: GitHub Copilot (device flow), Kiro and Antigravity (provider CLI), OpenRouter, GLM, DeepSeek, Kimi, MiniMax and Cline (user key). Each fixture names its sources and licenses. `fake-server.mjs` is the one fake server for all providers. It routes by the Host header.
- `crates/openusage-cli/tests/slice3b_fixtures.rs` checks each fixture against `openusage capabilities --json`: route, declared hosts or command, sources, scenario rules, AT-10 windows, AT-13 sparse update and AT-59 canaries.
- `tests/native/adapters.mjs` has ten journeys: one for each HTTP adapter, `adapter-kiro`, `adapter-antigravity` and `adapter-fleet`. Its header defines the new product contract: `native_test_step` op `adapters`, `create_profile` with record provider ids, `load_profile_balance`, `load_adapter_changes`, monitoring issues and an OpenUsage User-Agent. `tests/native/fixtures/access-watch.py` reports with inotify any open of cookie stores and other tools' credentials (AT-62).
- Run `bash tests/acceptance.sh slice3a slice3b native=capabilities,adapters`.

**3b red list** on `4f8fc0a`, evidence `20261221T013828Z-bd5c2e0c2684`, Linux x86_64, synthetic, UTC. Native build and CLI build passed.

- `slice3b`: 4 of 6 cases pass. The fixtures are valid. The two record cases fail because `openusage capabilities --json` exits 2.
- `native=adapters`: all ten journeys launch the app and fail at their first step. `native_test_step` op `adapters` returns `invalid_arguments`.

### Slice 2 check · 21 December

Claude reviewed `2dc83d4` and `0b3c476` and accepts both. The fixture fields match the `load_local_logs` contract in `desktop/src/contracts.ts`. The raw SQLite commit hook returns 1 and forces rollback. `privateHomes(deleted)` requires that the homes on disk match the remaining profiles exactly, as OU-ACCT-023 requires.

On `5b4f5f7`, `bash tests/check-frozen.sh 0b3c476` passed. The trusted runner passed every group of `slice2a slice2c hook native=profiles,interval,connections` (evidence `20261221T005200Z-2cd7fca257ab`, Linux x86_64, synthetic, UTC). The hook group ran the three AT-119 tests. The product diff adds no inline tests or bypasses. The `native-test` feature gates the fixture providers and `native_test_step`. Main took the build by fast-forward.

### Slice 2 second test fix · 21 December

The owner approved both corrections in `0b3c476`. For OU-SCALE-003 and AT-137, the SQLite commit hook now registers directly on the borrowed handle and returns 1 synchronously to force rollback. For OU-ACCT-023 and AT-118, Delete History checks the exact remaining homes after active deletion and after archived deletion and restart. Archive still retains the home.

No case changed result in `bash tests/acceptance.sh slice2a native=profiles` on Linux x86_64 with synthetic data. Evidence under `.recovery/acceptance/` is in `20261221T003857Z-40d2a2b6e3dd` and `20261221T004103Z-41077a6ec3b7`. Only workflow instructions and docs changed between the starting commit `8a24000` and the baseline `472aa57`.

- Legacy seed passed. All six roster cases and legacy refusal failed. Main still uses v20, so `interrupted_upgrade` reported “no v20 upgrade attempted” in both runs.
- Chromium and WebKit together passed 2 and failed 14. Both native builds passed. Both profiles journeys stopped at AT-03 because Add account was unavailable at ten.
- The build must demonstrate rollback of a real upgrade and reach both deletion checks. Neither run tested `30edf2d`.

### Slice 2 fixture correction · 21 December

The owner approved the two `load_local_logs` fixture corrections in `2dc83d4` for Slices 2 and 4. Both now supply `state` and `lastScanAtUtc`. The clocks and assertions are unchanged.

On Linux with synthetic data in Chromium and WebKit, no case changed result between main at `4cb7055` and `2dc83d4`. The build at `30edf2d` was not tested.

- `bash tests/acceptance.sh slice2c` passed 6 and failed 14 in both runs (003033Z and 003240Z). For OU-ACCT-021, the scan now validates but main's catalog still lacks a Claude connection, so the IPC check rejects the suggestion. Overview Add still shows “Add OpenAI account” and opens no provider chooser in either browser.
- `bun run test:renderer tests/renderer/accounts.spec.ts --workers=1` passed all 10 both times.

## Steps for each slice

Use distinct threads for tests, review and build. Assign the independent check and all other roles under [rule 14](engineering-practices.md) on local main.

| Step | Thread | Does | Next |
|---|---|---|---|
| 1 Tests | Slice N tests | Writes one journey for each main user flow from the SRS. Uses unit or property tests only for arithmetic, parsers and state machines. Runs the cases and records the red list with reasons. | 2 |
| 2 Review | Slice N review | Reviews once. Records blocking findings here as R1, R2 and so on, each with the exact change. With no blocking finding, records the freeze commit. | 3, or 4 with no finding |
| 3 Fix | Slice N tests | Makes each listed change and records the freeze commit. No second review. | 4 |
| 4 Build | Slice N build | Follows the build rules below. Commits on its own branch and does not edit this section. Its reply names the Slice N tests thread. | 5 |
| 5 Check | Slice N tests | Runs `bash tests/check-frozen.sh FREEZE_SHA` and the slice groups, reviews the product diff for inline tests or bypasses, and merges the build branch into local `main`. | Slice N+1, step 1 |

- A finding blocks the freeze only for a test that fails on a correct build, a test that passes on a likely wrong build, or a broken test rule: real data, secrets, sleeps, wall clock or retries. Record other notes without a block.
- Reuse `native_test_step` and its operations. Add a test-only operation only when no journey can reach the state in another way.
- If the build reports a test defect, step 5 confirms it. The test writer fixes it in a separate commit, and the reviewer checks that commit in its thread.
- At steps 4 and 5, a thread in a worktree does the build. A thread in the main checkout does the check, and first finds the branch that holds the freeze commit and has newer commits.
- If a thread gets long, update "Next step" and launch a new thread with the same name and `next` to finish the step.

**Build rules (step 4).** Take the slice and the freeze commit from "Next step".

1. Read AGENTS.md, the red list for the slice and its rows in docs/task-queue.md. Read each SRS ID in docs/SRS.md before you change code.
2. Change product files only. Never add, edit, skip, weaken or delete a test, fixture, clock, evidence check, test command or CI file, including inline tests. tests/protected-paths lists the protected files.
3. Work one red case at a time: reproduce it, change product code, and run the affected cases through tests/acceptance.sh.
4. If a test looks wrong, do not change it. Report the SRS ID and a reproducer, and go to the next case. Build any test interface that the frozen tests define.
5. Rust owns secrets, provider sessions, processes, storage and exact arithmetic. Use synthetic data in private temporary homes only.

After three failed attempts at one fix, stop and report. The build is done when every case of the slice passes, `bash tests/check-frozen.sh FREEZE_SHA` passes and `python3 scripts/engineering.py verify` passes. Commit each part locally with exact paths and update docs/implementation-status.md. Do not push.

## Context

T0 is done except the items under "Left from T0". [Baseline 3.5](SRS.md) and the [slice table](task-queue.md#slices-for-srs-35) govern. [SC-048](srs-clarifications.md#sc-048-observe-only-scope-provider-access-and-test-ownership) records the owner decisions. Slice 1 is done. Local `main` holds all work. No push, deployment or release without owner approval.

## Slice 2 review candidates

Linux x86_64, offline synthetic fixtures, UTC. Use the trusted runner with the review commit as both revisions. Slice 2 tests are frozen at `0b3c476d1caf6fa91b2ce1b23427fdfb2a4d27ed`. Cases stay Open pending implementation and acceptance.

### 2a · `bash tests/acceptance.sh slice2a native=profiles`

- AT-02–04 and AT-137 cover OU-CAP-001–008, OU-ACCT-002 and OU-SCALE-003. CP-01 keeps the provider groups and adds an eleventh account. The native journey checks unique homes and selectable IDs across restart. J4 supplies the concurrency and archive scheduling checks. §15 resource budgets remain in Slice 7.
- Native Add and CP-01 stop at ten because Add account is disabled. Ten-account Compare passes. At 11, 14, 50 and 100 the app rejects the roster at startup before search. Accounts has no archived search. A resource error preserves the existing account and offers retry but omits the failed Add action.
- The v20 writer at `a2a4285` creates ten active accounts, an archived account, two plans, history and a local-log grant. Creation and reactivation return CapacityReached. With eleven independently seeded rows, restore preview returns ReadFailed, inspection InvalidDatabase and import InvalidBackup. No upgrade commits to interrupt, and the old reader still accepts the unchanged schema. The post-upgrade, restart and restore assertions remain blocked behind these failures.

### 2b · `bash tests/acceptance.sh native=interval`

AT-138 scheduler only, OU-MON-001–014, OU-SCALE-001 and OU-NFR-003–004. AT-02 and AT-04 share the two-slot trace. Sync remains in 8.

- Settings has no labelled provider collection interval. The existing presentation redraw setting does not control the 300-second cycle.
- Two-slot fairness, cadence and retry precedence each reach the native app but stop at the missing `native_test_step` command. These are instrumentation gaps. No timing assertion has run yet. The implementer builds the [clock contract](engineering-workflow.md#slice-2-native-clock-contract). Recheck all traces before claiming behavior, including the 50/70/250/500-second first passes.
- The existing real-time monitoring journey remains historical coverage outside this group. Do not run its wall-clock waits as a substitute.

### 2c · `bash tests/acceptance.sh slice2c hook native=connections`

AT-118 and AT-119 cover OU-ACCT-020–023, OU-SRC-007–008 and OU-AUTH-010. Run 20261220T144630Z on review commit `9cc952b`.

- Pass: the unified Add flow, CP-06, Codex sign-out, official sign-in in private homes for each provider, isolated removal, hook chaining with Undo, and the three installed-wrapper tests.
- Overview Add shows "Add OpenAI account" and opens no provider chooser.
- Overview suggests no Claude connection, because only Codex has a `providerConnection` in `crates/openusage-locallogs/sources/tools.json`.
- Refresh all updates Codex only (`profiles.tsx:361`). Claude Code and Antigravity readings stay unchanged.
- Claude Code, Gemini CLI and Antigravity profiles have no Sign out.
- A busy sign-in slot shows "Could not start Claude Code sign-in." with no reason and no next step.
- The Claude hook installs on a profile that is not signed in (`main.rs:1788` check order).
- Passive capture, key storage, memory-only keys, the separate sign-in slot, the unsupported route and the device session stop at the missing `native_test_step` command. No assertion after the setup step has run yet. The implementer builds the [clock contract](engineering-workflow.md#slice-2-native-clock-contract), which includes the `routes`, `audit`, `authorize` and `occupy` steps.
- The earlier `key-store` hang was an external stop. See R2 below.

### Claude review, 20 December 2026

Not frozen. Astra fixes R1–R7, then Claude reviews the changed cases only. Run `20261220T150043Z` on `15ffdd7` (groups `slice2a` and `slice2c`, Linux, synthetic) failed only for the reasons listed above. Claude did not run the native groups.

| ID | Part | Finding | Fix | Status |
|---|---|---|---|---|
| R1 | 2c | The `audit` step reports leaks from product code that the implementer writes. Empty lists pass. | The test checks what it can see: scan the fixture root for the key and its digest, scan a real export and backup, read the fixture Secret Service, and send key traffic to a test-owned local server with a declared and a redirect port. Detect reads of planted credential and cookie files from outside the app, or drop `foreignReads`. | Fixed in part in `tests/native/connections.mjs`. The `audit` step now gives only `sync` digests. See R8–R11. |
| R2 | 2c | One run of `key-store` hung until the group deadline. A frozen case must not hang. | Find the cause. Give each step a deadline that names the step when it fails. | Fixed in `tests/native/slice-fixture.mjs`. See the cause below. |
| R3 | 2b | AT-04 and OU-CAP-003 need scheduled work to stop when a person archives an account. Only an account archived before setup is tested. | Archive a queued account through `set_profile_archived`, settle, and check that it leaves `pending` and never starts. Reactivate it and check the same ID returns to the queue. | Fixed in `tests/native/interval.mjs`, journey `archive-queued`. |
| R4 | 2a | OU-CAP-008 has no case. | With local-log tools granted, the active account count stays the number of accounts. | Fixed in `tests/native/profiles.mjs` and `tests/acceptance.sh`. |
| R5 | 2b | The interval case requires the old value to stay after 0, 61 and 1.5. OU-MON-001 sets only the range and whole minutes. | Valid values save exactly. After invalid input, accept a kept or clamped value if it is a whole minute from 1 to 60 and the field shows it. | Fixed in `tests/native/interval.mjs`, journey `interval-setting`. |
| R6 | 2c | The sign-out cases cite no SRS ID. The SRS word is Disconnect. | Cite OU-ACCT-012, OU-ACCT-014 and OU-SEC-010 in the titles and the case map. Accept the button name Sign out or Disconnect. | Fixed in `tests/renderer/multi-provider-accounts.spec.ts` and the AT-118 row. |
| R7 | 2c | The mock `complete_profile_collection_read` returns a Codex quota for every provider. A correct build that reads Claude this way fails at 55%. | Build the mock quota from the profile's provider. | Fixed in `tests/renderer/multi-provider-accounts.spec.ts`. |

No change needed: `interrupted_upgrade` detects any commit, but `upgrade_and_restore` and `legacy::refuse` catch a missing migration. `hook-auth` checks the `claude auth status` call, which shows that the app asks the CLI and does not read credential files.

### Fixes for R1–R7, 20 December 2026

Astra fixed R1–R7 in the test files only. No product file changed. Linux x86_64, synthetic data, UTC, snapshot `aad7685`.

- **R1.** The test observes leaks itself. It scans every file under the fixture root, the bytes of a real export and a real password backup, and each item in the fixture Secret Service, for the key and its SHA-256 digest. Key traffic goes to two test-owned servers on 127.0.0.1. The declared server must get the key. After the declared server sends a 307, the redirect server must get no key and no digest. `foreignReads` is gone. The `audit` step now gives only the `sync` digests, which the test cannot observe before Slice 8.
- **R2 cause.** Evidence `20261220T144200Z` shows a `Terminated` line about 6 s after the group started. The 1200 s group timeout did not fire. The Codex session hit its spend cap, and that stop ended the run. The journey did not hang. Each launch, prepare, stop and app call now has a deadline (60 s for launch, 45 s for each call). On failure, the message names the step, for example `Deadline 45000 ms passed: native_test_step routes`.
- **R2 runs.** `native=connections` ran three times: `20261220T202846Z`, `20261220T203010Z` and `20261220T203133Z`. Each run took 83–84 s. None hung. The same ten results came each time. Limit: `key-store` still stops at the first `native_test_step` call, so its later steps run for the first time after the implementer adds the clock contract.
- **R3.** `archive-queued` archives a queued account through `set_profile_archived`, then checks that it leaves `pending` and never starts while time advances 130 s. After reactivation, the same ID is pending or starts, and the profile list shows it as not archived.
- **R4.** The `profiles` journey grants the synthetic Claude Code logs and waits for a finished scan. The account count stays 0, and stays 10 at ten accounts. The runner gives the journey the pinned scanner and checks its digest.
- **R5.** The values 1, 17 and 60 must save exactly. After 0, 61 and 1.5, the saved value must be a whole minute from 1 to 60, and the field must show it.
- **R6 and R7.** See the Status column.

**Red list, run `20261220T151421Z`** (groups `slice2a slice2c native=connections,interval,profiles`). Every failure is a product gap from the lists above:

- 2a renderer: CP-01 stops at ten because Add is disabled. Compare at 11, 14, 50 and 100 fails because the app rejects the roster at startup. Accounts has no archived search. The storage error omits the failed Add action.
- 2a storage `roster`: six roster cases and `legacy::refuse` fail for the CapacityReached, ReadFailed, InvalidDatabase and InvalidBackup reasons above.
- 2a native `profiles`: the OU-CAP-008 checks pass. The journey then stops at ten because Add account is disabled.
- 2b native `interval`: Settings has no labelled interval. `two-slots`, `archive-queued`, `cadence` and `retry-precedence` stop at the missing `native_test_step` command.
- 2c renderer: no provider chooser, no Claude suggestion, Refresh all reads Codex only, so Claude shows "Not available" and not 55%. Claude Code, Gemini CLI and Antigravity have no Sign out or Disconnect. The busy slot error gives no reason.
- 2c native `connections`: `hook-auth` installs the hook without a signed-in profile. Six journeys stop at the missing `native_test_step` command. Four journeys pass.

**Request to Claude.** Review the changed cases only: `connections.mjs` (key-store, memory-only, unsupported-route, device-session and the helpers), `interval.mjs` (interval-setting and archive-queued), the OU-CAP-008 part of `profiles.mjs`, the deadlines in `slice-fixture.mjs`, the scanner line in `acceptance.sh`, and the Disconnect and Refresh all cases in `multi-provider-accounts.spec.ts`. Record the freeze commit here if they pass.

### Claude re-review, 21 December 2026

Not frozen. Claude reviewed the diff from `8f22e4f` to `a98cb0c`. R2–R7 are fixed. R1 is fixed in part. Astra fixes R8–R11 in the test files only, then a fresh Claude session reviews the changed cases.

| ID | Part | Finding | Fix | Status |
|---|---|---|---|---|
| R8 | 2c | The backup uses authenticated encryption (OU-SEC-013) and the database uses SQLCipher. The byte scan reads ciphertext, so the test cannot find a key in the backup or the database. | Decrypt the real backup with its passphrase through a test-owned helper, as `tests/native/backup-verifier` does with `prepare_restore`. Scan each decrypted entry for the key and its digest. The entries include a plaintext database snapshot. Assert that the export and the backup exist before the scan. | Fixed in `tests/native/connections.mjs` and the new helper `tests/native/backup-verifier/src/bin/openusage-native-backup-scan.rs`. The runner sets `OPENUSAGE_BACKUP_SCANNER`. |
| R9 | 2c | The redirect check passes when no redirect occurs. No assertion shows a request at the declared port after `redirectNext`. On the fixed clock, a build that counts the OU-MON-005 cooldown from the first read disables Refresh Now, and `clicked` fails. | Advance the native clock 30 s before Refresh Now. Assert that the declared port answered with 307. Then assert that the redirect port got no key and no digest. | Fixed in `tests/native/connections.mjs`, journey `key-store`. |
| R10 | 2c | The test does not scan the app output. The driver writes the stdout and stderr of the app to the evidence log, outside the fixture root. OU-SRC-007 says that the app never logs the key. | Scan the captured output (`driver.logs`) for the key and its digest before each restart and at the end. Run `20261220T203853Z` shows that this log holds app output and no WebDriver requests. | Fixed in `tests/native/connections.mjs`, journeys `key-store`, `memory-only` and `device-session`. |
| R11 | 2c | Minor. `filesCarrying` skips each directory with the name `keyrings`, also in `memory-only`, where no store runs. `storedSecrets` skips items without attributes, so the removal check passes with a key left in such an item. | Skip only `data/keyrings` of the fixture daemon, and only while the daemon runs. Read the secret of every item, for example through `Service.GetSecrets` with a plain session. | Fixed in `tests/native/connections.mjs`. |

Checks: no product file changed. The protected list covers every changed test file. The diff adds no sleep or retry. The only new timer is the deadline in `within`. The journeys use the fixed clock and synthetic data. The case map rows for AT-03, AT-04, AT-118 and AT-138 cite the new cases.

**Red list, run `20261220T203853Z`** on `a98cb0c` (groups `slice2a slice2c native=connections,interval,profiles`, Linux x86_64, synthetic, UTC). Each failure has a reason from the red list above:

- 2a renderer: 14 failed, 2 passed. 2a storage `roster`: six roster cases and `legacy::refuse` fail.
- 2c renderer: 14 failed, 6 passed. These are 7 cases in two engines: Claude suggestion, provider chooser, Refresh all (Claude and Antigravity show "Not available"), Disconnect for Claude Code, Gemini CLI and Antigravity, and the busy slot reason. The Codex Disconnect case passes with the new OU-ACCT-014 check.
- Native `connections`: four journeys pass. `hook-auth` installs the hook without a signed-in profile. Six journeys stop at the missing `native_test_step` command. The group took 12 s. `key-store` failed at once at `native_test_step routes` and did not hang.
- Native `interval`: Settings has no labelled interval. `two-slots`, `archive-queued`, `cadence` and `retry-precedence` stop at `native_test_step setup`.
- Native `profiles`: the OU-CAP-008 checks pass. The journey then stops at ten because Add account is disabled.

Build note: the `profiles` journey needs the untracked pinned scanner `desktop/src-tauri/binaries/openusage-ccusage-x86_64-unknown-linux-gnu`. A new build worktree must build or copy it first (see the scanner pin in `packaging/ccusage-build.json`).

### Fixes for R8–R11, 21 December 2026

At the owner request, Claude fixed R8–R11 in the test files only, in commit `a62ac3e`. No product file changed. Linux x86_64, synthetic data, UTC.

- **R8.** `exportAndBackup` asserts that exactly one new export (`.json`) and one new backup (`.oubackup`) exist as regular files before the scan. The test-owned scanner `openusage-native-backup-scan` decrypts the backup with its passphrase through `prepare_restore`, splits the payload by the manifest entries and reports the needles in each entry. The journey requires a plaintext SQLite snapshot among the entries and no entry with the key or its digest.
- **R9.** The journey advances the native clock 30 s, then sets the redirect and clicks Refresh Now. The declared port must record a 307 answer. Then the redirect port must get no key and no digest.
- **R10.** `assertNoCopies` scans `driver.logs` for the key and its digest before each restart. Each key journey and `device-session` scan the output again at the end.
- **R11.** `filesCarrying` skips only `data/keyrings`, and only while the fixture daemon runs. `storedSecrets` opens a plain session and reads every item through `Service.GetSecrets` on one D-Bus connection. It fails on a locked item or a missing secret.
- **Probes outside the journey.** On a private bus with the fixture keyring, the new reader returned the secret of an item with attributes and of an item without attributes. On a synthetic archive with two entries, the scanner found the planted key in the SQLite entry only, and it refused a wrong passphrase. It left the staging directory empty.

**Red list, run `20261220T205800Z`** on `a62ac3e` (`native=connections`, Linux x86_64, synthetic, UTC). The group took about 12 s. The results match run `20261220T203853Z`:

- Pass: `official-processes`, `isolated-removal`, `hook-chain`.
- `hook-auth`: the app installs the hook on a profile that is not signed in (`main.rs:1788` check order).
- `passive-capture`, `key-store`, `memory-only`, `separate-sign-in-slot`, `unsupported-route` and `device-session` stop at the missing `native_test_step` command (`settle`, `routes` or `occupy`). The R8–R11 assertions come after that step, so they run for the first time when the implementer adds the clock contract.

**Request for review.** Claude wrote these fixes. The step 2 rule says that a writer never reviews its own tests, so a different model reviews them. Review the changed cases only: `key-store`, `memory-only` and `device-session` in `connections.mjs` with their helpers, the new scanner and the `OPENUSAGE_BACKUP_SCANNER` line in `acceptance.sh`. Record the freeze commit here if they pass.

### Step 2 re-review, 21 December 2026

**Not frozen.** Reviewed `82d0790..3171c0b`. R9 and R11 meet their Fix columns on inspection. The tests remain protected under `tests`, the AT-118 map and inventory were updated, and no product change, sleep or retry was added. The journeys use fixed UTC time, synthetic accounts, visible readings and test-owned ports.

Linux x86_64 synthetic run `20261220T210326Z` on `3171c0b` matched the red list above. All ten journeys finished. Three passed, hook-auth installed the hook without sign-in, and six stopped at missing `native_test_step` before the changed assertions. All eight trusted-runner self-tests passed.

| ID | Part | Finding | Fix | Status |
| --- | --- | --- | --- | --- |
| R12 | 2c | R8, OU-SRC-007 and OU-SEC-013. The scanner decrypts and scans each payload entry. It rejected an empty file and a missing file and detected a synthetic marker. But encrypt a schema-20 archive with only `other.sqlite` containing the 16 bytes `SQLite format 3\0`. The scanner exited 0 with `sqlite: true`, so the journey accepts it without a database. A zero-byte `records.sqlite` also exited 0, though the journey rejects that one. | Require a nonempty, readable `records.sqlite` in the scanner itself. Validate the snapshot in memory as the existing backup verifier does. Fail on a missing, empty or unreadable database. Keep scanning every entry for both needles. | Fixed in `tests/native/backup-verifier/src/bin/openusage-native-backup-scan.rs`. |
| R13 | 2c | R10, OU-SRC-007 and OU-SRC-008. In `assertNoCopies` the first output check precedes `rendererReplies` and `audit`. A key or digest logged only during `load_provider_status` escapes both checks because restart replaces the driver and its log buffer. | Retain the first driver and check its complete captured output after restart stops it, including the final calls and shutdown. Keep the end check on the new driver in all three journeys. | Fixed in `tests/native/connections.mjs`, journeys `key-store`, `memory-only` and `device-session`. |


### Fixes for R12 and R13, 21 December 2026

At the owner request, Claude fixed R12 and R13 in the test files only, in commit `c11d246`. No product file changed. Linux x86_64, synthetic data, UTC.

- **R12.** The scanner requires exactly one `records.sqlite` entry. It fails when the entry is empty. It reads the snapshot in memory as the backup verifier does, with `cipher_memory_security` and `temp_store` set to memory. Then it requires the SQLite header, `quick_check` = `ok`, a `user_version` equal to the manifest schema version and a readable `profiles` table. It still scans every entry for both needles.
- **R13.** `assertNoCopies` no longer scans the output before restart. Each of the three journeys keeps the first driver. After restart stops it, the journey waits for the driver pipes to close (deadline 10 s) and scans the complete output for both needles. The end check on the new driver stays.
- **Scanner probes.** Archives encrypted through `openusage_import::encrypt` with schema 20 gave these results. The scanner refused an archive with only `other.sqlite` that holds the 16-byte header. It also refused an empty `records.sqlite`, a header-only `records.sqlite`, a damaged `records.sqlite` and a schema mismatch. It accepted a valid snapshot and found the key in `records.sqlite` and in a second entry. The codec refuses two entries with the same name, so that case cannot occur. The staging directory stayed empty.
- **Output probe.** A stand-in process wrote a marker only when it got SIGTERM. A scan right after the signal did not see the marker. The new check waited for the pipes to close and found it.

**Red list, run `20261220T211435Z`** on `c11d246` (`native=connections`, Linux x86_64, synthetic, UTC). The group took about 12 s. The results match run `20261220T205800Z`:

- Pass: `official-processes`, `isolated-removal`, `hook-chain`.
- `hook-auth`: the app installs the hook on a profile that is not signed in (`main.rs:1788` check order).
- `passive-capture`, `key-store`, `memory-only`, `separate-sign-in-slot`, `unsupported-route` and `device-session` stop at the missing `native_test_step` command (`settle`, `routes` or `occupy`). The R8–R13 assertions come after that step, so they run for the first time when the implementer adds the clock contract.

### Step 2 freeze, 21 December 2026

**Slice 2 freeze commit is `386d0c6243d963eb220764ebab6124adadfd71aa`.** Reviewed `a5142ee..386d0c6` against OU-SRC-007, OU-SRC-008 and OU-SEC-013. R12 and R13 are closed. No new findings. The protected paths and AT-118 case map cover both changes. The diff preserves the fixed clock, synthetic fixtures and visible outcomes. It adds no product changes, sleeps or retries.

- R12 inspection confirmed the scanner rejects missing, misnamed, empty, header-only and structurally damaged snapshots and checks both needles in every entry of a valid archive. The writer recorded the encrypted archive probes above.
- R13 inspection confirmed all three journeys retain the first driver through restart and check the second driver at the end. A separate synthetic stream probe detected a late digest split across chunks, handled already closed pipes and rejected an open pipe at the 10-second deadline.
- Linux x86_64 synthetic UTC run `20261220T211753Z` completed all ten connections journeys without a hang. The same three passed. Hook installation still succeeded without sign-in. Missing `native_test_step` blocked passive capture at `settle`, separate sign-in at `occupy` and the other four at `routes`. The changed assertions still await an end-to-end run after the clock contract is implemented.

## Brief for the test sessions

**Goal.** Each of Slices 2–9 gets a deterministic acceptance suite. It fails on the current code where behavior is missing. An implementer can run it but cannot change it.

**Owner exception for Slice 2 only.** The owner assigned Astra the tests for 2a, 2b and 2c. Claude reviews them against SRS 3.5 before they freeze. This overrides the test-owner line in AGENTS.md for Slice 2 only.

**Other slices.** Claude writes the tests. Astra 6.3 medium reviews them against the SRS before they freeze. Astra 6.3 medium builds, and Claude Opus reviews the build.

**Owner rules for tests** (Audit implementation against requirements, 19 December, and Deterministic quota tests, 20 December):

- Write each test from the SRS requirement, not from the code. Read the requirement first and the implementation last.
- Journeys on the built app come first. Use property, bounded and proof checks only for pure arithmetic, parsers and state machines. No brittle unit tests, such as the old Privacy and Terms contact check.
- Assert what a person sees and what the app stores. Do not assert internal names, environment variables, thread settings, timing or DOM structure. Use accessible roles and labels. Commits `026b777` and `5beaf48` show the coupling to avoid.
- A frozen test changes only for a proven defect against the SRS, or a check that slows the loop without adding coverage.
- The test suite must get smaller and stable, not larger. Confidence per test counts, not the number of tests.

**Sessions.** Tests for a slice freeze before its implementation starts. [Steps for each slice](#steps-for-each-slice) gives the threads.

1. **T0 (done 20 December 2026).**
   - The [test inventory](test-inventory.md) marks 309 files: 197 Keep, 46 Merge, 59 Move and 7 Helper. It names 16 core journeys. No file tests a retired feature.
   - The [case map](acceptance-traceability.md#srs-35-case-map) gives each of the 144 active cases one slice part. All are Open, because no case has a frozen test of its complete oracle with a recorded pass.
   - The trusted runner `tests/acceptance.sh` and its self-test are in place. See the [workflow](engineering-workflow.md#trusted-acceptance-runner). `tests/protected-paths` is the one protected list.
   - Five inline Rust test modules moved to protected `tests.rs` files. The inventory names the slice that moves each of the other 54.
   - Renderer journeys run in UTC with the `en-US` locale. Mock-IPC fixtures start the page clock at `FIXED_NOW` from `tests/renderer/fixed-inputs.ts`.
   - Native fixture homes take `OPENUSAGE_NATIVE_FIXTURE_ROOT` for a short path and fail early when the D-Bus socket path is too long.
   - `proptest` 1.12 and `proptest-state-machine` 0.9 are dev-dependencies of storage and local logs. `cargo-mutants` 27.1 and Kani are in `.tools/test-tools/bin`. Kani uses `KANI_HOME=.tools/kani-home`, `RUSTUP_HOME=.tools/rustup-home`, `CARGO_HOME=.tools/rustup-cargo` and `.tools/rustup-cargo/bin` on `PATH`. `cargo kani --tests` checks harnesses in a `tests/proofs/` directory.
   **Left from T0:**
   - Local synthetic provider servers and provider contracts recorded from public documents. Build them in the Slice 3a session, because 3a defines the adapter contract.
   - A fixed clock for native journeys. The app has no test clock. Slice 2b defines the interface for Claude review. The implementer builds it.
   - The 30-second and 2-minute targets. Measure them on the core suite after the merges.
   - A page clock in the 20 renderer specs that still lack one. Add it when a slice session works on the spec.
2. **Steps and threads.** See [Steps for each slice](#steps-for-each-slice) at the top of this file.

**Verification layers.**

| Layer | Use for | Runs |
|---|---|---|
| Journeys on the built app | Everything a person sees and does | Fast loop, affected cases only |
| Property tests | Exact arithmetic, parsers, deduplication (idempotence, order independence) | Fast loop |
| Bounded exhaustive checks | Reset confirmation, consent, scheduler, sync and sign-in state machines | Fast loop |
| Kani proofs | Reset rule, exact token sums without overflow, pace and percentage integer arithmetic, cache hit ratio bounds | Milestone gate. Use bounded enumeration where Kani cannot model the code |
| Mutation testing | Proof that the tests catch the agreed fault set | Milestone gate, `cargo-mutants --in-diff` while fixing |

**Agreed fault set.** Each fault must fail at least one test: a double-counted observation, zero for missing quota, a reset confirmed by time alone, a replayed reset, a reading on the wrong account, a scan after revoked consent, an accepted observation lost after restart, reordered snapshots, a partial sync revision shown as complete, a deletion that touches another account, a private field in an export, a stale value that starts a live alert, an overflow, a rounding error, an inclusive cache count added twice, a collection faster than the interval, bypassed backoff, a key sent to an undeclared host, and a cookie or another tool's credential read. Seed by hand each fault that `cargo-mutants` cannot generate.

**Done for the test system.** Zero test changes by implementers. Zero retries. Zero uncontrolled wall clock in journeys. The full fault set detected. Affected checks under 30 seconds and the core deterministic suite under 2 minutes on a warm build. Measure these before the targets freeze. Resource soaks and live provider checks run outside the 2-minute suite.

**Loop for implementers.** Frozen test, reproduce the failure, change product code, run the affected checks, then independent verification and `tests/check-frozen.sh BASE_SHA`. After three failed attempts at one fix, stop and report.

**Ruled out.** TLA+. Inline tests as acceptance. Unit tests outside arithmetic, parsers and state machines. Real accounts, credential homes or other tools' logs. Network in CI. Sleeps. Weakened assertions.

**Decisions to apply (SC-048).** Observe only, so AT-140 is retired. Keys that the user creates go to the OS credential store. Cookies and another tool's credentials stay prohibited. The refresh interval is 1 to 60 minutes, default 5. Compact surfaces are Waybar, tmux, a Plasma 6 widget, a GNOME entry, a floating widget, the tray and icon-only use. The background has no web view and stays at most 30 MiB PSS. The 19 December tray measured 41.78 MiB with no web view, so this needs a separate small background process. The window stays at most 200 MiB. OpenUsage's own installed files stay at most 48 MiB. Codex is not bundled (OU-DIST-003). Credential owners follow the OU-SRC-008 table. Scheduling precedence follows OU-MON-002. OQ-1 and OQ-5 are decided. The name stays OpenUsage.

**Decisions to apply (SC-049).** Antigravity refresh runs by hand only, with no gate for agy issue 1884 (3b). Approval wait time (5c). Notification snooze and test, and preview sample states (6b). Pace state, even-pace mark and projection on every surface, each with a show or hide setting (4, 6a, 6b, 8).

**Known defects for the red list.** `desktop/src/profiles.tsx:361` refreshes Codex profiles only. The ten-profile cap remains in `accounts.tsx:193`, `profiles.rs:366` and the `schema.sql` triggers. The original CP-01 and native refusal remain historical at `a2a4285`. AT-02 retains ten as a benchmark. AT-03 requires eleven and AT-04 allows reactivation even with ten active. No code exists for Stop all sharing, project attribution, cache hit rate, MCP, generation speed or Overview card order. Reviews of 19 and 20 December also found: the Claude hook checks sign-in before install, a generic sign-in capacity error, Overview adds an OpenAI account by default, no Incomplete mark for archived logs, a second instance starts with long socket paths, a backup kept after a password mismatch (unconfirmed), and one WebKit date-input failure to classify in T0.

## What to keep

- Use the single checkout on `main`. The original 31 worktree registrations are down to one. Older agent branches include patch-equivalent and superseded changes. Do not merge them in bulk.
- The private recovery directory `.recovery/retired-20261220/final-five/` holds verified patches, the original deployment values and the local Leagues databases. The corresponding base commits have local refs under `refs/archive/reconciliation-20261220/`. Keep these files local. The size-budget linter experiment and earlier web alternatives remain in separate stashes.
- Keep the installed release, offline Cargo home and frontend bundle. Run `bun run build` before compiling Tauri if the bundle is missing or stale. Use the shared target and private synthetic homes described in the [engineering workflow](engineering-workflow.md).
- The app now exposes the existing exclusion for League standings in Website settings. The history journey selects the intended account and checks visible rows against an independently read encrypted copy.

## Evidence and limits

On Linux with synthetic data, both Rust workspaces passed formatting. All-target Clippy passed for desktop, storage, CLI, Codex and local logs. The affected consent and sync checks passed, including 14 Chromium and WebKit cases, 24 Worker cases and 10 targeted Rust checks. Native startup, persistence, backup verification and activity history passed. History covered 22 distinct readings across two pages, two isolated accounts, rejected cursors, exact values and an archived restart. Private evidence is in `.recovery/retired-20261220/acceptance-archived-history/result.json`.

The full renderer run passed 823 of 826. All three failures passed in a 48-case follow-up. Rust checks passed in stages after correcting the scanner fixture. Native startup, persistence, local log consent including cached restart and manual scan, and reset notifications passed. Physical suspend and a failed delivery during wake were not exercised. This is not full release acceptance. Live providers, hosted deployment and other operating systems remain unverified here.

**OU-LOG-022 / AT-112.** The owner confirmed there is no old workspace to recover during development. Verify that unrelated saves preserve tool choices, new tools default on and explicit opt-outs survive restart. Do not infer consent from timestamps. See [consent and evidence compatibility](srs-clarifications.md#december-20-2026--consent-and-evidence-compatibility).
