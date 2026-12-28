# Local logs crate

Reads local usage totals through OpenUsage's pinned build of `ccusage` (SRS Section 5C).

The shared catalog in `sources/tools.json` defines each tool's name, order, color, enabled state, folder variable, root mode, known roots, and report capabilities. Rust embeds this file at compile time. The renderer imports it at build time. Neither reads a catalog from the user's disk. Detection, consent, process arguments, and report selection use its enabled entries. All 18 tools are enabled (SC-036). Known gaps stay open under AT-65. The capability record attaches one local adapter per enabled entry. Provider aliases and terms supply metadata independently of registration.

## Detection

`detect` checks only whether known folders and markers exist, without opening log contents (OU-LOG-001), and deduplicates resolved canonical UTF-8 folders (OU-DUP-008).

For the process home, `detect` honors each tool's `folderVariable` and `rootMode` from `sources/tools.json` (OU-LOG-021). Environment overrides are read only when `home` is absolute, `OPENUSAGE_NATIVE_LOG_HOME` is unset, and `home` equals the absolute process home (`HOME` on Unix, `USERPROFILE` on Windows) using an in-memory path comparison so real homes are never probed for other paths. Native-test synthetic homes and explicit third-party homes never inherit operator variables.

- `comma_list` overrides split on commas, trim surrounding whitespace, skip empty entries, and treat non-UTF-8 values as a single candidate without splitting.
- `single` overrides (`goose`, `copilot`, `grok`) do not split on commas and preserve non-empty, non-whitespace-only values literally.
- Empty, whitespace-only, or comma-only values fall back to the tool's catalog default roots under `home`. Any non-empty override replaces the tool's default roots; relative paths and `~` are never expanded or resolved against the working directory.
- Antigravity and Codebuff overrides may point directly to the `conversations` or `projects` directory respectively. Other overrides must contain a catalog marker. Desktop fingerprinting uses the same marker paths.

OpenCode uses `OPENCODE_DATA_DIR` first, then `opencode` under an absolute `XDG_DATA_HOME`, then its catalog default. Copilot exporter files remain outside detection.

Goose reads `data/sessions/sessions.db` under `GOOSE_PATH_ROOT`. Without that override it checks `sessions/sessions.db` under `.local/share/goose`, `Library/Application Support/goose` and `.local/share/Block/goose`. Under `.local/share/goose`, the scanner uses `data/sessions/sessions.db` only if `sessions/sessions.db` is missing or `GOOSE_PATH_ROOT` points to that folder. It can be scanned together with the other two defaults.

## The pin

OpenUsage ships its own build of `ccusage` 20.0.48. [`packaging/ccusage-build.json`](../../packaging/ccusage-build.json) names the upstream commit and tree, the LiteLLM pricing input, the Rust toolchain, the patches in order, and the executable digest per target. The only patch so far counts Codex usage once per recorded thread (see the [review](../../docs/reviews/2026-12-17-codex-thread-identity.md)). Linux x86_64 is pinned there and in `pinned_sha256`. Other platforms stay unsupported until their build is pinned the same way.

`bun run prepare:ccusage` runs `scripts/build-ccusage.py`. It fetches the pinned commit with Git, checks the commit and tree, checks the pricing input and each patch digest, applies the patches, builds with `rustup run <toolchain>` and path remapping, checks the executable digest, and writes it to `desktop/src-tauri/binaries/openusage-ccusage-<target>`. It never runs the binary. Linux builds run inside the Rust image the pin names by digest, with Podman or Docker, because the host C compiler and startup files end up in the executable. Two builds in different folders or on different distributions give the same digest. `--native --allow-unpinned` measures a host build without staging it as pinned. `--official` stages the unmodified npm binary from `sources/ccusage-20.0.48-linux-x86_64.json` instead, which qualification tests use as their reference. `--offline` works only with `--official`.

## A run

`scan` holds one process-wide lock, checks the binary's SHA-256, then runs `ccusage daily --json --offline --by-agent --no-color --timezone <zone>` with no shell, a deadline and an output limit. `scan_sessions` runs `ccusage <tool> session --json --offline --no-color --timezone <zone>` with the same checks and limits. `scan_hours` runs `ccusage blocks --json --offline --no-color -n 1 --timezone <zone>` for Claude Code, the only tool with hours enabled in the catalog. A mismatched digest or invalid request runs nothing.

Every report also receives `--mode calculate`. For the enabled tools, estimates use token prices from the pinned offline data instead of stored charges. A zero stored charge does not make the estimate zero. An unknown model keeps its tokens and has no estimate (OU-LOG-013, OU-LOG-014). This claim does not extend to the 16 tools that remain disabled. The [source review](../../docs/reviews/2026-11-08-l1f-formats-a.md) found exceptions to `--mode calculate` in some of those tools.

A desktop legacy run reads one consented folder of one tool. The CLI uses `scan_daily_roots` for one full daily report across all detected roots of that tool. Both paths hold the same lock and validate the same paths, digest, arguments, deadline, and output limit. `HOME` and the working directory are an empty private directory, so the default folders of other tools do not exist for `ccusage`, and no user `ccusage` config is found. The environment holds only `HOME`, `NO_COLOR`, `TZ` and the folder variable from the catalog: `CLAUDE_CONFIG_DIR` for Claude Code and `CODEX_HOME` for Codex. A row of another tool rejects the run.

Before any process starts, the folder must be an absolute UTF-8 path that still equals its resolved path. Commas and trailing whitespace are refused, because ccusage can interpret them as a list of roots or another root. Spaces inside the path and Unicode names remain valid. Detection resolves links before consent; a saved root that later becomes a link to another folder fails the scan. This checks the root before launch. It does not sandbox ccusage.

## Cancellation and cleanup

`ScanCancellation` gives an owned scan one-way cancellation. The desktop uses
`scan_with_cancellation`, `scan_sessions_with_cancellation`,
`scan_hours_with_cancellation`, and `scan_grouped_with_cancellation`. Existing
methods remain available. Cancellation never replaces the consent callback.

Unix output capture uses a nonblocking socket pair. Each loop reads at most one
bounded chunk before checking cancellation and the deadline. On failure, the
runner kills only its retained child and waits at most two seconds to reap it.
`Cancelled` and `CleanupFailed` stay separate errors. A process that inherits
stdout cannot hold a reader-thread join open. The desktop checks cancellation
again before it saves a complete report.

The new process acceptance uses private Linux fixtures. Non-Unix cancellable
calls refuse before spawning. Existing non-cancellable methods remain, but
other platforms still need scanner pins and acceptance. The
[shutdown record](../../docs/reviews/2026-11-13-owned-scanner-shutdown.md) owns
native evidence and limits.

## The report

`parse_daily_by_agent` rejects unknown fields, unknown tools, invalid dates and model names, and any day whose per-model counts do not add up to its tool, day and report totals. Token counts are exact integers. Estimated value is in millionths of a dollar, and a model without a price keeps its tokens and has no estimate.

## The session report

`parse_sessions` reads the session report of Claude Code or Codex, because the two tools give different shapes ([SC-021](../../docs/srs-clarifications.md#sc-021-sessions-projects-hours-and-reasoning-from-the-pinned-ccusage)). A Claude Code session has its first and last activity and the project folder that Claude Code writes. A Codex session has only its last activity, and its reasoning count, which is a part of its output count. The parser rejects unknown fields, repeated session keys, a start after the end, and counts that do not add up to the model breakdowns and the report totals. A session with an unpriced model has no estimate.

## Codex candidate snapshot

`parse_codex_snapshot` reads the versioned Codex candidate envelope and returns
`GroupedScanResult`. It does not run a process or enable a tool. The caller owns
the pinned source zone and the runner's existing output limit.

Both sections use the original Codex-specific report shape. The parser requires
complete fields, ascending dates and session keys, valid reported times, exact
category sums, and matching section totals and model subsets. Reasoning remains
part of output. Session metadata never becomes a path to open or a project.
Unknown, missing, duplicate, invalid, excessive, or inconsistent fields reject
the complete capture.

Reported categories stay available independently of model attribution. Incomplete
model maps keep their confirmed category subsets and unavailable full totals.
Missing model attribution creates no model row. Per-model estimates stay
unavailable because the report contains no per-model cost. An unknown price
marker preserves tokens and makes the row estimate unavailable.

Every cost field must exist. Null remains unavailable. Cost decimals retain
their raw spelling until standard float parsing and the existing micros helper.
Non-numeric, non-finite, negative, and excessive values reject the capture.
All later sums and comparisons use integers. Rounded row estimates may differ
from their reported section total by at most half the row count, rounded down.
Reported grand estimates may differ by one microdollar only after all section,
category, model, and price-marker checks pass. Two or more microdollars, or
null-versus-present disagreement, reject the capture. Each returned row keeps
its own estimate. The parser returns no combined estimate across sections.

The [consumer record](../../docs/reviews/2026-11-12-codex-snapshot-consumer.md) owns the executed fixture and rounding evidence.

## Additional session reports

`parse_agent_sessions` reads focused session JSON for the sixteen additional tools. It keeps the reported session and report totals separate from model attribution. This parser does not start a process, save data, or enable a tool.

The catalog holds each report's metadata policy. Only Pi and ZCode retain activity times. Pi, Qwen, Grok, and ZCode retain reported projects. The parser omits Pi's fallback `unknown` and ZCode's fallback `ZCode`. Actual reported paths, including a folder named ZCode, stay available. Other fields remain unavailable under [SC-022](../../docs/srs-clarifications.md#sc-022-incomplete-metrics-from-the-other-local-tools). Token categories and estimates remain unavailable because the pinned report loses their presence and derivation. A model total is available only when all tokens in its enclosing session or report have model attribution. A remainder never becomes reasoning or an invented model.

The parser rejects unknown fields, invalid metadata, repeated keys, excessive counts, and totals that disagree with their rows. It accepts Qwen's null empty totals but rejects missing totals. Empty reports differ from sessions with a reported zero. All sixteen recorded fixtures and malformed-report cases exercise this boundary. Grouped storage and the process path are implemented. Duplicate qualification remains open.

## Additional period reports

`parse_agent_periods` returns independent period totals and nullable model details for the sixteen additional tools. All sixteen tools use daily reports. The scanner dates a record without a timestamp as January 1, 1970, or December 31, 1969 in a zone west of UTC. The parser never shows that date as a real day. It merges every row dated before 2000-01-01 into one `UsagePeriod::Unplaced` period and sums the totals exactly. The merged period keeps token details and the estimate unavailable. The report totals do not change. Session totals must never be added to period totals.

The daily parser checks the redundant day and tool fields, strict calendar dates, ordered days, model names, bounded counts, and report totals. An incomplete model breakdown leaves model totals unavailable within that scope. Token categories and estimates stay unavailable under SC-022. No remainder becomes reasoning, a model, or an activity time. Empty reports differ from a reported zero.

`UsagePeriod` distinguishes a scanner day from unplaced usage. One tool can have both. The caller owns the pinned zone and consented scan scope. This contract does not change storage, run a scanner, or enable a tool.

## Grouped scans

`scan_grouped_with_check` runs the sixteen additional tools. The desktop worker groups available, granted roots by tool. It checks consent and resolved paths before each report and before the save. One transaction saves the group, its root membership and the same observation timestamp on every participating source. The desktop saves a fingerprint for a complete scan only while every source still has its original grant revision and the new observation timestamp. An unchanged launch records the check time separately and keeps the scan time. A changed selection, invalid root, failed report, or failed write preserves accepted data.

The runner sorts roots and removes repeated paths. A `comma_list` adapter receives one bounded list of validated roots. The pinned [Goose](https://github.com/ccusage/ccusage/blob/8995f3b7fd7110b8f37564f7d0468acc7a7d6b20/rust/adapters/goose/src/paths.rs), [Copilot](https://github.com/ccusage/ccusage/blob/8995f3b7fd7110b8f37564f7d0468acc7a7d6b20/rust/adapters/copilot/src/paths.rs), and [Grok](https://github.com/ccusage/ccusage/blob/8995f3b7fd7110b8f37564f7d0468acc7a7d6b20/rust/adapters/grok/src/paths.rs) adapters accept one override root. For Goose scans that include a default layout on Unix the runner instead links only the granted sessions directories into the scanner's three search locations in a private temporary home. It removes that tree after each report, including on failure. These capabilities do not prove duplicate handling.

All sixteen tools require daily and session reports. Placeholder days become one unplaced record. The session report supplies separate session records. Session totals are never added to period totals. The group has one process lock, one deadline, and one combined output bound. Every process checks the binary digest and uses fixed offline arguments and an isolated private home.

Pi requires the local candidate's `pi snapshot --json --offline` command. It returns both reports from one captured entry set. `agent_snapshot.rs` checks the versioned envelope and passes each original JSON fragment to the strict parsers. This preserves duplicate-field detection. Empty reports must agree, and nonempty reports must have equal independent totals. Equal totals alone do not prove common input; the pinned candidate implementation supplies that guarantee. An unsupported command or invalid envelope fails without a fallback to separate scans. This path remains disabled in the public catalog.

The observation candidate preserves explicit zero records. Required usage without an independent total, or with missing or invalid source times, fails the scan. Optional summary records without usage add no measurement. OpenUsage keeps missing categories and estimates unavailable, including for zero totals. Nullable report times remain nullable. The [observation review](../../docs/reviews/2026-11-10-pi-observations-candidate.md) owns the producer contract and qualification scope.

The capture boundary follows [SC-025](../../docs/srs-clarifications.md#sc-025-captured-local-records-and-producer-completion). A valid complete-record prefix describes observed on-disk usage. It does not prove that the producer finished writing. Empty input has no observations. Partial records, changed reads, and unknown shapes reject the scan. The [boundary decision](../../docs/decisions/2026-11-10-pi-capture-boundary.md) corrects the earlier qualification assumption and separates the optional publication experiment from normal capture.

The common input rule applies to a new scan. Saved records may come from different accepted scans because lower values preserve prior history under OU-LOG-011. Saved session totals must not be used to reconstruct saved period totals.

The first grouped day scan pins its zone. Unplaced usage has no day of its own. Old source records keep their zones under SC-024. Claude Code and Codex keep their existing source views. Their required daily, session, and hourly reports now commit together. A failed later report cannot update an earlier report. Desktop, sharing, and CLI consumers read saved scopes without adding legacy history to grouped records.

On Linux, `codex-qualification` exposes `grouped::qualify_codex_candidate`.
It runs one `codex snapshot` command with fixed offline arguments, the checked
digest, the existing output bound, and a private home. It checks consent before
the process and after parsing. Changed resolved roots reject the result.
The normal grouped runner still rejects Codex.

The desktop feature `codex-native-qualification` uses an explicit candidate
from `OPENUSAGE_NATIVE_CODEX_SCANNER`. An absent or mismatched candidate fails
without a production fallback. One shared period policy drives grouped planning
and dispatch. The first grouped scan pins its own zone. Existing source IDs,
legacy records, and original zones stay separate under SC-024.
Ordinary Codex support keeps the production descriptor and source scans.


## The hourly report

`parse_hours` reads one-hour blocks. Each block must start and end on a whole UTC hour, in order, with counts that add up to its total. A gap must be empty and gives no row. The parser keeps no cost, because a block does not mark an unpriced model.

## Tests

`cargo test -p openusage-locallogs` covers the parser and runner with scripts. Set `OPENUSAGE_CCUSAGE_BIN` to the provisioned binary to run the real scanner against synthetic logs in private temporary homes. Claude Code input lives in `tests/fixtures/home/.claude`. Codex input lives in `tests/fixtures/codex` and becomes a private `.codex` folder only at runtime. The `.codex` exclusion and secret hooks stay intact. `tests/fixtures/ccusage-20.0.48-daily-by-agent-claude.json` is the real binary's output for the Claude Code folder alone. `ccusage-20.0.48-session-claude.json` and `ccusage-20.0.48-session-codex.json` are its session reports for each folder, and `ccusage-20.0.48-blocks-claude.json` is its hourly report for Claude Code.

The pinned-binary test also writes zero and large stored costs into its private Claude Code fixtures. Daily and session reports must keep the recorded calculated estimates, and hourly counts must stay unchanged. The native local-log consent journey checks the saved estimates with the same stored-cost cases.

The runner test uses a marker to prove that invalid paths never start a child. The pinned-binary test places populated decoy folders beside empty literal roots with commas or trailing whitespace. It checks refusal for daily, session, and hourly runs, and exact repeated results for normal spaces, Unicode, and resolved links. The native journey also replaces a saved root with a link to an unselected folder. The scan must fail, the workspace must stay ready, and saved usage must stay unchanged.

The [remaining-tool fixtures](tests/fixtures/remaining-tools/README.md) record daily and session contracts for the 16 additional tools. They supply a format baseline, not release acceptance.

The parsers require real calendar days, including leap-year rules. Session and hourly timestamps must be ASCII before byte slicing. Malformed Unicode returns a report error instead of a panic.
