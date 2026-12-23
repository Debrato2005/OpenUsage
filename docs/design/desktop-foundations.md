> Public source copy: raw acceptance evidence remains private. Historical test statements keep their original scope and do not certify this source snapshot.

# Desktop design foundations

> [SC-061](../srs-clarifications.md#sc-061-machine-prototype-three-is-the-target-design) replaces the look in this file. Behaviour, terms and accessibility still apply.

Updated December 13, 2026. These foundations cover the native workspace, account overview, backup controls, and provisional quota preview. The user selected coss/ui for all components. The [adoption record](coss-ui-adoption.md) controls the incremental migration. Charts and accepted history need further native qualification.

## Design rules

[SRS Section 2.3](../SRS.md) controls every screen. In practice:

- Remove text first. If a screen then stops making sense, change the layout.
- A normal number shows its name and value. An abnormal one adds one mark. A missing one shows Not available.
- Put source, time, scope and reasons in the one detail panel that opens from the number. It must work by keyboard, not only on hover.
- Set scope once with a page or a control, such as Provider or This device.
- Keep errors, consent, destructive confirmations and accessible names.

The sections below are dated records. Where they describe explanatory text or repeated labels, these rules win.

## General settings

Appearance and Display scale use the existing keyboard pickers. Each label sits above its control. The pair stacks in a narrow pane. Each rectangular picker has a fixed offset edge and a white end cap for the existing dropdown indicator. The entire picker remains one target. A square check on the right marks the saved value, independently of keyboard focus. The read-only type sample uses the app fonts and current palette. The sun and moon follow the effective theme, including changes from the operating system when System is selected. The webview scales the whole pane once. A failed scale save leaves the previous value selected and shows the alert by the picker while General is open.

## Date and time

The display-zone picker and Use system time sit together. The pane shows the same instant as a clock and a calendar date in the selected zone and, when different, the system zone. Matching zones collapse to one clock. Use system time copies the current system zone, not a future preference to follow the device. The clock updates on the minute only while the pane is active. It disappears on an unconfirmed load or save. Saved activity days do not change.

## Connection settings

Find Codex searches for a local companion. If several files match, choose by location or show paths explicitly. A single match opens the source review, never an approval. Approval still requires a verified source, a checked consent box and Continue. Open Accounts only navigates: approving a companion does not sign in or establish account identity. File paths and source details stay behind disclosures; entering a path manually uses the same inspection gate.

## Theme and tool colours

December 13, 2026. The dark desktop and web canvas is solid black (`#000000`). Dark desktop panels use `#101010`, strong text uses `#f5f4f1` and the paper texture is off. Light desktop views keep parchment and ink. System follows the desktop preference. Use DM Sans for controls, Bricolage Grotesque for display numbers and tabular figures for changing values.

| Tool | Dark | Light |
|---|---|---|
| Claude Code | `#cc6a3a` | `#b85a22` |
| Codex | `#4d86c4` | `#2f66a3` |
| Gemini CLI | `#53bd87` | `#19774b` |

[Tool definitions](../../crates/openusage-locallogs/sources/tools.json) assign the slots used by desktop, web artwork and exported fingerprints. Green identifies Gemini. Low capacity stays red and warnings stay amber. Keep tool names next to colours. A comparison uses position, fill and text so the lead can be read without colour.

## Overview and the detail panel

The following account layout is an earlier design. The [interactive dashboard](interactive-dashboard.md) owns the current Overview and Rank interactions.

Overview is a fuel gauge for AI coding plans: how much of each account's windows is left, and how hard they have been used. The owner approved this direction on November 6, 2026 (SC-013, SC-015). Top to bottom:

1. **Hero.** Account chips (All accounts, each account, Verified only) and period chips (7 days, 30 days, 90 days, 1 year). One large number: tokens in the period, whole part in full ink and decimals dimmed, with its change against the period before. All accounts carries the Unverified mark.
2. **Eight answers** in a hairline grid: Runs out first, Next reset, Most left now, Connected accounts, Current streak, Peak day, Active days and Lifetime tokens. Each has its name, its value and one context line, such as the account and window.
3. **Limits.** One pastel card per account. The card shows plan, connection and update time, each quota window as a large percent left with its reset countdown beside it, then a bar with an even-pace tick, then the pace and the exact reset time in the saved time zone, then lifetime, peak day, streak and longest task. Reset credits show as a chip when the account has any. Refresh or Sign in, Reading details, View usage and Manage sit on the card. A signed-out card is stone grey. The account chosen in the chips carries a ring.
4. **Tokens per day.** Bars stacked by account for the period, with Share beside them: a donut built from Rust's share basis points, ranked, with Values and coverage. Share appears only for All accounts and Verified only.
5. **Your week** (average tokens per weekday) and **the period against the one before** (running totals of known days).
6. **Token activity.** The year heatmap with Daily, Weekly and Cumulative, its own date range, the per-account checkboxes and the SC-010 notice.

The pace tick compares used percent with window time elapsed at the reading. It never predicts exhaustion, because SRS Section 1.3 excludes projections. A day with no reading draws as an outline, never as zero. Charts draw at their measured width, so their text keeps its size in every window. Card ink is fixed, so the pastel cards read the same in light and dark.

Account colours follow the account's position among all profiles, so archiving another account never repaints one. `--tint` is the chart colour, validated as a categorical palette in both themes with the dataviz checker; yellow beside green sits in the colour-blind floor band, so charts keep 1.5-pixel gaps, legends and tooltips. `--pastel` is the card. Six slots exist; a seventh account reuses a colour and keeps its legend.

`detail-panel.tsx` holds the one side panel and the one mark. Every number uses them, and new screens reuse them. The panel opens beside the page, so nothing moves. Enter, Space or a click opens it. Escape, the close button or the backdrop closes it, and focus returns to what opened it. It fills a narrow window. Source, time, scope, coverage, derivation, exact counts, plan and Account Detail belong here. Results of a refresh appear in the panel while it is open.

Every account's saved quota and activity load with the page and again every minute; choosing an account loads it again. A failed or mismatched reload keeps only that account's own last reading, marked Freshness unknown. Connected profiles alone supply the quota and reset answers; percentages from separate windows are never added. Unknown freshness keeps its existing wording under [SC-012](../srs-clarifications.md#sc-012-unknown-freshness-in-summary-marks).

Wider than 760 pixels, a left sidebar holds the brand, the three pages and the monitoring mark, and each page shows its title. Narrower windows use the top bar, the grid drops to two columns, and cards stack.

Manage accounts keeps its own list and shows a reading through View usage in the row, because that list owns sign-in, focus and provider actions.

## Current workspace design — November 2, 2026

The user asked for a more intuitive and appealing interface. This revision supersedes the Overview order and token values below. It keeps the three primary pages, DM Sans, both quota bars, same-page Refresh, the true-black dark theme and the blue heatmap.

Overview now reads top-down: a four-tile summary, the account list, then the selected account's quota, donut and activity panels. Each summary tile reports one account's own reading or a count of accounts. Windows are never added, and signed-out accounts do not lead the live summary. The account list has search and filters from three accounts upward, and quota is the second column so narrow windows show it without scrolling. A whole table row selects its account. One selector now drives the selected-account and activity panels. An empty workspace shows one Add action instead of unavailable tiles.

Settings groups its rows into six topics inside cards, with a section index that moves keyboard focus. Usage uses flat cards and adds Compare accounts, which aligns windows only when limit ID, role and duration all match.

**Tabular digits:** DM Sans `tnum` widens the space, comma, colon and period to about 0.6 em. A root-level setting caused the wide word gaps seen across the app. Apply tabular figures only to digit-only values, or wrap digit runs in `.tabular-digits` as exact counts in the account panel do. Do not apply them to dates, sentences or containers. Scan this rule before adding `font-variant-numeric`.

Controls use a 40-pixel default and 34-pixel compact height. Coarse pointers receive 44 pixels. Main navigation stays at 44 pixels. Attention colors are paired with a percentage or text, so color never carries the state alone.

## Current reference dashboard — October 21, 2026

The user's Image 2 controls the Overview composition. A 244-pixel rail and full-width workspace frame three upper areas: selected account, account-share availability and combined-usage availability. The selected account uses one quota window at a time, a thick capacity bar, used/reset context and four statistic tiles. An inset account table retains prominent Sign in and compact secondary actions. Supporting details remain secondary.

Canonical Overview styles replace the prior layered overrides. A responsive flex layout replaces a native WebKit grid sizing fault found during resize. At laptop widths the selected account spans a row; charts share the next row. At narrow widths panels stack, controls wrap and the complete table scrolls locally. Shared shell rules are consolidated in `workspace-layout.css`.

DM Sans, tabular counts, restrained functional green and matched surfaces preserve one visual system. User scaling remains a Rust-owned native webview preference. The unavailable ring never implies shares; selected-account daily bars are explicitly labeled. Reporting ranges count saved dates, not assumed complete calendar periods. Identity remains provisional, so current provider evidence cannot support combined totals or deduplication. No new UI dependency was added.

See design QA (local reference omitted) and native reference evidence (private evidence omitted). The sections below record earlier design milestones and their original scopes.

## Structure and interaction

The overview places storage state first, followed by a compact summary and accounts. Backups use a disclosure below accounts. Recovery messages retain the original database and key. Missing provider readings show “Not available”. Only the unlocked database supplies the profile count.

Privacy stays accessible in narrow windows. Native controls retain keyboard behavior, visible focus, labels, and password-manager support. Errors appear near their controls. A completed backup closes its form, clears passwords, and returns focus to the disclosure button. Its receipt stays visible. The original foundation slice added no animation or UI dependency. The later coss adoption adds the reviewed shared controls.

Restore preview compares the current checkpoint with incoming backup counts. The first native capture showed broken column headings at 200% text size. An em-based container query now presents each record category with two labeled values when space is limited. Explicit table roles retain the comparison structure. Five native captures cover desktop, both narrow themes, errors, and enlarged text. Native DOM and keyboard checks passed; screen-reader acceptance remains open. See `../evidence/native-restore-preview/`.

The layout uses one page scroll area, a 204-pixel sidebar, and a 1,400-pixel content limit. At smaller widths, navigation becomes a compact header and summary cells stack. Content wraps instead of concealing overflow. Primary buttons and text fields have a minimum height of 48 CSS pixels. Navigation retains the same minimum height; compact secondary controls remain at least 44 CSS pixels.

## Typography and tokens

DM Sans serves interface text and exact values, following the user's latest font choice. It replaces Geist Sans and JetBrains Mono. The supplied reference guides the sidebar, paired overview panels, summary strip, and account table. Missing readings remain explicit. The October 21 readability update enlarges shared text and controls, following the user's request for a larger, softer interface. It changes the existing tokens without adding panels, animation, or dependencies.

| Role | Family | Size | Weight | Line height |
|---|---|---|---|---|
| Metadata | DM Sans | 13 px | 400 | 1.5 |
| Supporting text | DM Sans | 14 px | 400–500 | 1.5–1.55 |
| Body and controls | DM Sans | 16 px | 400–500 | 1.5 |
| Section headings | DM Sans | 18 px | 600 | 1.3 |
| Page title | DM Sans | 30 px | 500 | 1.3 |
| Exact overview total | DM Sans | 32 px | 600 | 1.25 |

Sizes use `rem` units. Digit-only numeric roles use tabular digits, no ligatures, and zero letter spacing. Dates use proportional figures; see the tabular digits rule above. OpenUsage bundles and preloads the variable font. `font-display: swap` keeps text available during loading. Synthetic font weights remain disabled. The app makes no font request to a remote server.

[Vercel typography guidance](https://vercel.com/geist/typography) informed the original type hierarchy. The current sizes prioritize the user's readability feedback. Taste informed the restrained weights and spacing. The user's desktop requirements control the layout.

CSS tokens define typography, spacing, surfaces, borders, radii, focus, errors, and interaction states. Spacing follows a 4-pixel base. Light and dark themes use neutral surfaces. Green identifies an open encrypted workspace. It does not decorate unrelated panels. Panels use borders without shadows.

## Reviewed guidance and scope

Reviewed copies remain outside the repository. No installation script from those repositories ran. UI/UX Pro Max supplies hierarchy, density, and accessibility guidance. Taste supplies visual restraint. Vercel guidance supplies semantic controls, focus, form feedback, local font loading, and React state practices.

| Guidance | Reviewed revision |
|---|---|
| [UI/UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) | `56ea9cf174ed86786187daa9de0e6247cb0747e4` |
| [Taste minimalist skill](https://github.com/Leonxlnx/taste-skill) | `f624f37a8c650b9cc550253104925efe4c8de246` |
| [Vercel agent skills](https://github.com/vercel-labs/agent-skills) | `063bee94c3f4df8453406c830b0a7df0f2860278` |

The UI/UX search did not return an exact desktop account workflow. Its landing-page layouts and unrelated monitoring examples were not applied. Taste recommendations for editorial typography, large spacing, gradients, and reveal motion conflict with this desktop task. The user’s restrained desktop requirements control those choices.

[Linear documentation](https://linear.app/docs) informed the separation of navigation and work areas. [Raycast guidance](https://developers.raycast.com/basics/prepare-an-extension-for-store) informed functional action names and concise descriptions. The app does not copy their branding or layouts. The [Vercel web guidelines](https://github.com/vercel-labs/web-interface-guidelines) inform the accessibility review. Automated checks do not establish full WCAG 2.2 AA conformance or screen-reader acceptance.

## Font provenance

Large numbers use Bricolage Grotesque, added November 6, 2026 for the Overview hero, answers and cards. DM Sans stays the interface face, and exact counts in the detail panel keep DM Sans tabular digits. The file comes unchanged from the [google/fonts repository](https://github.com/google/fonts/tree/main/ofl/bricolagegrotesque); its Git blob `9a4ca271ff84357bb8f8830ce71b85ea3571f731` matched the downloaded file. Original path: `ofl/bricolagegrotesque/BricolageGrotesque[opsz,wdth,wght].ttf`. Bundled path: `desktop/public/fonts/BricolageGrotesque-Variable.ttf` (408,496 bytes). SHA-256: `413e7357809ddd12fd80a96a8a396de0e401638d4acd3cb3e37532f0472ac682`. License: SIL Open Font License 1.1, at `desktop/public/fonts/Bricolage-Grotesque-OFL.txt` (blob `a397658a5c4ab27c349964553b7caca61a4346f6`).

The font comes from the [official DM Fonts repository](https://github.com/googlefonts/dm-fonts/tree/4412393b7d2de9fe7a92064c2dce9b5af5d7fd26/Sans), revision `4412393b7d2de9fe7a92064c2dce9b5af5d7fd26`. OpenUsage bundles the original variable TTF unchanged. It supports normal weights from 100 to 1000. The interface uses 400, 500, and 600. The adjacent `DM-Sans-OFL.txt` retains its full copyright and SIL Open Font License 1.1.

This change adds no font dependency. Previous evidence retains the font choice tested at that time.

Original path: `Sans/fonts/variable/DMSans[opsz,wght].ttf`. Bundled path: `desktop/public/fonts/DMSans-Variable.ttf` (252,888 bytes). SHA-256: `a023f465d2f26d8f56c6e3cac6aece08b7a66eb75b4d75eeef9df838c53c81f6`.

License path: `desktop/public/fonts/DM-Sans-OFL.txt` (4,482 bytes). SHA-256: `9af36190332437f5ecd09974de43c1f7c77a310a996cdd8ceb25628b458840e1`.

The rebuilt native app passed 24 reviewed visual captures with DM Sans. Visible exact totals stay on one scrollable line at narrow widths. The renderer also verifies keyboard scrolling at normal and doubled text size. Monitoring remains a separate acceptance boundary. See `../evidence/native-dm-sans/`.

## Managed sign-in

Sign-in starts with the selected profile name and one consent action. Showing consent contacts no provider. Advanced executable size and checksum remain accessible under a disclosure. The prompt keeps the plain address, selectable code, and Cancel action together. Results receive focus and preserve uncertainty about identity. Credentials already saved by Codex can remain after cancellation.

Native review found an internally clipped URL at enlarged text size. A wrapped read-only field now shows the complete address without scrolling inside the field. Keyboard selection repeats on the next frame only if that field still has focus. Seven actual native captures cover both themes, narrow windows, 200% test-side text, and visible keyboard focus. The harness activates only the identified owned native window before keyboard checks. See `../evidence/native-device-login/`. These checks do not establish screen-reader or full WCAG acceptance.


## Executable selection

The primary Add action prepares the pinned official companion automatically. If it is absent, Rust checks supported installation locations. A present invalid companion fails closed. Account sign-in retains explicit consent. Find, manual paths, and technical source review remain in Settings for troubleshooting. See the [source review and decision](../reviews/2026-10-21-onboarding-sources.md).

Long paths wrap in the choice list. Size and checksum remain under Executable details. Seven refined native captures cover the empty state, both themes, narrow review, keyboard selection, source refusal, and 200% text. The large-text list uses the page scroll area. See `../evidence/native-provider-discovery/`. The UI explains metadata checks without exposing provider or authentication internals.

## Quota preview and coss controls

The first coss slice replaces common controls across existing screens and adds a labeled remaining-capacity meter. Profile actions precede the preview. Remaining capacity and its tabular percentage sit above an eight-pixel track. Used percentage and expected reset remain below. Missing data stays explicit. Limit and source details use progressive disclosure.

Native review fixed the percentage wrapping at 200% text. Seven final quota captures passed visual and geometry checks. Native sign-in and backup-content regressions checked the visible coss control wrappers, password clearing, selected read-only text, and error/focus states. These checks qualify the first shared-control slice. Selection controls, disclosures, feedback components, and record views still need migration. See `../evidence/native-quota-preview/` and `../evidence/native-quota-verification/`.

## Compact quota context

The current quota view replaces the long introductory paragraph with one title, visible fixture provenance, identity uncertainty, saved status, and observation time. About this preview retains the monitoring, history, derived-value, and reset explanations. The result uses a separator instead of another bordered card. Related windows share columns on wider screens and stack on narrow screens. Their details use an em-based wrap threshold so enlarged reset dates have room.


## Backup and recovery controls

Backup and checkpoint choices now use coss Select. Password inputs each have their own Field context and explicit label. Backup and restore consent remain separate, initially unchecked actions. Native checks cover their real keyboard and pointer behavior.

The shared picker uses supported fixed positioning for body portals and bounds its popup to the available width. Native investigation reproduced stale document extent with absolute positioning even without scroll locking. Both file pickers now pass desktop-to-narrow open-menu resizing. The full appearance regression also passed. No global overflow clipping conceals content.

At enlarged text size, comparison row labels use the full row width. Labeled values stack when two columns would crowd their text. Whole-word and overflow checks remain strict. Five final-artifact and three retained native journeys map to 46 captures. Their tested/current source scopes remain explicit. Strict profile reverse traversal and full accessibility acceptance remain open. See [the review](../reviews/2026-10-18-coss-backup-controls.md).


## Reference workspace layout — October 20, 2026

The reference layout now uses four views: Overview, Accounts, Usage, and Settings. The overview contains two panels, a compact activity strip, and an account table. Connection approval, appearance, and encrypted backups belong in Settings. Account creation and detailed readings use disclosures.

At that milestone, JetBrains Mono served all interface roles. The later typography refinement below replaces this choice. Shared coss controls retain their keyboard behavior and focus states. Light and dark themes use the existing tokens. The sidebar becomes a compact navigation grid in narrow windows. Tables can scroll horizontally without hiding columns.

The overview shows one selected profile and one quota bucket at a time. Rust supplies quota percentages, reset state, freshness, and exact count strings. Unknown totals stay unavailable. Identity uncertainty and synthetic data labels remain visible. No combined donut or date filter appears without supported data.

Provider operations stay mounted under Accounts when navigation or disclosures change. Hidden views are inert. The read-only Usage view loads only when visible. The overview refreshes saved data while visible, without executing a provider.

The first native reference journey passed 21 reviewed captures. It checked real navigation, three GUI-created profiles, saved quota/activity, and completion of a background read after panel closure and navigation. Native backup-content passed eleven captures. Production checkpoint recovery passed seven captures; production fixture refusal also passed. These Linux checks used synthetic provider data. Native visual review found repeated Accounts headings and notices; the next refinement removes them. Secondary-page enlarged captures show their initial viewport, not every control below the fold.

The workspace passed 190 Rust checks, strict Clippy, 34 contracts, and 116 renderer checks in Chromium and WebKit. Two parallel native startups timed out before creating sessions. An isolated retry opened the app, then exposed a quoting fault in the test theme helper. The corrected helper and unchanged application passed. Startup contention remains a hypothesis. Failed runs remain retained. See `../evidence/native-reference-workspace/`.


### Native refinement and text reflow

The follow-up removes the repeated Accounts heading and exposes capacity guidance with the creation form. One provenance notice above the overview retains synthetic-source and unverified-identity labels. Missing activity values and their action stay together.

Three scrolled enlarged-text captures exposed a real account-row fault. The automated journey returned success, but native review found a one-character-wide sign-in status. Both renderer browsers reproduced seven lines for the word Sign-in. Mobile rows now use a wrapping flex layout: status and action share space when they fit and use separate lines when they need more room. The same test then passed with one line. The earlier automated result is retained and explicitly fails visual qualification.

The corrected native artifact passed 24 reviewed captures, eleven backup-content captures, and seven production recovery captures. Default production refused all four synthetic providers. The final full check passed 34 contracts and 116 renderer tests. Rust and dependencies remain identical to the baseline that passed 190 workspace tests and strict Clippy. Native source, assets, executable, tools, and fixture hashes remained unchanged during each journey.

These are Linux journeys with clearly labeled synthetic data and test-side font scaling. They do not establish live-provider authentication, OS text scaling, release-platform performance, full accessibility acceptance, or Windows/macOS behavior. Existing inner scrolling keeps exact oversized usage values accessible. See `../evidence/native-reference-refinement/`.


### Native typography refinement

The native visual journey passed 24 reviewed captures across four views, both themes, 360-pixel windows, and test-side 200 percent text. Runtime checks confirm loaded Geist interface text and JetBrains Mono values. Account status and actions retain whole words. Long exact usage values retain their existing local horizontal scroll. This does not qualify OS text scaling, screen readers, Windows, macOS, or live-provider data. See `../evidence/native-typography-login/`.

### One refresh action

The primary account action is Refresh readings. Manage profile discloses individual reads and less frequent actions. Active Cancel controls remain outside that disclosure and immediately precede its trigger. Combined completion reloads both saved panels without moving focus away from its result. Individual read completion retains its existing saved-panel focus. Receipt checks still require matching profile, binding, and run identifiers.

The current pairing retains Geist for interface text and JetBrains Mono for exact values. Normal body text uses 14 pixels with 1.5 line height. Supporting text uses 13 pixels. Page headings use 28 pixels at weight 500. These sizes use relative units. No new font, decorative motion, or component dependency was added.

Native review exposed the original Cancel document-order fault and competing saved-cache focus. Both renderer browsers reproduced these failures before the corrections. The rebuilt native app passes physical reverse Tab to Cancel and keeps combined completion focused. Its visual journey passed 24 reviewed captures with loaded-font assertions, both themes, narrow windows, and enlarged text. The strict disclosure journey adds eight reviewed captures. These remain synthetic Linux checks with test-side text scaling. See `../evidence/native-combined-collection/`.

## Monitoring controls

Start and Pause stay under Manage profile. One workspace status poll updates all controls. A committed reading revision refreshes saved values without moving focus. Pause remains available during a scheduled read or a status-load failure. Restart shows saved readings with disabled Start and sign-in guidance. Eight reviewed native captures cover normal and enlarged text, both themes, keyboard Pause, and retained focus. See `../evidence/native-runtime-monitoring/`.

The October 21 native check measured 16-pixel body/button text, 48-pixel primary controls, 10-pixel control corners, and 16-pixel panel corners. The Accounts view reflowed at 360 pixels without page overflow. Both native themes were inspected. See the startup and readability evidence (private evidence omitted). Overview simplification and full accessibility acceptance remain open.

## Reference overview composition — October 21, 2026

The supplied dashboard image sets the composition: sidebar, selected account, two chart areas, then an account table. Its cross-account shares, totals and comparison percentages are not supported product data. OpenUsage instead shows the selected account's provider quota and saved daily activity. Missing daily data has an empty state. Accounts retain separate local associations.

The native audit found 16px body text already active. The larger problems were repeated provenance paragraphs, separate summary strips, a capped workspace, and account actions in another view. The new layout uses the available window width, DM Sans, tabular numbers, compact summaries and secondary exact-value details. It reflows at the dashboard container's width. Account actions reuse the existing selected-profile authentication and collection controls.

The coss/Base UI controls retain keyboard behavior and focus states. Reference research included [coss components](https://coss.com/ui), [Linear's interface redesign](https://linear.app/now/how-we-redesigned-the-linear-ui), Raycast's keyboard-first interaction, and the pinned OpenQuota dashboard source listed in the onboarding review. No competitor authentication or credential parsing was adopted.

Display scale uses Tauri's native webview zoom rather than CSS text enlargement. The seven allowed values persist in a Rust-owned private device configuration file, `display-scale.v1`. This nonsecret display calibration works before database unlock and stays outside portable account records/backups. SQLCipher schema and WAL handling are unchanged. Invalid values or unsafe files are refused; a failed save restores the prior zoom. Cross-platform release qualification remains separate.

Plan labels come from saved provider evidence for the exact current profile/binding. They are descriptive evidence, not verified identity or a new live provider request. Large counts use presentation-only compact/scientific formatting on `BigInt`; exact decimal strings remain in titles and keyboard-accessible details. No totals or quota arithmetic were moved out of Rust.
