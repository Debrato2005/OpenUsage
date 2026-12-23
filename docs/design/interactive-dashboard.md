# Interactive dashboard

> [SC-061](../srs-clarifications.md#sc-061-machine-prototype-three-is-the-target-design) replaces the look in this file. Behaviour, terms and accessibility still apply.

November 23, 2026. The owner asked for a dashboard that is easy to understand and fun to use, with interaction like the Folio template. The owner gave creative freedom inside the SRS. The owner rejected the dumbbell chart and chose the Folio waffle. This file owns the ontology, the interaction rules and the phase plan. [Desktop foundations](desktop-foundations.md) still owns the colours, fonts and the theme surfaces.

## Local usage

**Scan local logs** runs from the Overview toolbar or Settings → Tools without a provider account. Settings controls which tools are enabled. Save a changed selection before scanning. Manual scans use the same worker as automatic scans at startup and every ten minutes. When saved histories cannot be added safely, Overview shows one dated source and a history selector. Charts and Share Story use the selected source.

## Ontology

OpenUsage answers two questions. Each screen shows which question a number answers.

| Question | Name in the UI | Source | Tree |
|---|---|---|---|
| What did I use? | Used on this device | Logs on this device | Tool, then Model or Project, then Session, over days or hours |
| What do I have left? | Left on your accounts | The provider | Account, then Limit, then Window (Five-hour, Weekly) |

One name for one thing:

| Term | Meaning | Colour |
|---|---|---|
| Tool | A coding tool on this device, such as Claude Code or Codex | The brand slot in `tools.json`: Claude Code orange, Codex blue |
| Model | A model that a tool used | A colour step of its tool. The three largest models of a tool have a step, and the rest join Other |
| Session | One run of a tool, with an end time | The colour of its tool |
| Token type, Weekday | A cut across tools | The colours of the tools inside it |
| Project | A folder that a tool worked in | The colour of its tool, with a fill pattern |
| Account | A provider sign-in with a plan | The colour of the tool that the account gates |
| Window | One limit period, such as Five-hour | Ink, red at 10% left or less, amber at 25% or less |
| Estimated value | Tokens priced at public API rates. It is not money paid. | None |

**Colour means tool.** A colour never means an account or a rank. Today every account is an OpenAI account, so every account card uses the Codex blue. The card name and the monogram tell accounts apart. `local-tools.ts` maps a provider connection to its tool, so a new tool needs no UI change (OU-DES-011).

**The ontology is the interface.** On November 29, 2026 the owner asked for a redesign around the ontology: every data type, several visualizations, and fun to use. The owner also said that clean does not mean fewer graphs. Every mark now stands for an entity with a stable key, such as `model:claude:<name>`. The map draws the relations, a pin follows one entity through the page, and the dock walks from it to the next one. `entity.tsx` holds the one list of entities that the dock, Find and the step keys read.

A chart never invents a relation. The logs give models by day and projects by session, but no models by project. A pinned model therefore leaves the projects of its tool lit, because the data cannot tell them apart.

### Three nouns, one time axis, five gestures

Draft for owner review, December 12, 2026. The owner asked for abstraction and ontology first, so that a user needs no documentation and can find every feature. A debate with Gemini 4 Hydrogen (xhigh) on a sanitized summary shaped this model. The user learns three nouns and five gestures. Each feature is one noun seen through one gesture, so the app has no separate feature menus. The [idea ledger](../idea-ledger.md) maps every idea from the chats to this model.

| Noun | Question | Page |
|---|---|---|
| Used | What did I do? | Overview |
| Plans | Which account can I use, and what does each plan give me? | Accounts, with a Left chapter on Overview and the rings in the side column |
| Others | How do I compare? | Rank |

**Time** is one shared axis: the year strip. The past is history, the hatched zone on the right is the future, and the playhead marks now.

| Gesture | What it does | How the user sees it without help text |
|---|---|---|
| Scroll | Shows the next picture of the same squares. A chapter has at most three pictures. | Step pips at the edge of the stage. The pips can take a click. |
| Scrub | Moves the playhead or selects a range on the time strip, in the past or the future. A drag only reads. | A bone playhead, a Now mark and a hatched future |
| Pin | Focuses one tool, model, project, account or day. Every picture and fact follows it. | Hover dims the other marks. A click adds a chip in the corner. |
| Ghost | Shows your usual value: the rolling median at the same elapsed point. It has one meaning only. | The difference between the current and usual boundaries on the same grid |
| Share | Prints the current picture as a 1080 × 1920 card with the period, the handle and one number. Project names are hidden by default. | A 9:16 crop icon. Hover shows the crop. |

**Features as noun and gesture.**

| Feature | Noun and gesture |
|---|---|
| Live Workbench | Plans at now. Only the marks that change move. |
| Ghost Mode | Ghost on Plans |
| Race | Play on the strip. A period runs against a second pinned slice, such as last week or another model, in lanes. |
| Predicted usage | Scrub into the future zone of a limit. A P20 to P80 cone shows. It hides with fewer than three active sessions, when the window is fresh or idle, or when the range is wider than the time to reset. SRS 1.3 still excludes projections (SC-040). |
| Capacity Planner | Plans in Accounts. The Plan block has its own control, so a drag on the strip never changes state. |
| Capacity Weather | Plans detail. First "you against your usual" (Ghost), then the conditions on your plan today from others. Averages of others go to Rank. |
| Share Story | One Overview action opens the last 365 days as a Cool Grid portrait with customization expanded, without a slideshow. The period selector includes 7, 30 and 90 days and this month. Receipt stays available under Layout. Orbit, Stripes and Grid offer palette, token, streak and branding controls. Only Save PNG or Save SVG writes a file. |
| Personal Records | Ticks on the strip. A click pins the day. |
| Usage Fingerprint | The Ring picture in the Time chapter of Used |
| Subscription Coverage and Review | Plans in Accounts, each over the billing period of its own plan |
| Friends, Leagues, leaderboard | Others in Rank |
| Prints | Share on any picture |

**Overview chapters.** Total (Total, Parts, Map), Time (Days, Year, Ring), Rhythm (Clock, Week, Sessions) and Left (Now). A unit choice, such as Tokens or Estimated value, stays a small control and never becomes a scroll step. The facts row keeps four facts that follow Pin and Scrub: Tokens or Estimated value, Active days, Record day, and the period against your usual. The streak and the least-left value stay live in the side column.

## Interaction grammar

1. **Change the view** with a tab, the wheel over the stage, the arrow keys, J and K, or a digit key. The wheel belongs to a panel that can scroll.
2. **Drag the year strip** to select days. The window also moves and resizes. Arrow keys move it, and Shift resizes it. A click on a day in Year or Days selects that day.
3. **Hover or focus** a row, a label or a mark. That entity lights up, and the other entities dim. One tooltip shows the exact value.
4. **Pin** an entity with a click on a row, a label, a session or a table row. Escape lets it go. A pinned model or project is also the filter of the squares and the eight numbers.
5. **The dock** shows the pinned entity: its path up the tree, its number, its share, its facts and its relations. A relation is a link to that entity. `[` and `]` step through entities of the same kind. The dock has its own row, so the stage makes room for it.
6. **Click a number** to open its detail panel (OU-DES-007).
7. **Segmented controls** set the period, the tool and the picture of a view. Legend chips turn a series off and on.
8. **Find** opens with Ctrl K or `/`. It lists every entity and view, and needs only the keyboard.
9. **Escape** lets the pin go, then resets the days and the tool.

The tooltip is a copy of data that the page already gives in a detail panel, an accessible name or a screen-reader table. It is never the only place for a value. The canvas of the stage has a table beside it with the exact values.

## The stage

On November 30, 2026 the owner chose a prototype for the Overview. They wanted the look of commit `396231d`, with less scroll and more motion. The twelve sections made a tall page, and the tall page made empty space. The Overview is now one screen with no page scroll. Its parts are the view tabs, the stage, the ranked Models and Projects, what is left, the year strip and eight numbers.

**One material.** A pool of 640 squares draws each view. A change gives each square a new target, and a spring takes it there. One square is a fixed number of tokens: 1, 2 or 5 times a power of ten, so that there are at most 600. The caption gives the value of one square.

**Measure.** The Overview bar has one switch with two choices: Tokens and Estimated value ([SC-037](../srs-clarifications.md#sc-037-dollars-on-overview-uploads-for-every-tool-and-the-rank-field)). The choice stays when the user goes to another page and comes back. With Estimated value, each view that has dated estimates draws in US dollars. Clock, Week and the token types in Parts have no price, so they keep tokens and the Estimated value choice is off. A part with tokens and no estimate is not drawn, and it never shows as zero dollars. The caption shows Incomplete when a part in view has no estimate.

| View | Squares | Other pictures of the same data |
|---|---|---|
| Total | The total as a dot-matrix number, coloured by tool share | |
| Parts | Groups by model, tool, project, token type or weekday | Waffle and Sunburst (tool, then project, then session) |
| Days | Columns of days by model, or weeks in a long range | Bars (tool cards, share bar, chart by hour, day, week or month) and Models (bars, share, river, race) |
| Sessions | Session timeline by project, or sessions by size or duration over time. Size follows the Measure switch | |
| Map | Models, projects or tools against weekdays, weeks or months | |
| Clock | Hours of the day | |
| Week | Weekday by hour | Average (average weekday, and the clock of the last seven days) |
| Year | One square for each day | Months (calendar with a threshold, and 12 months) |
| Table | | Exact saved rows by session, hour, day, week, month, model, project or tool |
| Left | Filled squares show remaining capacity. The caption gives the percentage per square. Upcoming resets share an axis when there is room. | Plan, History (including Replay and Review) and Compare. |

**Left.** Squares leads with the lowest current percentage, its account, window and expected reset. Selecting a grid or reset marker changes that headline without moving the other grids. Unpin returns to the lowest reading. If all readings are unavailable for a live comparison, the headline distinguishes the saved value from available capacity. Usage filters, model and project lists, the year strip and usage totals return when the user leaves Left. Keep the capacity summary if local usage is unavailable. A pinned window stays underlined while every other window retains its contrast. The four workbench choices wrap on narrow screens. Extra rows scroll into view.

**Ghost Mode.** A filled comparison square is capacity above usual. An outlined comparison square is the shortfall. “Usually” opens the matched windows, exact difference and exclusions. Enter opens the same panel and Escape restores focus. Only the backend supplies a comparison. Keep the current reading when history is insufficient. A linked browser gets a segmented remaining bar for each synced window and no inferred history.

Overview keeps every view name visible. When space runs out, filters move below the views and the tabs wrap. Keyboard selection moves focus and the underline together within the view bar.

A chart on the stage grows to fill it. A window under 560 by 700 pixels scrolls as a page. In such a window the wheel does not change the view.

**Motion.** Squares fly by springs in one wave from left to right. Digits roll, ranked rows move to their new rank, and the underline slides to its tab. Map squares settle in their cells. The frame loop stops when the squares rest. With reduced motion, the final state shows at once. There is no glow, blur or gradient.

**Exact data.** `stage/range.ts` asks Rust for the exact view of the selected days, one read at a time. `stage/facts.ts` reads each day of the range once, and only for a view that needs models per day, sessions or a pinned model. It reads the hours in weeks for Clock and Week. A read stays valid while the saved total of its days is the same. Models over time uses the same reads.

**Unknown stays unknown.** The logs do not split a model by project, token type or hour. A pinned model therefore shows Project not available and Token type not available, and its cache reads are Not available. A pinned project has an estimated value only when each of its sessions has one. Until each day of the range is read, the numbers keep their last exact values. If a read fails, the pin only highlights. A day with no saved usage is an outline or a gap. A tool that reports no hours is named beside the clock.

**Colour steps.** Each tool has three steps, and `explore.css` holds them. The three largest models of the year in each tool have a step, and the other models are grey. A step belongs to the model and does not follow its rank in the range. On November 29, 2026 the dataviz checker ran on all pairs in both themes. Every pair inside one tool, and every pair of Claude Code and Codex, passes colour vision and normal vision. Pairs across other tools did not run. The overall verdict of the checker is FAILED: the lightest and darkest steps leave its lightness band, and some are under its chroma floor. A ramp inside one hue causes both. One step of most sets is under 3:1 against the card. The ranked list and the table therefore name each model, and colour is never alone.

**Models over time.** Rust gives exact models for any range, so the chart reads each slice from Rust: days up to a month, weeks up to a quarter, then months. It reads three slices at a time, and keeps a slice while the saved total of its days stays the same.

## Sessions and saved rows

Overview holds the local charts and the exact records that go with them. The **Dates** control and the year strip set the range. The period presets clear the custom range.

| Part | Content |
|---|---|
| Saved history | Select a saved history in Sessions or Table when more than one is available |
| Timeline | Every saved session in the lane of its project, at its real time. A bar has the real length of the session. A tool that reports no project has its own lane, and a session without a start is a circle at its end. Session marks are round: a square turns into a circle while it moves into a session view. The wheel zooms, a drag pans, and the plus, minus, arrow and 0 keys do the same. |
| Tokens, Duration, Value | The same sessions by size, over time. The slider sets the smallest session. The search filters by project, tool or day. |
| Rows | Sessions, Hours (7 days or less), Days, Weeks, Months, Models, Projects or Tools (OU-LOG-017). Days and Tools list each token type. A type that a tool does not report is Not available. |
| Dock | The pinned session or project, as on Overview |

A zoom or a filter narrows the marks and the Sessions rows together. The combined history adds exact day reads to the sessions Rust returns for the selected range. The timeline draws up to 1,200 sessions and gives the count when it shows a subset.

## Accounts

Accounts replaces the temporary Usage page and the Settings account modal dialog, giving accounts and their saved provider readings one home in the rail (`Overview`, `Accounts`, `Rank`, `Settings`). [Open requirement conflict](../srs-clarifications.md#desktop-navigation-and-usage)

| Part | Content |
|---|---|
| Toolbar | The Accounts or Activity view; sort accounts by Most left, Next reset or Name; Refresh all connected accounts; Add with a name; Add OpenAI account |
| Account rows | Connection state, lowest window percent left, reported quota window meters, saved 24-hour runway step lines, future reset markers on the logarithmic 1h–7d axis, inline Sign in when disconnected, and Archived profiles disclosure |
| Footer | Codex account count, detected non-quota tools on this device, and remaining active account slots out of 10 |
| Activity | The account activity that Overview held until December 11, 2026: one account, all accounts or verified only, a period, tokens per day, the week, two periods side by side and token activity |
| Inspector | Account header and rename, active device-code sign-in challenge, interactive **Left over time** step chart (Day, Week or Saved), 8 summary facts (Freshness, Expected reset, Reset credits, Plan, Lifetime tokens, Peak day, Streak, Longest task), Reading details, View usage (opens Activity for the account), Saved quotas and activity readings, Quota and Activity histories with CSV/JSON exports, background monitoring control, and secondary diagnostics |

Overview has no account view. With no logs and no account, Overview shows No accounts and one account action. With saved usage, that action moves to the toolbar. When Codex logs are enabled and detected but no profile is connected, Connect OpenAI opens Accounts without creating or signing into a profile. A Find result of kind Account opens Accounts.

On viewports of `1180px` or less, Accounts opens on the list first and slides the selected account inspector into view when an account is opened or acted on. Missing metrics and absent windows render explicitly as Not available and never invent readings or reset projections.

**Open conflict.** OU-UI-001 names Overview, Usage and Settings as the three primary pages, and OU-LOG-016 requires a source control on Usage. Accounts now hosts saved provider readings and account management alongside Overview, Rank and Settings, while `docs/SRS.md` remains unchanged awaiting owner amendment.

## Rank

The owner asked for a more appealing leaderboard and left its place to the design. Rank is a page of its own in the rail. The Rank button and its dialog left the Overview, and the membership left Settings, so the leaderboard has one home.

The owner rejected the first build on December 1, 2026, because it ranked the own days before joining. On December 11, 2026, the owner asked for the ranked board of the December 1 prototype, with the own place shown ([SC-035](../srs-clarifications.md#sc-035-public-leaderboard-before-joining)). The same day, after a look at tokenmaxxing, the owner asked for the Field of the November 30 prototype as well ([SC-037](../srs-clarifications.md#sc-037-dollars-on-overview-uploads-for-every-tool-and-the-rank-field)). Rank opens on the Field and has a Field and Board choice in the bar.

| Part | Content |
|---|---|
| Field | One column for each range of totals and one square for each person. The service gives the counts for all people. The column that holds the own total lights up and shows You. A click on a column opens the Board at the first public person in that range. |
| Board | One row for each person: rank, picture, login, a bar of squares, exact tokens and value, active days and last active day. Narrow windows drop the last two columns. One square stands for a stated number of tokens. Rows slide to their new place. |
| Own row | Before joining, "You, not joined" stands at the place of the local total for the same period and metric, outlined in the tool colours. After joining, the own row has the place that the service gives. |
| Place | The big number above the Field: "You would be #N" before joining, the own rank after, and the distance to the next person. All time, or an incomplete estimate, gives Not available. A total below the published board gives "Below #100". |
| Self-reported list | The list keeps the board order. On Board it shows the other measure when available, so tokens and estimated dollars can be read together. The own row has an accent bar. A click opens the Board at that row. |
| Strip | Eight numbers in the Overview strip style: rank, people, ahead of, to pass, ahead of the person behind, tokens, estimated value and public profile. People is the sum of the Field counts. Each number opens its details. |
| Membership | A dialog that the header button or the Public profile number opens: Join with GitHub, what an upload has and never has (OU-BOARD-003, OU-BOARD-004), reconnect, upload, leave and clear |

**Head to head.** Open a person to compare their total with yours when both entries exist. Each side of the field occupies its share of the combined total. The centre line means a tie. Switch between tokens and estimated USD without reordering the board or fetching new data. The lead is the difference between totals, independent of rounding in the squares. If either amount is unknown, omit the field and lead. Two measured zeros tie. Estimates use public API rates and do not establish what anyone paid.

The arrow, Home and End keys move between rows. A click opens the exact values of a person. With reduced motion, rows do not slide.

**Before joining,** the page reads the public standings only when Rank opens, or when its period or metric changes. The read sends no credential and no usage. The public standings carry no snapshot time and no number of people, so the page does not show "of N people" or "Ahead of". With no service, or after a failed read, the page shows Leaderboard not available with the local numbers, and no stand-in people.

`load_leaderboard_rank` takes an optional `board` flag. Rust then reads the public standings without a token, refuses rows with a gap or an unsafe value, and gives no board when they fail. A board that fails does not hide the own rank. A user who has not joined gets the board with no own entry, and null `snapshotAt` and `totalParticipants`.

**Open conflict.** OU-UI-001 names three primary pages: Overview, Usage and Settings. Rank is a fourth. The owner asked for the change on November 30, 2026, and only the owner changes `docs/SRS.md`.

### Web Rank

Field shows the public distribution. Each square has the population unit in the chart legend. Select a range in the chart or in the range control to see its population. Show on Board opens the public rows in that range and keeps their original ranks.

Board presents tokens and estimated value together. Wide screens also show square bars, active days, and the last active date. Opening a person shows the exact amounts and activity. The public comparison uses the highest-ranked other person in the loaded standings. It never reads a linked device. Find a person searches the listed GitHub logins in the browser. Field or Board, period, rank metric, and the Board range travel in the URL. The search text stays in the current view.

## Settings

The Settings rail opens eight tiles: General, Date and time, Accounts and plans, Tools, Alerts, Backups and exports, Connection, and Privacy and data. Each uses its section's pixel picture. On the landing grid, **Accounts and plans** and **Tools** show only their titles and pictures. The other tiles include a status line. A hollow square is off or absent. The clock shows the workspace time and zone. Backups offers an action until a backup is confirmed in this session; it makes no claim about older files.

Accounts and plans colours its tile blue only for positive saved Codex account activity in the last 30 UTC days. Local logs, connection status and subscription entries cannot light it up. The compact rail retains its connection summary. Inside, a profile opens its own usage or management view; neither action starts a provider request. Each pair of pixel meters shows the primary and secondary windows of the first saved quota limit for a connected profile. The exact remaining percentages sit below each meter. Focus a row’s action or point at either side to match the profile and the saved reading. A missing reading is not an empty quota. Provider-reported plans stay separate from editable local subscriptions, which load only when opened.

Tools colours a source only if it is detected, has saved read permission and has a positive token count in the last 30 days of combined, dated history. The landing tile and sidebar both use a full 10×10 grid of equal bands in catalog order. Each band identifies a tool, not its share of tokens. The names remain in the accessible description.

In the open Tools pane, each read permission sits beside its log detection status. The separate 100-square picture shows the **share of recorded tokens over 30 days**, rounded by cumulative share. Every positive count has a labelled entry, even below one square. Point to a band, name or source row, or focus its checkbox, to see the connection. Changing a draft never changes the picture. Missing or inaccessible history is not zero. A missing source can be turned off but cannot be newly enabled. Save applies changes; a failed save keeps the draft. Scan local logs waits until the selection is saved or reverted.

Alerts separates the four default choices from system permission to deliver notifications. Collapsing Notifications preserves the draft; only saved defaults update the rail. The 24-hour dial highlights quiet time in the selected zone, including overnight intervals. Select it to open the editor. Account overrides stay independent. Alert history loads on request and distinguishes an event being queued or accepted by the desktop service from confirmed delivery.

Backups and exports separates encrypted copies from readable CSV and JSON files. Creating a backup requires a password and an explicit record selection. Inspecting an archive and previewing a saved copy never applies a restore. Replacement still needs a preview and confirmation. Reading exports show the current selection; neither export creates a recovery copy.

Privacy and data shows how the database key is protected and which log data stays in the workspace. Its enabled tool count comes from saved access, not detected folders or token volume. The first load or scan that detects a new tool saves its access as on by default, so Settings never shows it off before the first scan. Detection alone does not change an existing choice or follow a tool to a replacement folder. Review tools opens the existing permissions editor without saving or scanning. Deleting local data stays separate and always requires fresh consent, including after incomplete cleanup.

Find a setting highlights matches in place, announces the matching sections and never searches form contents. Enter opens the first match, Down focuses it and Escape clears the search. Arrow keys move among tiles without opening a section.

Opening a section keeps all eight in the existing list beside its pane. Up and Down move through the list and open each section. All settings returns focus to that tile. Switching between tiles, the list and a pane keeps forms mounted and preserves drafts. Links from Accounts and Overview open the requested pane directly. The compact section list still wraps above the pane in windows of 780 pixels or less.

## Dialogs

Modal dialogs (`ShareDialog`, profile removal, account sign-out, local deletion, subscription record deletion, leaderboard confirmation and preview, and local log consent) and the `DetailPanel` side drawer share square Matte Noir framing (`border-radius: 0`), full-bleed bottom-ruled header bands, hairline `1px solid var(--line)` section and definition-row dividers, and square buttons and checkboxes.

Inside `ShareDialog`, `Image` (`Wrapped`, `Heatmap`, `Fingerprint`, `Badge`) and `Period` (`Last 365 days`, `Last 7 days`, `Last 30 days`, `Last 90 days`, `This month`) use the shared `Segmented` control rather than pill chips or `<select>`, and `ProfileRemoval` styles its `Archive History` / `Delete History` radiogroup choices as joined square segments while preserving `[role="radiogroup"]` and `[role="radio"]` keyboard navigation.

## Rejected builds

Git history keeps each one.

| Build | Verdict of the owner |
|---|---|
| `396231d`, twelve numbered sections | The look is good. Too sparse, and too much scroll. |
| `568ef03` and `710b20a`, eighteen linked panels | Too cluttered and childish. |
| `22d9821`, one calm linked page | No taste. |

## Phases

| Phase | Scope | State |
|---|---|---|
| 1 | Interaction kit, header controls, stat strip, interactive daily chart, share bar and waffle | Built on November 23, 2026 |
| 1b | The report: sections 01 to 09 above, and the same sections on Usage, This device | Built on November 23, 2026 |
| 1c | The ontology as the interface: pins, the dock, Find, the map, models over time, sessions, the sunburst, the clock, the reset track and left over time | Built on November 29, 2026 |
| 1d | The stage: one screen, nine views, the squares, the year strip, rolling digits and the icon rail | Built on November 30, 2026 |
| 2 | Usage: the session timeline, the rows and the saved readings | Built on December 1, 2026 |
| 2b | Rank: the field of people, the board and the own days | Built on December 1, 2026, on synthetic data |
| 3 | Settings: the tiles and their panes | Built on December 1, 2026 |
| 3a | Overview: Map matrix, Sessions, Table and typed dates | Built on December 6, 2026 |
| 3b | Accounts page and movement of saved provider readings | Built on December 7, 2026 |
| 4 | Dialogs: the same segmented controls and hairline sections | Built on December 7, 2026 |
| 5 | Owner feedback: round session marks, the Rank board before joining, Settings as a list, and account views on Accounts | Built on December 11, 2026, on synthetic data |

### Days and personal history

Fingerprint and Records share the Days filters and kinetic field. Select a spoke or use the day list to unfold a date. Back restores the prior range. Records shows first recorded use, active days and longest runs within the selected period. The timeline is recomputed from the observations and never queues an achievement notification. See [artwork](../data-contracts.md#local-share-images).

## Workbench interactions for review

Proposed interactions for the [workbench requirements](../workbench-requirements.md). Retain the current navigation. The fast path should work without opening a chart.

| Entry | First view | Action |
|---|---|---|
| Tray or shortcut | Lowest remaining quota and its mark, then separate window rows | Open the selected window in Accounts. Escape restores prior focus. |
| Accounts | Remaining, reserve and signed margin for the selected window | Set a reserve, arm a recovery watch or check a work block. |
| Overview | Existing usage views and a bookmark action | Select a saved interval and inspect its observations. |
| Notification | One actionable event | Open the exact account and window or a safe unavailable state after deletion. |
| Website | Last permitted device summary, observation and sync times | Select a device, compare periods or request Refresh. |
| Rank | Public Field and Board | Keep the Board usable with an empty value chart. |

Use the same detail panel for observation times, evidence, exclusions and arithmetic. Show a signed margin in points, never as a second Remaining percentage. Use one state mark and one short context line at most. A screen reader must announce the window and whether the margin is above, at or below the reserve. No color-only warning, hover-only action, always-on-top widget or new primary page.

## Workbench design baseline

Draft for [WB-20–29](../workbench-requirements.md#playful-workbench), December 12, 2026. Compare the running desktop renderer at `05a1140` and the latest accepted workbench. Use the stronger result for each task. The earlier standalone replay study is excluded from the baseline. The [December 13 benchmark](../reviews/2026-12-13-workbench-baseline.md) records the Tokenmaxxing comparison.

Keep the matte ink and parchment themes, compact rail, moving square field, round session marks, ranked side lists, year strip, eight facts, Find and exact detail panels. Preserve the visual density that lets a person see the number, the comparison and the reason together. Improve hierarchy before adding controls.

### A first visit and a return visit

1. **First visit.** Keep Total as the opening scene. The large digits resolve into tool shares. A logs-only user can pin a tool, move through Days and inspect a session with no account setup. A connected user can select a remaining limit directly in the side column. No empty forecast panel.
2. **Return visit.** In Left, a five-hour window has 42% remaining and usually has 59% at this point. Keep the 42 filled squares. Outline the 17 missing squares and show “Usually 59%”. This example uses a one-point grid. A weekly limit of 8% keeps its own low mark. The short window never masks it.
3. **Explore.** Select “Usually” or focus it and press Enter. The same panel shows the 17-point difference, the historical observations and omissions. Select a past window to explore it. Escape restores the same account, scene, time range and focus. No settings visit.
4. **Come back after a reset.** A scheduled time moving past the cursor shows Reset due. Only confirmation starts a new generation. The affected window moves to the newly observed value, which can already be below 100%. Other windows stay still.

### Motion and interaction

| Gesture or event | What moves | What stays fixed |
|---|---|---|
| Wheel or trackpad on a wide stage, scene key or tab | One gesture moves one scene. Reuse the existing spring field as digits regroup into columns, a map or session circles. | Period, tool, compatible pins, scale captions and keyboard focus. Inner scrolling, zoom and narrow-page scrolling keep priority. |
| New reading | Move the affected marks once. Preserve the current number during the transition. | A pin and an open detail panel stay under the user's control. Never advance a reading between samples. |
| Pin a day, session or limit | Highlight only known relationships. A second selection releases the pin. | Unsupported relationships stay absent. A change of unit gets a new key and caption before the next picture. |
| Scrub Replay or Planner | The picture follows the pointer directly. Arrow keys step between observations. A visible control returns to now. | Playback stays on one saved revision. Future space contains scheduled markers only. |
| Open a record or fingerprint | The same day unfolds into its local history. Returning restores the original composition. | The selection, exact table and date boundaries agree throughout. |

Use the same shape vocabulary across scenes. Keep hollow cells for existing empty states. Keep the Ghost comparison distinct with its own accessible name and value. Preserve the current square unit when multiple windows compress the grid. The exact text wins when two boundaries land on the same pixel. Changing direction mid-transition must retarget from the current positions. Settle to idle, suspend hidden views and render final states immediately under reduced motion. No looping ornament, hover-only action, explanatory overlay or extra dashboard row.

### How to judge an improvement

Use the same [synthetic fixture](../../tests/renderer/explore-fixture.ts), fixed clock, viewport and input method in both builds. Capture Total, Left, Days and Sessions, including the path between them. Compare both themes at 1360 × 840, at 720 pixels high and on a narrow scrolling surface. Include 200% zoom, keyboard, reduced motion, sparse data, stale readings and ten profiles. Review motion in the running build as well as still frames.

- Time finding the tightest window, identifying its reset state and opening the exact value behind a day. Count actions and wrong answers. Reject a regression on any existing task.
- Proposed formative test with five people, alternating which build they see first. At least four should distinguish current from usual without coaching, and at least four should prefer the new experience for daily use after trying both. Record what made it enjoyable or confusing. Treat this as design feedback, never a population estimate.
- Require one demonstrated gain in task time, actions or accuracy alongside that preference. Check OU-ACC-001–005, OU-NFR-001/002/014/017/018/021 and idle redraws. Use local observation with consent, without product telemetry. Keep the previous design if the evidence is missing or mixed.

### Where the ten features fit

| Existing surface | Interaction |
|---|---|
| Overview and Left | Live Workbench and Ghost Mode use the current marks. Select a window to inspect its history. Open Capacity Weather from the same comparison, with the personal and community samples clearly separated. |
| Year strip and Days | A single selection sets the scope for Personal Replay, Personal Records and Usage Fingerprint. A milestone opens the day. Fingerprint curls the daily columns around a common ring, earliest day at the top and time advancing clockwise. Selecting a spoke unrolls the ring into Days with that date pinned. Keep a visible seam between the first and last day. |
| Accounts | Capacity Planner (`Left -> Plan`) uses a styled 24h reset axis and quick duration presets (`1h | 2h | 4h | 8h`). `History` combines `Next resets`, auto-loaded `Left over time`, `Sample Replay`, `Capacity Weather` baseline copy, and proportional `Subscription Coverage` (`repeat(var(--cols), ...)`). Ghost Mode on `Left -> Squares` uses continuous blue edges on empty below-usual and filled above-usual squares, an inline `Ghost Mode: On / Off` toggle, and a `How Ghost Mode works` dialog. Categorical tool colors occupy 10 distinct slots (`claude=2`, `codex=1`, `gemini=6`, plus slots `7..9` for `antigravity`, `kimi`, `pi`); `tabular-nums` stays scoped strictly to numeric values rather than text containers. |
| Rank | `Board` opens by default with deterministic 5×5 `<Face>` pixel avatars and both `Tokens` and `Estimated value` columns beside a unified standing summary + compact `Everyone` mini-field sidebar (eliminating the duplicated side list and wrapping bottom strip). Friends and Leagues uses the existing Field and Board with an explicit audience. An invitation identifies the group before joining. Each member’s row of seven tiles draws from the same dates as the standings. A filled tile opens that day’s permitted aggregate. Leaving restores public standings. |
| Share Story | One sidebar control opens the local card preview directly. An unfiltered Fingerprint with a supported period still opens its own matching design. Closing returns focus to Share Story. Left → History keeps its separate quota Replay. |

Desktop and phone share terms, periods, marks and detail content for approved summaries. On a phone, open the inspector in place of the list and restore the exact scroll position on return. Provide tap, keyboard and visible controls for every wheel, hover and drag action.
