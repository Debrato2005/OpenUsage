# Identity contract

Status: **Draft. Owner approval pending.** Reviewed November 12, 2026, against
source `a1438a6`. This document describes current identity limits and the gates
for future attribution. It does not approve a provider identity interface or
enable verified aggregation. [SRS Section 4](SRS.md#4-profile-identity-and-authentication)
and Section 8 remain normative.

## Identity and local references

| Reference | Meaning | Identity limit |
|---|---|---|
| Profile UUID | One local profile | Two profiles can use the same provider account |
| Managed home reference | One approved credential environment | A separate home does not prove a separate account |
| Binding UUID | One accepted local association with a home and account description | It is not a provider-issued account key |
| Collection-run UUID | One accepted method result | It identifies an observation, not a person or account |
| Email and plan | Descriptive fields from the authenticated account response | Equal or different values do not prove account equality or distinction |
| Verified identity key | A stable account/workspace key from an approved official interface | The current collector supplies none |
| Log account key | An identifier reported in local logs | It cannot establish verified provider identity |

[Data contracts](data-contracts.md#meaning-of-identifiers-and-provenance) owns
record formats and provenance. [ProfileBinding](../crates/openusage-storage/src/activity.rs)
keeps local profile, home, and binding references together. Its
`ProfileIdentityEvidence` holds email and optional plan. The
[profile writer](../crates/openusage-storage/src/profiles.rs) creates native
profiles without assigning an `account_id`.

The [base schema](../crates/openusage-storage/src/schema.sql) can represent
verified accounts. That schema alone establishes no identity source.
[Association records](../crates/openusage-storage/src/schema_v2.sql) and the
[current collection schema](../crates/openusage-storage/src/schema_v3.sql)
restrict accepted bindings and remote readings to provisional identity with a
null verified key. Descriptive association records are separate from the planned
redacted reading-evidence contract in SRS Section 5B.

## Confidence and accepted readings

| SRS confidence | Required evidence | Current implementation |
|---|---|---|
| `verified` | Stable provider identity under an approved official contract | No accepted collector path |
| `provisional` | Authenticated descriptive account evidence without a stable key | Accepted Codex quota and activity readings |
| `unknown` | No usable identity evidence | The account parser can return Unknown. Collection refuses new attribution |
| `conflict` | Current evidence contradicts the accepted association | Typed failures and explicit association review protect the old binding. There is no stored four-state confidence enum |

The [account parser](../crates/openusage-codex/src/lib.rs), `parse_account`,
recognizes the pinned ChatGPT account shape. A present email gives provisional
confidence. A missing email gives unknown confidence. Storage also requires
bounded, nonblank descriptive evidence. An unsupported account type cannot
become a ChatGPT-plan usage account.

The [session collector](../crates/openusage-codex/src/session.rs) requires
ChatGPT authentication, `requiresOpenaiAuth`, and provisional account evidence
before measurement requests. It compares authentication, confidence, email,
plan, and the authentication requirement before and after collection.
A mismatch refuses the collection. Equal descriptions detect no change. They
do not prove stable identity, and cannot detect every switch between accounts
that return the same description.

The pinned response can include workspace routing fields. The parser checks
routing presence for startup handling. It does not promote `chatgptAccountId`,
`backendOrigin`, or `accountRoutingOverride` to verified identity or a network
target. [SC-006](srs-clarifications.md#sc-006-initial-account-snapshot-before-measurements)
owns the narrow startup-notification rule. Later `account/updated` notifications
invalidate the read, even when their descriptive fields match.

## Binding and reassociation

The [native coordinator](../desktop/src-tauri/src/provider.rs) retains
executable approval, generation, request ownership, and physical-home checks.
These checks protect the selected local operation. They do not certify a
provider account or metric scope.

The [collection writer](../desktop/src-tauri/src/workspace/collection_storage.rs)
compares new evidence with the saved binding and description. The first accepted
reading can create a binding. Changed email, plan, or home requires a separate
review before a replacement binding. This conservative rule can request review
for a plan change without claiming that the account changed.

[Association review](../desktop/src-tauri/src/workspace/activity_storage.rs)
shows the previous and current email and plan, plus whether the home changed.
The [review fence](../desktop/src-tauri/src/provider/activity.rs) expires
after 300 seconds. It binds approval to the operation, generation, physical
home, and reviewed description. The native command also checks the exact old
binding and explicit consent. A subsequent read must match the reviewed
new description. Expired or invalid reviews require a new review.

The [storage transaction](../crates/openusage-storage/src/activity.rs) compares
the expected previous binding before it creates the new association. It clears
current quota and activity caches for that profile. Old accepted observations
retain their original binding and description. They never move to the new
association. A failed transaction preserves the prior state.

The [combined writer](../crates/openusage-storage/src/collection.rs) accepts
supported quota and activity results in one transaction. Each method keeps its
own run UUID. When both capabilities are unsupported, no new association forms.
A failed supported pair cannot publish half of the pair.

Disconnect preserves history. Archive and Delete History have separate consent
and retention rules in the [profile-removal boundary](architecture.md#profile-removal).
Neither operation proves identity or cancels a provider subscription.

## Aggregation and duplicates

The current official collector supplies provisional identity and unknown
application scope. Verified combined totals therefore remain Not available.
The [combined heatmap](../desktop/src-tauri/src/workspace/activity_storage/heatmap.rs)
returns no included profiles and gives exclusion reasons. The
[dashboard projection](../desktop/src-tauri/src/workspace/activity_storage/heatmap/aggregation.rs)
also requires both identity and scope proof for its verified view.
Its live inputs supply neither proof.

The projection contains duplicate-key handling for future qualified inputs.
It chooses the newest accepted compatible source, then the lexicographically
smaller profile UUID for equal times. Synthetic tests of that algorithm do not
qualify a live identity source. Email, profile names, home paths, plans, and
matching usage never become deduplication keys.

[SC-010](srs-clarifications.md#sc-010-approved-unverified-selected-profile-activity)
permits the separate Profile sum view. It sums observed daily values from the
same pinned provider contract and matching provider dates with exact arithmetic.
Its Unverified mark and detail notice retain possible overlap, unknown identity,
unknown scope, and missing coverage. Known duplicate keys and incompatible
contracts are excluded. Unknown duplicates can still count twice.
[SC-015](srs-clarifications.md#sc-015-all-accounts-as-overviews-opening-view)
records the approved all-accounts opening state. Neither exception enables
verified distinct-account totals.

## Local logs and other sources

Current local usage does not link logs to provider profiles. Unknown account
stays unknown. The [session parser](../crates/openusage-locallogs/src/session.rs)
retains only supported report metadata. The data contract maps current local
records. The planned `log_accounts` mapping and the owner's OQ-1 decision remain
open. Folder names, email, matching time, and matching counts cannot supply
that mapping. Session quota movement still waits for it.

Under OU-ID-013, an Unofficial or local-log account ID cannot become a verified
identity key. SRS Section 5D can use a shared provider-issued ID for source
association only within its rules. Cross-source duplicate reconciliation remains
unbuilt. Provider and local token values stay separate.

The planned Claude Code status-line quota adapter has no account ID under
OU-SRC-015. Its required identity-unverified result does not become implemented
support through this document. The leaderboard's GitHub identity and random
device ID also cannot establish provider account identity.

## Gates before verified aggregation

These gates remain open. This draft does not approve an identifier, migration,
provider scope, or acceptance result.

1. Record the approved official method, provider version, stable key, key scope,
   provider namespace, and behavior across reconnects, account switches,
   workspaces, and plans.
2. Establish compatible metric populations and provider-day definitions.
   Retain unknown scope when the provider gives no guarantee.
3. Add reviewed storage and interface mappings for the approved confidence
   states. Preserve old bindings, observations, backups, and exports.
4. Test duplicate selection, conflicting identities, missing keys, stale work,
   account switches, and incompatible scopes with synthetic fixtures.
5. Run the live identity-contract test in OU-ID-012 and AT-45. Record private
   evidence and a redacted result. Obtain owner approval before activation.

AT-60 and source-audit qualification remain separate gates. The
[acceptance log](acceptance-traceability.md#evidence-log) owns executed results.
Existing source tests include association rollback and immutable history in
`activity.rs`, explicit changed-identity review in Workspace `collection_tests.rs`,
and duplicate selection in the dashboard projection. Native journeys cover
[activity persistence](../tests/native/activity-persistence.mjs) and
[combined collection](../tests/native/collection.mjs) with private synthetic data.
This document cites their scope. It does not record a new execution of them or
qualify real accounts, Windows, macOS, or WSL.

## Account and project breakdowns

**Google source qualification, 26 December.** Antigravity scanner session IDs can join T3 native thread IDs to report local usage by connection and, with separate consent, project. One host thread can span connections. No connection ID proves the historic Google login. A connection breakdown must stay separate from account allocations under OU-LOG-015. Use a bounded read-only metadata projection with explicit source consent, deduplicate by native session and provider response, and reject ambiguous joins. Never read message bodies or credentials to establish identity. Keep the standalone history separate and sessions without measurable counters incomplete. Gemini CLI is a separate tool. Its session report alone cannot identify a Google account. Do not infer one from a model or project.

**Local session estimates approved, 26 December.** Independent Opus 5.6 High and Neon High reviews agree on a separate projection. Group by provider-scoped opaque local alias for a single recorded native session owner (Codex creator or Claude session-owner). Never expose raw IDs. Missing evidence stays Unknown, conflicting owners stay Mixed within unattributed usage. Even a single creator cannot prove who used a later turn. Show “Estimated by session account” and coverage by matched tokens out of recorded tokens. Mark omitted archives and unreadable sources incomplete, even if all readable tokens match. A missing denominator is unavailable. No prorating or assigning whole sessions to the last day across boundaries. Use exact dated evidence or keep the unresolved remainder unattributed. Group per consented project and support reverse drill-down. Mask identifiers in presentation mode. No effects on verified allocations, quotas, alerts, counts of verified people, sync or public surfaces. Require safe duplicate handling and bounded reads for compressed history. Unsupported sources remain unknown.

**Feasibility decision, 26 December.** Continue per-profile limits through permitted adapters. Hold verified project-by-account totals on consumer logs until OU-ID-012 passes. A Codex session creator or Claude `session-owner` entry can distinguish session groups, but neither proves who incurred a later turn. A host conversation can contain several native sessions. Never bind on a host slot, conversation or project folder. Keep any diagnostic grouping local and separate from verified totals. Before expanding, compare fresh sessions and a resumed session across separately authorized profiles using only allowed metadata. Check response IDs, stable binding, duplicates, conflicting copies, revocation and tool/project reconciliation. If any required evidence is absent, retain unattributed totals and stop that provider’s verified path. Treat Gemini CLI and Antigravity as independent qualification cases. Do not copy competitor credential handling.

Verified support remains unproven. Keep account quotas, device log counts and provider-wide token reports distinct. Only use counts with the same source, interval and token definition for reconciliation. For each tool and opted-in project, verified allocations plus unattributed tokens must equal the deduplicated total for that scope. Keep unknown project usage outside named projects. Report distinct verified accounts as a lower bound when coverage is partial. Missing counts remain unknown. Never sum quota percentages or turn allowance changes into tokens.

Match records using documented provider, account and workspace scope and a verified binding valid for that usage. A session creator does not prove ownership of subsequent turns after a login change. If a mixed session cannot be partitioned, keep the ambiguous usage unattributed. Never use the active login, email, folder, project, model or elapsed time to infer ownership. Resolve copies and duplicate profiles once, preserve history across reconnect and archive, and test conflicting keys and cross-midnight dates. Do not assume that Gemini CLI and Antigravity share identity or quota scope. Enforce project consent at ingestion, read, cache, export and revocation boundaries.

The current Codex quota parser validates and discards an optional account ID. The collector stores a provisional identity. The local scanner records a creator ID only on its Codex path. The allocation query uses session end for date filtering and matches active profiles. Verify these boundaries before exposing per-account or per-project history. A login authorizes neither collection of credentials nor access to unsupported interfaces.
