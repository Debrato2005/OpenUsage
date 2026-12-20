# OpenUsage — Software Requirements Specification

**Document ID:** OU-SRS-001  
**Baseline:** 3.5  
**Date:** 20 December 2026  
**Status:** Owner-authorized update on 20 December 2026 (baselines 3.4 and 3.5). Normative requirements. Implementation and release validation remain incomplete. Earlier design amendments remain in force.  
**Product:** OpenUsage  
**License:** Apache License 2.0  
**Replaces:** OU-SRS-001, baseline 3.4  
**Supported workload:** No fixed product limit on profiles. Section 15 defines the measured workload.  
**Document style:** Short, direct technical English based on ASD-STE100, Issue 9. This document has **not** received a formal STE vocabulary or conformity audit.

> **Product statement.** OpenUsage shows what you have used and what you have left across your AI coding tools. It is free and open source. Every number has a source. It never invents usage data or bypasses provider limits.

---

## 0. How to use this specification

### 0.1 Requirement terms

- **Shall** means a mandatory requirement. A test must verify it.
- **Shall not** means a mandatory prohibition.
- **Can** describes a capability of another system. It does not create a product requirement.
- **Not available** is a valid result when the provider does not supply a usable metric.
- **Unsupported** is a valid result when the documented interface or authentication mode does not support a capability.
- **Acceptance test** means an executable test or a recorded manual test with a clear expected result.

All requirements with an `OU-` identifier are mandatory for the complete release. All other rules in a table marked **Normative** are also mandatory. Examples are not provider observations.

### 0.2 Authority and interpretation

1. Official authenticated provider responses are the authority for provider identity, quota, credits, and token activity. An Unofficial source is never the authority. A local log is the authority only for what that log recorded on this device.
2. User-confirmed records are the authority for local billing data.
3. Local calculations are the authority only for derived display values.
4. An absent provider value is not zero. An absent limit is not proof of unlimited access.
5. A clock reaching the expected reset time is not proof that the provider reset a quota.
6. A subscription record does not prove that the provider received a payment.
7. A test fixture does not prove that a capability works with a live provider account.
8. This document does not grant access to any provider field or interface.
9. Agreement between two sources shows agreement. It does not prove that a value is true.
10. A leaderboard value is self-reported. It is never evidence of provider usage.

### 0.3 Scope control

Baseline 3.4 removes the product limit on account count. Baseline 3.5 makes OpenUsage observe-only. It reads quota, balance and activity. It runs only bounded sign-in and read-only collection processes (OU-PROTO-001, OU-SRC-007). It never switches accounts, starts an interactive agent session, sends a request only to keep a window active, routes traffic or sends a command to an agent. It keeps the source restrictions of §5A. The desktop collects data. The website shows approved summaries. Its Refresh requests a normal desktop collection. Payment records and receipt import remain excluded.

A release is not complete because a screen exists. A release is complete only when its mandatory behavior passes the acceptance tests.

### 0.4 Release stages (Normative)

| Stage | Content |
|---|---|
| 1. First public release | CLI and desktop app on Linux, with labelled Windows and macOS previews. The leaderboard, public web profiles, private sync, and one responsive website for computers and phones. All requirements, except the real-machine acceptance in Stage 2 |
| 2. Platform release | Windows and macOS after acceptance on real machines |

### 0.5 Owner decisions, 2 November 2026

1. The product is an everyday tracker for developers across many AI coding tools. The goal is wide adoption.
2. The name stays OpenUsage.
3. Unofficial sources are permitted only when they are auditable. It must be possible to know that a reading is accurate and not duplicated.
4. Promotions, payments, and receipt import are removed.
5. Quotas shall cover as many tools as possible.
6. Real-account testing covers Codex and Claude Code. The owner tests on a real Windows PC and a real Mac.
7. Stage 1 covers Windows, macOS, and Linux at once. Amended 7 November 2026: see Section 0.6.
8. One install supplies the CLI and the desktop app. A public website follows later. Amended 26 November 2026: see Section 0.9.
9. First launch uses one consent screen with one action. Amended 26 November 2026: see Section 0.9.
10. An opt-in leaderboard follows soon after Stage 1. Amended 7 November 2026: see Section 0.6.
11. WSL profiles stay. The CLI, statusline output, and customizable dashboard are in Stage 1.
12. Tools stay separate by default. A sum across tools is optional and carries a May overlap mark. Amended 17 December 2026: see Section 0.10.
13. The product follows the simplicity rules in Section 2.3.
14. Permitted access follows the four classes of OU-SRC-007. Browser cookies and the saved credentials of other tools are excluded.
15. Paid code signing is optional, because anyone must be able to install and run the product for free.
16. The earlier ten-profile limit was superseded by §2.2 in baseline 3.4.
17. Start at login exists and is off by default.
18. An Unofficial adapter with no real-account test can ship. It stays off by default and stays Unverified.
19. Customizable dashboard means reorder and hide. Moving a card to the top is pinning.
20. A Matched reading shows no mark. The leaderboard states Self-reported once, in its title.
21. `openusage report` works on a machine with no desktop app.
22. Subscriptions keep one renewal alert. The subscription calendar is removed.
23. Profile tags and browser shortcuts are removed.
24. There is no floating widget. Editor plugins stay outside Stage 1. Amended 17 December 2026: see Section 0.10.


### 0.6 Owner decisions, 7 November 2026

1. The first release ships a working, usable product for feedback. Visual design can change later.
2. The opt-in leaderboard, Section 14A except OU-BOARD-012, is in the first release. Its service follows the [architecture decision of 7 November 2026](decisions/2026-11-07-leaderboard-service.md).
3. The first release ships on Linux. Windows and macOS builds ship as labelled previews until the owner's real-machine tests pass.
4. The first release includes local logs without sign-in, sharing, the CLI with statusline output, and npm installation.

### 0.7 Open items

- **OQ-1:** Decided in baseline 3.5. A log record goes to a profile only when its provider account ID matches the profile's verified account ID. Other records stay Unattributed in the tool totals. Never assign them by email, time or guess. History: choose how to split logs by account. The `ccusage` Codex adapter has no account handling. On the owner's Linux host on 2 November 2026, `creator_account_id` was filled in all 86 readable logs since October 2026 and absent from 7 older logs. 1,323 compressed logs were not read.
- **OQ-2:** The name stays OpenUsage (SC-048). Slice 9 checks the registry. Claiming a name is a publication and needs owner approval. History: choose and claim the npm name and scope. Earlier registry observations do not establish current availability.
- **OQ-3:** List the providers with documented quota interfaces, and complete a terms review for each other provider.
- **OQ-4:** Qualify scanner changes and the remaining tools. The pinned binary has scoped execution evidence in the [implementation status](implementation-status.md). That evidence does not qualify every tool or candidate.
- **OQ-5:** Decided in baseline 3.5. With no OS credential store, Rust keeps a session or key in memory for the current run only. The account then shows that it needs sign-in after restart. Nothing goes to a plain file. History: choose where a sign-in session from OpenUsage lives when no OS credential store exists. Baseline 3.2 removed the passphrase fallback that OU-SRC-008 used. The leaderboard credential store refuses a plain-file fallback today.

### 0.8 Owner decisions, 13 November 2026

1. Remaining capacity, estimated API value, and public rank are core product benefits. An estimate is not a payment or proof of productivity.
2. The desktop shall run collection internally. Desktop users shall not need to install a second scanner or run CLI commands.
3. The website shall show the same approved personal summaries as the desktop. Phone access shall use that responsive website.
4. Private sync and public participation shall be separate choices. Local use shall continue without either service.
5. Automatic updates shall follow source availability, collection limits, and successful sync. An unavailable or offline source shall not appear live.
6. This update does not move the website into Stage 1 or authorize a domain purchase. Group leagues and subscription recommendations remain research ideas. Amended 26 November 2026: see Section 0.9. Group leagues amended 17 December 2026: see Section 0.10.
7. The owner authorized continued implementation across local commits. Workers can run in parallel with separate file ownership and shared-contract review.
8. Validation shall favor end-to-end and integration behavior. Required scanner, privacy, security, native, and platform gates remain mandatory.

The [clarification record](srs-clarifications.md#sc-028-desktop-and-private-website-companion) records the conflicts resolved by this update.

### 0.9 Owner decisions, 26 November 2026

1. The first public release includes the private website, private sync, public web profiles, and the leaderboard. The project launches on Linux and fixes reported problems after launch.
2. The website is a second workspace. After each sync, it shows the same approved usage, quota, estimate, and rank summaries as the desktop.
3. Refresh on the website asks the linked desktop to collect. The desktop applies its normal Refresh Now limits. The website and the service never read a provider.
4. Private sync is end-to-end encrypted. The service stores and relays ciphertext. Only linked desktops and browsers hold the key.
5. A browser gets the key from a QR code or a copy link that the desktop shows. The key travels in the link fragment and never reaches the service.
6. Website sign-in uses GitHub only. Private sync and public participation stay separate choices.
7. A public web profile is opt-in at launch. It shows only the fields that OU-BOARD-003 permits.
8. The owner buys a domain before launch, after the rest of the setup works. Builds shall not depend on a final domain.
9. The app has no app password and no first-launch screen. It reads every detected tool, and Settings turns a tool off. This adopts SC-032.
10. Do not over-engineer. The user experience comes first. A browser links by QR code with no second sign-in, and private-sync secrets live in the encrypted database.

The [clarification record](srs-clarifications.md#sc-033-website-workspace-in-the-first-release) records the conflicts resolved by this update.

### 0.10 Owner decisions, 11 to 19 December 2026

1. The first public release includes everything in this specification: the tracker, the private website and sync, public Rank, the workbench features WB-01 to WB-29 in the [workbench requirements](workbench-requirements.md), Friends and Leagues, Capacity Weather, and predicted usage. The owner declined a smaller core release.
2. Usage opens on one combined total across all tools that are on. Per-tool views and custom groups are views that a person picks (OU-DUP-006).
3. Every detected tool is on, including leaderboard uploads. Claude Code, Codex, and Gemini CLI pass real-log acceptance before release. Other tools carry the Unverified mark until they pass AT-65 (OU-LOG-009).
4. Releases bundle an OpenUsage build of `ccusage` with qualified patches. Each patch is offered upstream. OpenUsage credits `ccusage` (OU-LOG-005, OU-DIST-010).
5. The tray gets a customizable panel and documented bar widgets. The 20 December amendment supersedes the native widget exclusion under OU-PORT-004–006. No forced always-on-top window.
6. Limit insights are predicted usage, Ghost Mode, and Community Weather (Section 10A).
7. Friends and Leagues are private invite-only groups beside public Rank (Section 14D).
8. A person can add several accounts for one tool. Each tool signs its own accounts in (OU-ACCT-022).
9. Rank shows the public board before joining and uploads nothing until Join (OU-BOARD-001).
10. OpenUsage is an extra tool and must stay light (OU-NFR-017, OU-NFR-018).
11. A feature is done when its end-to-end journey passes on the real built app in deterministic CI (OU-ENG-013).
12. Agents decide product and architecture from recorded research. They ask the owner about visual choices only. At milestones they may push and merge (OU-ENG-012).
13. Agents write the requirements that a person assumes without being told, with acceptance tests, before polish. Appendix A maps the earlier IDs of these requirements.

The [clarification record](srs-clarifications.md#sc-041-launch-scope-and-limit-insights) holds SC-035 to SC-043, which these decisions adopt.

---

## 1. Purpose and scope

### 1.1 Objectives

- Observe independently configured accounts without a fixed profile count.
- Track many AI coding tools through source adapters and local logs.
- Show the source and status of every number.
- Keep token history after tools delete their local logs.
- Give developers a free one-command install and a useful first launch.
- Support a test set with three Plus accounts and two Pro accounts.
- Display each quota bucket only when the official interface supplies it.
- Display quota use, derived remaining quota, expected reset time, and credits when available.
- Display token statistics and daily token activity when available.
- Display per-account and combined activity heatmaps.
- Keep local subscription records.
- Send local quota, connection, and renewal alerts.
- Support Windows, macOS, and Linux desktop installations.
- Keep prior accepted data available without network access.

### 1.2 Included features

1. Account profile registration, authentication, and identity checking.
2. Separate Codex environments for native profiles and approved Windows Subsystem for Linux (WSL) profiles.
3. Source adapters at Official, Local log, and Unofficial levels, including official Codex app-server reads and supported notifications.
4. Quota history, token activity, statistics, account comparison, and audit evidence for each reading.
5. Subscription records and one renewal alert.
6. System tray, local notification service, CSV/JSON export, encrypted backup, and restore.
7. Local settings, privacy controls, and complete local data deletion.
8. Local log analytics by tool, model, session, and project, with estimated API-equivalent value.
9. A command-line interface with statusline output.
10. Shareable Wrapped summaries and heatmap images.
11. A customizable dashboard.
12. An opt-in public leaderboard and opt-in public web profiles.
13. An opt-in private website with end-to-end encrypted usage, quota, estimate, subscription, and rank summaries, and a Refresh that asks the linked desktop to collect.
14. Limit insights: predicted usage, Ghost Mode, and opt-in Community Weather.
15. Opt-in private Friends and Leagues.
16. Independent widget, tray, icon and bar use without the dashboard (§10B.4).
17. The workbench features WB-01 to WB-29.
18. The account, analysis and integration requirements in §10B.

### 1.3 Excluded features

On 20 December the owner closed the control question of SC-047 with [SC-048](srs-clarifications.md#sc-048-observe-only-scope-provider-access-and-test-ownership). OpenUsage observes only. Account switching, default-account selection, launches of interactive tool sessions, wake-up or keep-alive requests, credential rotation, traffic routing and agent commands are excluded. Bounded sign-in and read-only collection processes stay permitted. These actions can break provider terms and put accounts at risk. The boundaries below do not restrict local monitoring preferences.

- Embedded terminals, command previews, remote triggers, local model installation or inference, traffic proxies, REST control servers, automatic failover and global configuration rewrites. The consented reversible Claude hook remains permitted under OU-SRC-012.
- Unattended publication, automatic log exports, live database mirroring to a cloud drive and arbitrary executable dashboard plugins. User-triggered local export and approved private sync remain separate.
- A custom credential relay or persistent sign-in QR in an account card. Offer the provider's authorized reconnect action. A provider-issued device flow must keep its own expiry and cancellation rules.

- Web message counts, stored conversation content, page scraping, and cookie access for any provider.
- Use of credentials or session files that another tool saved. A key that the user creates for OpenUsage is permitted under OU-SRC-007.
- Promotions, discount periods, payment records, paid-spend reports, spend projections, trial history, and receipt import. Predicted usage of a quota window (Section 10A) is not a spend projection.
- Profile tags, browser-profile shortcuts, a subscription calendar and a forced always-on-top window. User-placed desktop and panel widgets are included.
- Bundled editor plugins. External clients can use the approved saved JSON or scoped stdio interface. Desktop shell widgets are included under OU-PORT-004.
- OpenAI Platform API-key usage, organization billing, and API credit purchases.
- Work-only usage attribution when the provider supplies only shared account data.
- Cloud sync of the live local database, application telemetry, and hosted services beyond Sections 14A to 14D and Community Weather in Section 10A.
- A separate native mobile app, remote provider login, and remote workload control. A website refresh request under OU-SYNC-017 starts only a normal collection under Section 10.1.
- Automatic account rotation, quota evasion, or workload submission to test a limit.
- Spending earned reset credits or changing provider quota settings.
- Automated purchases, cancellation of subscriptions, or bank-mandate changes.
- Unattended monitoring after the OpenUsage application process stops.
- A built-in general web browser or a bundled Chromium rendering engine.

### 1.4 Product boundary

OpenUsage is an observer and a local record manager. It does not control the service limits of a provider account. It shall use only interfaces at the source levels in Section 5A. An interface that a provider does not document is permitted only at the Unofficial level, with every safeguard in Sections 5A and 5B.

---

## 2. Fixed technical decisions

| Component | Required choice | Reason |
|---|---|---|
| Desktop shell | Tauri 2 | Native process boundary and small deployment footprint |
| Native core | Rust, stable toolchain, Tokio | Safe process and task management |
| Frontend | React, TypeScript, Vite | Typed UI and portable webview rendering |
| UI system | Tailwind CSS and accessible primitives | Consistent controls |
| Main database | SQLite with SQLCipher 4 | Local transactions and encrypted data at rest |
| Database access | `rusqlite` behind one Rust storage service | Controlled writes and short transactions |
| Database mode | Write-ahead log (WAL), local disk only | Responsive reads during collection |
| Token arithmetic | Rust `u128` where valid; decimal strings at UI boundary | No JavaScript precision loss |
| Money arithmetic | Signed 64-bit integer minor units, with checked operations | Exact amounts for supported currencies |
| Usage sources | Rust source adapters (Section 5A). The Codex adapter uses documented Codex app-server JSON-RPC over local stdio | Every number has a declared source |
| Token analytics | Pinned, bundled `ccusage` binary run by the Rust supervisor (Section 5C) | Reuse maintained log parsers for many tools |
| Command line | Rust `openusage` binary with no webview dependency (Section 11A) | Terminal use on any supported machine |
| Codex login | Provider-managed ChatGPT browser and device-code login | Avoid a custom token service |
| Account collection | Rust process supervisor; maximum two active collections | Controlled memory and request load |
| Collection cycle | User-selected interval from 60 to 3,600 seconds per eligible profile, default 300 seconds, subject to backoff and OU-SCALE-001 | Cautious provider access with user control |
| Charts | Accessible SVG/HTML heatmaps and time-series components | Clear data labels and keyboard access |
| Notifications | OS notification interfaces through approved Tauri commands | Local alerts |
| Backup | Locally encrypted, authenticated, versioned archive | Safe portable history |
| Distribution | One-command npm package with published hashes and build provenance (Section 16A); in-app updater only after update-signature tests | Free installation and supply-chain safety |

**Decision boundary:** Do not add PostgreSQL, Redis, DuckDB, Electron, CEF, FastAPI, or application telemetry without a new approved architecture decision. Hosted scope is limited to the leaderboard, public web profiles, the private companion, Leagues, and Community Weather. Each service needs an architecture decision before construction. Private sync authorization does not permit live-database replication or provider credential upload.

### 2.1 Rendering engines

| Operating system | Default Tauri engine |
|---|---|
| Windows | Microsoft Edge WebView2 (Chromium-based) |
| macOS | WKWebView |
| Linux | WebKitGTK |

**OU-ARCH-001:** The UI shall work in all three engines.

**OU-ARCH-002:** The app shall not download or bundle CEF to replace the default Tauri engine.

**OU-ARCH-003:** Native and security-sensitive operations shall execute in Rust.

**OU-ARCH-004:** The frontend shall call only registered, typed Tauri commands.

**OU-ARCH-005:** Rust shall reject unauthorized commands and invalid arguments before any file or process operation.

**OU-ARCH-006:** The application shall use one active primary database per local operating-system user.

**OU-ARCH-007:** The app shall not place the live database in a network share or a cloud-synced folder.

**OU-ARCH-008:** Production builds shall not enable development tools, remote debugging ports, or arbitrary shell access.

### 2.2 Supported account capacity

**OU-CAP-001:** The app shall have no fixed product limit on active, archived or per-provider profile counts.

**OU-CAP-002:** An archived profile shall retain its local history unless the user deletes it.

**OU-CAP-003:** Archived profiles shall remain searchable and shall not run scheduled collections.

**OU-CAP-004:** Creation, import and reactivation shall not fail because of a profile count. On resource failure, preserve all existing profiles and report the failed action and remedy.

**OU-CAP-005:** The user shall be able to archive and reactivate a profile without changing its ID or history.

**OU-CAP-006:** The database schema shall use stable IDs and shall not use a ten-column account layout.

**OU-CAP-007:** Use 10 active profiles across at least two plans for the reference workload. AT-137 and AT-138 separately exercise larger rosters. No benchmark establishes a registration limit.

**OU-CAP-008:** A tool that OpenUsage reads only from local logs shall not count as an active profile.

### 2.3 Simplicity rules (Normative)

**Purpose:** OpenUsage shows what you have used and what you have left.

**Standard:** The quality bar is the simplicity of Linear's website and Apple Notes.

**OU-DES-001:** Every decision shall improve user, developer, and agent experience together. A choice that helps one and harms another shall be redesigned.

**OU-DES-002:** A change shall not break existing behavior, stored data, or a safety rule.

**OU-DES-003:** The UI shall have no taglines or helper text. A number may carry one short context line that says what it measures, such as its account, window, reset time, pace, or comparison.

**OU-DES-004:** If a screen needs such text to make sense, the layout shall change.

**OU-DES-005:** A number in its normal state shall show the number, its name, and at most one short context line.

**OU-DES-006:** A number in an abnormal state shall show one mark, using the word that this document gives that state, such as Stale, Incomplete, Unverified, Disputed, Duplicate?, or May overlap. A missing number shall show Not available.

**OU-DES-007:** Every number shall open one detail panel. Source, time, scope, coverage, derivation, and reasons belong there. Where another requirement says to show or label these facts, the detail panel satisfies it for a number in its normal state.

**OU-DES-008:** Errors, consent, destructive confirmations, accessible names, and required notices are not helper text. They shall remain.

**OU-DES-009:** All data shall follow one path: adapter, checks, reading, store, view. A feature shall not add a second path.

**OU-DES-010:** Each job shall have one way: one reading contract, one detail panel, one binary for the CLI, and one verification command.

**OU-DES-011:** Adding a tool shall need one adapter module, its fixtures, and its declaration. It shall not need a change to UI or storage code.

**OU-DES-012:** People, scripts, and agents shall use the same commands and receive the same data.

**OU-DES-013:** A new setting, screen, state, or dependency shall exist only when a good default cannot replace it.

---

## 3. Definitions and data states

| Term | Exact meaning |
|---|---|
| Provider | The company or service that operates an AI coding tool or its quota. |
| Tool | An AI coding product, such as Codex or Claude Code. |
| Provider account | An authenticated account with a provider, as reported by a source adapter. |
| Profile | A local UUID, settings, and one isolated credential environment for one provider account. For Codex, this is one isolated Codex home. |
| Verified identity key | A stable account/workspace identity value from an approved official interface, when supplied. |
| Provisional identity | An account description, such as email, that does not prove a stable account/workspace key. |
| Quota bucket | One provider limit ID and window role, with duration and optional reset time. |
| Full snapshot | A complete accepted response from a documented read method. |
| Sparse update | An event that contains only some fields. |
| Provider date | The date string returned for a daily token bucket. |
| Source scope | The provider-defined population to which a metric applies. |
| Observed time | UTC time when OpenUsage accepted a response. |
| Current state | The most recent accepted value within the freshness threshold. |
| History | Prior accepted readings. History samples are not an event log of all provider activity. |
| Earned reset credit | A provider credit for a possible quota reset. OpenUsage only observes it. |
| Source adapter | One Rust module that reads one source and returns readings. |
| Source level | Official, Local log, or Unofficial. See Section 5A. |
| Reading status | Official, Matched, Unverified, or Disputed. See Section 3.2. |
| Local log | A file that a tool writes on this device. |
| Format fingerprint | A hash of the field names and value types that an adapter uses. It contains no values. |
| Evidence record | The stored record of how a reading was accepted. See Section 5B. |
| Estimated value | Token use priced at public API rates. It is not money that the user paid. |
| Detail panel | The one view that opens from a number. See OU-DES-007. |
| Mark | One short word beside a number in an abnormal state. See OU-DES-006. |

### 3.1 Metric states (Normative)

| State | When it applies | UI behavior |
|---|---|---|
| `current` | An accepted value is within its freshness period | Show value and observation time |
| `stale` | An accepted value is older than its freshness period | Show last value with Stale label |
| `not_available` | No usable provider value is known | Show “Not available”; do not show zero |
| `not_applicable` | Provider explicitly states that the metric does not apply | Show “Not applicable” |
| `unsupported` | Current official method/auth mode cannot supply the metric | Show “Unsupported” and reason |
| `failed` | The latest read failed | Show error; keep any last accepted value separately |
| `identity_unverified` | Source profile lacks a stable verified identity key | Show profile data; restrict identity-sensitive aggregation |

**OU-STATE-001:** Every remote metric shall have its own state and observation time.

**OU-STATE-002:** Failure shall never replace a valid measurement with zero or null.

**OU-STATE-003:** The UI shall distinguish an unknown value from a reported zero.

**OU-STATE-004:** The UI shall distinguish provider measurements from local calculations.

**OU-STATE-005:** Quota data shall be Current for 10 minutes after accepted collection.

**OU-STATE-006:** Activity data shall be Current for 30 minutes after accepted collection.

**OU-STATE-007:** Both freshness timers shall use observation time, not UI-render time.

**OU-STATE-008:** Connection errors shall remain visible until the next successful read or explicit dismissal.

**OU-STATE-009:** Offline status shall override the Current label for remote metrics and show the last accepted timestamp.

### 3.2 Reading status (Normative)

| Status | When it applies | UI behavior |
|---|---|---|
| `official` | An Official adapter supplied the reading | No mark |
| `matched` | An Unofficial reading agreed with an independent source under OU-AUD-004 | No mark |
| `unverified` | An Unofficial reading passed its checks and has no match | Unverified mark |
| `disputed` | Two sources disagree beyond tolerance | Disputed mark, under OU-AUD-005 |

A reading that fails its checks is not accepted. Its metric state is `not_available`.

**OU-STATE-010:** Every accepted reading shall have one reading status.

**OU-STATE-011:** The UI shall not call a reading true, accurate, or verified.

---

## 4. Profile, identity, and authentication

### 4.1 Profile records

**OU-ACCT-001:** The user shall be able to create, edit, archive, and remove a profile.

**OU-ACCT-002:** Each account operation shall obey §2.2. A page size, request size or worker limit shall not limit the roster.

**OU-ACCT-003:** Each profile shall have an immutable UUID, editable label, and environment type.

**OU-ACCT-004:** The UI shall show provider-returned email and plan when available.

**OU-ACCT-005:** The app shall support documented browser and device-code ChatGPT login flows for Codex profiles.

**OU-ACCT-006:** Each Codex profile shall use a different managed `CODEX_HOME` directory.

**OU-ACCT-007:** The app shall check account identity after login, reconnect, profile switch, and detected credential change.

**OU-ACCT-008:** Profiles with the same verified identity key shall be marked as duplicates.

**OU-ACCT-009:** The user shall manually select the profile to inspect or open.

**OU-ACCT-011:** Windows users shall be able to configure an independent WSL profile after explicit approval.

**OU-ACCT-012:** Each profile shall offer Connect, Reconnect, Disconnect, and Refresh Now actions.

**OU-ACCT-013:** Removing a profile shall offer Archive History and Delete History as separate choices.

**OU-ACCT-014:** Disconnecting shall not delete history or cancel a provider subscription.

**OU-ACCT-015:** Each profile shall show Connected, Authentication required, Unauthorized, Offline, Unsupported, or Error.

**OU-ACCT-016:** Connecting a new profile shall create a new empty managed home.

**OU-ACCT-017:** OpenUsage shall not modify an existing external Codex home without explicit user approval.

**OU-ACCT-018:** The app shall not copy tokens or auth files between profile homes.

**OU-ACCT-019:** A profile cannot start normal monitoring before login completion and account-state validation.

**OU-ACCT-020:** A profile for a provider other than OpenAI shall use a sign-in method that OU-SRC-007 permits.

**OU-ACCT-021:** For each detected tool that Settings does not turn off, the app shall suggest available provider connections. A tool or model shall not prove an account identity. Unsupported quota access shall stay Unsupported. Suggestions shall not open credentials or add profiles without an explicit user action.

**OU-ACCT-022:** A person can add several profiles for Codex, Claude Code, Gemini CLI, and Antigravity. Each profile has its own managed home, such as `CODEX_HOME` or `CLAUDE_CONFIG_DIR`, and signs in through its own tool's official flow. Profiles of other providers use the routes of OU-SRC-007 and the credential owners of OU-SRC-008. A provider without a supported flow shall be refused with its reason. It shall never start another tool's sign-in. Sign-in uses its own process slot, apart from the two collection slots.

**OU-ACCT-023:** Each profile shall show its own limits, credits, and resets, or Not available. Reading details shall name the real provider. Removing a profile shall remove only its managed home, capture file, and credential-store entry.

**OU-ACCT-024:** A profile's label shall appear wherever its account appears, including the tray, notifications, and the website.

### 4.2 Identity-confidence rules

Official `account/read` examples can return an email and plan without a stable account/workspace ID. OpenUsage shall not assume that email is a universal identity key.

| Confidence | Evidence | Allowed action |
|---|---|---|
| `verified` | A stable identifier from an approved official identity interface | Attribute snapshots; allow distinct-account aggregation |
| `provisional` | Authenticated email or equivalent descriptive field, but no stable key | Show profile values; mark identity warning; exclude from verified combined totals |
| `unknown` | No usable identity evidence | Show connection problem; do not accept new metric attribution |
| `conflict` | Current identity contradicts the profile's accepted binding | Stop writes and collection; request user action |

**OU-ID-001:** Every accepted remote reading shall be linked to the collecting profile UUID.

**OU-ID-002:** A remote reading shall also contain the verified identity key when the provider supplies one.

**OU-ID-003:** The app shall not create a verified identity key from an email address alone.

**OU-ID-004:** The app shall exclude provisional and unknown identities from verified distinct-account totals by default.

**OU-ID-005:** The UI shall explain why an account is excluded from a combined total.

**OU-ID-006:** A verified duplicate identity shall contribute only once to a combined total.

**OU-ID-007:** A change in verified identity shall stop attribution until the user confirms a new binding.

**OU-ID-008:** The app shall never reassign old readings to a new provider identity during reconnect.

**OU-ID-009:** The UI shall not describe provisional combined values as provider-verified totals.

**OU-ID-010:** If no documented stable identity is available, verified aggregate metrics shall show Not available with the reason.

**OU-ID-011:** The app shall not read provider token files or undocumented endpoints to obtain a verified identity key.

**OU-ID-012:** A release claiming verified multi-account aggregation shall pass a live identity-contract test.

**OU-ID-013:** An account ID from an Unofficial adapter or a local log is not a verified identity key. It can support only the duplicate rules in Section 5D.

**Release gate ID-G1:** Do not ship verified multi-account totals unless a supported official identity contract proves distinct account/workspace attribution. When this is not possible, the UI must provide the documented Not available state. The feature remains in the product.

### 4.3 Login and logout

This section applies to the Codex adapter.

**OU-AUTH-001:** Login shall use `account/login/start` with an official supported ChatGPT login type.

**OU-AUTH-002:** The app shall await a successful `account/login/completed` event before treating login as complete.

**OU-AUTH-003:** The app shall match login-completion notifications to the correct login request.

**OU-AUTH-004:** Failed, canceled, and expired login attempts shall not change other profiles.

**OU-AUTH-005:** The app shall offer a Cancel Login control while login is pending.

**OU-AUTH-006:** Disconnect shall use documented `account/logout` only after the user confirms the action.

**OU-AUTH-007:** Only the selected profile's Codex process and home shall receive its authentication operations.

**OU-AUTH-008:** API-key-only and unsupported auth modes shall not be treated as ChatGPT-plan usage modes.

**OU-AUTH-009:** The app shall not implement experimental external-token login in baseline 3.0.

**OU-AUTH-010:** For a provider-managed sign-in, the provider's own process shall own token refresh and token persistence inside the profile's managed home. For a user key or a session from a device flow that OpenUsage runs, Rust owns persistence under OU-SRC-008.

---

## 5. Codex app-server integration

This section applies to the Codex adapter. Section 5A applies to every adapter.

### 5.1 Allowed methods

| Method or event | Direction | Required use |
|---|---|---|
| `initialize` and required handshake | App → Codex | Establish a compatible protocol session |
| `account/read` | App → Codex | Read account and plan |
| `account/login/start` | App → Codex | Start ChatGPT login |
| `account/login/cancel` | App → Codex | Cancel pending login |
| `account/login/completed` | Codex → App | Confirm login result |
| `account/updated` | Codex → App | Detect auth and plan changes |
| `account/rateLimits/read` | App → Codex | Read quota and credit data |
| `account/rateLimits/updated` | Codex → App | Detect changed quota fields |
| `account/usage/read` | App → Codex | Read token summary and daily buckets |
| `account/logout` | App → Codex | User-requested logout |

**OU-PROTO-001:** The app shall use JSON-RPC over a local child-process stdio transport.

**OU-PROTO-002:** The app shall use a pinned, tested Codex executable version or an approved installed version.

**OU-PROTO-003:** Release documentation shall state the exact Codex versions that passed contract tests.

**OU-PROTO-004:** The app shall check the executable path, version, and source before launching it.

**OU-PROTO-005:** The app shall not download or run an unverified executable.

**OU-PROTO-006:** The app shall use a fixed argument set. The UI shall not supply arbitrary shell arguments.

**OU-PROTO-007:** The app shall not send inference or model-run requests to test limits.

**OU-PROTO-008:** The app shall not call `account/rateLimitResetCredit/consume`.

**OU-PROTO-009:** The app shall not call `account/sendAddCreditsNudgeEmail`.

**OU-PROTO-010:** The app shall not use private HTTP endpoints or browser-session extraction.

**OU-PROTO-011:** The adapter shall reject malformed, oversized, or incompatible responses.

**OU-PROTO-012:** An unsupported method shall affect only its capability. Other screens shall remain usable.

**OU-PROTO-013:** The adapter shall record a redacted reason for each failed request.

**OU-PROTO-014:** The repository shall include versioned protocol fixtures from documented shapes.

### 5.2 Child-process rules

**OU-PROC-001:** The Rust supervisor shall own all Codex child processes.

**OU-PROC-002:** At most two profiles shall perform active provider collection at one time.

**OU-PROC-003:** The app shall not run two collections for the same profile at the same time.

**OU-PROC-004:** A stopped or crashed child shall not change previously accepted data.

**OU-PROC-005:** The supervisor shall stop owned children when OpenUsage exits.

**OU-PROC-006:** The app shall close unused child processes after their pending operations complete.

**OU-PROC-007:** The app shall not kill unrelated user-owned Codex processes.

**OU-PROC-008:** Each process shall receive only its selected profile's approved environment.

**OU-PROC-009:** A read timeout shall stop that read and record a failure state.

**OU-PROC-010:** Process start, login, and read timeouts shall be configurable only through reviewed Rust constants.

**OU-PROC-011:** Initial defaults shall be 15 seconds for process readiness and 30 seconds for each provider read.

**OU-PROC-012:** A timeout shall not cause an unbounded retry loop.

**OU-PROC-013:** On application sleep or restart, the scheduler shall run at most one catch-up collection per eligible profile.

**OU-PROC-014:** The app shall measure child-process CPU and memory separately from the frontend in performance tests.

### 5.3 Credential and path isolation

**OU-ENV-001:** New native profile homes shall be inside an application-owned local directory.

**OU-ENV-002:** Managed profile-home names shall derive from local UUIDs, not email addresses.

**OU-ENV-003:** The app shall block path traversal, unsafe symlinks, and path escapes before writes.

**OU-ENV-004:** The app shall set restrictive file permissions on managed homes.

**OU-ENV-005:** The app shall treat external and WSL paths as read-only before explicit modification approval.

**OU-ENV-006:** Each WSL profile shall name an approved distribution and Linux home path.

**OU-ENV-007:** The app shall block automatic conversion of a native profile into a WSL profile.

**OU-ENV-008:** Secrets shall never pass to the React frontend.

---

## 5A. Source adapters

### 5A.1 Source levels (Normative)

| Level | Meaning | Default |
|---|---|---|
| Official | An interface that the provider documents for this use | On when the user connects the account |
| Local log | Files that a tool writes on this device | On at first launch. Settings turns a tool off |
| Unofficial | An interface that the provider does not document for this use | Off |

### 5A.2 Rules

**OU-SRC-001:** Each source shall have one Rust adapter. An adapter shall return only readings in the contract of Section 17.

**OU-SRC-002:** Each adapter shall declare its provider, tool, level, metrics, sign-in method, allowed hosts or folders, format fingerprints, and tolerances.

**OU-SRC-003:** An Official adapter shall cite the provider document that describes its interface.

**OU-SRC-004:** An Unofficial adapter shall stay off until the user enables it for that provider.

**OU-SRC-005:** An Unofficial adapter shall not ship before a recorded review of the provider's terms. It shall not ship when those terms forbid it.

**OU-SRC-006:** The project shall disable an adapter when the provider asks.

**OU-SRC-007:** Permitted access has four classes: sign-in inside OpenUsage through the provider's login page or device flow; an API key or token that the user creates on the provider's site and enters once in OpenUsage; the documented output of the provider's own CLI; and local logs or usage files, which need no sign-in. Browser cookies, browser storage or session extraction, page scraping and the saved credentials or session files of another tool are prohibited. Rust stores an entered key in the OS credential store only. It never shows the key again and never logs, exports, backs up or syncs it. Removing the profile deletes the key from the store. The adapter sends the key only to its declared hosts.

**OU-SRC-008:** A session from sign-in inside OpenUsage, or a key that the user enters, shall stay in Rust. It shall use the OS credential store. Private-sync secrets live in the encrypted database instead (OU-SYNC-003). With no store, apply the OQ-5 decision.

| Route | Credential owner | Location |
|---|---|---|
| Provider-managed sign-in: Codex app-server, Claude Code, Gemini CLI, Antigravity and other provider CLIs | The provider's own process | The profile's managed home |
| Device flow or login page that OpenUsage runs | Rust | OS credential store |
| Key that the user creates | Rust | OS credential store |
| Passive capture, such as the Claude status line | No credential | The capture file holds quota fields only |
| No permitted route | None | Refuse the profile and show the reason |

**OU-SRC-009:** An adapter shall contact only its declared hosts. It shall not hide its client identity or bypass a provider control.

**OU-SRC-010:** Every adapter shall obey the collection limits in Section 10.1. A failure shall affect only that adapter's metrics.

### 5A.3 Claude Code adapter

**OU-SRC-011:** The adapter shall read the documented `rate_limits` status-line fields. Its level is Official.

**OU-SRC-012:** Installation shall show the exact Claude Code setting change and require consent. It shall preserve an existing status line and shall offer Undo. Undo shall restore the original setting byte for byte.

**OU-SRC-013:** Capture shall keep only quota fields.

**OU-SRC-014:** These fields exist only during a session, after its first response, and for some plans. An absent window shall stay Not available or Stale. It shall not become zero.

**OU-SRC-015:** The documented fields carry no account ID. These readings shall keep `identity_unverified`.

**OU-SRC-016:** The installed status-line command shall print the original status line, with its exit status, whenever OpenUsage is missing, fails, or cannot capture. Capture shall never change what Claude Code shows.

### 5A.4 Stage 1 sources (Normative)

| Source | Level | Real-account test required for the combined launch |
|---|---|---|
| Codex app-server | Official | Yes |
| Claude Code status line, one profile per Claude config folder | Official | Yes |
| Antigravity `agy usage --json` | Unofficial until a verified fixture and terms review pass | No |
| Local logs through `ccusage` | Local log | Yes, for Codex, Claude Code, and Gemini CLI |
| Other providers | Official when documented, otherwise Unofficial | No blanket real-account requirement. Apply OU-FLEET-005 and AT-141 to every capability. |

The Yes rows require working sources with real evidence. Every named provider requires a documented capability assessment. Implement permitted available capabilities and exercise their adapter failures. Record a specific access, terms or data limitation for each unavailable result under §21. Missing work or an untested assumption remains open. An unofficial source retains its mark. Never promote a local log result into a quota integration.

---

## 5B. Audit

**OU-AUD-001:** Each accepted reading shall have one evidence record: adapter and version, source level, observation time, format fingerprint, check results, reading status, comparison result, and a hash of the redacted response.

**OU-AUD-002:** Evidence shall never contain tokens, cookies, email addresses, prompts, code, or full paths. The app shall not edit evidence after it writes it.

**OU-AUD-003:** A change in a field that an adapter uses shall give `not_available`. A new field that the adapter does not use shall not fail the reading. The app shall record it.

**OU-AUD-004:** An Unofficial reading is Matched only when all of these are true:

1. Its adapter version has a passing real-account test.
2. The second source uses a different interface or data store.
3. Both readings cover the same account and window.
4. Both readings were observed within 300 seconds.
5. Both values are within the declared tolerance. The default is 1 percentage point and 60 seconds for a reset time.

**OU-AUD-005:** A difference beyond tolerance shall give `disputed`. An Official value stays primary. Two Unofficial values shall both show.

**OU-AUD-006:** A real-account test shall compare at least five readings with the provider's own usage display, at two or more usage levels. It shall record adapter version, tool version, date, operating system, and largest difference.

**OU-AUD-007:** Raw test captures shall stay private. A summary shall be published in `docs/provider-evidence.md`. Anyone can submit a summary that contains no account IDs and no raw responses.

**OU-AUD-008:** A change to a used field or its parser shall void the test for that field.

**OU-AUD-009:** Official and Matched readings shall alert normally. An alert from an Unverified reading shall say Unverified. A Disputed reading shall send no alert.

**OU-AUD-010:** Exports shall include each reading's status and source.

---

## 5C. Local logs

### 5C.1 Consent and privacy

**OU-LOG-001:** First launch shall show no setup or consent screen. The app shall read every detected tool unless Settings turns it off. It shall open no log of a tool that is off. Detection shall check only whether known folders exist.

**OU-LOG-002:** The user shall be able to change this selection in Settings.

**OU-LOG-021:** Detection shall check every folder and environment variable that the bundled scanner checks for a tool.

**OU-LOG-022:** A Settings save shall change only the tools that the user changed. Preserve explicit withdrawals across discovery, restart and upgrade. Only repair a historical withdrawal when independent evidence proves a defective save. Timestamps alone cannot distinguish it from a user choice. Preserve ambiguous withdrawals and allow individual re-enablement.

**OU-LOG-023:** A tool that is off shall keep its saved history visible with an Off mark, and one action shall turn it on again. A tool with no detected logs and no saved history shall not appear in usage views.

**OU-LOG-003:** The app shall store only date, tool, model, token counts by type, estimated value, session key, permitted project fields under OU-PROJ-001–003, and log account key. For optional session metrics, §10B limits the additional fields. It shall never store a prompt, response, tool output, or code.

**OU-LOG-004:** Project identifiers, aliases and names shall stay in the encrypted database, backups, and exports that the user requests. The app shall not upload them.

### 5C.2 Running ccusage

**OU-LOG-005:** The package shall bundle one pinned OpenUsage build of `ccusage` for each platform, built reproducibly from the pinned source with the qualified patches in `patches/ccusage/`. Each patch shall be offered upstream and dropped when upstream merges it. Rust shall check the hash before each run. The app shall not run another copy or download one.

**OU-LOG-006:** Each run shall use fixed arguments, no shell, JSON output, offline mode, a minimal environment, time, output, and memory limits, low process priority, and one run at a time.

**OU-LOG-007:** Rust shall parse the output strictly and record the `ccusage` version in the evidence record. An unknown shape shall give Not available for that scan.

**OU-LOG-008:** A `ccusage` failure shall affect only local log data.

**OU-LOG-009:** Newly detected tools default to on for basic local usage only. Preserve explicit withdrawals. Project attribution, live activity and MCP each require their own opt-in. A tool that has not passed the fixture comparison in AT-65 shall carry the Unverified mark. Claude Code, Codex, and Gemini CLI shall also pass real-log acceptance on the owner's computer before release. A `ccusage` upgrade shall pass AT-65 before release.

**OU-LOG-020:** The desktop shall start its bundled scanner internally at launch and on its collection schedule. Normal desktop use shall need no terminal command or separate scanner installation.

### 5C.3 Totals

**OU-LOG-010:** Day, week, and month boundaries shall follow the system time zone at each launch, or the zone that the user picked in Settings. Days already saved shall keep their dates and zone.

**OU-LOG-011:** Saved totals shall survive log deletion. A scan can raise a day total. A lower result shall not replace a saved total. The app shall save it as a difference, and the detail panel shall show it.

**OU-LOG-012:** A repeated scan of the same logs shall give the same totals.

**OU-LOG-013:** An unknown model shall keep its tokens and show Not available for estimated value.

**OU-LOG-014:** Estimated value shall not appear as spend. It shall not be added to money amounts.

**OU-LOG-015:** The app shall group logs by account only when a log records an account ID. A profile link needs a provider-issued ID or an explicit user link. Other logs shall appear under Unknown account. The app shall never infer an account from time, email, or folder name.

**OU-LOG-024:** For each tool, day, model, and token type, saved tokens and estimated value shall equal the bundled scanner's output for the same logs and zone. Thinking tokens shall count once.

**OU-LOG-025:** Usage shall show the tool's real model names. An internal code with no known name shall stay as that code, with Not available for estimated value.

**OU-LOG-026:** When the bundled price table gains a model, saved days of that model shall gain their estimated value. A price that OpenUsage adds beyond the scanner's table shall be marked as an OpenUsage price in the detail panel, which also shows the table's date.

**OU-LOG-027:** Logs that the scanner cannot read, such as archived or compressed sessions, shall give that tool an Incomplete mark, never a silent gap.

**OU-LOG-028:** Local logs shall be scanned at launch, every 10 minutes while the app runs, after a Settings change, and on Refresh Now. A long scan shall show progress, and each tool shall appear when its scan ends. A failed scan shall name its tool and leave the other tools current.

### 5C.4 Views

**OU-LOG-016:** Usage shall have one source control: Provider or This device. The control sets the scope, so numbers need no source label.

**OU-LOG-017:** This device shall offer hourly, daily, weekly, monthly, and custom ranges. It shall break down tokens by input, output, cached, reasoning, and total, and by model and session. Show a project breakdown only for sources authorized under OU-PROJ-001–004. Preserve the overall total when attribution is disabled.

**OU-LOG-018:** A session shall show its quota movement when saved readings exist for its start and end. The app shall not convert a quota percentage to tokens.

**OU-LOG-019:** WSL logs shall use the folder of an approved WSL profile.

---

## 5D. Duplicates

**OU-DUP-001:** Two readings describe one account only when both carry the same provider-issued account ID from the same provider. The app shall then show one account with two sources.

**OU-DUP-002:** Email, label, folder, and matching numbers are not proof. Without a shared ID, both accounts stay, with a Duplicate? mark.

**OU-DUP-003:** The app shall never add provider token totals to local log totals.

**OU-DUP-004:** Within one tool, the app shall rely on the replay and fork handling in `ccusage`. AT-65 shall qualify this handling.

**OU-DUP-005:** The app shall compare weekly totals when one log account matches one provider account. A local total above the provider total shall give a Disputed mark. A local total below it is normal, because other devices can also use the account.

**OU-DUP-006:** Usage shall open on one combined total of the local log usage of every tool that is on. Different tools read different logs, so their totals add with no mark. A per-tool view and custom groups of tools are views that the user picks, and the choice shall survive restart. Where overlap or different day boundaries prevent proof, the combined value shall show Not available.

**OU-DUP-007:** The app shall never add quota percentages or credits across accounts or tools.

**OU-DUP-008:** The app shall scan one folder once, by resolved path, whatever links lead to it.

---

## 6. Quota, reset, and credit data

Sections 6.1 and 6.3 name Codex fields. Other adapters shall apply the same validation, display, and history rules to the fields that they supply.

### 6.1 Quota collection

**OU-QUOTA-001:** The collector shall use `account/rateLimits/read`.

**OU-QUOTA-002:** The collector shall prefer `rateLimitsByLimitId` when it is present.

**OU-QUOTA-003:** The collector shall use legacy `rateLimits` only as a fallback and shall not double-count it.

**OU-QUOTA-004:** Every quota record shall retain limit ID, name, role, duration, used percentage, reset time, observation time, and source.

**OU-QUOTA-005:** A 300-minute window shall be labeled Five-hour.

**OU-QUOTA-006:** A 10,080-minute window shall be labeled Seven-day.

**OU-QUOTA-007:** Other positive durations shall retain their provider duration and optional provider name.

**OU-QUOTA-008:** Daily, monthly, and model-specific labels shall appear only when supported by returned identity or duration data.

**OU-QUOTA-009:** The app shall show the provider-used percentage unchanged when it is valid.

**OU-QUOTA-010:** The UI shall call `100 - usedPercent` Remaining. The detail panel shall state that it is derived.

**OU-QUOTA-011:** The app shall reject invalid, non-finite, or out-of-range percentages from the current display.

**OU-QUOTA-012:** The app shall preserve redacted validation evidence for an invalid value.

**OU-QUOTA-013:** The app shall show a countdown only when `resetsAt` exists and is valid.

**OU-QUOTA-014:** The UI shall show reset timestamps with the selected time-zone name or UTC offset.

**OU-QUOTA-015:** After the reset time passes, the app shall show a Reset due mark until a new accepted reading confirms a new window.

**OU-QUOTA-016:** A sparse `account/rateLimits/updated` event shall never delete an omitted field.

**OU-QUOTA-017:** After a sparse update, the collector shall request a bounded full read before changing credit or reset-completion state.

**OU-QUOTA-018:** The UI shall show the provider's rate-limit-reached type when returned.

**OU-QUOTA-019:** Each quota bucket shall show its last successful collection time and current state.

**OU-QUOTA-020:** The app shall retain accepted quota history until the user deletes it or applies an explicit retention action.

**OU-QUOTA-021:** The app shall not add used percentages from different windows.

**OU-QUOTA-022:** The app shall distinguish a missing quota bucket from an explicit not-applicable result.

### 6.2 Quota reset confirmation

**Normative reset rule:** A clock alone never confirms a completed quota reset.

A reset is **confirmed** only after an accepted full provider snapshot shows new-window evidence. New-window evidence requires all of these conditions:

1. The previous accepted bucket has a valid `resetsAt` value.
2. The new full snapshot was observed at or after that prior reset time.
3. The new bucket has a later `resetsAt` value.
4. The new `usedPercent` is lower than the previous accepted `usedPercent`.
5. The bucket identity, role, and duration are compatible.

If any condition is missing, the app shall not announce reset completion. It shall keep the new measurement and show “Reset status not confirmed” when needed. This rule is conservative. It can omit a real reset alert rather than report an unverified reset.

**OU-RESET-001:** A confirmed reset shall create one new local alert-window generation.

**OU-RESET-002:** Reset confirmation shall not rely on a decrease in usage alone.

**OU-RESET-003:** Reset confirmation shall not rely on a changed timestamp alone.

**OU-RESET-004:** The app shall not repeat an earlier reset-completion alert after restart.

**OU-RESET-005:** Only an Official or Matched reading can confirm a reset.

**OU-RESET-006:** A window that a source stops reporting after its reset time is not reset evidence, and it is not zero.

### 6.3 Provider credits

**OU-CREDIT-001:** The UI shall display provider-returned workspace credit details only when supplied.

**OU-CREDIT-002:** The UI shall label provider credits separately from subscription prices and API billing.

**OU-CREDIT-003:** The authoritative earned reset-credit count shall be `availableCount` when returned.

**OU-CREDIT-004:** Optional credit rows shall show title, status, grant time, and expiry when returned.

**OU-CREDIT-005:** A null credit-detail array shall mean details are not available, not that the count is zero.

**OU-CREDIT-006:** An empty credit-detail array shall not override a separate authoritative count.

**OU-CREDIT-007:** The app shall not provide a control to spend earned reset credits.

**OU-CREDIT-008:** The app shall show the provider-returned effective monthly credit limit when it exists.

**OU-CREDIT-009:** The app shall show the provider-returned spend-control state when it exists.

**OU-CREDIT-010:** The app shall never describe provider workspace credits as confirmed subscription payments.

---

## 7. Token activity and statistics

This section applies to provider-reported activity. Section 5C applies to local log activity.

**OU-ACT-001:** The collector shall use `account/usage/read` when the authentication mode supports it.

**OU-ACT-002:** The UI shall display `summary.lifetimeTokens` when present.

**OU-ACT-003:** The UI shall display `summary.peakDailyTokens` when present.

**OU-ACT-004:** The UI shall display `summary.longestRunningTurnSec` when present.

**OU-ACT-005:** The UI shall display `summary.longestStreakDays` when present.

**OU-ACT-006:** The UI shall display `summary.currentStreakDays` when present.

**OU-ACT-007:** The app shall keep provider `dailyUsageBuckets[].startDate` unchanged.

**OU-ACT-008:** The app shall store each accepted token total as an exact nonnegative decimal integer.

**OU-ACT-009:** The UI shall distinguish account-wide activity from application-specific activity.

**OU-ACT-010:** If the provider gives shared Codex/Work activity, the UI shall label it Shared account activity.

**OU-ACT-011:** The app shall not invent separate Work, Codex, model, request, or message counts. Model values from local logs shall stay in the This device scope under OU-LOG-016.

**OU-ACT-012:** Null summary fields and null daily buckets shall be handled independently.

**OU-ACT-013:** A repeated daily total for one profile, provider date, and source scope shall replace the prior current total.

**OU-ACT-014:** An accepted replacement shall be atomic with its observation metadata.

**OU-ACT-015:** The app shall retain historical summary snapshots without treating them as event history.

**OU-ACT-016:** The UI shall show active days and daily totals for the known coverage period.

**OU-ACT-017:** The UI shall label incomplete or unknown daily-bucket coverage.

**OU-ACT-018:** The app shall not convert a provider date-only value by applying a time-zone offset.

**OU-ACT-019:** Provider token integers shall be parsed without passing through an imprecise JavaScript number.

**OU-ACT-020:** The UI shall show Not available for invalid integers or missing metrics.

**OU-ACT-021:** The app shall use separate freshness times for activity and quota reads.

**OU-ACT-022:** The app shall not equate quota percentage with a token count.

---

## 8. Heatmaps and account comparisons

### 8.1 Heatmap behavior

**OU-HEAT-001:** Every account detail screen shall show an individual daily token heatmap.

**OU-HEAT-002:** The dashboard shall show a combined heatmap for eligible selected identities.

**OU-HEAT-003:** Both heatmaps shall support Daily, Weekly, and Cumulative modes.

**OU-HEAT-004:** The combined view shall include account-selection controls.

**OU-HEAT-005:** All eligible connected, distinct verified identities shall be selected by default.

**OU-HEAT-006:** Each cell shall show provider date, exact token count, source scope, and coverage state through an accessible detail view.

**OU-HEAT-007:** A missing day shall not display as a verified zero-token day.

**OU-HEAT-008:** A provider-reported zero shall display as zero.

**OU-HEAT-009:** Combined daily totals shall sum only distinct identities with compatible dates and scopes.

**OU-HEAT-010:** Incompatible or identity-unverified profiles shall be excluded from verified totals with a stated reason.

**OU-HEAT-011:** Weekly mode shall use ISO weeks, Monday through Sunday.

**OU-HEAT-012:** Partial weeks shall carry an Incomplete label.

**OU-HEAT-013:** Cumulative mode shall sum available daily totals from the selected period start.

**OU-HEAT-014:** A cumulative heatmap total shall not be labeled Lifetime tokens without complete lifetime coverage.

**OU-HEAT-015:** Combined daily peak shall be the maximum of the combined daily sums.

**OU-HEAT-016:** Combined daily peak shall not sum separate account peak values.

**OU-HEAT-017:** Combined active-day counts shall use the union of dates with verified positive activity.

**OU-HEAT-018:** Combined streak values shall show Not available when missing days can change the result.

**OU-HEAT-019:** Combined longest task shall use the maximum compatible reported account value.

**OU-HEAT-020:** Combined lifetime tokens shall sum only compatible provider-reported lifetime totals from distinct verified identities.

**OU-HEAT-021:** Every combined metric shall show member count, exclusions, and provenance.

**OU-HEAT-022:** The UI shall allow a date range, account comparison, trend view, and contribution breakdown.

**OU-HEAT-023:** Charts shall have keyboard navigation and a non-color representation.

**OU-HEAT-024:** Charts shall provide an equivalent text table.

**OU-HEAT-025:** Activity export shall include provider date, profile, identity confidence, scope, observation time, and inclusion rule.

**OU-HEAT-026:** A heatmap shall show either provider-reported activity or local log activity. It shall not add the two.

**OU-HEAT-027:** A local log heatmap shall keep the day boundary from OU-LOG-010.

### 8.2 Aggregation algorithm (Normative)

1. Take the latest accepted daily bucket for each profile, provider date, and scope.
2. Remove archived or unselected profiles.
3. Group profiles only when they have the same verified identity key.
4. Choose one source profile per verified identity. Do not add duplicate profiles.
5. Exclude identities with incompatible metric scopes or calendar definitions.
6. Sum exact integer token values for each provider date.
7. Mark days incomplete when selected eligible identities have missing data.
8. Compute weekly sums from compatible reported dates.
9. Compute cumulative values only for the selected reporting period.
10. Keep provider lifetime totals separate from historical cumulative values.

Selection of a representative profile for duplicate identities shall use the newest accepted compatible reading. A tie shall use the lexicographically smaller profile UUID. The UI shall list excluded duplicates.

---

## 8A. Sharing

**OU-SHARE-001:** The app shall create Wrapped summaries and heatmap images locally, as PNG and SVG, with no network access.

**OU-SHARE-002:** An image shall contain no email address, account label, project name, path, or device name.

**OU-SHARE-003:** The app shall show a preview. Saving shall be an explicit action.

**OU-SHARE-004:** Missing days shall stay distinct from zero. Estimated value shall say Estimated.

**OU-SHARE-005:** An image shall show the OpenUsage name and repository address. The user can remove them.

**OU-SHARE-006:** The SVG shall render in a GitHub README.

**OU-SHARE-007:** A usage receipt shall offer seven-day, thirty-day, and calendar-month summaries from accepted local history. It shall show tokens, estimated API value, and active days when available. A missing component shall not become zero.

**OU-SHARE-008:** Estimated API value can be prominent and rounded for display. Its label shall retain Estimated. The detail panel shall show the pricing basis, period, source scope, and missing coverage. It shall not claim actual spend, savings, or return on investment.

**OU-SHARE-009:** An optional subscription-price comparison shall retain its entered currency, billing interval, account association, and period. It shall not claim a payment occurred. Unmatched accounts, periods, or currencies shall not produce a ratio or savings figure.

**OU-SHARE-010:** Personal records and milestones shall derive only from accepted history. Public cards shall retain the selected period and permitted fields. They shall not claim verified productivity, code quality, or provider-certified usage.

---

## 9. Subscriptions

### 9.1 Data entry

**OU-BILL-001:** The user shall be able to create, edit, archive, and delete subscription records.

**OU-BILL-002:** Each subscription shall support provider, plan, tier, currency, price, interval, start, renewal, end, and auto-renew state.

**OU-BILL-005:** Manually entered billing data shall have source `user_confirmed`.

**OU-BILL-013:** Currency totals shall remain separate. The app shall not perform automatic exchange conversion.

**OU-BILL-014:** The app shall show whether each deadline is user-confirmed or unknown.

**OU-BILL-016:** The app shall show upcoming subscription deadlines.

**OU-BILL-018:** Financial displays shall show currency codes and exact decimal amounts.

Section 22.1 lists the billing requirements that baseline 3.0 removes. The former Section 9.2, receipt import protection, is removed.

---

## 10. Monitoring, refresh, and alerts

### 10.1 Collection schedule

**OU-MON-001:** Eligible profiles shall have a collection cycle at the user-selected interval while the process runs. The user selects 60 to 3,600 seconds in whole minutes. The default is 300 seconds. One setting applies to all profiles. Under load, measure delay under OU-SCALE-001. Never increase concurrency or replay missed reads to catch up.

**OU-MON-002:** A normal collection shall not start less than the selected interval, and never less than 60 seconds, after the previous scheduled start for the same profile. A rate-limit or backoff response from the provider extends that profile's interval until the provider permits a new read. An adapter can declare a higher floor for its provider. The UI then shows the effective interval. Precedence for each profile, highest first: an explicit provider retry time, transient backoff (OU-MON-008), then the selected interval. Refresh Now and a provider update event can start one read early only when the first two permit it and the cooldown of OU-MON-005 passed. Any started read sets the next scheduled start to its own start plus the interval. A changed interval applies from the previous scheduled start, or at once if that time is past. Starts for profiles of one provider are at least 2 seconds apart. After wake or restart, OU-MON-013 applies. The local log scan keeps its own 10-minute schedule (AT-117). Passive capture has no interval.

**OU-MON-003:** At most two collections shall run at the same time.

**OU-MON-004:** The scheduler shall stagger eligible profiles. Apply OU-SCALE-001 when work exceeds the nominal cycle.

**OU-MON-005:** Refresh Now shall respect an active request, provider backoff, and a 30-second per-profile manual-refresh cooldown.

**OU-MON-006:** A provider update event shall schedule one bounded full read, not an unlimited event-triggered loop.

**OU-MON-007:** A transient failure shall use exponential backoff with jitter.

**OU-MON-008:** Transient backoff delays shall be 30, 60, 120, 240, 480, 960, 1,920, and 3,600 seconds before further retries.

**OU-MON-009:** Random jitter shall change a delay by no more than 20 percent.

**OU-MON-010:** An explicit provider retry time shall override a shorter local retry delay.

**OU-MON-011:** Persistent invalid authentication shall pause collection until reconnect.

**OU-MON-012:** Offline mode shall preserve accepted data and suppress immediate repeated requests.

**OU-MON-013:** Wake or restart shall trigger at most one immediate eligible read per profile.

**OU-MON-014:** Missed intervals shall not be replayed.

**OU-MON-015:** Pausing monitoring shall stop scheduled provider reads but retain local viewing functions.

**OU-MON-016:** The tray shall not claim that monitoring continues after application exit.

**OU-MON-017:** The app shall offer Start at login as a setting. The default shall be off. A start at login shall restore the selected compact surfaces, defaulting to the tray with no dashboard and shall wait 60 seconds before its first scan.

### 10.2 Notification events

**OU-ALERT-001:** The app shall support usage alerts at 80%, 90%, and 100% used.

**OU-ALERT-002:** A threshold event shall fire only when a fresh accepted reading first crosses its level.

**OU-ALERT-003:** Repeated reads in the same confirmed window shall not repeat the same threshold event.

**OU-ALERT-004:** The app shall send a reset-completed alert only after reset confirmation under Section 6.2.

**OU-ALERT-005:** The app shall send one renewal alert, one day before a subscription renews or expires.

**OU-ALERT-007:** Confirmed invalid credentials shall produce one actionable authentication alert.

**OU-ALERT-008:** Three consecutive transient failures shall produce one collection-failure alert.

**OU-ALERT-009:** The user shall be able to enable or disable each alert type.

**OU-ALERT-010:** The user shall be able to set per-profile overrides and quiet hours.

**OU-ALERT-011:** An alert shall identify the profile, event, evidence time, and next action.

**OU-ALERT-012:** The app shall store a durable event key before notification delivery.

**OU-ALERT-013:** Restart shall not repeat an alert with a completed durable event key.

**OU-ALERT-014:** After wake, the app shall recheck overdue local deadlines once.

**OU-ALERT-015:** The app shall not repeatedly send the same past-due reminder.

**OU-ALERT-016:** The notification center shall show delivery state and the source of the event.

**OU-ALERT-017:** If the first reading in a confirmed window exceeds several thresholds, the app shall send only the highest applicable threshold alert.

**OU-ALERT-018:** After that first alert, lower satisfied thresholds shall be marked delivered for the window to prevent later duplicate alerts.

**OU-ALERT-019:** Alert behavior shall follow the reading status under OU-AUD-009.

**OU-ALERT-020:** Alerts shall fire while the app runs in the tray with no window open.

**OU-ALERT-021:** Every alert shall also appear in the app. A missing or stalled notification service shall not delay the app. Opening an alert shall show the account and limit that it concerns.

### 10.3 Alert identity and quiet hours

Quota threshold event keys shall include: local profile UUID, verified identity key if available, limit ID, window role, duration, confirmed window generation, and threshold. A change in expected reset time shall not create a new window generation without reset confirmation.

For a local deadline, the event key shall include: record UUID, deadline kind, deadline date/time, and reminder offset. Editing a deadline shall create a new key only when the actual deadline changes.

The default quiet period shall be **22:00–08:00** in the selected local time zone. Notifications during this period shall be queued. The app shall deliver queued reminders at 08:00 if they remain relevant. Authentication and collector-failure alerts shall also respect quiet hours unless the user changes this policy.

---

## 10A. Limit insights

Each limit shows one picture: the current value, a ghost mark for the usual value, a range ahead of now for the run-out time, and a badge when others also see unusual drain. The [research record](reviews/2026-12-17-limit-insights-research.md) holds the sources.

**OU-INS-001:** Predicted usage shall be computed on the device from that person's own accepted readings. With fewer than 10 completed comparable windows of a limit, it shall show an "At this pace" line with one run-out time from the last 30 minutes.

**OU-INS-002:** With 10 or more such windows, it shall show a run-out range from the 10th to the 90th percentile of past pace errors at a similar point in the window, only if the midpoint of that range had a lower median error than the pace line on those windows. Otherwise the pace line stays. A range that reaches the reset shall show Lasts until reset.

**OU-INS-003:** Both shall hide after a gap of 10 minutes or more, when pace is zero or negative, or when adjacent 15-minute rates differ more than twofold. A prediction shall never enter a notification, an account choice, or a provider reading.

**OU-INS-004:** Ghost Mode shall compare the current value with that person's usual value at the same point in the window. It shall show an Unusual badge when the value falls outside their 10th to 90th percentile for two consecutive readings.

**OU-INS-005:** Community Weather shall be off by default. A person who opts in sends one yes or no per account, limit, and three-hour UTC block: whether the Unusual badge is on. It sends no amounts, times, or identifiers beyond what rate limiting needs. One vote counts per signed-in account, group, and block. Raw votes shall be deleted within 24 hours.

**OU-INS-006:** Weather shall group by provider, plan, and window duration. A group's share shall appear only with at least 25 distinct participants and at least 5 in each answer, rounded to 5%. After four weeks of history, a share is unusual only when it clearly exceeds that group's usual share for the same hour of the week. Otherwise the view shows Not enough reports yet. Weather shall never attribute a cause to the provider.

---

## 10B. Account and usage analysis for the first release

These rules apply to the combined release in §0.4. They add no permission to inspect another tool's credentials or to control workloads. Sections 1.3, 5A, 14 and 21 still apply. A missing implementation does not qualify as an unsupported source. Each numbered rule in §10B is mandatory. Each imperative specifies what OpenUsage shall do.

### 10B.1 Account capacity and isolation

**OU-SCALE-001:** Keep at most one pending scheduled read per profile. Serve due profiles in order of earliest eligible time. Break ties by stable profile ID. A queued manual request for the same profile shall use the same read. Skip blocked or archived profiles. A slow provider shall not stop other eligible work. Show the last observation. Show Queued while a read waits and Delayed when it misses the next nominal cycle. A delay shall never change freshness. The selected interval is a target, not a guarantee during overload.

**OU-SCALE-002:** Page or stream profiles, history, comparison data and exports. Use stable ordering and a consistent snapshot for each traversal. A page boundary shall not omit or repeat an item. Keep bounded provider concurrency, scanner limits, payload limits and rate limits. If an approved sync snapshot exceeds a transport limit, send bounded parts under one revision. Publish only a complete authenticated revision. Keep the last complete revision during failure. Never discard accounts to fit a display or payload.

**OU-SCALE-003:** Preserve IDs, grants, encrypted data, archived state and history when upgrading a ten-profile installation. Remove count restrictions from creation, reactivation, import, database constraints, IPC, backup inspection and restore together. An older incompatible reader shall refuse the newer schema before writing. On interrupted migration, reopen the last valid state.

**OU-FLEET-001:** Let the user search by local alias, filter by provider or status, group, reorder, hide and select accounts. Group membership shall not establish identity. Show all active accounts by default. Hide and reorder shall affect presentation only. Save layout choices locally. Offer a reset to defaults. A transient filter shall not disable monitoring or sharing. Combine alias, provider, account selection and status by intersection. Match a trimmed alias query as a case-insensitive substring. Retain every matching profile when aliases coincide. Clearing comparison filters restores all active rows without changing quota direction, grants or saved readings.

**OU-FLEET-002:** Show counts of active accounts, accounts that need sign-in, accounts with missing readings, and accounts with a low window. Count each profile once per category. Categories can overlap. Selecting a count shall show its members. Low means at most 25% remaining in any fresh valid window. A filter on saved values may include stale rows with their marks. Separate missing, stale, disconnected, paused and failed states. A saved reading shall retain its observation time on sign-out. Offer the relevant reconnect or retry action.

**OU-FLEET-003:** Let the user switch between used and remaining, inspect actual durations, reset times, source age, permitted credits and pace, and select accounts for comparison. Keep shared pools distinct from independent limits. Do not sum overlapping pools or align unknown durations. Keep provider order independent of predictions. A usage-direction preference changes the display only. Low thresholds always use remaining quota. For a full roster, offer a compact view and optional automatic page cycling. Pause cycling on focus, interaction, hidden windows or reduced motion. Never advance during sign-in. Offer one group per provider with separate account rows and visible matching and total counts.

For a window with known fixed start and end, mark even pace as elapsed time divided by full duration at observation, reversed in remaining mode. Hide the marker for unknown bounds, expired or rolling windows. For a fresh comparable window show the observed percentage-point rate over the last 30 minutes. Label a complete flat interval Idle. For a valid positive pace under OU-INS-001–003, project used percentage at reset as observed usage plus rate times remaining time. Keep projected values above 100% distinct from the actual capped meter. Fast burn means a projection above 100%, On pace means at most 100%. Suppress projections for incomplete, stale, inconsistent or suppressed inputs. Show unavailable rather than Idle for missing evidence. Count each account with any fast window once under High burn. Keep this count separate from low quota and sign-in. It shall never drive an alert, ranking or switch. Count an account as nominal only with complete current evidence and no attention state. Never infer health by subtracting overlapping counts.

**OU-FLEET-004:** Retired in baseline 3.5 under SC-048. OpenUsage does not select a default account or launch a tool instance. Profile isolation for collection stays under OU-ACCT and AT-118.

**OU-FLEET-005:** For each provider show whether the app can read quota, balance, activity, cost, history and sign-in state. Reuse one capability record in the desktop, CLI and approved web views. Review Codex, Claude Code, Gemini CLI, Antigravity, Cursor, GitHub Copilot, OpenCode, Grok, Kimi, GLM, MiniMax, Qwen, Mistral, OpenRouter, DeepSeek, Muse, Droid, Windsurf, Kiro, Cline and each bundled log source. Record the allowed interface, account scope, authentication, terms, version, platform, fields and acceptance result per capability. Qualify supported integrations under §§5A–5B. Record the specific evidence for each unavailable capability. Never use one unverified tool to infer another's results.

**OU-FLEET-006:** Adding a provider shall use a versioned adapter contract. Validate its fields and declared hosts or folders before use. An adapter failure shall affect only that source. A user shall be able to disable it without losing history. Do not load arbitrary executable plugins into the renderer.

### 10B.2 Project consent and attribution

**OU-PROJ-001:** Project analysis shall default to off for each log source, including after upgrade. Granting folder access shall not enable it. Explain the fields and local use before opt-in. With consent off, discard project fields at the ingestion boundary. Keep non-project totals. Existing project fields shall remain inaccessible until the user explicitly chooses to retain them or delete them. Restoring a backup shall not grant consent.

**OU-PROJ-002:** With consent, keep a local opaque project ID and a display alias. A source-provided project name can supply the initial alias. Never store a raw project path in usage records. Use source-scoped stable evidence. Equal folder names, a nearby timestamp, Git remote, account email or model shall not prove that two projects are the same. Let the user link or unlink aliases without rewriting original token counts. An ambiguous record goes to Unknown project. Do not split a session across projects without event-level evidence.

**OU-PROJ-003:** Revocation shall stop attribution, invalidate pending imports and clear project views and caches. Offer deletion of local mappings and names without deleting usage totals. Explain that earlier user exports and backups remain independent. Do not upload project data or show it on a shared surface, in notifications, diagnostics, agent responses or presentation mode. Include project fields in a local export only on explicit selection. Escape spreadsheet formulas in text cells.

**OU-PROJ-004:** For a selected period and sources, drill down from project to tool, model, session and recorded request when available. Show token types, estimated value, activity over time, share of the selected total and prior-period difference. Support search, sorting, range selection, comparison and export. Keep unknown and unattributed contributions visible. Use the immediately preceding equal number of local calendar days for the prior period. Show the absolute difference. Omit relative change if the prior count is zero or unknown. Project totals plus unknown shall equal the corresponding deduplicated local total for the same filters. Never allocate account-wide quota to a project by token share.

### 10B.3 Tokens, cache, cost and live activity

**OU-CACHE-001:** Each adapter shall declare if input includes cache reads or writes and if output includes reasoning. Preserve missing fields. Normalize disjoint counts once. Display uncached input, cache reads, cache writes, output and reasoning where available. A subset shall not increase its parent total. If overlap is unknown, keep the source total and mark the split unavailable.

**OU-CACHE-002:** Input cache hit rate is 100 times cache-read tokens divided by total input tokens including cached input. Count each input token once. Include cache creation once when it is input. Compute the ratio of summed counts for the selected scope. Never average row percentages. A zero denominator, missing component, incompatible scope or reads greater than input shall give no rate. Show the reason. A measured zero with positive input shall show 0%. A request hit rate requires explicit per-request evidence and its own label.

**OU-COST-001:** Separate subscription price, reported balance, metered usage reported by a permitted source and equivalent API value. Keep direct, subscription, Bedrock and Vertex scopes separate. A tool name alone shall not identify its billing channel. Use the effective price and currency for each component. Show incomplete price coverage. A partial sum shall identify priced and unpriced quantities. Never add different currencies. Optional local price overrides and exchange rates shall retain their date and source and shall be reversible. Keep the original scanner estimate available. Show estimated cache savings only when both prices and quantities cover the same tokens. Never call that amount money paid or saved on a subscription. A billing channel is descriptive metadata from an allowed source. It grants no API access. Section 1.3 and OU-SRC-007 still apply. Use manually entered dated local exchange rates only. Show conversion separately in the selected target currency. Do not contact a rate service.

**OU-RATE-001:** Use output tokens divided by elapsed generation seconds. Display observed generation speed only when output count and a positive generation duration refer to the same generation. Time to first token requires a request start and first output timestamp on the same time base. For token burn, divide the deduplicated activity count in the selected interval by its elapsed minutes. Report the interval and coverage. Missing time, sleep gaps and overlapping intervals shall not produce a fabricated rate. Keep a live value separate from a historical average. Use §10A for forecasts.

**OU-AGENT-001:** With separate opt-in per tool, off by default, show concurrent tool and session activity, parent and child sessions, active, waiting for approval, idle, finished and unknown states when supplied. Show counts of requests, tool calls and failures. Do not infer success from silence. Use opaque session, parent and request IDs, bounded event kinds, counts, states and timing only. Never store commands, arguments, file contents or message text. An approval action may open the originating tool. It shall never approve work. On withdrawal, stop accepting events, clear pending and live events and offer deletion of saved metadata. Deduplicate parent totals that include child activity. If overlap is unknown, show separate totals.

### 10B.4 Interfaces and defaults

**OU-PORT-001:** Provide the same scoped readings through the desktop, tray, terminal dashboard, versioned JSON, documented Waybar, KDE Plasma, GNOME and tmux integrations, and approved private phone views. Permit installation of the website on a phone. Support AppImage and an Arch package with AUR instructions. Test CachyOS with Plasma 6 and Wayland. Installation, upgrade and removal shall preserve unrelated panel settings. No panel may start its own provider collection.

**OU-PORT-002:** Provide an optional local read-only MCP interface over standard input and output. Require explicit enablement and selection of shared accounts and fields. Return the approved subset of saved status JSON, quota windows, observation times, source states and user-defined budget thresholds. No network listener, provider calls, credentials, project names, raw account IDs or control methods. Disable access immediately on revocation or database lock. A budget warning shall not block or reroute a request. Expose this as a read-only stdio command under OU-CLI-002. Configure grants in the desktop only.

**OU-PORT-003:** Keep daily monitoring available without a shell, a separate server, a model download or an OpenUsage account. Provider quota still needs its authorized source. Let users select visible metrics, period, density, order, display direction and thresholds from OU-ALERT-001. Retain preferences across restarts and offer a reset without changing history, consent or provider settings. For missing permissions, expired sign-in or an offline provider, give an in-app action to select a folder, sign in again or retry when online. Show implementation details only on request.

**OU-PORT-004:** Let a person use a desktop widget, panel or bar item, tray panel, or a single status icon without opening the dashboard. Ship a resizable standalone desktop widget and platform status entry on each supported desktop OS. Include a Plasma 6 desktop and panel widget on CachyOS, a GNOME panel entry, a Waybar module and a tmux status segment. A CLI recipe alone does not satisfy an interactive widget. Respect the host's placement controls. Allow several instances with different scopes. No forced dashboard, permanently raised overlay or second collector.

**OU-PORT-005:** From each compact surface offer direct access to a compact menu or settings view. Support connecting an account, selecting local tools, managing permissions, inspecting readings and alerts, reconnecting, manual refresh, pause, resume, login start, local export, opening the dashboard and quitting. Use focused dialogs for sign-in and file selection. No routine action shall require the full dashboard or a shell. Keep the existing sign-in, consent, cooldown and export safeguards. With no accounts, offer connection or local readings. With no host or after losing the last surface, keep a reachable launcher action to restore controls. Never strand a hidden process. Opening another surface shall not start another monitor. Quit stops collection and marks remaining displays inactive.

**OU-PORT-006:** Save each surface's accounts, providers, limits, metrics, order, density, used or remaining mode, reset display, icon content and theme locally. Support icon alone, text, bars and grouped account rows where space permits. Support compact and expanded views, one or two columns, adjustable page size including 12 and 16, and optional cycling under OU-FLEET-003. Reflow without losing rows. Offer a preview and per-surface reset. Keep Light, Dark and System plus selectable accessible accents. Allow monitor choice where the host permits, recover off-screen widgets after unplugging and keep each instance keyboard accessible. Respect presentation mode, scaling, visible focus, contrast and reduced motion. Hide private identifiers from public panel text by default. Removing a widget shall preserve all account data, permissions and other instances.

---

## 11. User interface and accessibility

### 11.1 Required screens

**OU-UI-001:** The app shall provide three primary pages: Overview, Usage, and Settings. These pages or their dialogs shall provide accounts, account detail, tools, compare, token activity, subscriptions, notifications, and sharing.

**OU-UI-002:** The dashboard shall show active account count, plan breakdown, quota summary, data freshness, deadlines, activity statistics, and combined heatmap.

**OU-UI-003:** Account Detail shall show identity state, plan, quota buckets, reset credits, activity, individual heatmap, subscription, and errors.

**OU-UI-004:** Compare shall align quotas only when limit ID and window duration are compatible.

**OU-UI-005:** The UI shall support search by profile label and returned email. This search belongs to local account management. Compare uses local aliases only under OU-FLEET-001. Never use email to bind accounts or expose it in presentation mode.

**OU-UI-006:** The UI shall support filters by tool, plan, connection, quota state, reading status, deadline, and reporting period.

**OU-UI-007:** The app shall provide Light, Dark, and System themes.

**OU-UI-008:** The tray menu shall contain Open Panel, Open Dashboard, Refresh Now, Monitoring Status, and Quit. On Linux, its first item opens the panel.

**OU-UI-009:** The user shall select a time zone from recognized IANA time-zone names.

**OU-UI-010:** The UI shall format numbers and dates for the selected locale without changing stored values.

**OU-UI-011:** The app shall export selected data as CSV or JSON with source, units, scope, status, and coverage. Offer the same export from compact controls. Preview the accounts, period, fields, redactions and destination before writing. Cancel without creating a file. Require explicit overwrite confirmation. Do not export hidden project data through a saved layout.

**OU-UI-012:** All primary functions shall work with a keyboard alone.

**OU-UI-013:** Every interactive control shall have an accessible name and visible focus state.

**OU-UI-014:** The app shall supply non-color chart labels and text-table alternatives.

**OU-UI-015:** Errors shall state the problem and a user action that can resolve it when known.

**OU-UI-016:** Each page shall show the selected profile or reporting scope.

**OU-UI-017:** A data card shall show the latest accepted observation time or Not available.

**OU-UI-018:** Quota reset links shall lead only to documented official provider pages.

**OU-UI-019:** The app shall not show synthetic readings in a connected production view.

**OU-UI-020:** A clearly marked demonstration mode may use test data only when the user enables it explicitly.

**OU-UI-021:** Minimize to tray shall leave monitoring active only while the OpenUsage process continues.

**OU-UI-022:** Quit shall stop monitoring and terminate only OpenUsage-owned child processes.

**OU-UI-023:** The Settings view shall include a guarded Delete All Local OpenUsage Data action.

**OU-UI-024:** By default the tray shall show the lowest remaining quota and its mark. A custom icon may show a chosen reading instead. Keep the default summary reachable in the panel. The icon shall be legible on light and dark panels and shall show its state by shape or text, not by color alone.

**OU-UI-025:** When logs exist, first launch shall reach local history with no account sign-in.

**OU-UI-026:** The user shall be able to reorder and hide Overview cards, and to reset the layout. A mark, Not available, and an error shall stay visible on any shown card.

**OU-UI-027:** Quota history graphs shall use saved readings for any range. Provider token graphs shall start at daily, because the provider supplies daily buckets.

**OU-UI-028:** Overview shall expose remaining capacity and estimated API value. A joined user shall also have access to their rank. Each number shall retain its own scope, freshness, and detail panel. An unavailable source shall not hide other available values.

**OU-UI-029:** The tray panel shall show the limits that the user chooses, with bars and reset countdowns. The user chooses the tools, accounts, and limits that appear, their order, what the icon shows, and the refresh interval. `openusage status --json` shall feed documented Waybar, KDE, and GNOME bar widgets. The tray interval controls display redraw only. Routine provider reads keep the interval floor of OU-MON-002. A countdown or display redraw shall not start a read. Manual refresh follows OU-MON-005.

**OU-UI-030:** One view shall order each tool's accounts by the room left in their tightest limit, then by the soonest reset. This is a separate capacity sort. Switching to it shall preserve the manual order for return. Put missing values last and break ties by stable profile ID within each tool.

**OU-UI-031:** Open views shall show new accepted data after each scan, collection, or Settings save, with no restart.

**OU-UI-032:** A calendar date shall show as the same date in every time zone. A reset time shall show in local time with a countdown. A limit reset and a plan renewal shall be separate labelled dates.

**OU-UI-033:** With no logs and no accounts, every page shall open with its empty or Not available state. No page shall be blank.

**OU-UI-034:** Only one app instance shall run. Opening the app again shall show the running instance's window, also when no tray is available.

**OU-UI-035:** Settings shall show the app version, commit, scanner version with its patch set, and schema version. A Report a problem action shall copy redacted diagnostics under OU-SEC-011.

### 11.2 Accessibility target

**OU-ACC-001:** Core UI behavior shall meet WCAG 2.2 AA intent.

**OU-ACC-002:** The release tests shall cover keyboard use, color contrast, zoom, screen-reader labels, and chart alternatives.

**OU-ACC-003:** The application shall not rely only on color to show data state.

**OU-ACC-004:** A provider error shall not move keyboard focus without an announced reason.

**OU-ACC-005:** Heatmap date details shall be available without hover.

**OU-ACC-006:** The UI shall respect the system reduced-motion setting. No animation shall run while it is on.

**OU-ACC-007:** The window and the tray panel shall stay readable and fully on screen at 100% to 200% display scaling, on every monitor.

---

## 11A. Command line

| Command | Result |
|---|---|
| `openusage` | Current quotas and today's usage |
| `openusage status --json` | The same data as versioned JSON |
| `openusage statusline` | One line for tmux and shell prompts |
| `openusage report` | Local log totals, with no database needed |
| `openusage app` | Opens the desktop app |
| `openusage doctor` | Checks the environment and prints each fix |

**OU-CLI-001:** The CLI shall have no webview dependency.

**OU-CLI-002:** By default CLI commands shall read saved data only, with no database writes, collection or network access. Exceptions are `openusage report`, `openusage board` and the explicitly installed Claude status-line capture under OU-SRC-012. A board dry run shall use saved data without network access or enrollment side effects. The capture exception permits only the local status-line handoff, never general writes or network collection.

**OU-CLI-003:** `openusage report` shall ask once for consent, accept `--yes` for scripts, and save nothing.

**OU-CLI-004:** JSON output shall give each value with its state, status, source, and observation time. A missing value shall be null with its state, never zero. The schema shall be versioned.

**OU-CLI-005:** Each failure shall have one line of text, a stable code, and a documented exit code. JSON mode shall return the same code as JSON.

**OU-CLI-006:** A locked database shall give Locked and an exit code. `openusage statusline` shall never prompt.

**OU-CLI-007:** Output shall contain no secrets, prompts, or code.

**OU-CLI-008:** `--help` shall be complete for every command.

---

## 12. Local data storage

### 12.1 Storage principles

**OU-DATA-001:** SQLCipher-backed SQLite shall be the only application-record database.

**OU-DATA-002:** SQLite shall run in WAL mode on a local file system.

**OU-DATA-003:** The app shall enable and verify foreign-key enforcement on each database connection.

**OU-DATA-004:** One Rust storage service shall coordinate all writes.

**OU-DATA-005:** Database changes shall use versioned, transactional migrations.

**OU-DATA-006:** A failed migration shall keep a recoverable prior database state.

**OU-DATA-007:** All remote readings shall store profile UUID, source method, raw scope, normalized unit, and observation time.

**OU-DATA-008:** The app shall keep a small current-state table separate from historical snapshots.

**OU-DATA-009:** A current-state update and its history entry shall share one transaction.

**OU-DATA-010:** Repeated daily bucket reads shall replace the current bucket without summing the values.

**OU-DATA-011:** History shall remain until the user chooses deletion or an explicit retention rule.

**OU-DATA-012:** Default history retention shall be unlimited.

**OU-DATA-013:** The app shall not silently compact, delete, or aggregate away raw accepted quota history.

**OU-DATA-014:** The app shall never store access tokens, refresh tokens, browser cookies, or provider auth-file contents in SQLite.

**OU-DATA-015:** The app shall not sync the live database to cloud folders.

**OU-DATA-016:** The app shall provide complete local export and explicit local data deletion.

**OU-DATA-017:** Deleting local data shall not claim to delete provider-side or Leaderboard Service records.

**OU-DATA-018:** Database reads used by the dashboard shall not scan full historical snapshots when a current-state index is available.

**OU-DATA-019:** The storage service shall set `PRAGMA synchronous=FULL` for the primary database.

**OU-DATA-020:** The storage service shall set `PRAGMA busy_timeout=5000` on its database connections.

**OU-DATA-021:** SQLite writes shall use prepared statements and bounded, short transactions.

**OU-DATA-022:** A restore, backup, or export shall use a consistent SQLite snapshot.

**OU-DATA-023:** The app shall never copy only the main database file while active WAL content is required.

**OU-DATA-024:** When the app is offline, all displayed provider readings shall be labeled Stale, regardless of their age.

**OU-DATA-025:** Delete All Local Data shall remove managed OpenUsage records and managed profile homes only after explicit confirmation.

**OU-DATA-026:** Delete All Local Data shall not delete an external or WSL Codex home without separate explicit approval.

**OU-DATA-027:** Local log summaries and reading evidence shall follow the same encryption, backup, export, and deletion rules as other application records. Exclude project mappings, aliases, group links and project attribution from backups by default. Include them only on explicit selection in an encrypted backup. Preview their presence before restore. Restore them inactive, inaccessible until a fresh per-source grant and retain decision. Never restore access grants for projects, live activity or MCP. Deleting mappings shall preserve unassigned usage totals.

**OU-DATA-028:** Delete All Local Data shall not delete the logs of another tool.

### 12.2 Encryption and unlock behavior

**OU-CRYPT-001:** The app shall generate a random 256-bit database key when it creates a database.

**OU-CRYPT-002:** SQLCipher shall encrypt the primary SQLite database, including its SQLite-managed WAL content.

**OU-CRYPT-003:** The app shall protect the database key with an OS credential store when that store is available.

**OU-CRYPT-004:** Windows shall use the current user's protected credential service.

**OU-CRYPT-005:** macOS shall use Keychain.

**OU-CRYPT-006:** Linux shall use Secret Service when an unlocked compatible keyring is available.

**OU-CRYPT-007:** If no supported key store is available, the app shall save the random database key in a private key file next to the database. Setup shall need no user input.

**OU-CRYPT-008:** On Unix, the key file shall belong to the current user, have one hard link, and give no group or other access. The app shall refuse a key file that fails these checks.

**OU-CRYPT-009:** The database key shall not enter logs, exports, or backups. Backups keep their own password under OU-BACKUP-002.

**OU-CRYPT-010:** Monitoring shall not start until the application database is unlocked.

**OU-CRYPT-011:** A missing or invalid key shall not cause automatic database reset.

**OU-CRYPT-012:** The app shall show a recovery message when a protected key cannot be accessed.

**OU-CRYPT-013:** Opening a database shall verify that SQLCipher can read its encrypted schema before migration.

**OU-CRYPT-014:** Exports shall be treated as potentially sensitive and shall require an explicit save action.

**OU-CRYPT-015:** The documentation shall state that any program that runs as the user can read a key file, and that a copy of the workspace folder includes the key.

**OU-CRYPT-016:** The app shall refuse a password-wrapped key from an older build. It shall not reset that database (OU-CRYPT-011).

**OU-CRYPT-017:** When an OS key store is available, the app shall never write the database key to a plain file.

**OU-CRYPT-018:** The app shall not show a credential-store prompt from a background task, and shall not repeat a prompt that the user refused.

**Security limit:** OpenUsage controls its database and its own files. It does not claim to encrypt the provider-owned Codex credential files or the operating-system swap file.

### 12.3 Backup and restore

**OU-BACKUP-001:** The app shall create a versioned encrypted archive of selected non-secret local data.

**OU-BACKUP-002:** Backup encryption shall use Argon2id for password derivation and XChaCha20-Poly1305 for authenticated encryption.

**OU-BACKUP-003:** Each archive shall have a unique random salt and nonce.

**OU-BACKUP-004:** Backup archives shall exclude provider credentials and browser data.

**OU-BACKUP-005:** A backup shall contain a schema version and authenticated file manifest.

**OU-BACKUP-006:** Restore shall check authentication and archive structure before it changes live data.

**OU-BACKUP-007:** Restore shall show a preview and require user confirmation.

**OU-BACKUP-008:** Restore shall create a reversible pre-restore checkpoint.

**OU-BACKUP-009:** Tampered archives shall fail without changing the current database.

**OU-BACKUP-010:** A failed or interrupted restore shall preserve the previous valid database.

**OU-BACKUP-012:** The app shall verify a restored database before marking restore complete.

**OU-BACKUP-013:** Archive version 1 shall use authenticated chunks of at most 1 MiB each.

**OU-BACKUP-014:** Each chunk shall have a unique nonce and an authenticated chunk index and length.

**OU-BACKUP-015:** The archive shall reject missing, repeated, reordered, and truncated chunks.

**OU-BACKUP-016:** The restore parser shall enforce archive entry-count and total-size limits before extraction.

**OU-BACKUP-017:** The archive shall enforce a maximum restored size of 5 GiB and 10,000 archive-file entries. SQLite row counts shall not count as archive-file entries.

**OU-BACKUP-018:** The app shall refuse backup or restore when available free space is insufficient for safe completion.

---

## 13. Required database schema

All tables shall have explicit primary keys. Mutable business records shall store creation and update times in UTC. Foreign keys shall be enabled. Money shall be stored in integer minor units. All stored money amounts shall be nonnegative signed 64-bit integers. Token totals shall be stored as decimal text with checked parsing. An estimated API-equivalent value is not money under this rule. It shall be stored as labeled decimal text.

| Table | Required fields and rules |
|---|---|
| `accounts` | Local UUID; verified identity key nullable; identity confidence; returned email/plan nullable; first and last observed UTC |
| `profiles` | UUID; account UUID nullable; name; type native/WSL; approved home reference; connection state; archived flag; timestamps |
| `profile_identity_events` | UUID; profile UUID; old/new identity evidence; state; observation time; no secrets |
| `current_quota` | Profile UUID; limit ID; role; current duration, percentage, reset UTC, source time, state; unique profile/limit/role |
| `quota_snapshots` | UUID; profile UUID; identity key nullable; bucket fields; time; state; schema version; source |
| `credit_snapshots` | UUID; profile UUID; observed UTC; provider credit type; count and returned metadata |
| `activity_summaries` | UUID; profile UUID; five nullable stats; source scope; observed UTC |
| `current_activity_days` | Profile UUID; provider date; scope; exact token text; observed UTC; unique profile/date/scope |
| `activity_day_history` | UUID; profile/date/scope; prior and accepted exact token text; observed UTC; collection run |
| `subscriptions` | UUID; profile/account association; plan; amount; currency; interval; dates; auto-renew; evidence |
| `alert_policies` | UUID; event type; profile override nullable; threshold/offset; enabled; quiet-hours data |
| `alert_events` | UUID; unique event key; evidence; delivery state; scheduled and delivered times |
| `collection_runs` | UUID; profile UUID; method; start/end; outcome; redacted error code |
| `settings` | Schema version; time zone; locale; theme; monitoring state; retention policy; dashboard layout; start-at-login state |
| `source_adapters` | Adapter ID; version; provider; tool; level; enabled state; consent time |
| `reading_evidence` | UUID; reading reference; adapter version; level; format fingerprint; check results; reading status; comparison result; redacted response hash; observed UTC |
| `log_sources` | UUID; tool; resolved folder reference; consent state; pinned time zone; last scan UTC |
| `local_usage_days` | UUID; log source; tool; model; local date; token text by type; estimated value text nullable; scanner version; coverage; unique source/date/model |
| Project consent and mappings | Source ID, grant revision, enabled flag, opaque project ID, local alias, reversible grouping and consent time. Exclude raw project paths. |
| Optional activity metadata | Source and session IDs, nullable parent and request IDs, typed events, timestamps and counts. Apply OU-AGENT-001. Do not store free-form payloads. |
| `local_usage_sessions` | Session key; log source; consented project ID nullable; log account key nullable; start and end UTC; token text by type; estimated value text nullable |
| `local_usage_differences` | UUID; log source; date; model; saved and new token text; scan UTC |
| `log_accounts` | UUID; tool; log account key; linked profile nullable; link kind |

### 13.1 Database constraints (Normative)

- Foreign keys shall reject orphaned child records.
- All enumerated states shall have `CHECK` constraints or equivalent validated storage types.
- All profile IDs shall be UUIDs.
- Date-only values shall use `YYYY-MM-DD` and pass calendar validation.
- UTC timestamps shall use an unambiguous stored UTC format.
- Money amounts shall use an ISO 4217 currency code with the currency's defined minor-unit scale.
- Token decimal strings shall contain digits only and represent nonnegative exact integers.
- `alert_events.event_key` shall be unique.
- `current_quota(profile_id, limit_id, window_role)` shall be unique.
- `current_activity_days(profile_id, provider_date, source_scope)` shall be unique.
- Indexes shall support latest quota, activity date range, alert due date, and subscription deadline reads.
- An accepted remote measurement shall never be written under a conflicting provider identity.

---

## 14. Security and privacy

**OU-SEC-001:** The desktop app and CLI shall have no telemetry endpoint or hidden network call. The opt-in services in Sections 10A and 14A to 14D are the only OpenUsage-hosted services.

**OU-SEC-002:** Only declared adapter operations for authorized sign-in and collection may contact a provider. Only a client that opted into a hosted service may contact that service, except the public Rank read under OU-BOARD-001.

**OU-SEC-003:** The frontend shall not receive tokens, auth-file contents, browser cookies, or the database encryption key.

**OU-SEC-004:** Provider credentials shall remain in the supported provider-managed credential environment. A session from sign-in inside OpenUsage shall follow OU-SRC-008.

**OU-SEC-005:** The app shall isolate managed home directories by profile and file permission.

**OU-SEC-006:** Every local command and RPC field shall pass length, type, range, and path validation.

**OU-SEC-007:** Tauri capability permissions shall follow least privilege.

**OU-SEC-008:** The frontend shall not have unrestricted filesystem or process execution access.

**OU-SEC-009:** The app shall use a restrictive content security policy. Remote scripts and remote UI content shall be blocked.

**OU-SEC-010:** The user shall approve changes to external homes, logout, deletion, and restore.

**OU-SEC-011:** Logs and support diagnostics shall redact tokens, personal identifiers, and sensitive document content by default.

**OU-SEC-012:** Every export shall warn before including account email or identifiable activity.

**OU-SEC-013:** Backups shall use authenticated encryption, per-archive randomness, and tamper checks.

**OU-SEC-014:** The app shall not run quota-testing inference, consume provider credits, or rotate accounts for workloads.

**OU-SEC-015:** Dependencies shall use pinned versions or lockfiles and receive vulnerability checks.

**OU-SEC-016:** The release shall include a vulnerability disclosure policy and a software bill of materials.

**OU-SEC-017:** The app shall prevent local data leakage through temporary plaintext database copies.

**OU-SEC-018:** Sensitive temporary export files shall be removed after their purpose ends when the app owns the file.

**OU-SEC-019:** The app shall display external links before opening an unrecognized domain.

**OU-SEC-020:** The app shall not accept provider web pages as commands or application instructions.

**OU-SEC-021:** The app shall treat log contents as untrusted data. Log text shall never become a command, a path to open, or rendered markup.

**OU-SEC-022:** The documentation shall state that the bundled `ccusage` process runs with the rights of the user and is not sandboxed. The app shall not claim otherwise.

**OU-SEC-023:** Settings shall list each sharing choice (Rank, public profile, private sync, Leagues, and Weather) with its destination and last send time. One action shall stop all of them.

### 14.1 Threat-model minimum

The release threat model shall cover: malicious local files; compromised browser content; malicious path links; poisoned JSON-RPC data; poisoned adapter responses; malicious log content; substituted Codex or `ccusage` binaries; a compromised npm package; fake leaderboard submissions; stolen backup archives; lost encryption keys; account switching; duplicate identities; corrupted updates; log leakage; and unauthorized filesystem access.

The release shall not claim protection against an attacker with full control of the user's unlocked operating-system account. It shall still use reasonable OS access controls.

---

## 14A. Opt-in leaderboard

**OU-BOARD-001:** The leaderboard shall be off by default. Before joining, the app may read the public standings only when the user opens Rank or changes its period or metric. That read sends no credential and no usage. Before joining, the app shall not contact the service at launch or in the background, and shall upload nothing.

**OU-BOARD-002:** Joining shall use GitHub sign-in. The client token shall stay in the OS credential store, and the user shall be able to revoke it.

**OU-BOARD-003:** An upload shall contain only date, tool, model, token counts, estimated value, and a random device ID.

**OU-BOARD-004:** An upload shall never contain prompts, code, paths, project names, session content, email addresses, provider account IDs, or device names.

**OU-BOARD-005:** `openusage board sync --dry-run` shall print the exact upload through the same code path as a real sync.

**OU-BOARD-006:** Only local log totals shall upload. Provider readings shall not upload.

**OU-BOARD-007:** The leaderboard title shall say Self-reported. Leaderboard values shall never become readings in the app.

**OU-BOARD-008:** The leaderboard shall rank tokens and estimated value over 7 days, 30 days, and all time.

**OU-BOARD-009:** A repeated sync shall replace the same device, date, tool, and model. A profile shall sum its devices. A device ID shall survive reinstall and update.

**OU-BOARD-010:** Leaving shall remove the user's data from public view at once and from storage within 30 days.

**OU-BOARD-011:** The service source shall be public, with a published moderation policy. The service can flag implausible totals but cannot prove any total. It shall rate-limit uploads per account and flag a day above a published cap before that day ranks. The app shall work fully without the service. The service needs an approved architecture decision before construction.

**OU-BOARD-012:** A joined user can turn on a public web profile. It shall be off by default. It shall show only the data that OU-BOARD-003 permits. Turning it off shall remove the page from public view at once.

**OU-BOARD-013:** A joined user shall be able to read their own rank outside the public top 100. The result shall include period, ranking metric, snapshot time, eligible participant count, and their eligible aggregate or Not available.

**OU-BOARD-014:** Public and own-rank views shall use the same eligible rows and deterministic ordinal order. Ties shall use a documented stable rule. Empty periods, hidden entries, and periods with no eligible rows shall not become rank zero. Missing estimates shall remain unavailable. Query errors and arithmetic overflow shall refuse the result.

**OU-BOARD-015:** A profile shall follow the GitHub user ID, not the login name.

**OU-BOARD-016:** A public profile link shall show a preview card with only the fields that OU-BOARD-003 permits.

**OU-BOARD-017:** Rank shall keep daily rows for 400 days and fold older days into monthly totals with no change to any all-time total. Data of an account with no upload for 12 months shall be deleted. A request within the row limit shall always fit the size limit.

---

## 14B. Private sync

**OU-SYNC-001:** Private sync shall be off by default. Neither client shall contact its service before the user enables it. Public leaderboard consent shall not enable private sync, and private sync shall not publish a profile.

**OU-SYNC-002:** The desktop shall own log scanning, provider sign-in, collection, and the local store. The service shall not run provider workloads or request provider credentials. Existing local functions shall work without sync.

**OU-SYNC-003:** A desktop shall link with GitHub sign-in (OU-WEB-007). A browser shall link only through a one-time code from that desktop's QR code or link, with no second sign-in. Each linked device and browser shall have a random identifier and a revocable credential with a defined scope. The desktop shall keep its sync credential and keys inside the encrypted database. An OpenUsage login shall not prove provider identity.

**OU-SYNC-004:** Before the first upload, the desktop shall show the selected sources and exact permitted fields. The user shall be able to limit and stop private sharing without joining the public leaderboard.

**OU-SYNC-005:** A private payload shall contain only versioned summary readings and necessary scope metadata. Allowed data includes exact counts, estimates, quota windows, reset times, subscription-price records, source status, coverage, periods, and observation times. Account and device references shall be opaque sync identifiers. An account display alias requires explicit selection.

**OU-SYNC-006:** Private sync shall exclude provider tokens, credential files, raw provider account IDs, email addresses, prompts, responses, code, paths, project names, and session content. The live database, backups, and raw logs shall stay local.

**OU-SYNC-007:** Accepted local changes shall enter one bounded sync path. Provider collection shall retain Section 10.1 limits. A website refresh request shall follow OU-SYNC-017 and shall not bypass those limits or provider backoff.

**OU-SYNC-008:** Each snapshot shall identify its device, revision, capture time, source observation times, and schema version. The service shall accept revisions atomically. Replays shall not add totals. Older or conflicting revisions shall not replace newer accepted data. Apply OU-SCALE-002 and the §17 multipart contract. A partial upload shall not change the last complete snapshot, its observation times or refresh acknowledgement.

**OU-SYNC-009:** The desktop shall retain unsent state across restart and retry within documented limits. A failed upload shall not change local readings. The interface shall distinguish source observation, successful sync, and display time.

**OU-SYNC-010:** Desktop and website shall show equal exact values for the same accepted snapshot, sources, period, and time zone. Locale and display rounding shall not change stored values. Missing metrics, uncertainty, and incomplete coverage shall survive sync.

**OU-SYNC-011:** A device shall collect only while its process runs and the source is available. Sleep, loss of network, or Quit shall stop fresh remote readings. The website shall retain the last snapshot and mark affected data Stale. A clock reaching a reset shall not create a fresh quota reading.

**OU-SYNC-012:** Multiple devices shall not create multiple copies of one provider quota. No client or service shall add percentages. Overlapping local logs shall require a qualified duplicate contract before distinct-usage aggregation. Unresolved overlap shall stay separate with its mark.

**OU-SYNC-013:** A private read shall require authenticated access to that user's data. Another user's device or web session shall not authorize it. Public endpoints shall never return private readings. Tokens and authorization decisions shall not cross the public/private boundary implicitly.

**OU-SYNC-014:** A user shall be able to revoke one device, end web sessions, and delete private cloud data. Revocation shall stop access immediately. Deletion shall hide data immediately and remove stored copies within thirty days. Public departure and private deletion shall have separate, explicit effects.

**OU-SYNC-015:** The service shall use HTTPS and encrypted storage. Its architecture decision shall define hosts, payload limits, key ownership, server visibility, retention, recovery, and abuse controls before construction. It shall also define key rotation after revocation, the delivery path for refresh requests, and the trust limit of website code that the service serves. A local synthetic test exception shall not enter production configuration.

**OU-SYNC-016:** No normal collection, link, or sync journey shall require the user to run a CLI command. CLI commands shall remain available for scripts and diagnostics.

**OU-SYNC-017:** The private website can send a refresh request to a linked desktop. The desktop shall run it as Refresh Now under OU-MON-005 for the selected accounts, plus one local log scan, and then sync. The request shall carry only its target scope and request time. A sleeping, offline, paused, or exited desktop shall run nothing. The website shall show whether the desktop ran, deferred, or did not receive the request. It shall keep the last snapshot and its Stale mark until a new snapshot arrives. The service shall rate-limit refresh requests.

**OU-SYNC-018:** Private snapshots shall be end-to-end encrypted. The desktop shall encrypt each snapshot with authenticated encryption before upload. The service shall store and relay ciphertext only. It shall see only routing metadata: the user, opaque device and browser identifiers, key epoch, revision, schema version, size, and receive time. The service shall never receive the key. A refresh request shall carry a proof from that key, so the service cannot create or change one.

**OU-SYNC-019:** A browser shall get the key only from a linked desktop, through a QR code or a copy link that the desktop shows. The link shall carry the key in its URL fragment. The key shall not reach the service or any server log. The browser shall keep the key for its own origin and offer a Forget control.

**OU-SYNC-020:** Revoking a device or browser shall stop its access to new ciphertext at once. Later snapshots shall use a key that the revoked party does not hold. The service shall not hold a recovery key. If every browser loses the key, the desktop can link again and upload a new snapshot from local history.

**OU-SYNC-021:** A desktop shall upload only when its snapshot changed, and shall wait for website Refresh requests only while a linked browser is open. A private snapshot that no newer revision replaced for 90 days shall be deleted. Each hosted service shall document its requests per desktop per day and the plan that covers the expected number of users.

---

## 14C. Website companion

**OU-WEB-001:** One responsive website shall serve desktop and phone browsers. Its private dashboard shall include approved synced account capacity, resets, token history, estimates, subscription summaries, and rank. It shall not require a public profile.

**OU-WEB-002:** A visitor without a linked collector shall receive an installation and linking flow. The flow shall show the install command and link to the source repository. The website shall not claim to inspect the visitor's local logs. Provider accounts shall connect in the desktop app.

**OU-WEB-003:** The website shall update automatically after an accepted sync. Source availability shall set freshness. It shall not promise a universal second-by-second refresh rate. Its Refresh control shall send a request under OU-SYNC-017.

**OU-WEB-004:** A private number shall retain the desktop's unit, scope, period, state, source, and observation time in its detail panel. A local-device view shall remain distinct from a multi-device view.

**OU-WEB-005:** The website shall follow Section 2.3 and the accessibility rules in Section 11.2. Primary functions shall work in current Chrome, Firefox, and Safari, including Safari on iPhone, at a 320 CSS-pixel viewport, with keyboard access and text alternatives for charts.

**OU-WEB-006:** Public profiles and private dashboards shall use separate routes and authorization. A shared link shall expose only public fields. Local file operations, provider credentials, and machine controls shall remain desktop-only. A refresh request under OU-SYNC-017 is the only website action that reaches a desktop.

**OU-WEB-007:** Account sign-in shall use GitHub only, in the desktop. A browser needs no separate sign-in. A GitHub login shall not prove provider identity. The leaderboard, the public profile, and private sync can share one GitHub account, but each keeps its own consent.

**OU-WEB-008:** The website and its clients shall work at any configured origin. The release configuration shall name the final domain.

**OU-WEB-009:** The website shall publish a privacy policy and terms for every hosted service, with stored data, retention, deletion, and a contact. It shall state that OpenUsage is not affiliated with any provider.

**OU-WEB-010:** The website shall load no third-party scripts, analytics, trackers, fonts, or content delivery networks, and shall set a restrictive content security policy.

---

## 14D. Friends and Leagues

**OU-LEAGUE-001:** Leagues shall be private invite-only groups beside public Rank. Members share the same numbers as public Rank for the current UTC week: tokens, estimated value, and active-day tiles. Only the group sees them. Standings reset weekly.

**OU-LEAGUE-002:** Joining shall use GitHub sign-in and reuse the Rank upload. Joining a league shall never require a public profile. No group result shall enter public Rank.

**OU-LEAGUE-003:** A member accepts a one-use invitation, sees the roster, chooses a group alias, and previews the week's shared numbers before sharing. Invitations expire in 24 hours. An organizer can send 20 invitations per day, and a group holds at most 32 members. Every read and write shall check membership and blocks.

**OU-LEAGUE-004:** Leaving or removal shall revoke access at once, erase that member's rows, and recompute standings. Weekly history is kept 28 days. Members can leave, block, and report. Organizers can remove members. Reports are kept at most 30 days. Leaving every hosted service shall also delete that account's league memberships and Weather votes.

---

## 15. Performance, reliability, and operating conditions

### 15.1 Reference conditions

The reference computer shall have: four CPU cores, 8 GiB RAM, a local SSD, a current supported 64-bit operating system, and a release build. The AT-34 reference workload shall use 10 active profiles and 365 provider-date buckets per profile. Quota-history stress tests shall also use 2.1 million synthetic rows.

| ID | Mandatory target | Measurement |
|---|---|---|
| OU-NFR-001 | Cached dashboard ready in ≤ 1.5 seconds at the 95th percentile | 30 cold-process launches, database already unlocked |
| OU-NFR-002 | A change of the displayed profile or heatmap mode in ≤ 200 ms at the 95th percentile. This changes the display only | 100 actions, excluding provider network time |
| OU-NFR-003 | No routine scheduled starts closer than the selected interval, and never closer than 60 seconds, for one profile | Scheduler trace |
| OU-NFR-004 | No more than two active profile collections | Concurrency test |
| OU-NFR-005 | No catch-up burst after wake | Sleep/resume test |
| OU-NFR-006 | Prior accepted values survive network, auth, and process failure | Fault injection |
| OU-NFR-007 | Migrations and accepted current-state writes are transactional | Interrupted-write tests |
| OU-NFR-008 | No floating-point arithmetic for exact token or cash totals | Property-based tests |
| OU-NFR-009 | Time changes, DST, null fields, and malformed payloads fail safely | Boundary tests |
| OU-NFR-010 | Normal operation needs no administrator privilege | Platform installation tests |
| OU-NFR-011 | Core functions meet WCAG 2.2 AA intent | Accessibility tests |
| OU-NFR-012 | CI shall build and test supported Windows, macOS, and Linux releases | CI matrix |
| OU-NFR-013 | Repo shall include build instructions, licenses, security policy, and redacted diagnostics | Release review |
| OU-NFR-014 | The UI shall remain usable while a provider read is pending | UI responsiveness test |
| OU-NFR-015 | The app shall not keep more than two active collecting child processes | Process test |
| OU-NFR-016 | A failed backup or update shall not corrupt the previous valid database | Recovery tests |
| OU-NFR-017 | Closed to the tray: no web view process, and at most 30 MiB peak proportional set size (PSS) summed over the OpenUsage process tree. Scanner and provider CLI children during a collection are excluded. Window open and idle: at most 200 MiB peak PSS including web view processes. OpenUsage's own installed files: at most 48 MiB, excluding system libraries and a downloaded Codex companion. The AppImage size is reported, not limited, because it carries the system web view libraries | On a release build with no swap available to the process tree and ten cached profiles: settle 60 seconds, then sample `/proc/<pid>/smaps_rollup` every 10 seconds for ten minutes. Sum the Arch package's installed file list. The first passing release sets the regression baseline. CI fails a regression above 10% |
| OU-NFR-018 | Mean idle CPU below 1% of one logical core outside collection. No timer runs faster than the refresh interval while the window is hidden | Ten-minute trace after warm startup |
| OU-NFR-019 | `openusage statusline` completes in ≤ 200 ms at the 95th percentile | 100 runs with a cached database; proposed target |
| OU-NFR-020 | First local history appears in ≤ 60 seconds after first launch | Reference machine with 1 GiB of synthetic logs; proposed target |
| OU-NFR-021 | A local log scan does not make the UI miss OU-NFR-002 | Interaction trace during a scan; proposed target |
| OU-NFR-022 | The app's own logs, caches, and backups stay under a documented size cap | 30 synthetic days of use |

**Scale qualification (AT-137–138).** Repeat OU-NFR-001, 002, 017 and 018 with 14, 50 and 100 cached profiles using the same per-profile history and budgets. Record peak memory, first and last completion, oldest queue age and interactive latency for each size. Separately, with N simultaneously eligible profiles, two available slots and exact ten-second reads on a synthetic clock, start both slots at time zero and keep them occupied while work waits. Finish the first pass in 10 × ceil(N / 2) seconds (50, 70, 250 and 500 seconds for 10, 14, 50 and 100). Count only eligible profiles. No later request may starve an earlier one. This deterministic scheduling check gives no wall-clock promise for provider responses.

OU-NFR-022 covers application logs, disposable caches and app-managed backup copies. Exclude the live database, accepted history and user-owned archives from that cap. Clear expired transient events under OU-AGENT-001. Preserve saved records under OU-DATA-012–013. If storage is insufficient, report the failed write and offer storage management without silently dropping history. Keep OU-BACKUP-017–018 limits.

**Performance measurement rule:** Run the benchmark on each release platform. Report the machine, operating-system release, app commit, schema version, and observed distribution. A test passes only if all specified limits pass on each reference platform.

### 15.2 Reliability rules

**OU-REL-001:** Startup shall load cached local records before starting provider collection.

**OU-REL-002:** The UI shall not block on a provider network response.

**OU-REL-003:** An interrupted collection shall leave its previously accepted measurement valid.

**OU-REL-004:** A failed database write shall not partially publish a new quota state.

**OU-REL-005:** A full disk shall produce an actionable error without deleting accepted records.

**OU-REL-007:** The app shall preserve its database during an interrupted application update. An update while the app runs shall not crash it, and the next launch shall run the new version.

**OU-REL-008:** A clock rollback shall not create false reset-completion notifications.

**OU-REL-009:** An older build shall refuse a database from a newer schema with a clear message and leave it unchanged.

**OU-REL-010:** OpenUsage and its child processes shall never hold a sleep inhibitor.

**OU-REL-011:** If the app process ends for any reason, its child processes shall end within 5 seconds and release their ports and locks.

---

## 16. Platform support and distribution

### 16.1 Baseline platforms

- Windows 11 x64 with an available supported WebView2 runtime.
- Windows 10 22H2 x64 only when the installation receives applicable operating-system security updates.
- macOS 14 or later on Apple Silicon and Intel Macs, subject to the tested release matrix.
- Ubuntu 24.04 LTS x64 with the required WebKitGTK and desktop notification packages.
- An Arch-based x64 distribution with Hyprland on Wayland, the owner's daily system, with the same packages.
- Windows 11 with an explicitly configured supported WSL distribution for optional WSL profiles.

Other Linux distributions are not release-verified until a published test matrix names them. Release notes shall list exact tested versions and architectures. The app shall show Unsupported environment when a required runtime is missing.

Stage 1 shall run on Linux. Windows and macOS builds shall ship as labelled previews until they pass acceptance on real machines. CI does not replace these runs.

**OU-PLAT-001:** Windows packaging shall handle missing or damaged WebView2 installations with a documented recovery action.

**OU-PLAT-002:** Linux packaging shall list exact WebKitGTK runtime dependencies.

**OU-PLAT-003:** Paid macOS signing and notarization are optional. Release notes shall state whether a macOS build has them.

**OU-PLAT-004:** Paid Windows code signing is optional. Release notes shall state whether a Windows build has it.

**OU-PLAT-005:** Every release shall publish package hashes. Linux releases shall also publish installation dependencies.

**OU-PLAT-006:** Release binaries shall use a reproducible, locked dependency build process where supported.

**OU-PLAT-007:** The release shall include installer, upgrade, uninstall, and local-data deletion instructions, and tray setup for GNOME, KDE, and Hyprland.

**OU-PLAT-008:** The app shall not replace an existing user Codex installation without approval.

**OU-PLAT-009:** A built-in update check shall be opt-in and shall only read verified release metadata from a documented source.

**OU-PLAT-010:** An application update shall not add telemetry or alter the privacy boundary.

**OU-PLAT-011:** On Linux, the app shall choose a working WebKitGTK renderer itself, so that a Wayland session with an NVIDIA driver or a broken DMA-BUF path shows content with no environment variable.

**OU-PLAT-012:** On Linux, the app shall keep its files in the XDG base directories.

---

## 16A. Distribution

**OU-DIST-001:** `npm install -g openusage` shall install the CLI and the desktop app.

**OU-DIST-002:** Installation and use shall need no payment and no OpenUsage account.

**OU-DIST-003:** The package shall use per-platform packages with no install scripts. It shall contain the CLI, the desktop app, `ccusage` and notices. Each platform needs its own pinned and qualified copies. The only runtime download is the Codex companion. OpenUsage uses an installed Codex of a qualified version. Otherwise, at the first Codex sign-in, it downloads the exact platform release and checks it against a SHA-256 digest inside the application. It installs the file atomically in its data folder. A corrupt, interrupted or unsupported download, or no network, leaves no partial file and offers retry.

**OU-DIST-004:** The CLI shall work when desktop libraries are missing. `openusage app` shall then print the fix.

**OU-DIST-005:** Each release shall publish hashes, npm provenance, a build attestation, and an SBOM.

**OU-DIST-006:** The documentation shall state what an unsigned build does on each operating system.

**OU-DIST-007:** A real Mac test shall cover the tray, notifications, and Keychain. If a plain binary fails, the package shall ship an ad-hoc-signed app bundle.

**OU-DIST-008:** Uninstalling shall keep user data. The documentation shall state how to delete it.

**OU-DIST-009:** One documented command shall build the product from source.

**OU-DIST-010:** The README, Settings, and the website footer shall name `ccusage` with its link and license. When the bundled build carries OpenUsage patches, they shall say it is modified and link the patches.

**OU-DIST-011:** After install, OpenUsage shall appear in the desktop launcher with its name and icon. On Linux, the first launch shall register the launcher entry, because the package has no install scripts.

**OU-DIST-012:** Settings and `openusage uninstall --integrations` shall remove everything that OpenUsage added outside its own folders: the status-line hook (restoring the original), the autostart entry, the launcher entry, and sockets. Data shall stay unless the user deletes it.

**OU-DIST-013:** The documentation shall state the Node version that `npm install` needs. An older Node shall fail with that message.

---

## 17. Data contracts and numeric rules

**Private sync revision contract.** A single bounded packet may carry a complete revision. Larger snapshots require a versioned multipart format. Authenticate the device, key epoch, revision, part index, part count and common snapshot identity together with each part. Validate size and index bounds before buffering. Accept identical retransmissions idempotently. Reject conflicting, mixed, expired or revoked parts. Commit only after every part is present and authenticated. Readers must never combine revisions. Expire incomplete uploads under the service retention policy. Pause, deletion, revocation and key rotation invalidate staged work. If a peer lacks support, retain the last good revision and report incompatibility without silently shortening the selected period. See [transport status](data-contracts.md#private-sync-snapshot).

```typescript
type MetricState =
  | "current"
  | "stale"
  | "not_available"
  | "not_applicable"
  | "unsupported"
  | "failed"
  | "identity_unverified";

type IdentityConfidence = "verified" | "provisional" | "unknown" | "conflict";

type SourceLevel = "official" | "local_log" | "unofficial";

type ReadingStatus = "official" | "matched" | "unverified" | "disputed";

type DataSource = string;                // registered adapter ID, or "user_confirmed"

type QuotaWindow = {
  profileId: string;                   // immutable local UUID
  verifiedIdentityKey: string | null;  // official stable key, when available
  identityConfidence: IdentityConfidence;
  limitId: string;
  limitName: string | null;
  windowRole: "primary" | "secondary" | string;
  windowDurationMins: number | null;
  usedPercent: number | null;
  resetsAtUtc: string | null;
  reachedType: string | null;
  observedAtUtc: string;
  state: MetricState;
  source: DataSource;
  sourceLevel: SourceLevel;
  readingStatus: ReadingStatus;
  evidenceId: string;
};

type ActivityBucket = {
  profileId: string;
  verifiedIdentityKey: string | null;
  providerDate: string;                // original YYYY-MM-DD
  tokens: string;                      // exact nonnegative integer
  sourceScope: string;
  observedAtUtc: string;
  state: MetricState;
};

type SummaryStats = {
  profileId: string;
  sourceScope: string;
  lifetimeTokens: string | null;
  peakDailyTokens: string | null;
  longestRunningTurnSec: number | null;
  longestStreakDays: number | null;
  currentStreakDays: number | null;
  observedAtUtc: string;
};

type LocalUsageDay = {
  logSourceId: string;
  tool: string;
  model: string;
  localDate: string;                   // YYYY-MM-DD in the pinned time zone
  inputTokens: string | null;
  cachedInputTokens: string | null;
  outputTokens: string | null;
  reasoningTokens: string | null;
  totalTokens: string;
  estimatedValueUsd: string | null;    // decimal text, never money
  scannerVersion: string;
  coverage: "complete" | "logs_gone" | "partial";
};
```

**OU-NUM-001:** A valid quota percentage is finite and within `0` through `100`, inclusive. An adapter can declare a higher limit only for a documented over-limit measure, such as a spend limit.

**OU-NUM-002:** Derived remaining percentage is `100 - usedPercent` for a valid value only.

**OU-NUM-003:** A token count shall be a nonnegative whole number representable by the supported Rust exact type.

**OU-NUM-004:** Token totals shall cross the frontend boundary as decimal strings.

**OU-NUM-005:** A provider date shall be a valid Gregorian calendar date in `YYYY-MM-DD` format.

**OU-NUM-006:** Reset times shall be interpreted as Unix seconds and stored as UTC timestamps.

**OU-NUM-007:** Monetary arithmetic shall use checked integer operations and the currency's stated scale.

**OU-NUM-008:** No automatic rounding shall change the stored provider token or quota measurement.

**OU-NUM-009:** Display rounding shall not change the retained original value.

---

## 18. State machines and user workflows

### 18.1 Collection state machine

1. **Load:** Unlock the database. Load cached state. Show prior data with its age.
2. **Prepare:** Select an eligible profile. Confirm its approved home and executable.
3. **Authenticate:** Read supported account state. Apply the identity-confidence rules.
4. **Collect:** Read supported quota and activity methods. Validate each response independently. Run the checks in Section 5B.
5. **Persist:** Write accepted current state, history, and evidence in one transaction.
6. **Evaluate:** Check thresholds, reset evidence, deadline policies, and duplicate event keys.
7. **Wait:** Schedule the next cycle at the selected interval, subject to provider backoff.
8. **Recover:** Keep old data on failure. Show the error. Do not replay missed cycles.

### 18.2 Identity conflict

1. Stop remote attribution for the affected profile.
2. Keep its old history unchanged.
3. Show the previous and current non-secret identity evidence.
4. Let the user reconnect, create a new profile, or keep the profile disconnected.
5. Resume collection only when the new binding is valid under Section 4.

### 18.3 Local log workflow

1. Check which known folders exist. Open no file.
2. Skip each tool that Settings turns off. Show no screen.
3. Check the `ccusage` hash and run it with fixed arguments.
4. Validate the output.
5. Store summaries in one transaction under OU-LOG-011.
6. Show history.


### 18.4 Backup workflow

1. The user selects data and enters a backup password.
2. The storage service creates a consistent filtered snapshot.
3. The backup service encrypts and authenticates the archive.
4. The service verifies the archive before reporting success.
5. Restore checks authentication, version, content, and required disk space.
6. Restore creates a pre-restore checkpoint and shows a preview.
7. A successful restore replaces selected records atomically.
8. Failure leaves the original records usable.

### 18.5 Unofficial adapter workflow

1. The user enables one provider.
2. The app shows the access method and the risk, and requires consent.
3. The user signs in inside OpenUsage.
4. Rust reads the source and runs the checks in Section 5B.
5. The app shows the reading with its mark.

### 18.6 Leaderboard workflow

1. The user joins with GitHub.
2. The app shows the exact upload.
3. The user confirms.
4. Later syncs replace the same rows.
5. Leaving removes the user's data.

### 18.7 Website workflow

1. The user chooses Link website in the desktop and signs in with GitHub.
2. The desktop shows the fields that it will sync. The user confirms.
3. The desktop shows a QR code and a copy link that carry the key.
4. The browser opens the link, keeps the key, and shows the private dashboard.
5. Each accepted local change syncs, and the open page updates.
6. Refresh on the website asks the desktop to collect. A stopped desktop runs nothing, and its data turns Stale.
7. Revoke or Delete stops access. Public departure stays separate.

---

## 19. Acceptance tests

Every test shall record: build version, platform, fixture or account type, steps, expected result, actual result, and pass/fail status. Synthetic fixtures are permitted in automated tests. Live-provider claims require separate live checks.

| Test ID | Test | Expected result |
|---|---|---|
| AT-01 | Connect three Plus and two Pro fixtures | Five separate profiles and their reported plans appear |
| AT-02 | Run with 10 configured profiles | All ten appear. At most two collections run concurrently |
| AT-03 | Add an eleventh active profile | Creation succeeds. All eleven retain separate IDs and remain selectable after restart |
| AT-04 | Archive one active profile | Scheduled work stops. History remains. Reactivation preserves identity |
| AT-05 | Log in and cancel a browser or device-code flow | Only the selected profile changes |
| AT-06 | Attempt a read under another profile's home | Access is blocked; prior data remains |
| AT-07 | Use two profiles with one verified identity | Combined totals count the identity once |
| AT-08 | Use email-only provider identity | Verified combined total excludes it and states why |
| AT-09 | Change the bound identity after reconnect | New attribution stops; old history stays unchanged |
| AT-10 | Read 300-minute, 10,080-minute, and custom quotas | Labels and durations are correct |
| AT-11 | Return 25% used with a valid reset time | UI shows 75% derived remaining and exact expected time |
| AT-12 | Move test clock past reset with no new response | No reset-complete claim or alert |
| AT-13 | Send a sparse quota update without credit fields | Prior credit state remains until a full read |
| AT-14 | Return null summary and daily buckets | UI shows Not available, not zero |
| AT-15 | Repeat one daily bucket in later snapshots | Current daily value is replaced, not added |
| AT-16 | Aggregate compatible daily buckets | Daily, ISO-week, and cumulative totals match exact calculations |
| AT-17 | Put account peaks on different dates | Combined daily peak equals max of combined days |
| AT-18 | Remove one middle daily bucket | Coverage warning appears; missing day is not zero |
| AT-19 | Supply incompatible provider date scopes | Incompatible accounts are excluded with reason |
| AT-25 | Cross 80%, then repeat polls | One threshold alert for that confirmed window |
| AT-26 | Move reset time but give no full confirmation | No reset-complete alert; no new alert generation |
| AT-27 | Disable alerts and test quiet hours | Disabled events do not deliver; quiet events queue |
| AT-28 | Restart with a delivered durable event | No duplicate alert |
| AT-29 | Cause auth failure, 429, malformed JSON, and crash | Old readings remain; bounded errors and backoff apply |
| AT-30 | Test expired credentials on one profile | Other profiles continue unchanged |
| AT-31 | Export CSV and JSON | Units, scope, source, times, and redaction are correct |
| AT-32 | Create, tamper with, and restore a backup | Tampered restore fails; valid restore succeeds |
| AT-33 | Lose the OS key-store reference | No database reset; recovery guidance appears |
| AT-34 | Run 10 profiles with 365 days of activity | Local UI meets Section 15 latency targets |
| AT-35 | Run a 2.1-million-row quota history fixture | Dashboard uses current-state path; latency targets pass |
| AT-36 | Run keyboard and screen-reader tests | All main functions and chart alternatives work |
| AT-37 | Inspect protocol requests | Only approved methods are used; no inference or credit use |
| AT-38 | Run Windows, macOS, and Ubuntu builds on real machines | Required OS/webview functionality passes |
| AT-39 | Configure and inspect an approved WSL home | WSL/native data and credentials stay isolated |
| AT-40 | Install, upgrade, and interrupt a migration | Existing valid user data remains recoverable |
| AT-41 | Attempt path traversal and symlink escapes | Unsafe access is blocked |
| AT-42 | Scan DB, logs, backup, and export | No tokens, auth files, or browser secrets appear |
| AT-43 | Test release artifacts and dependencies | Hashes, build provenance, license notices, and SBOM pass; signing state matches release notes |
| AT-44 | Test sleep, wake, offline, and restart | No catch-up burst; old state remains visible |
| AT-45 | Run live account identity contract validation | Stable identity behavior is documented or verified totals stay unavailable |
| AT-46 | Test a provider method missing in pinned version | Capability shows Unsupported; app remains usable |
| AT-47 | Check Work attribution and provider credits | Shared scope and credit types are labeled correctly |

| AT-50 | Test SQLCipher with WAL and power-loss faults | Encrypted DB and transactional history remain recoverable |
| AT-51 | Attempt malformed or reordered encrypted backup chunks | Restore refuses the archive without altering live state |
| AT-52 | Measure idle application RAM and CPU at ten accounts | OU-NFR-017 and OU-NFR-018 pass |
| AT-53 | Backup a database with 2.1 million quota rows | Valid encrypted backup and restore completes; entry limits do not reject SQL rows |
| AT-54 | First accepted window reading has 95% usage | Only the 90% threshold alert appears; lower levels do not repeat |
| AT-55 | Delete all application data with an external WSL home | Managed data is deleted after approval; external home is not deleted without separate approval |
| AT-56 | Give fixtures for each reading status | Status, mark, alerts, and reset confirmation follow Section 3.2, OU-AUD-009, and OU-RESET-005 |
| AT-57 | Change a field that an adapter uses | Not available; no guessed value; the real-account test for that field is void |
| AT-58 | Add a field that an adapter does not use | Reading stays; change is recorded |
| AT-59 | Scan evidence records | No tokens, cookies, emails, prompts, code, or full paths |
| AT-60 | Run a real-account test on Codex and Claude Code | Results and largest difference are recorded |
| AT-61 | Use an Unofficial adapter with no test | It stays Unverified and off by default |
| AT-62 | Trace file and network access during collection | No cookie store or other tool's credentials are read; only declared hosts are contacted |
| AT-63 | Read one account through two adapters | One account with two sources |
| AT-64 | Use two accounts with one email and no shared ID | Both stay, with a Duplicate? mark |
| AT-65 | Run forked, replayed, compacted, and copied log fixtures | Tokens count once; results match the recorded `ccusage` outputs |
| AT-66 | Scan the same logs twice | Totals are identical |
| AT-67 | Delete logs and rescan | Saved totals stay; the difference is saved |
| AT-68 | Create a workspace under UTC, relaunch under Asia/Kolkata, then pick another zone in Settings | Saved days keep their dates; a new 23:30 UTC event lands on the Kolkata date; the picked zone then sets boundaries |
| AT-69 | Use an unknown model | Tokens stay; estimated value is Not available |
| AT-70 | Change the `ccusage` binary | It does not run; the rest of the app works |
| AT-71 | Run `ccusage` with the network blocked; give oversized and malformed output | Results are unchanged, or the scan fails safely with limits applied |
| AT-72 | Trace first launch | No screen or input precedes local history; detection opens no file; a tool turned off in Settings is never read |
| AT-73 | Plant marker strings and markup in log prompts | Markers appear in no database, export, image, or upload; no markup renders |
| AT-74 | Scan logs with and without an account ID | Unknown account appears; no inferred account |
| AT-75 | Compare provider and local totals | They are never added; a higher local total gives Disputed |
| AT-76 | Open Usage with three tools on, pick a per-tool view, and restart | The combined value equals the exact sum of the three tools; the picked view survives restart |
| AT-77 | Run the CLI without desktop libraries | All CLI commands work; `openusage app` prints the fix |
| AT-78 | Run CLI commands on locked and missing data | Exit codes are correct; null stays null; statusline never prompts |
| AT-79 | Compare JSON output with the UI | Both show the same values, states, and statuses |
| AT-80 | Install with npm on Ubuntu and on a real Windows PC and Mac | The CLI, app, tray, notifications, and key store work |
| AT-81 | Inspect the package. Replay a qualified installed Codex, a corrupt, an interrupted and an unsupported download, and no network, against a local synthetic release server | No install scripts. Hashes, provenance and SBOM pass. No bundled Codex. Only a digest-matched release runs. No partial file stays. Retry is offered |
| AT-82 | Create and preview a share image | No private fields; no network use; missing days stay distinct |
| AT-83 | Reorder and hide cards, then restart | Layout stays; marks and errors stay visible |
| AT-84 | Install, keep, and undo the Claude Code status line | The user's own status line survives; an absent window is not zero |
| AT-85 | Review every screen against Section 2.3 | No tagline, helper text, or secondary label; each number opens one detail panel |
| AT-86 | Keep the leaderboard off and trace network use | The service is never contacted |
| AT-87 | Compare dry run with a real upload | Identical bytes; only permitted fields |
| AT-88 | Sync twice, then leave | Rows are replaced, not added; leaving removes the data |
| AT-89 | Set a renewal for tomorrow; restart and wake the app | One renewal alert; no repeat |
| AT-90 | Use the tray and Start at login | The tray shows the lowest remaining quota and its mark; Start at login is off by default and works when enabled |
| AT-91 | Launch for the first time with logs and no account | History appears with no sign-in; log-only tools create no account |
| AT-92 | Open quota and token graphs at each range | Quota history covers any range; provider tokens start at daily; gaps are not zero |
| AT-93 | Switch between Provider and This device | Scope changes with no per-number label; ranges, breakdowns, and session quota movement are correct |
| AT-94 | Back up, restore, export, and delete local usage data | Summaries and evidence follow the same rules; the logs of other tools stay untouched |
| AT-95 | Rank more than 100 participants with ties, missing estimates, flags, and empty periods | Own rank matches the public ordering and full eligible set; unavailable is not zero; revoked credentials fail |
| AT-96 | Preview complete and ambiguous saved local history without enrollment | Exact permitted upload bytes or an explicit refusal; no network, new credentials, invented metrics, or partial payload |
| AT-97 | Install and scan detected tools through desktop controls | No terminal command or setup screen; a tool turned off is not read; suggestions never infer an account identity |
| AT-98 | Enable private sync and public participation independently | Neither choice enables the other; no service contact before its consent |
| AT-99 | Inspect a private snapshot containing sensitive synthetic source fields | Only approved summaries cross the boundary; all prohibited fields remain local |
| AT-100 | Compare desktop and website on one accepted snapshot | Exact counts, nulls, states, scope, periods, and time zones match, including values above JavaScript's safe integer range |
| AT-101 | Sleep, disconnect, quit, and pass a reset time | Remote readings become stale; no invented zero, reset, or fresh observation; local history remains |
| AT-102 | Replay, reorder, interrupt, and resume snapshot uploads | Atomic revisions, bounded recovery, and no duplicate totals or regression |
| AT-103 | Cross user, device, and public/private credentials; revoke and delete | No cross-user data; revoked access fails; deletion and public departure retain their separate effects |
| AT-104 | Link two devices with the same provider account or copied logs | Quotas are not added; unproven local overlap stays separate; qualified duplicate rules govern any sum |
| AT-105 | Use private and public website routes on phone and laptop viewports | Installation/linking and authorized views work; keyboard and chart alternatives remain usable |
| AT-106 | Make period receipts with unknown prices and unmatched subscription records | Rounded estimates retain their meaning; missing values remain unavailable; no invented payments or savings |
| AT-107 | Press Refresh on the website while the desktop runs, sleeps, is paused, and is in cooldown | Only a running, eligible desktop collects; cooldown and backoff hold; the page shows ran, deferred, or not received; no fresh reading without a new snapshot |
| AT-108 | Inspect service storage, logs, and traffic during link, sync, refresh, and revocation | Only ciphertext and routing metadata reach the service; the key never does; a forged or replayed request fails; a revoked browser cannot read later snapshots |
| AT-109 | Install on a clean Ubuntu machine, link a phone browser, add usage, refresh, sleep, and revoke | The phone shows the desktop's exact values, updates after sync, marks data Stale after sleep, and loses access after revocation |
| AT-110 | Turn a public web profile on and off | Off by default; only OU-BOARD-003 fields appear; turning it off removes the page at once; private data never appears |
| AT-111 | Give one minimal log for each catalog tool, under each folder and variable that the scanner checks; launch | Each tool appears with its total and no click; no tool list exists outside the catalog |
| AT-112 | Withdraw one tool on first save. Repeat with equal timestamps and a tool discovered after opening Settings. Restart, save another setting and re-enable one tool. For an affected upgrade test both proven and ambiguous withdrawals. | Preserve all deliberate and ambiguous choices. New tools default on for basic usage. Only proven defects qualify for repair. Record absent upgrade evidence separately. |
| AT-113 | Turn a tool off and on; use a home with only Claude logs; give a tool day with 0 tokens | History stays with an Off mark; one action resumes scans; no empty tool appears; the day shows 0 |
| AT-114 | Compare saved tokens and estimates with `ccusage daily --json` per tool, day, model, and token type for the same zone, with thinking tokens, on fixtures and on the owner's computer | Zero differences |
| AT-115 | Use placeholder model codes; then load a price table that prices a former unknown model | Real names show; an unknown code stays unpriced; past days gain their value; OpenUsage prices and the table date show in the detail panel |
| AT-116 | Add a log line and press Refresh Now; make one tool's folder unreadable; give 1 GiB of logs, a 2 GB log file, and an archived session | Views update with no restart; the failing tool is named and others stay current; progress shows and tools appear as they finish; the scanner stays under its memory limit; the archived gap gives Incomplete |
| AT-117 | Fake clock: run 60 minutes, hide the window, start at login | One scan per 10 minutes; no faster timer while hidden; no window at login; first scan after 60 seconds |
| AT-118 | Begin sign-in for Claude Code, Gemini CLI, and Antigravity profiles; add two Codex profiles; remove one | No `codex` process starts for another tool; two separate homes; `~/.codex` keeps its hash; details name the real provider; removal deletes only that profile's home, capture file, and store entry |
| AT-119 | Install the Claude hook; remove `openusage` from `PATH`; break capture; press Undo | The original status line prints with its exit status each time; Undo restores the setting byte for byte |
| AT-120 | Close to the tray with web views destroyed and cross 80%; run with no notification service; open an alert | The alert fires from the tray process; it lists in the app with no delay; opening it shows that limit |
| AT-121 | Give pace fixtures with fewer and more than 10 past windows, a 10-minute gap, and a twofold rate jump | Pace line, range, or nothing appear under OU-INS-001 to OU-INS-003; no prediction in alerts or account order |
| AT-122 | Send Weather votes from 24 and 25 participants and from a group with 4 in one answer | A share shows only at 25 participants and 5 per answer; raw votes are gone after 24 hours |
| AT-123 | Run the League journey: invite, accept, preview, share, leave, expired invitation, and a 33rd member | Results follow OU-LEAGUE-001 to OU-LEAGUE-004; leaving erases rows and recomputes standings |
| AT-124 | Fake clock across 400 days and 12 idle months; upload at the row limit; keep a snapshot unchanged for 7 days; age a private snapshot 91 days | Days fold into months with equal totals; the idle account is deleted; the upload is accepted; nothing uploads; the old snapshot is deleted |
| AT-125 | On a release build, sample PSS every 10 seconds for 10 minutes closed to the tray and with the window open. Count web view processes. Measure the package. Trace CPU. Run 30 synthetic days | Closed: no web view process and at most 30 MiB. Open: at most 200 MiB. Own installed files at most 48 MiB. CPU below 1%. Application logs, caches and managed backup copies under the OU-NFR-022 cap |
| AT-126 | Install with npm in a clean container and launch once; use an old Node; remove integrations; open a newer-schema database; replace files while running; kill the app during a scan | The launcher entry validates; the Node message shows; every added file is gone and data stays; the newer database is refused unchanged; the app survives the update; no child remains after 5 seconds |
| AT-127 | Launch twice; launch with no tray host and close the window; list sleep inhibitors during a scan; run the renderer choice for Wayland with NVIDIA; set XDG folders to temporary paths | One process shows its window; no inhibitor; content renders; every write lands in the XDG folders |
| AT-128 | Use a locked credential-store mock and refuse one prompt | Local views open; no background or repeated prompt |
| AT-129 | Use an empty home; take screenshots at scale 1, 1.25, and 2 on two monitors; turn reduced motion on; render the tray icon on white and black | Every page shows its empty state; the panel stays in the work area; no animation runs; icon contrast is at least 3:1 and states differ in grayscale |
| AT-130 | Load every website route in Chrome, Firefox, and WebKit with iPhone emulation; link by QR code; open a public profile link | Only same-origin and GitHub requests; a content security policy is set; privacy, terms, and the not-affiliated notice are linked; linking works in WebKit; the preview card shows only permitted fields |
| AT-131 | Fixed clock: a reset 2 hours ahead; a provider reading of a new window 2 days early; an account with a limit reset and a renewal; a date-only value under America/Los_Angeles | "in 2 h" shows; a new window generation starts and alerts re-arm; two labelled dates; the date does not change |
| AT-132 | Rename the GitHub login; exceed the upload rate; upload a day above the cap; reinstall a device | Same profile; uploads are refused; the day is flagged and not ranked; same device ID |
| AT-133 | Join Rank and sync; open the sharing list; stop all | Both appear with destinations and times; nothing leaves afterwards |
| AT-134 | Show one fixed fixture on the desktop, tray, website, and share card for today and this week | All values are equal |
| AT-135 | Select capacity sort for three accounts of one tool, rename one and return to manual order | Capacity sort uses the tightest remaining limit then soonest reset. Manual order survives. The new label shows in the tray, an alert, and the website |
| AT-136 | Open Settings and run `openusage --version`; press Report a problem; read the README, Settings, and website footer | Versions equal the build metadata; the copied diagnostics pass the redaction test; each place credits `ccusage` with link and license and says modified |

### 19.0A First-release additions

Run with synthetic sources and a fixed clock unless the row requires a real provider or platform. Record the build, source versions, platform, result and redacted evidence. Existing performance and privacy gates still apply.

| Test | Exercise | Required result |
|---|---|---|
| AT-137 | OU-CAP-001–008, OU-ACCT-002, OU-SCALE-001–003. Upgrade ten accounts. Add the eleventh. Exercise 14, 50 and 100 active accounts across two plans. Archive, restore, restart, back up and restore again. Interrupt an upgrade. | All IDs, grants, history and totals survive. No dropped rows. An interrupted migration rolls back. Older readers refuse a newer schema. Search and comparison reach the final account. |
| AT-138 | OU-SCALE-001–002. Queue 100 due profiles with fixed 10-second reads, repeated refreshes, one blocked source and one archived profile. Drop a sync part. | At most two reads in flight. No duplicate pending reads. Every initially eligible profile receives a turn before a repeat. Blocked and archived profiles do not delay others. Only a complete revision replaces the last snapshot. |
| AT-139 | OU-FLEET-001–003. Use 14 accounts, duplicate aliases, shared pools, stale low, missing and measured zero, sign-in failure and one failed load. Change direction, filter, cycle, pause, select and restart. | Unique counts per category match the selected rows. A stale low value cannot trigger a live alert. Failed accounts remain visible. Unknown windows stay separate. Keyboard focus stops cycling. Saved layout survives. |
| AT-140 | Retired in baseline 3.5 with OU-FLEET-004 (SC-048). | No case. AT-118 keeps profile isolation. |
| AT-141 | OU-FLEET-005–006. Review each named provider and catalog source. Replay valid, missing, expired, changed-format, wrong-account and rate-limited inputs. Disable one adapter. | Every capability has source evidence or a specific unsupported reason under §21. One failure cannot corrupt other readings. A synthetic pass cannot replace OU-AUD-006. |
| AT-142 | OU-PROJ-001–003. Scan with folder access only. Opt in for one source. Revoke mid-scan. Delete mappings. Restore a backup. Inspect export, sync, diagnostics and presentation mode. | No project fields before consent or after deletion. No late write. Restore grants no consent. Totals remain exact. Only an explicitly selected local export reveals aliases. No path or formula execution. |
| AT-143 | OU-PROJ-002–004. Two distinct projects named app use 30 and 50 tokens. Unassigned usage is 20. Replay, link, filter and unlink. | The total stays 100. Before linking there are two app entries. After linking the group has 80 and Unknown has 20. Unlink restores the split. No quota is attributed by inference. |
| AT-144 | OU-CACHE-001–002. Combine 9 cached of 10 input and 9 cached of 90 input. Repeat with inclusive and disjoint representations, cache writes, reasoning, absent input, zero input and invalid overlap. | The combined rate is 18%. Reads are counted once. Reasoning cannot inflate output. Zero reads of 10 gives 0%. Incomplete or invalid denominators yield no rate. |
| AT-145 | OU-COST-001. Mix currencies, a missing rate, a changed price, an override and subscription-covered activity. Undo the override. | Original amounts survive. Partial values show coverage. No cross-currency total without a dated conversion. No subscription amount enters estimated API value. |
| AT-146 | OU-RATE-001, OU-AGENT-001. Observe 120 output tokens in 4 seconds with first token after 250 ms. Include concurrent children, an approval, missing timestamps and a stalled source. | Show 30 output tokens per second and 250 ms latency only for the complete event. No duplicate child tokens. No command content. No automatic approval. Stale state cannot imply completion. |
| AT-147 | OU-PORT-001, OU-PORT-003. Install, upgrade and remove on CachyOS Plasma 6 Wayland. Check AppImage, Arch package, bar integrations, terminal and linked phone with the same saved scope. | Values and timestamps agree. No extra collection. Preferences survive restart. Resetting layout keeps grants and history. Removing the app preserves unrelated settings. |
| AT-148 | OU-PORT-002. Start disabled, enable a subset, request an excluded account and a write, lock the database and revoke access. | Only approved saved values are returned while authorized. No writes, provider calls, network listeners, project data or leaked identifiers. |
| AT-149 | OU-ENG-013–014. Change a frozen assertion or runner in an isolated candidate. Inject duplicate usage, a false reset, a missing-to-zero conversion, a wrong account and revoked consent separately. | The trusted verifier rejects each harness change. Each product fault fails its relevant journey. The unchanged control passes on the same inputs. |
| AT-150 | OU-ENG-015. Enumerate the §6.2 conditions with a fixed clock and replay each accepted pair. Include changed profile binding, provider version and source kind. | Only a compatible accepted pair with a later reset, lower usage and a reached prior deadline can confirm. An identical replay adds no generation. The checker detects a deliberately removed deadline condition in an isolated copy. |
| AT-151 | OU-PORT-004–006. Start in widget, panel, tray and icon-only mode separately with a private empty home. Connect, customize two instances, restart, remove a monitor, lose the host, reconnect, export and quit. Repeat with keyboard only, presentation mode, reduced motion and scaling. | No dashboard or shell required. One collector, one alert per event. Independent settings, reachable fallback, no lost rows, leaks or off-screen controls. CSV and JSON agree with AT-31. Cancellation leaves no file. Closing controls releases idle web views. Quit stops monitoring. |
| AT-152 | OU-FLEET-002–003. At halfway in a fixed window with two hours left observe 60% used at 25 percentage points per hour. Repeat with a second fast window on the same account, exact 100% projection, flat, stale, missing and rolling samples. | Even pace is 50%, projected usage 110%, actual usage 60%. Count one high-burn account. Exactly 100% is on pace. Only a measured flat interval is idle. No fabricated boundary or unsafe forecast. No prediction-based alert or switch. |

### 19.1 Release blockers

Any of these failures shall block release:

1. A secret appears in an export, log, notification, frontend payload, or backup.
2. One profile can read or change another profile's credentials without approval.
3. An unverified identity is included in a verified combined total.
4. A quota reset is claimed without accepted provider evidence.
5. A missing measurement becomes a false zero or unlimited value.
6. A transaction, migration, or restore damages the previous valid database.
7. A collector uses an undocumented interface outside the Unofficial level and its safeguards, or uses an inference call or credit-consumption method.
8. A mandatory acceptance test fails on a declared supported platform.
9. A release artifact lacks the required integrity and supply-chain checks.
10. A number in an abnormal state appears without its mark.
11. The app reads browser cookies or the saved credentials of another tool.
12. Prompt, response, or code text enters the database, a share image, an export, or an upload.
13. Usage data leaves the device without the opt-in in Section 10A or Sections 14A to 14D.
14. Provider token totals and local log totals are added together.
15. A combined value adds quota percentages, or adds totals whose overlap or day boundaries are unproven.
16. The sync service or a server log receives a private-sync key or a plaintext private snapshot.
17. An alert does not fire while the app runs in the tray.
18. Removing or failing OpenUsage breaks another tool, such as Claude Code's status line.
19. A Settings save turns off a tool that the user did not turn off.
20. A hosted service launches without its privacy policy and terms.
21. Website linking fails in Safari on iPhone.
22. Profile count causes rejection, truncation, starvation or loss during migration or restore.
23. Project or session metadata crosses a consent boundary, or an agent interface exposes data after revocation.
24. A cache, project or parent-session calculation double-counts usage or hides missing coverage.
25. An implementation change can replace its own acceptance authority without detection.

---

## 20. Repository and engineering standards

The [documentation map](README.md) names the current repository layout and the document that owns each subject.

**OU-ENG-001:** The project shall use Rust and JavaScript/TypeScript lockfiles.

**OU-ENG-002:** CI shall run Rust format, lint, tests, and dependency-policy checks.

**OU-ENG-003:** CI shall run TypeScript type checks, frontend tests, and UI accessibility checks.

**OU-ENG-004:** CI shall run database migration and provider-contract tests.

**OU-ENG-005:** Each feature pull request shall cite its requirement IDs and tests.

**OU-ENG-006:** Test-only provider fixtures shall be clearly marked and shall not enter production screens.

**OU-ENG-007:** Release notes shall list tested provider versions, operating systems, and architectures.

**OU-ENG-008:** Release assets shall include licenses, notices, SBOM, checksums, and installation instructions.

**OU-ENG-009:** Users shall be able to build the application without a proprietary OpenUsage service.

**OU-ENG-011:** A pull request that adds an adapter shall include synthetic fixtures, format fingerprints, declared tolerances, allowed hosts, and a terms review.

**OU-ENG-012:** Agents work on local `main` and commit locally. At milestones they may push, open, and merge pull requests under the owner's standing approval of 18 December 2026, and fix failing CI. Releases, service deploys, paid plans, and publication need the owner's approval.

**OU-ENG-013:** A feature is done when its end-to-end journey drives the real built app and passes in CI on its pull request, with a screenshot. CI uses synthetic data, fixed clocks, no network, no real accounts, and no model calls. Acceptance tests are written first and define done. A test changes afterwards only under OU-ENG-014. A fix addresses the root cause. Unit tests are required only for exact arithmetic and parsers.

**OU-ENG-014:** Freeze acceptance inputs, commands and expected outcomes before product implementation. The independent verifier shall use a trusted revision and reject unauthorized differences, including embedded tests. Product agents shall have read-only access to the acceptance authority. On failure, report the failing requirement and evidence. Run the affected checks after repair. No automatic retries. Test changes require independent review with a demonstrated defect or a superseding requirement. Preserve the earlier result and baseline. Run AT-149 before accepting a replacement verifier.

**OU-ENG-015:** For reset confirmation, check the production transition against the rule in §6.2 over a finite input domain. Include both truth values of each compatibility condition, absent timestamps, and observations immediately before, at and after the old deadline. Include lower, equal and higher percentages and deadlines. Check that a replay cannot create another generation. Report the checked bounds, skipped combinations and counterexamples. A bounded result shall not claim correctness outside that domain.

**OU-ENG-010:** The public product name is OpenUsage. The owner approved this name on 2 November 2026.

---

## 21. Provider-dependent capability policy

OpenUsage cannot require the provider to publish a specific metric or identifier. The implementation must support the following results.

| Capability | When the provider returns valid data | When the provider does not |
|---|---|---|
| Five-hour or weekly quota | Show exact returned values | Not available |
| Other quota windows | Show named or duration-based windows | Not available |
| Credit balance or earned resets | Show provider data | Not available |
| Token lifetime summary | Show provider data | Not available |
| Daily token history | Show returned date buckets | Not available; keep prior accepted history |
| Request or message count | Show only if documented and returned | Not available |
| Separate Work activity | Show only if provider supplies a valid attribution | Shared account activity or Not available |
| Stable account/workspace key | Enable verified aggregation for distinct keys | Exclude from verified aggregate; explain why |
| Unsupported auth mode | Do not send an invalid usage read | Unsupported |
| Provider protocol change | Use tested compatible contract only | Unsupported until tested |
| Claude Code quota | Show documented status-line values during a session | Keep the last reading as Stale; never show zero |
| Account ID in a local log | Group by account under OU-LOG-015 | Show Unknown account |
| Token data for a tool | Show local log estimates | Not available |
| Quota for a tool with no accepted source | Show the reading with its status | Not available |

The app shall not substitute guessed amounts, scraped values, or requests that consume a quota merely to make a screen complete.

---

## 22. Baseline changes

### Changes from baseline 3.4

The owner authorized baseline 3.5 on 20 December 2026 after an independent Astra review ([SC-048](srs-clarifications.md#sc-048-observe-only-scope-provider-access-and-test-ownership)). OpenUsage observes only. Section 1.3 excludes switching, launch, wake-up, rotation, routing and agent commands. OU-FLEET-004 and AT-140 are retired. OU-SRC-007 and OU-SRC-008 permit a key that the user creates for OpenUsage and the provider's own CLI output. Cookies and the saved credentials of another tool stay prohibited. OU-MON-001, OU-MON-002, OU-NFR-003 and OU-UI-029 replace the fixed 300-second cycle with a user interval of 1 to 60 minutes, default 5 minutes. OU-PORT-004 names the tmux segment. OU-NFR-017 and AT-125 replace the 80 MiB tray limit with a web-view-free background of at most 30 MiB PSS and add an installed-size limit. OU-DIST-003 and AT-81 replace the bundled Codex companion with a verified download. OU-SRC-008 gains a credential owner for each route. OQ-1, OQ-2 and OQ-5 are decided. OU-MON-002 defines scheduling precedence.

### Changes from baseline 3.3

The owner authorized the 20 December 2026 amendment. Sections 2.2, 5C, 10B and 19 cover account capacity, project consent, cache and cost analysis, provider coverage, account isolation and integrations. AT-02 to AT-04 replace the ten-slot acceptance rule. SC-047 adds independent compact surfaces and the roster pace checks in AT-151–152. It leaves individual workload control operations open. The ten-profile benchmark remains. Section 25 identifies promoted requirements. Earlier decisions and comparison tables are historical where they conflict with this amendment. See the [research and implementation gaps](requirements/monitoring-launch.md).

### 22.0 Changes from baseline 3.2

Baseline 3.3 records the owner's decisions of 11 to 19 December 2026 (Section 0.10). It adopts SC-035, SC-036, SC-041, SC-042, the Leagues rules of SC-039, and the combined reading of SC-024. It merges the implicit requirements and the 19 December requirements research; Appendix A maps their IDs.

Amended: Sections 1.2, 1.3, 2, 5A.4, 16.1, 19.1, and 20; OU-SRC-012, OU-LOG-005, OU-LOG-006, OU-LOG-009, OU-LOG-010, OU-DUP-006, OU-MON-017, OU-UI-008, OU-UI-024, OU-SEC-001, OU-SEC-002, OU-BOARD-001, OU-BOARD-009, OU-BOARD-011, OU-WEB-005, OU-NFR-017, OU-NFR-018, OU-REL-007, OU-PLAT-007, OU-ENG-012, AT-68, and AT-76.

New: Section 10A (OU-INS-001 to OU-INS-006), Section 14D (OU-LEAGUE-001 to OU-LEAGUE-004), Section 25, Appendix A, OU-ACCT-022 to OU-ACCT-024, OU-SRC-016, OU-LOG-021 to OU-LOG-028, OU-ALERT-020 and OU-ALERT-021, OU-UI-029 to OU-UI-035, OU-ACC-006 and OU-ACC-007, OU-CRYPT-018, OU-SEC-023, OU-BOARD-015 to OU-BOARD-017, OU-SYNC-021, OU-WEB-009 and OU-WEB-010, OU-NFR-022, OU-REL-009 to OU-REL-011, OU-PLAT-011 and OU-PLAT-012, OU-DIST-010 to OU-DIST-013, OU-ENG-013, AT-111 to AT-136, and release blockers 17 to 21.

### 22.0.1 Changes from baseline 3.1

Baseline 3.2 records the owner's November 26 decisions. The private website, private sync, and opt-in public web profiles move into the first public release. Website Refresh asks a running desktop to collect under the normal limits. Private sync becomes end-to-end encrypted, with browser keys from a desktop QR code or link. Website sign-in uses GitHub only. Builds work at any origin until the owner buys the launch domain.

The baseline also adopts SC-032. A key file replaces the passphrase fallback in OU-CRYPT-007 to OU-CRYPT-009 and OU-CRYPT-015 to OU-CRYPT-017. First launch shows no consent screen (OU-LOG-001, OU-LOG-020, OU-ACCT-021, OU-NFR-020, AT-72, AT-97, Section 18.3). Stage 3 no longer exists. New requirements are OU-SYNC-017 to OU-SYNC-020 and OU-WEB-007 to OU-WEB-008. New tests are AT-107 to AT-110. OU-SRC-008 now points to the new open item OQ-5.

### 22.0.2 Changes from baseline 3.0

Baseline 3.1 records the owner's November 13 desktop-to-website direction. The website remains Stage 3 and adds private summaries alongside public profiles. New requirements define separate consent, local credential ownership, snapshot parity, freshness, revocation, and responsive access. Stage 1 gains explicit own-rank access, connection suggestions, internal scanner operation, and period usage receipts. Existing qualification and release gates remain mandatory.

No brainstorming proposal for group leagues, subscription advice, native mobile apps, or a new domain becomes a required feature in this baseline. The implementation status remains separate from this specification.

### 22.1 Changes from baseline 2.0

| Item | Baseline 2.0 | Baseline 3.0 |
|---|---|---|
| Purpose | Observe ChatGPT-plan Codex accounts | Show what developers used and have left across many tools |
| Sources | Documented Codex app-server only | Official, Local log, and Unofficial levels |
| Trust | Provider authority | Same, plus a status and evidence for each reading |
| Duplicates | Identity rules for Codex | Same, plus rules for accounts, logs, and tools |
| Token analytics | Provider daily buckets | Same, plus local logs through bundled `ccusage` |
| Interface | Desktop app | Desktop app and CLI from one install |
| Design | Labels on each value | One context line per number; one mark; one detail panel |
| Sharing | Export and backup | Same, plus Wrapped and share images |
| Hosted service | None | Opt-in leaderboard only, from Stage 2 |
| Distribution | Paid signing required | Free npm install; hashes and provenance; paid signing optional |
| Billing | Subscriptions, promotions, payments, receipts, calendar | Subscriptions and one renewal alert |
| Accounts | Profile tags and browser shortcuts | Removed |

**Removed requirements:** OU-ACCT-010, OU-BILL-003, OU-BILL-004, OU-BILL-006, OU-BILL-007, OU-BILL-008, OU-BILL-009, OU-BILL-010, OU-BILL-011, OU-BILL-012, OU-BILL-015, OU-BILL-017, OU-BILL-019, OU-BILL-020, OU-BILL-021, OU-BILL-022, OU-BILL-023, OU-BILL-024, OU-IMPORT-001 through OU-IMPORT-012, OU-ALERT-006, OU-BACKUP-011, OU-REL-006, OU-NUM-010, OU-NUM-011.

**Removed tests:** AT-20, AT-21, AT-22, AT-23, AT-24, AT-48, AT-49.

Baseline 2.0 remains in Git history at commit `5f1c2c7`. No other baseline 2.0 requirement is removed. All retained requirement IDs keep their meaning, except where this baseline amends their text.

### 22.2 Changes from baseline 1.0

Historical comparison only. The old capacity ceiling is superseded by §2.2. Ten remains a reference workload under §15.1.

| Item | Baseline 1.0 | Baseline 2.0 |
|---|---|---|
| Profile capacity | At least 50 profiles | At most 10 active profiles; archived history retained |
| Concurrency | Three collectors by default | Two concurrent collectors, fixed release cap |
| Database | Plain SQLite baseline | SQLCipher-encrypted SQLite with WAL |
| Data access | SQLite access not finalized | Rust `rusqlite` storage service |
| Current quota read | General snapshot tables | Separate indexed current-state and history tables |
| UI rendering | Tauri 2 platform webviews | Same; explicit CEF/Chromium-bundling exclusion |
| Identity | Verify official account/workspace identity | Explicit confidence states and aggregation gate |
| Reset | Provider-confirmed reset rule | Deterministic conservative evidence criteria |
| Receipt import | Local parsed preview | Explicit 20 MiB limit, 15-second parser time limit, no cloud OCR |
| Performance test | 50 profiles | 10 active profiles and 2.1M history rows |
| Encryption | Encrypted backup | Encrypted live app database and encrypted backup |
| Backup | Authenticated archive | Explicit Argon2id + XChaCha20-Poly1305 scheme |
| Provider coupling | Documented methods | Pinned capability matrix, subprocess checks, release gate |

No other baseline 1.0 feature is removed. A provider limitation shall produce an honest supported state rather than a fabricated reading.

---

## 23. References

1. OpenAI, **Codex App Server**: https://developers.openai.com/codex/app-server/ — account, authentication, quota, credit, and activity methods. Checked 17 October 2026.
2. OpenAI, **Codex source**: https://github.com/openai/codex — implementation and generated protocol contracts. Version pinning remains mandatory.
3. OpenAI, **Sign in with ChatGPT for open-source tools**: https://developers.openai.com/siwc/token-sharing-open-source — authorization scope and restrictions.
4. Tauri, **Process Model**: https://v2.tauri.app/concept/process-model/ — native core and per-platform webview engines.
5. SQLite, **Write-Ahead Logging**: https://sqlite.org/wal.html — WAL coordination and single-writer behavior.
6. Zetetic, **SQLCipher API**: https://www.zetetic.net/sqlcipher/sqlcipher-api/ — encrypted SQLite interface and key behavior.
7. ASD Simplified Technical English Maintenance Group, **ASD-STE100**, Issue 9, 15 January 2025: https://asd-ste100.org/ — writing principles; this document makes no formal conformity claim.
8. W3C, **WCAG 2.2**: https://www.w3.org/TR/WCAG22/ — accessibility target.
9. ISO/IEC/IEEE 29148: requirements-engineering organization guide. This document does not claim certification.
10. Anthropic, **Customize your status line**: https://code.claude.com/docs/en/statusline — documented `rate_limits` fields. Checked 2 November 2026.
11. ccusage: https://github.com/ccusage/ccusage — MIT-licensed local log analysis. Version 20.0.47 was current on 2 November 2026. The release pin remains mandatory.
12. tokenmaxxing: https://tokenmaxxing.sh — studied for dry-run preview and aggregate-only upload. Checked 2 November 2026. Source commit `a2d37f8` at https://github.com/851-labs/tokenmaxxing/tree/a2d37f8a9c2e623302b2354169af349812d554c5 was read on 26 November 2026 for its bootstrap, device-code login, five-minute sync service, and public profiles.
13. tokscale: https://github.com/junhoyeo/tokscale — studied for day-total and pricing rules. Checked 2 November 2026.
14. OpenAI, **Codex App Server**: https://learn.chatgpt.com/docs/app-server — current documented quota reads, events, and token activity. Read 13 November 2026; this does not qualify a different pinned version.
15. Anthropic, **Status-line rate limits**: https://code.claude.com/docs/en/statusline#rate-limit-usage — plan, session, and absent-window limits. Read 13 November 2026.
16. Chrome, **File System Access API**: https://developer.chrome.com/docs/capabilities/web-apis/file-system-access — user-selected local file access. Read 13 November 2026.
17. MDN, **Periodic Background Synchronization**: https://developer.mozilla.org/en-US/docs/Web/API/Web_Periodic_Background_Synchronization_API — availability and scheduling limits. Read 13 November 2026.

---

## 24. Final release rule

**The single launch requires every mandatory requirement in §0.4, including §10B, implemented and tested together.** Engineering order and time spent do not waive a gate. The application shall preserve provider truth, account isolation, local privacy, and data recovery.

If the provider does not expose a required measurement, OpenUsage shall report the documented Not available or Unsupported state. It shall not guess, scrape pages, or send workload requests to fill that gap.

**This is a final SRS baseline, not a statement that the application has passed release tests.**

---

## 25. After the first release

The remaining rows are for a later release. OU-LATER-001, OU-LATER-002, OU-LATER-004, OU-LATER-008 and OU-LATER-009 moved to §10B for the first release.

| ID | Rule | Source |
|---|---|---|
| OU-LATER-003 | Week start is a setting. Monday stays the default | [ccusage guide](https://raw.githubusercontent.com/ryoppippi/ccusage/main/docs/guide/index.md) |
| OU-LATER-005 | Every visible string lives in one catalog for translation | [CodexBar](https://raw.githubusercontent.com/steipete/CodexBar/36470082e50954cd717d54a1b561b40a357dc17a/README.md) |
| OU-LATER-006 | Sync and sign-in honor `HTTPS_PROXY` and `NO_PROXY` | Company networks |
| OU-LATER-007 | A machine with no desktop can send its usage to the same Rank profile with the CLI | [tkmx client](https://github.com/srosro/tkmx-client) |
| OU-LATER-010 | A person can report a public Rank entry | OU-BOARD-011 moderation |

---

## Appendix A. Earlier requirement IDs

IMP IDs come from the implicit requirements of 19 December 2026. RQ IDs come from the requirements research of the same day, which compared [CodexBar](https://raw.githubusercontent.com/steipete/CodexBar/main/CHANGELOG.md), [ccusage](https://raw.githubusercontent.com/ryoppippi/ccusage/main/docs/guide/index.md), [tkmx](https://github.com/srosro/tkmx-client), [TokenTracker](https://raw.githubusercontent.com/xiufengsun/TokenTracker/main/TokenTrackerLinux/README.md), and user reports with this document. Both files merged into baseline 3.3. Change: New was added in 3.3, Amended was changed in 3.3, Covered was already in 3.2. Priority: Blocker names its item in Section 19.1; Launch is the first release; Later is Section 25. Implementation status stays in [implementation-status.md](implementation-status.md).

| Earlier ID | Requirement | Acceptance | Priority | Change |
|---|---|---|---|---|
| IMP-DISC-01 | OU-LOG-001, OU-LOG-009 | AT-111 | Launch | Covered |
| IMP-DISC-02 | OU-LOG-021 | AT-111 | Launch | New |
| IMP-DISC-03 | OU-LOG-022 | AT-112 | Blocker (19.1 item 19) | New |
| IMP-DISC-04 | OU-LOG-022 | AT-112 | Blocker (19.1 item 19) | New |
| IMP-DISC-05 | OU-LOG-023 | AT-113 | Launch | New |
| IMP-DISC-06 | OU-LOG-023 | AT-113 | Launch | New |
| IMP-DISC-07 | OU-DES-011 | AT-111 | Launch | Covered |
| IMP-NUM-01 | OU-LOG-024 | AT-114 | Launch | New |
| IMP-NUM-02 | OU-LOG-024 | AT-114 | Launch | New |
| IMP-NUM-03 | OU-LOG-013 | AT-69 | Blocker (19.1 item 5) | Covered |
| IMP-NUM-04 | OU-LOG-025 | AT-115 | Launch | New |
| IMP-NUM-05 | OU-STATE-003 | AT-113 | Blocker (19.1 item 5) | Covered |
| IMP-NUM-06 | OU-DUP-006, OU-NFR-008 | AT-76 | Launch | Amended |
| IMP-NUM-07 | OU-LOG-024 | AT-114 | Launch | New |
| IMP-NUM-08 | OU-LOG-014, OU-LOG-026 | AT-115 | Launch | New |
| IMP-VIEW-01 | OU-DUP-006 | AT-76 | Launch | Amended |
| IMP-VIEW-02 | OU-DUP-006 | AT-76 | Launch | Amended |
| IMP-VIEW-03 | OU-DUP-006 | AT-76 | Launch | Amended |
| IMP-VIEW-04 | OU-UI-004 | Existing | Launch | Covered |
| IMP-VIEW-05 | OU-SYNC-010, OU-DES-010 | AT-134 | Launch | Covered |
| IMP-TIME-01 | OU-LOG-010 | AT-68 | Launch | Amended |
| IMP-TIME-02 | OU-UI-032 | AT-131 | Launch | New |
| IMP-TIME-03 | OU-QUOTA-015, OU-UI-032 | AT-131 | Blocker (19.1 item 4) | Covered |
| IMP-TIME-04 | OU-LOG-010 | AT-68 | Launch | Amended |
| IMP-TIME-05 | OU-LOG-017 | Existing | Launch | Covered |
| IMP-FRESH-01 | OU-UI-031 | AT-116 | Launch | New |
| IMP-FRESH-02 | OU-UI-031 | AT-116 | Launch | New |
| IMP-FRESH-03 | OU-SRC-010, OU-LOG-028 | AT-116 | Launch | Covered |
| IMP-FRESH-04 | OU-LOG-028, OU-UI-017 | AT-116 | Launch | New |
| IMP-FRESH-05 | OU-LOG-028 | AT-117 | Launch | New |
| IMP-FRESH-06 | OU-LOG-011 | AT-67 | Launch | Covered |
| IMP-FRESH-07 | OU-DATA-024, OU-DES-006 | Existing | Blocker (19.1 item 10) | Covered |
| IMP-ACCT-01 | OU-ACCT-022 | AT-118 | Launch | New |
| IMP-ACCT-02 | OU-ACCT-022 | AT-118 | Launch | New |
| IMP-ACCT-03 | OU-ACCT-023 | AT-118 | Launch | New |
| IMP-ACCT-04 | OU-SRC-016 | AT-119 | Blocker (19.1 item 18) | New |
| IMP-ACCT-05 | OU-ACCT-023 | AT-118 | Launch | New |
| IMP-ACCT-06 | OU-ACCT-023 | AT-118 | Launch | New |
| IMP-ACCT-07 | OU-LOG-015 | AT-74 | Launch | Covered |
| IMP-ACCT-08 | OU-ACCT-005 (SC-005 open) | Existing | Launch | Covered |
| IMP-CLOUD-01 | OU-SYNC-021 | AT-124 | Launch | New |
| IMP-CLOUD-02 | OU-BOARD-017 | AT-124 | Launch | New |
| IMP-CLOUD-03 | OU-BOARD-017 | AT-124 | Launch | New |
| IMP-CLOUD-04 | OU-SYNC-021 | AT-124 | Launch | New |
| IMP-CLOUD-05 | OU-SYNC-021 | Document review | Launch | New |
| IMP-RES-01 | OU-NFR-017 | AT-125 | Launch | Amended |
| IMP-RES-02 | OU-NFR-018 | AT-125 | Launch | Amended |
| IMP-RES-03 | OU-LOG-006, OU-NFR-021 | Existing | Launch | Amended |
| IMP-RES-04 | OU-NFR-017 | AT-125 | Launch | Amended |
| IMP-RES-05 | OU-NFR-022 | AT-125 | Launch | New |
| IMP-RUN-01 | OU-UI-033 | AT-129 | Launch | New |
| IMP-RUN-02 | OU-LOG-001 | AT-72 | Launch | Covered |
| IMP-RUN-03 | OU-LOG-005 | AT-70 | Launch | Covered |
| IMP-RUN-04 | OU-NFR-007, OU-CRYPT-011, OU-REL-009 | AT-126 | Blocker (19.1 item 6) | Covered |
| IMP-RUN-05 | OU-UI-034 | AT-127 | Launch | New |
| IMP-RUN-06 | Section 16.1, OU-PLAT-011 | AT-127 | Launch | New |
| IMP-PRIV-01 | OU-BOARD-004, OU-SYNC-006 | AT-73 | Blocker (19.1 item 12) | Covered |
| IMP-PRIV-02 | OU-CRYPT-009, OU-SEC-003 | Existing | Blocker (19.1 item 1) | Covered |
| IMP-PRIV-03 | OU-DIST-010 | AT-136 | Launch | New |
| IMP-PRIV-04 | OU-SYNC-004 | Existing | Blocker (19.1 item 13) | Covered |
| IMP-PRIV-05 | OU-DES-007 | Existing | Launch | Covered |
| RQ-INST-01 | OU-DIST-011 | AT-126 | Launch | New |
| RQ-INST-02 | OU-SRC-016 | AT-119 | Blocker (19.1 item 18) | New |
| RQ-INST-03 | OU-SRC-012, OU-DIST-012 | AT-119, AT-126 | Launch | New |
| RQ-INST-04 | OU-REL-009 | AT-126 | Launch | New |
| RQ-INST-05 | OU-REL-007 | AT-126 | Launch | Amended |
| RQ-INST-06 | OU-DIST-013 | AT-126 | Launch | New |
| RQ-INST-07 | OU-MON-017 | AT-117 | Launch | Amended |
| RQ-INST-08 | OU-PORT-001 | AT-147 | Launch | Promoted |
| RQ-LNX-01 | OU-UI-034 | AT-127 | Launch | New |
| RQ-LNX-02 | OU-PLAT-011 | AT-127 | Launch | New |
| RQ-LNX-03 | OU-ACC-007 | AT-129 | Launch | New |
| RQ-LNX-04 | OU-REL-010 | AT-127 | Launch | New |
| RQ-LNX-05 | OU-ALERT-021 | AT-120 | Launch | New |
| RQ-LNX-06 | OU-UI-024 | AT-129 | Launch | Amended |
| RQ-LNX-07 | OU-CRYPT-018 | AT-128 | Launch | New |
| RQ-NUM-01 | OU-LOG-026 | AT-115 | Launch | New |
| RQ-NUM-02 | OU-LOG-016, OU-WEB-004 | Existing | Launch | Covered |
| RQ-NUM-03 | OU-LOG-027 | AT-116 | Launch | New |
| RQ-NUM-04 | OU-COST-001 | AT-145 | Launch | Promoted |
| RQ-NUM-05 | OU-BOARD-009 | AT-132 | Launch | Amended |
| RQ-NUM-06 | OU-DUP-008 | Existing | Launch | Covered |
| RQ-NUM-07 | OU-DUP-004 | AT-65 | Launch | Covered |
| RQ-TIME-01 | OU-RESET-001, OU-RESET-005 | AT-131 | Launch | Covered |
| RQ-TIME-02 | OU-UI-032 | AT-131 | Launch | New |
| RQ-TIME-03 | OU-LATER-003 | None yet | Later | New |
| RQ-TIME-04 | OU-NFR-009 | Existing | Launch | Covered |
| RQ-ALERT-01 | OU-ALERT-020 | AT-120 | Blocker (19.1 item 17) | New |
| RQ-ALERT-02 | OU-ALERT-021 | AT-120 | Launch | New |
| RQ-ALERT-03 | OU-ALERT-010 | AT-27 | Launch | Covered |
| RQ-ALERT-04 | OU-ACCT-015 | AT-30 | Launch | Covered |
| RQ-ACCT-01 | OU-UI-030 | AT-135 | Launch | New |
| RQ-ACCT-02 | OU-ACCT-024 | AT-135 | Launch | New |
| RQ-ACCT-03 | OU-DUP-002 | AT-64 | Launch | Covered |
| RQ-ACCT-04 | OU-CAP-007 | Existing | Launch | Covered |
| RQ-PRIV-01 | OU-WEB-009 | AT-130 | Blocker (19.1 item 20) | New |
| RQ-PRIV-02 | OU-WEB-010 | AT-130 | Launch | New |
| RQ-PRIV-03 | OU-WEB-009 | AT-130 | Launch | New |
| RQ-PRIV-04 | OU-SEC-023 | AT-133 | Launch | New |
| RQ-PRIV-05 | OU-LEAGUE-004 | AT-123 | Launch | New |
| RQ-PRIV-06 | Section 0.8 item 1 | Copy review | Launch | Covered |
| RQ-WEB-01 | OU-WEB-005 | AT-130 | Blocker (19.1 item 21) | Amended |
| RQ-WEB-02 | OU-BOARD-016 | AT-130 | Launch | New |
| RQ-WEB-03 | OU-PORT-001 | AT-147 | Launch | Promoted |
| RQ-RANK-01 | OU-BOARD-011 | AT-132 | Launch | Amended |
| RQ-RANK-02 | OU-BOARD-015 | AT-132 | Launch | New |
| RQ-RANK-03 | OU-LATER-010 | None yet | Later | New |
| RQ-A11Y-01 | OU-ACC-006 | AT-129 | Launch | New |
| RQ-A11Y-02 | OU-LATER-005 | None yet | Later | New |
| RQ-A11Y-03 | OU-ACC-002 | AT-36 | Launch | Covered |
| RQ-A11Y-04 | OU-UI-013 | AT-36 | Launch | Covered |
| RQ-REL-01 | OU-LOG-028 | AT-116 | Launch | New |
| RQ-REL-02 | OU-LOG-006 | AT-116 | Launch | Amended |
| RQ-REL-03 | OU-REL-011 | AT-126 | Launch | New |
| RQ-REL-04 | OU-PLAT-012 | AT-127 | Launch | New |
| RQ-REL-05 | OU-LATER-006 | None yet | Later | New |
| RQ-REL-06 | OU-REL-005 | Existing | Launch | Covered |
| RQ-SUP-01 | OU-UI-035 | AT-136 | Launch | New |
| RQ-SUP-02 | OU-UI-035 | AT-136 | Launch | New |
| RQ-SUP-03 | OU-PLAT-007 | Release review | Launch | Amended |
| RQ-SUP-04 | Section 16.1 | Release notes | Launch | Amended |
| RQ-INT-01 | OU-CLI-004 | Existing | Launch | Covered |
| RQ-INT-02 | OU-LATER-007 | None yet | Later | New |
| RQ-INT-03 | OU-PORT-002 | AT-148 | Launch | Promoted |
| RQ-INT-04 | OU-FLEET-005 | AT-141 | Launch | Promoted |
