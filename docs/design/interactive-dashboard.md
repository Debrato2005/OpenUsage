# Interactive dashboard

November 23, 2026. The owner asked for a dashboard that is easy to understand and fun to use, with interaction like the Folio template. The owner gave creative freedom inside the SRS. The owner rejected the dumbbell chart and chose the Folio waffle. This file owns the ontology, the interaction rules and the phase plan. [Desktop foundations](desktop-foundations.md) still owns the colours, fonts and the matte noir surface.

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

**Measure.** The Overview bar has one switch with two choices: Tokens and Estimated value ([SC-037](../srs-clarifications.md#sc-037-dollars-on-overview-uploads-for-every-tool-and-the-rank-field)). The choice stays when the user goes to another page and comes back. With Estimated value, each view that has dated estimates draws in US dollars. Clock, Week, Left, and the token types in Parts have no price, so they keep tokens and the Estimated value choice is off. A part with tokens and no estimate is not drawn, and it never shows as zero dollars. The caption shows Incomplete when a part in view has no estimate.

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
| Left | One square for each percent left, and the next resets on a time axis | Over time (resets, and left over time on request) and Compare (a donut for each account, and windows that match) |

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

Overview has no account view. With no logs and no account, Overview shows No accounts and Add account. A Find result of kind Account opens Accounts.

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
| Self-reported list | A compact list of the board at the right: rank, initials, login and value. The own row has an accent bar. A click opens the Board at that row. |
| Strip | Eight numbers in the Overview strip style: rank, people, ahead of, to pass, ahead of the person behind, tokens, estimated value and public profile. People is the sum of the Field counts. Each number opens its details. |
| Membership | A dialog that the header button or the Public profile number opens: Join with GitHub, what an upload has and never has (OU-BOARD-003, OU-BOARD-004), reconnect, upload, leave and clear |

The arrow, Home and End keys move between rows. A click opens the exact values of a person. With reduced motion, rows do not slide.

**Before joining,** the page reads the public standings only when Rank opens, or when its period or metric changes. The read sends no credential and no usage. The public standings carry no snapshot time and no number of people, so the page does not show "of N people" or "Ahead of". With no service, or after a failed read, the page shows Leaderboard not available with the local numbers, and no stand-in people.

`load_leaderboard_rank` takes an optional `board` flag. Rust then reads the public standings without a token, refuses rows with a gap or an unsafe value, and gives no board when they fail. A board that fails does not hide the own rank. A user who has not joined gets the board with no own entry, and null `snapshotAt` and `totalParticipants`.

**Open conflict.** OU-UI-001 names three primary pages: Overview, Usage and Settings. Rank is a fourth. The owner asked for the change on November 30, 2026, and only the owner changes `docs/SRS.md`.

### Web Rank

Field shows the public distribution. Each square has the population unit in the chart legend. Select a range in the chart or in the range control to see its population. Show on Board opens the public rows in that range and keeps their original ranks.

Board presents tokens and estimated value together. Wide screens also show square bars, active days, and the last active date. Opening a person shows the exact amounts and activity on every screen. Find a person searches the listed GitHub logins in the browser. Field or Board, period, rank metric, and the Board range travel in the URL. The search text stays in the current view.

## Settings

Settings is a list and a pane. The list holds eight sections: General, Date and time, Accounts and plans, Tools, Alerts, Backups and exports, Connection, and Privacy and data. Each row shows the section name, a small picture of its state in the same squares as the stage, and a line that gives the state in words. A hollow square is off or absent. A state that is not known is Not available.

The pane beside the list shows the open section. General is open at first, and one section is always open. A click, or Enter on a row, opens its section. The Up and Down arrow keys move between rows and open each one. Every pane stays mounted, so a form keeps its content. In a window of 780 pixels or less, the list becomes a wrapping row of section names above the pane, with no state line.

## Dialogs

Modal dialogs (`ShareDialog`, profile removal, account sign-out, local deletion, subscription record deletion, leaderboard confirmation and preview, and local log consent) and the `DetailPanel` side drawer share square Matte Noir framing (`border-radius: 0`), full-bleed bottom-ruled header bands, hairline `1px solid var(--line)` section and definition-row dividers, and square buttons and checkboxes.

Inside `ShareDialog`, `Image` (`Wrapped`, `Heatmap`, `Badge`) and `Period` (`Last 365 days`, `Last 7 days`, `Last 30 days`, `This month`) use the shared `Segmented` control rather than pill chips or `<select>`, and `ProfileRemoval` styles its `Archive History` / `Delete History` radiogroup choices as joined square segments while preserving `[role="radiogroup"]` and `[role="radio"]` keyboard navigation.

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
