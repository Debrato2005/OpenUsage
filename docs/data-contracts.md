# Data contracts

Updated: December 12, 2026. The [evidence record](reviews/2026-11-16-durable-reading-evidence.md) covers the schema-14 change. This document describes
implemented records and interfaces. [SRS Sections 12 and 17](SRS.md#17-data-contracts-and-numeric-rules)
remain normative. Planned fields stay explicit below. This document adds no API,
migration, adapter support, or acceptance result.

## Contract owners and versions

| Boundary | Canonical definition | Current version or result |
|---|---|---|
| Encrypted application records | [Storage migrations](../crates/openusage-storage/src/lib.rs) and `schema.sql` through `schema_v15.sql` beside it | Database schema 15, SQLCipher with WAL |
| Rust to renderer | [Commands, result types, and validators](../desktop/src/contracts.ts) | Typed commands and results. No single version covers every command |
| CLI JSON | [CLI output contract](../crates/openusage-cli/README.md#output) | `schemaVersion: 2` |
| Shared leaderboard upload | [Shared projection](#shared-leaderboard-upload) and [CLI preview contract](../crates/openusage-cli/README.md#offline-leaderboard-preview) | Exact prospective `/v1/sync` body. It is not wrapped in CLI schema 2 |
| Private sync snapshot | [Snapshot contract](#private-sync-snapshot) and [native Rust writer](../crates/openusage-storage/src/private_sync.rs) | Snapshot and envelope version 1 |
| Leaderboard HTTP transport | [Client types](../crates/openusage-board/src/protocol.rs) and [service API](../website/leaderboard/README.md#api) | V1 numeric wire values. Approved uploads retain their exact bytes. Rank counts reject values above the safe integer limit. Missing estimates remain null |
| Leaderboard credential vault, added November 15 | [Vault contract](../crates/openusage-keys/README.md#leaderboard-credential-storage) and [enrollment format](../crates/openusage-board/README.md#enrollment-credential-format) | Pending and active version 1 records inside the opaque OS slot. The [session contract](../crates/openusage-board/README.md#serialized-enrollment) owns recovery and origin binding |
| Fresh departure and local forgetting | [Recovery contract](../crates/openusage-cli/README.md#departure-recovery-and-local-forgetting) and [service API](../website/leaderboard/README.md#api) | Fresh departure requires an explicit nullable token witness. CLI schema 2 reports confirmed remote state separately from local credential state. Login and device ID are not ownership proof |
| Complete local enrollment erasure | [Vault erasure contract](../crates/openusage-keys/README.md#complete-local-credential-erasure) | The existing local-deletion intent stays version 1. It contains no leaderboard token or payload. A failed erasure retains the intent for explicit resume |
| Complete application export | [Writer](../crates/openusage-storage/src/application_export.rs) | `format: openusage.application-records`, `formatVersion: 1`, `schemaVersion: 14` |
| Selected reading exports | [Record columns](../crates/openusage-storage/src/readings_export.rs) and [file writer](../desktop/src-tauri/src/readings_export.rs) | JSON uses `schemaVersion: 2`. Latest, quota-history, and activity-history selections stay distinct |
| Encrypted backup | [Archive codec](../crates/openusage-import/src/lib.rs) and [backup validation](../crates/openusage-storage/src/backup_validation.rs) | Archive format 1, with a separate database schema version |

A database schema number does not version CLI JSON or an export format.
Field declarations and limits stay in their linked source. Consumers must use
those definitions rather than infer a field from a label or another route.
The [architecture](architecture.md) owns process, storage, and IPC boundaries.

## Settings exchange contract

The commands are load_leaderboard, refresh_leaderboard, begin_leaderboard,
cancel_leaderboard, confirm_leaderboard_sync, and open_leaderboard_login_page.
All reject unknown arguments. Actions require explicit confirmation.
Sync accepts 1 through 366 days and defaults to 30 days.
Other actions reject day selection.
Operation IDs are random UUIDs. The browser and confirmation commands require the current operation ID.

The view separates current enrollment metadata from the last operation receipt.
A failed inspection keeps a confirmed receipt and adds a separate status issue.
Enrollment can be unchecked, absent, pending, joined, invalid, or unavailable.
An unavailable credential store never means no enrollment.
Only joined metadata supplies a current login.
Receipts distinguish confirmed success, cancellation, failure before public dispatch, confirmed partial results, and unknown public effects.
Accepted row counts cross IPC as decimal strings.

The renderer checks the exact upload whitelist, canonical JSON, row keys, dates, known tools, bounds, and null estimates.
A token type that the tool does not report is absent from the row. The total covers the types that are present.
Rust owns arithmetic and service validation.
The preview is the sole exception to ordinary decimal-string count fields because it displays the exact v1 numeric wire body.


## Own-rank exchange

The command load_leaderboard_rank accepts only period, metric, and an optional board flag.
Periods are 7d, 30d, and all. Metrics are tokens and value.
The response includes Self-reported, the selected period and metric, the snapshot time, eligible participant count, and an optional entry.
The entry contains rank, public login, total tokens, nullable estimated value in USD millionths, active days, and last active.
Active days is a decimal count of at least 1. Last active is a valid YYYY-MM-DD date.
With the board flag, the response also holds the public top 100 as rows of the same form, in rank order without gaps. A null board means that the service gave no valid one.
The response also holds the field. The field is a list of bins with decimal-string low, high, and count. A bin covers low up to, but not including, high. Bins sort, touch, and start and end on a non-empty bin. The field has no login and no per-person total. A null field means that the service gave no field.
The service refuses a response with a bad row or a bad field. Rust passes only a checked response to the renderer.
Counts cross IPC as canonical decimal strings within the existing v1 safe-integer limit.
The snapshot time uses canonical UTC milliseconds.
A missing entry is Not available. A missing estimate stays null, and a measured zero remains zero.
The renderer rejects private fields, invalid counts, and mismatched selections.
The service owns eligibility and ordering. The desktop adds no filter or rank calculation.


## Meaning of identifiers and provenance

The [draft identity contract](identity-contract.md) owns identity policy,
reassociation, duplicate limits, and the pending approval and live-test gates.
The record fields below remain the current implemented contract.

A profile UUID identifies one local profile. Its managed home reference identifies
the approved environment. A binding UUID identifies one accepted association with
that environment and descriptive account evidence. A collection-run UUID identifies
one accepted method result. These identifiers are not verified provider identity.

[ProfileBinding and reading inputs](../crates/openusage-storage/src/activity.rs)
carry the profile, home, binding, source kind, provider version, and times.
The coordinator retains executable approval, request, generation, and physical-home
checks through acceptance. Renderer approval IDs and request IDs authorize a
specific operation. They do not replace the stored binding or collection-run IDs.
Home references and storage revisions for profile removal stay in Rust.
The [profile-removal boundary](architecture.md#profile-removal) owns their lifetime.

Accepted provider quota and activity readings have provisional identity and
`verifiedIdentityKey: null`.
Email and plan describe the association. Neither establishes a stable identity.
`official_artifact` and `test_fixture` classify the executable source. They do not
prove compatible scope, complete coverage, distinct accounts, or verified totals.
Current quota and activity scopes explicitly retain unknown application scope.

The [collection writer](../crates/openusage-storage/src/collection.rs) can accept
quota, activity, or both supported methods in one transaction. Two accepted methods
keep distinct run IDs and matching association and source metadata. A missing
capability preserves its previous accepted state unless approved reassociation
clears it. A failed or cancelled collection cannot publish half of a supported pair.

## Reading evidence

[Evidence inputs and lookup](../crates/openusage-storage/src/reading_evidence.rs) belong to Rust.
Every new activity or quota method acceptance requires evidence with matching run, method, profile, binding, provider version, origin, and observation time.
This includes the delayed, non-live acceptance routes.
A combined collection commits one record per accepted method in the same transaction.
Replayed run IDs and malformed or mismatched evidence fail without retained writes.

Three versions have different meanings: the Codex provider version, the adapter revision, and the response projection version.
The current adapter ID is `codex_app_server`, adapter revision is 1, and response projection version is 1.
The adapter revision changes when its parser or checks change.
Evidence records the method observation time from its parent collection run.
The fixed parser checks are `rpc_envelope`, `request_id`, and `response_fields`, each `passed`.
The comparison result is `not_performed`. No independent comparison is implied.

Source level and reading status are `official` for the existing official Codex interface.
The separate executable origin remains `official_artifact` or `test_fixture`.
A synthetic fixture does not establish real-provider qualification or verified identity.
The provisional account association remains separate from response evidence.

Evidence stores lowercase hexadecimal SHA-256 hashes for the redacted response and format fingerprint.
The [producer contract](../crates/openusage-codex/README.md#response-evidence-producer) owns projection and privacy rules.
Unused-field metadata contains positive counts at nine fixed schema locations, without names or values.
The record contains no email, home path, account description, prompt, code, token, or cookie.
SQL rejects updates after insertion. Explicit record deletion follows the existing collection-run cascade.

Trusted migration marks preexisting method runs in `reading_evidence_legacy`.
It invents no historical hashes, checks, adapter revisions, comparisons, or status records.
Lookup returns `LegacyGap` for a marker, `None` for an unknown or mismatched target, and an error for unexplained or conflicting absence.
Complete records and markers cannot coexist for one run.
Schema-14 snapshot checks require exactly one of them for every collection run.
The [SC-031 decision](srs-clarifications.md#sc-031-evidence-for-historical-readings) requires complete evidence for historical readings at first release. A migration marker records incomplete evidence.
The explicit [CLI check](../crates/openusage-cli/README.md#output) validates and counts saved activity and quota evidence in one read-only snapshot. The counts include archived profiles. Invalid records return a read error.

Encrypted backup validation supports schemas 1 through 14.
Trusted normalization preserves old values and adds only the migration markers.
Restore, checkpoints, and complete application export preserve the two evidence tables.
Selected reading exports and desktop quota and activity reads carry saved audit metadata.

## Evidence access

The Rust lookup accepts one `ReadingEvidenceTarget`: profile UUID, method, and run UUID.
One SQL snapshot requires all three to match.
A wrong target returns no record. Malformed identifiers and corrupt evidence remain errors.
The read changes no stored record and requires no provider approval or request.

The command `load_profile_reading_evidence` accepts only `profileId`, `runId`, and `method`.
Methods are `activity` and `quota`.
The workspace must be unlocked and the profile must exist. Archived profiles remain readable.
A complete response contains `profileId`, `availability: "complete"`, and the validated record.
A historical response contains only `profileId`, `availability: "legacy_gap"`, `runId`, and `method`.
An unavailable target returns null. A failed read never becomes a historical gap.

The renderer rejects extra fields and binds each response to the requested profile, method, and run.
It checks hashes, canonical dates, numeric versions, fixed checks, known locations, and count bounds.
Evidence dates use positive Gregorian years, as Rust storage requires.
The Overview activity and quota panels load evidence only after Show.
Their cache also binds provider version, origin, and observation time.
A late or mismatched response cannot replace another selection. Evidence failure preserves the displayed metric.

Normal cards remain unchanged. The existing panel shows status, source level, adapter revision, projection version, hashes, checks, comparison, and unused-field counts.
A historical gap shows no invented status or hashes.
The saved-reading contract below covers current values and history.
Other evidence clients and all-status alerts remain open.

## Exact values, missing values, and units

| Value | Contract |
|---|---|
| Provider counts and summary durations | Canonical nonnegative decimal strings. [Storage validation](../crates/openusage-storage/src/activity.rs) accepts values through `i64::MAX` |
| Local record counts and estimates | Grouped records use bounded `u64` values. [Grouped validation](../crates/openusage-storage/src/local_periods.rs) currently caps each metric at `1_000_000_000_000_000` |
| Local totals across periods | [Shared projections](../crates/openusage-storage/src/local_usage_read.rs) use `u128` and cross IPC as decimal strings |
| Quota percentage | Current storage uses an integer from 0 through 100. Derived remaining percentage is `100 - usedPercent` |
| Subscription price | [Rust parses](../crates/openusage-storage/src/subscriptions.rs) decimal major units into exact minor units using the stored currency scale. No floating-point rounding |
| Local API-price estimate | Integer millionths of USD. It is an estimate, separate from subscription money and provider credits |
| Provider dates | Original valid Gregorian `YYYY-MM-DD`, without timezone conversion |
| Observation times | UTC timestamps identify when a result was observed. They do not replace missing activity times |
| Reset deadlines | Unix seconds in quota windows. Assessments use UTC timestamps. Elapsed time alone does not confirm reset |

For example, `"9007199254740993"` remains exact across the renderer boundary.
Do not convert an exact count into a JavaScript `number` before summing it.
For USD at scale 2, subscription price `"0.10"` has `amountMinor: "10"`.
A local estimate of `"100000"` microdollars also displays as USD 0.10, but has
a different meaning. Display rounding never changes the saved source value.

A reported zero is a measurement. An absent value stays `null` or the route's
explicit unavailable state. An empty selected range is not a zero observation.
An unavailable component makes its aggregate unavailable. Independent reported
totals do not become the sum of incomplete model or token details.
[SC-022](srs-clarifications.md#sc-022-incomplete-metrics-from-the-other-local-tools)
owns the missing-metric reading.

## Provider quota and activity

[Quota types](../crates/openusage-storage/src/quota.rs) separate limit identity,
optional primary and secondary windows, reset credits, and optional credit details.
A missing window is `null`. A missing deadline remains unknown. Saved quota adds
the local reset assessment: `expected`, `due`, `unconfirmed`, or `confirmed`.
[Reset assessment](../crates/openusage-storage/src/quota_resets.rs) requires its
recorded conditions. A timer reaching zero does not create a confirmed generation.

[Activity types](../crates/openusage-storage/src/activity.rs) separate the summary,
the latest daily-response state, current days, and accepted daily history.
`dailyState` is `unavailable`, `empty`, or `returned`. Saved current days can remain
when a newer response supplies no daily rows. Each retained day keeps its own
observation and provenance. Daily rows replace the accepted value for that date.
Repeated snapshots do not add the same day again.

Desktop freshness is `unknown`, `fresh`, or `stale`. Saved connection state and
clock freshness describe different facts. A current-looking number does not
prove the account remains connected. The [CLI contract](../crates/openusage-cli/README.md)
owns its distinct `current`, `stale`, and `unknown` clock rules.

Overview activity summaries use their saved activity source, version, observation, and freshness.
Quota and reset-credit details use saved quota metadata. Missing activity never borrows quota provenance.

`load_profile_quota` and `load_profile_activity` return null when the profile has no saved reading.
A saved reading includes an `audit` object. Complete evidence supplies
`availability: "complete"`, `readingStatus: "official"`, and `sourceLevel: "official"`.
A trusted historical marker supplies only `availability: "legacy_gap"`.
Corrupt evidence fails the read. The compact object carries no response hashes or check details.

Each saved activity day includes its own binding ID, collection run ID, provider version,
executable origin, observation time, and audit object. The current summary and daily rows
use one storage snapshot. The renderer checks that rows from the same run agree on their context.

The quota and activity history commands return the same compact `audit` object on each
entry. Every page keeps the selected profile, original binding, and existing cursor order.
An unexplained evidence gap fails the page. History shows the audit fields in snapshot details.

The [CLI output contract](../crates/openusage-cli/README.md#output) uses the same audit object for saved quota.

Individual activity and the explicitly Unverified profile sum stay separate.
Verified combined totals remain unavailable without approved identity and scope.
[SC-010](srs-clarifications.md#sc-010-approved-unverified-selected-profile-activity)
owns the allowed profile-sum reading. A profile sum does not become account proof.

## Local usage and subscriptions

[LocalUsageRead](../crates/openusage-storage/src/local_usage_read.rs) keeps grouped
periods, unplaced records, and legacy folder history separate. Dated grouped
periods use their saved timezone. Unplaced periods and untimed sessions stay
outside date filters. A scan time never invents an activity date.

The independent period total remains separate from model subtotals and sessions.
Input, output, cache-write, cache-read, reasoning, project, activity times, and
estimates can be missing. Reasoning is part of output where the source defines
it that way. It must not be added again as another independent token class.
The [local logs contract](../crates/openusage-locallogs/README.md#grouped-scans)
owns source policies, report requirements, scanner pins, and qualification limits.

A lower scan records a difference and keeps accepted usage. Retained records keep
their original scan provenance. Latest scan metadata stays separate.
[SC-024](srs-clarifications.md#sc-024-legacy-local-usage-during-grouped-migration)
prevents silent replacement or combination of legacy folder totals.
Only Claude Code and Codex are enabled. Candidate contracts do not enable tools.

`LocalLogsView` optionally returns `connections`, with one tool and one declared connection in each entry.
Rust requires current detection and saved consent. Empty suggestions omit the field. Legacy responses without it remain valid.
The renderer rejects undeclared, duplicate, absent, or unconsented suggestions.

A connection suggestion describes a supported flow. It proves no account identity, profile association, or quota reading.
Overview reuses its existing account control to open the unselected account manager.
Profile creation and sign-in retain their existing explicit actions.
The tool detail panel shows unsupported quota connections as Unsupported.

Subscriptions are profile-owned, user-confirmed local terms. `price: null` is
unknown. A supplied zero price is free. `amountMinor`, `currencyScale`, dates, renewal
choice, and an opaque revision preserve those terms. They are not provider bills,
payments, exchange-rate conversions, or proof of a subscription cancellation.

## Record catalog

The following groups cover the 45 tables in schema 15. The migrations own columns,
constraints, indexes, and foreign keys. Table membership does not imply shared
identity or permission to combine metrics.

| Family | Tables |
|---|---|
| Workspace and association | `settings`, `profiles`, `accounts`, `profile_identity_events`, `profile_bindings` |
| Provider records | `collection_runs`, `activity_summaries`, `current_activity`, `current_activity_days`, `activity_day_history`, `quota_snapshots`, `quota_limits`, `credit_snapshots`, `current_quota_readings`, `current_quota`, `quota_reset_assessments` |
| Reading evidence | `reading_evidence`, `reading_evidence_legacy` |
| Local usage | `log_sources`, `local_usage_days`, `local_usage_differences`, `local_usage_sessions`, `local_usage_hours`, `local_usage_scopes`, `local_usage_scans`, `local_usage_scan_roots`, `local_usage_records`, `local_usage_record_models`, `local_usage_scan_differences` |
| Subscription terms | `subscriptions` |
| Desktop private sync | `private_sync_state`. This table holds native-only state and has no rows in backups or checkpoints |
| Alerts and delivery | `alert_events`, `notification_event_ids`, `reset_alert_preferences`, `reset_alert_overrides`, `reset_notification_outbox`, `reset_notification_receipts`, `threshold_alert_preferences`, `threshold_alert_overrides`, `threshold_alert_events`, `operational_alert_preferences`, `operational_alert_overrides`, `operational_alert_events`, `operational_alert_outcomes`, `operational_alert_state` |

Current projections and historical snapshots have different purposes. Alert
history, queued delivery, submission receipts, and operational incident state also
have different lifetimes. The [removal contract](architecture.md#profile-removal)
defines which profile-owned rows disappear and which delivery controls remain.
Logical deletion makes no physical-erasure promise. Earlier backups can restore
removed history through the separate restore flow.

## Exports, backups, and privacy

Selected reading exports have explicit scope and identifier consent. Latest
readings and history routes are distinct. History has binding and run ID columns.
Identifier consent controls their values.
The source column lists own exact field order. Exact values remain strings.
JSON uses `null` and CSV uses an empty cell for a missing value. The selected provider export uses `status: available`
or `status: unavailable` for a metric value. The separate `reading_status` field carries the saved SRS reading status when evidence is complete. Unsafe formula-like CSV text is refused.

## Selected reading audit fields

Selected reading JSON uses schema version 2.
Latest readings, quota history, and activity history keep their existing scope and identifier consent.
CSV appends the same eleven columns after each route's original columns.
Metric `status` remains `available` or `unavailable`.
It describes the metric value, not the reading status.

| Field | Meaning |
|---|---|
| `evidence_availability` | `complete`, trusted `legacy_gap`, or `not_available` for an absent reading |
| `reading_status`, `source_level` | Saved status and adapter source level when complete |
| `adapter_id`, `adapter_revision`, `projection_version` | Saved adapter and projection metadata |
| `redacted_response_hash`, `format_fingerprint` | Saved lowercase SHA-256 digests |
| `check_results`, `unused_fields` | Canonical JSON text within a scalar cell |
| `comparison_result` | Saved comparison result |

All scalar values remain strings. JSON uses null for an absent field, and CSV uses an empty cell.
Complete evidence can accompany an unavailable metric.
Historical gaps supply no invented status, source level, adapter, hash, checks, or comparison.
Absent readings supply no audit values beyond their availability.
An unexplained gap, wrong target, or corrupt evidence refuses the complete export.
The existing strict evidence reader runs inside the export's deferred transaction.
Profile metadata, values, and evidence share one WAL snapshot.
Retained daily values keep their own observation's evidence.

The audit cells add no raw response, private field name, credential, email, code, prompt, or path.
Existing source-kind fields keep synthetic fixture provenance explicit.
Run and binding references retain the route's existing alias and identifier-consent rules.
No new identifier field accompanies audit metadata.
Historical acceptance under SC-031 and real-provider qualification remain open.


The complete application export streams one validated database snapshot. Every
SQLite integer, including a flag or scale, becomes a decimal string. TEXT remains
a string, and SQL NULL becomes JSON null. Table column metadata preserves the
declared storage type. Do not apply this encoding to typed IPC booleans or numbers.
The export includes saved descriptions, local provenance, subscription terms,
and retained journals. It is not an anonymized reading export or a restore command.
It contains no provider credential home or external log file.

The encrypted backup codec authenticates its archive header, manifest, and frames.
Its separate schema field identifies the database version. The app validates
schema, ownership, paths, and approved restore intent before replacing records.
[Architecture](architecture.md) and the [threat model](threat-model.md) own these
boundaries. Credentials, provider authentication sessions, browser cookies, and auth-file contents
never become application database records or renderer responses.

## Local share images

The [share commands](../desktop/src-tauri/src/share.rs) accept an optional
`range`: `year`, `7d`, `30d`, `90d`, or `month`. Omission preserves the 365-day view.
Wrapped and Fingerprint accept shorter ranges. Rust selects dates in the saved source
zone before it reads and aggregates history. A calendar month means its first
day through the current source day.

Wrapped returns exact decimal token and estimate values in `details`, with
dates, zone, saved/missing day counts, and estimate coverage. No-data returns
null values, not measured zero. The landscape receipt retains the Estimated label and
an Incomplete mark when only part of saved usage has an estimate. Provider
identifiers, paths, project names, and account labels do not enter images.
The [typed renderer contract](../desktop/src/contracts.ts) owns validation.

Only Wrapped with `layout: "portrait"` accepts these optional fields on preview
and save. A missing field uses its default. Unknown values, explicit null,
non-boolean toggles and these fields on any other image or layout are rejected
before workspace access.

| Field | Values | Default |
|---|---|---|
| `style` | `orbit`, `signal` (Stripes), `grid` | `orbit` |
| `palette` | `original`, `cool`, `warm` | `original` |
| `showTokens` | Boolean | `true` |
| `showStreak` | Boolean | `true` |

The 540 × 960 SVG and 1080 × 1920 PNG show the selected dates and active
days, with optional longest streak, compact token total and branding. Hidden
figures affect neither the artwork nor its description. No daily sequence,
model name, estimate or exact-count breakdown enters the art or alt text.

On save the renderer returns the preview fingerprint. Portrait requires it.
It binds the effective style, palette and toggles, SVG bytes, source scope,
dates, time zone, exact totals, streak and coverage from the local preview.
Explicit defaults and omitted fields are equivalent. Changes require a fresh
preview even if a figure is hidden or its rounded display is identical. A
mismatch writes nothing. Preview does not upload or publish.

Fingerprint v1 uses 16 radial levels, scaled to the largest saved day. Each level takes the catalog tint of the tool at its midpoint in cumulative catalog order. Zero is a solid neutral square and missing is a hollow square. No label other than counts, dates and optional branding is serialized. Saving PNG uses a 1920 × 1920 raster of the local 960 × 960 SVG.

## Private sync snapshot

A snapshot that fits one packet uses envelope format 1. A larger one uses [format 2](#multipart-snapshot), so the desktop never shortens the history to fit (OU-SCALE-002). The writer, the Worker and the browser reader support both formats. Local tests cover them on Linux. The hosted service is not qualified.

The native writer projects selected saved quota, activity, subscription terms, and local usage into UTF-8 JSON. It accepts a capture time, display zone, and nonzero revision. The JSON contains a separate observation time for each reading that has one. It preserves pinned log zones, the selected date range, unplaced periods, and retained coverage. Grouped and legacy scopes stay separate. Exact counts, estimates, durations, prices in minor units, and revisions use decimal strings. Unknown values stay `null`. Percentages, schema numbers, and currency scales use bounded JSON numbers. [Projection](../crates/openusage-storage/src/private_sync/projection.rs)

The native caller supplies random sync IDs and explicitly selected aliases. The projection checks account ownership against local IDs without including those IDs in the snapshot. It omits local labels, folders, session records, project names, and evidence identifiers. Quota limits use ordinals within a snapshot. Provider free text and user-entered subscription labels stay local. A model with a path or address separator has a null label. The calling workflow must check consent for every source in a grouped scan and read the approved inputs together before projection. The desktop builder (`Storage::queue_private_sync_snapshot`) sends every active account and every tool with granted log consent. It derives each account and legacy source ID from SHA-256 over the snapshot key and the local ID, so IDs stay stable within one key epoch. It sends the last 365 local days.

The binary envelope uses these fields in order. Integers use unsigned big-endian bytes.

| Field | Bytes |
|---|---:|
| ASCII `OUSN` | 4 |
| Envelope format `1` | 1 |
| Desktop key epoch | 8 |
| Snapshot revision | 8 |
| JSON schema version `1` | 1 |
| Random nonce | 12 |
| Ciphertext | Variable |
| Authentication tag | 16 |

The desktop encrypts with its 256-bit key for the current epoch. The additional authenticated data is the first 22 header bytes followed by the 16 network-order bytes of the desktop UUID. The next 12 bytes are the random nonce. Give the ciphertext and tag together to Web Crypto. [Rust envelope](../crates/openusage-storage/src/private_sync.rs) · [Shared test vector](../website/private-sync/test/fixtures/snapshot-v1.json)

Before encryption, the writer places the gzip member length in four bytes, appends the member, and pads with zeros to a multiple of 4 KiB. The packet cap is 1 MiB. The writer caps decoded JSON at 16 MiB. The browser must verify the tag before it reads the length or decompresses. It must enforce the same decoded size cap. The queue must reuse the sealed bytes on retry. [Snapshot store](../website/private-sync/README.md) · [Architecture clarification](srs-clarifications.md#sc-034-private-sync-architecture)

#### Multipart snapshot

The writer seals 2 to 16 parts when the padded body does not fit one packet. The body has the same layout as in format 1, split at multiples of 4 KiB. Each part is at most 1 MiB and has its own nonce and tag. Its header holds these fields before the nonce:

| Field | Bytes |
|---|---:|
| ASCII `OUSN` | 4 |
| Envelope format `2` | 1 |
| Desktop key epoch | 8 |
| Snapshot revision | 8 |
| JSON schema version `1` | 1 |
| Part index, from zero | 2 |
| Part count | 2 |
| Random snapshot ID, not zero | 32 |

The additional authenticated data is the 58 header bytes followed by the 16 bytes of the desktop UUID. The Worker stages parts in any order and commits the revision only when it has all of them. The browser reads the manifest, then every part of that revision. It opens a snapshot only if the epoch, revision, index, count and snapshot ID of every part match the manifest and every tag is valid. Otherwise it keeps the previous complete view. [Browser reader](../apps/web/src/snapshot.ts)

### Refresh proof

A website Refresh carries a proof that a linked browser made it (OU-SYNC-018). The proof is 36 bytes, sent as 48 base64url characters without padding.

| Field | Bytes |
|---|---:|
| Random nonce | 12 |
| Encrypted request time, Unix milliseconds as a big-endian integer | 8 |
| Authentication tag | 16 |

The browser seals it with AES-256-GCM and the key of its current session and epoch. The additional authenticated data is ASCII `OURR`, the byte `1`, the key epoch in 8 big-endian bytes and the 16 bytes of the desktop UUID. The desktop runs a request only when its current key opens the proof, the time is within 10 minutes of its own clock, and it did not accept that nonce before. It saves the nonce before it runs. It keeps the last 256 nonces of an epoch, which is over two hours of requests at the 30-second claim interval. A refused request runs nothing, and the desktop reports it as deferred. [Browser](../apps/web/src/sync.ts) · [Desktop](../crates/openusage-storage/src/private_sync.rs) · [SC-070](srs-clarifications.md#sc-070-refresh-proof-unpriced-models-and-a-failed-presentation-read)

### Desktop private sync state

The encrypted workspace saves the service origin, desktop credential, current key epoch, and snapshot key. It saves one authenticated pending packet with its revision and retry time. Reopening the workspace authenticates the packet before the client can send it. A receipt clears only the matching pending revision and records the service receive time. Key rotation and a pause discard the pending packet and keep the revision counter.

Schema 17 adds a reviewed flag and the accounts and tools the user left out. A new link starts unreviewed, and nothing uploads until the user chooses what the website gets. Snapshots omit excluded accounts and tools. Changing the choice discards the pending packet, so a removed source is never sent. Unlink deletes the choice with the rest of the row.

JSON exports omit this table. Backups and checkpoints keep its schema with no rows. Restore pauses private sync, clears the pending packet, and keeps this desktop's credential for explicit management. It refuses an imported image that contains sync enrollment data. [Storage implementation](../crates/openusage-storage/src/private_sync/stored.rs)

## Planned contract fields and acceptance

The [response evidence producer](../crates/openusage-codex/README.md#response-evidence-producer) supplies metadata to Rust callers.
The desktop and storage retain that metadata under the contract above.
The [evidence access contract](#evidence-access) supplies Overview detail disclosure.

SRS Section 17 defines `MetricState`, `SourceLevel`, `ReadingStatus`, and
`evidenceId`. Desktop quota and activity expose the compact audit fields in current and history views.
Other provider views still need the complete evidence and status contract. S-04 and S-05 remain open.
Summary durations and streak counts currently use strings, unlike the SRS numeric
examples. [SC-027](srs-clarifications.md#sc-027-section-17-and-current-dtos) records this
open representation gap. The [current status](implementation-status.md) owns other product gaps.

[Acceptance traceability](acceptance-traceability.md) owns executed evidence.
Contract and source references here describe the reviewed implementation.
The source at `9d9b113` passed hosted Linux checks and Renderer in
[run 43210371418](https://github.com/Debrato2005/OpenUsage/actions/runs/43210371418).
That run includes Rust tests, qualification builds, and native oracle tests.
Native GUI results remain separate private synthetic Linux evidence.
Writing this document does not qualify real providers, other platforms, or planned adapters.

## Shared leaderboard upload

`Storage::leaderboard_upload(device_id, days, now)` returns the exact v1 upload string.
It reads saved local aggregates through one transaction on read-write or query-only connections.
It must run outside another transaction.
A failed read or refusal drops the transaction and returns no upload.
The caller must release its storage lock before authorization, confirmation, or HTTP.

The [CLI preview contract](../crates/openusage-cli/README.md#offline-leaderboard-preview) owns selection and refusal rules.
The shared builder preserves field order, limits, pinned day zones, unknown estimates, and overlap refusal.
It sends the total and the estimate for every dated row. It leaves out a token type that the tool does not report. It leaves out undated totals and does not stop for them (SC-037).
It reads no provider reading or credential.
It starts no scanner and makes no network request.
The CLI maps typed errors to its existing codes and messages.
Settings can use this storage boundary, but its caller remains unbuilt.

## Workbench derivations for review

Proposed for [WB-05 through WB-14](workbench-requirements.md#capacity). No change to schema 15, IPC, CLI JSON, public uploads or private snapshot v1 is implied.

- **Scope.** Bind a rule to the local profile, current provider association, limit ID, role and duration. Rebinding or a material scope change suspends it until reconfirmed. Keep confirmed window generation on observations and events. Compare only like scopes. Use the [input rules](provider-capabilities.md#workbench-inputs-for-review).
- **Reserve.** Accept whole percentages from 0 through 99. An unset reserve disables its rule. A reserve of 100 would make recovery impossible. Compute remaining under OU-NUM-002 and subtract the reserve using checked arithmetic in Rust. Preserve negative margins. Exactly zero means the reserve is reached. Reject invalid inputs before rounding.
- **Crossing.** The first eligible sample after setup or editing establishes state silently. A later move from positive to nonpositive in the same confirmed generation can warn once. A new generation starts a new baseline. Deduplicate by scope, generation and event kind across restart. A changed expected reset time cannot rearm a warning.
- **Recovery watch.** Arm only with at least one selected margin at or below zero. Require a later eligible reading for every selected window, all above zero. For a window that was at or below zero require a confirmed new generation. Persist a unique watch ID and its delivery state. Recheck at delivery, including after quiet hours. Cancel on removal of the rule or source. An edit requires a new watch.
- **Observation pair.** For each bookmark use the last eligible observation at or before the boundary and strictly less than ten minutes old at that boundary. Require two distinct samples, no gap of ten minutes or more between consecutive eligible samples and the same generation. Subtract starting used percentage from ending used percentage. A decrease, gap, changed scope or unconfirmed reset suppresses the delta. Keep each raw observation accessible. Split confirmed generations rather than subtracting across them.
- **Local usage.** Count only source intervals wholly inside the block with sufficient coverage. If only daily buckets exist, do not allocate part of a day. Never translate quota points to tokens. Treat project, session and account links under OU-LOG-015/018 and OQ-1.
- **Period comparisons.** Match device, unit, source, zone, duration and coverage. Use nonoverlapping half-open periods. Derive the absolute difference from complete inputs and relative change only for a positive baseline. Preserve both originals. Use only exact stored values. A missing price cannot contribute a zero estimate.

A bookmark references retained evidence. Expired or deleted evidence makes the derived result unavailable. Any proposal to persist rules, bookmarks or delivery state must specify migration, restore, export and deletion behavior before implementation.

## Personal comparisons for review

Proposed calculations for [WB-20–29](workbench-requirements.md#playful-workbench). Use the [workbench eligibility rules](provider-capabilities.md#workbench-inputs-for-review). These are design defaults to evaluate with fixtures. No stored schema or wire format changes here.

### Ghost example

For a window with a known duration and stable scheduled end, match by time remaining at the accepted observation. Never advance that position using the display clock. Require the same provider, profile association, plan, limit ID, role, duration and measurement semantics. Exclude unknown plan history, changed boundaries, ambiguous generations and observations without complete evidence.

Use at most the nine immediately preceding completed generations. From each, take the closest eligible sample within five minutes of the target position. Break ties toward the earlier observation. Count each generation once. Require at least five matches. A history gap cannot be filled by interpolation. Compare the current observation with the median remaining percentage, using the exact midpoint of the middle pair for even counts. Round for display only.

| Input | Example |
|---|---|
| Remaining at the same position in five earlier windows | 46%, 53%, 59%, 64%, 72% |
| Current remaining | 42% |
| Reference and signed difference | 59% usual, 42 − 59 = −17 percentage points |

Expose the comparison count, position, input times and excluded reasons through details. With fewer than five matches, show the current reading alone and make the reason available in details. Suppress the comparison on stale or disputed input. A ghost cannot change an alert, reserve, confirmed generation or original reading.

### Coverage and replay

- Evaluate each selected plan independently at the same scheduled check instant on one device. Use the latest eligible reading at or before that instant, less than ten minutes old then. Require all applicable windows, clear plan associations and distinct plan scopes. Do not infer different subscriptions from different profiles.
- A plan clears the check only if each window exceeds its configured reserve. With no reserve, use strictly positive remaining and label the criterion accordingly. Missing evidence, unsupported limits or uncertain overlap make the joint check unknown. Count the same instants in every scenario. No backfill from future observations.
- For two plans the exclusive counts for both, A alone, B alone, neither and unknown must sum to the scheduled check count. Hiding A highlights A-alone checks. It cannot model work moving to B. Prefer counts to elapsed hours. A time overlap cannot prove someone was coding, used a plan or avoided an interruption.
- Replay uses ordered saved observations and explicit reset and gap markers at source resolution. Preserve local day zones and use the same retained totals as the live view. Keep account readings apart from log events. The selected cut of history must never see a later observation.

### Personal records and artwork

Use the existing accepted local totals and period boundaries. A zero day, a missing day and a retained day keep different states. Gaps cannot extend a streak. A tie preserves the earliest date and lists all tied dates in details. Corrected or removed inputs invalidate affected records and pictures.

The fingerprint uses a versioned layout and stable tool order. One radial column represents one local day. Its token scale is shared across the selected period. Use the existing stage scale and exact totals for inspection. Map first to last day clockwise with equal angular spacing. Recreating the same period from the same inputs must reproduce the same arrangement. Never seed the picture with a name, path, account ID or device identifier. No stable user identifier is derived from the art.

### League and weather comparisons

Proposed for WB-28/29. Both require [separate privacy decisions](security-and-privacy.md#community-and-sharing-for-review).

- **Leagues.** Fix the period, time zone, metric, eligible members and tie rule for each comparison. Reuse the public ranking arithmetic for approved self-reported fields. Use only authorized, retained results for historical position. Leave missing observations empty. A participant with no estimate still has a token count if reported. A mosaic tile requires a positive eligible daily token aggregate. Repeated uploads replace the tile input. A reported zero and a missing day remain distinct.
- **Weather.** Compare the change in used percentage points over a fixed interval within one window against that participant's comparable historical intervals. Keep the calculation local. Submit at most one coarse classification per eligible participant, group and release interval under an approved protocol. Group by compatible provider, plan, window and measurement version. Never pool raw percentages across plans.
- **Publication gate.** Before creating a service, define and validate the interval, personal reference size, anomaly threshold, unique contribution method, minimum group size, uncertainty calculation, allowed precision and expiry. Test reporting bias and false alarms against ordinary variation. Publish a count and proportion only over eligible contributors. Suppress thin, stale, unstable or manipulated results. No reports means insufficient evidence. Never equate an unusual pattern with provider throttling.

## Local workbench state

Schema 16 adds empty SQLCipher tables. It does not infer earlier intent or replay past events. Rules and watches reference an accepted reading in the current account binding and one limit, role and duration. Replacing a rule cancels the watch and starts a silent baseline. Bookmarks hold a random ID, binding and UTC start and end only. Visit cursors carry a local time. Neither includes a task label. The renewal switch is per profile and initially off.

These records belong to the full local application export and encrypted backup. Never include them in public data, the browser snapshot, reading exports or artwork. Validate references, ranges and timestamps before restore. Restore preserves the history, discards active watches, disables reminders, suspends rules and suppresses pending deliveries. Deleting a profile clears its workbench data. Deleting an individual bookmark removes the reference only. Closing a watch or dismissing an event never edits evidence. No action changes a provider's quota.
