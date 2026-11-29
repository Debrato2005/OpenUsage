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

The same gestures work on every chart.

1. **Hover or focus** a mark, a legend row or a tool card. That entity lights up in every chart on the page, and the other entities dim. One tooltip shows the exact value.
2. **Click a number** to open its detail panel (OU-DES-007).
3. **Segmented controls** set the scope: the period (7 days, 30 days, 90 days, 1 year), the tool (All tools or one tool), and the grouping.
4. **Legend chips** turn a series off and on. At least one series stays on.
5. **Arrow keys** move the focus across the columns of a chart. The tooltip follows the focus.
6. **Pin** an entity with a click on a map node, a session, a ring, a ranked row, a table row, a reset row or the Pin control of a tool card. The whole page follows it. Hover still wins while it lasts. Escape lets it go.
7. **The dock** shows the pinned entity: its path up the tree, its number, its share, its facts and its relations. A relation is a link to that entity. `[` and `]` step through entities of the same kind.
8. **Find** opens with Ctrl K or `/`. It lists every entity and section, and needs only the keyboard.
9. **J and K** move to the next and the previous report section. The report bar shows the current section.

Motion makes a change easy to follow. Big numbers count to their new value in 450 ms. Bars grow from the baseline. When the grouping changes, the squares of the unit matrix fly to their new group in a wave. Waffle squares change colour in a ripple. With reduced motion, the final state shows at once. There is no glow, blur or gradient.

The tooltip is a copy of data that the page already gives in a detail panel, an accessible name or a screen-reader table. It is never the only place for a value.

## Cockpit

On November 29, 2026 the owner called the ontology build sparse and not useful. They asked for a dense page that is fun and interactive, with a leaderboard, cool stats and things that hook the user. The Overview now starts with the cockpit: eighteen linked panels and a ticker in one packed grid. The report stays under it and follows the same filter.

**Crossfilter.** One filter holds the days, the weekday, the tool, the model and the project. A drag on the timeline, a click on a bar, a tile, a cell, a place or a badge changes it, and every panel answers. A panel leaves out its own dimension, so it still shows what else is there.

**The cube.** The page reads each saved day of the year from Rust one time, and each saved week of hours one time. `cube.ts` filters these exact facts. No Rust code changed. A day that is not read yet keeps its exact saved total, and its models, types and projects are unknown, not zero.

**Not split.** The logs do not cross models with projects, types or sessions. A panel that cannot follow a filter follows the tool and carries the mark Not split.

**Colour.** Inside the cockpit a model has its own colour. Warm colours belong to the first tool and cool colours to the second. The four largest models of each tool have a colour. On November 29, 2026 the dataviz checker ran on all pairs in both themes. Every pair passes colour vision, normal vision and contrast. The overall verdict is FAILED for the lightness band only. Some tritan pairs are under the target, and the checker does not gate on tritan.

| Panel | What it does |
|---|---|
| Ticker | Records on a tape. A record sets the days that it names |
| Tokens, Stats | The selection as a dot matrix and as sixteen numbers |
| Level | Ten levels for every ten times more tokens, the streak, and the closest badges |
| Timeline | The year. Drag, move or resize the window, or play it through the year |
| Models, Projects, Duel, Token types | Filters and shares |
| Map | The ontology map of the selection |
| Leaderboard | Your days, weeks, months and sessions against each other. Everyone opens the self-reported rank, and it contacts the service only after its own button |
| Hours, Sessions, Sizes | Weekday by hour, every session, and the distribution of days and sessions |
| Ghost race | This month against last month and the best month, on the same day. It predicts nothing |
| That is about | The selection in things that you can picture. Each one names its rule of thumb |
| Left | The limit windows of every account |
| Year | The days by rarity. Rarity is the place of a day among your own days: the top 2%, 10% and 35% |
| Badges | 31 counted goals. A badge states what was counted and claims no skill |

A panel enlarges with +, and Escape shrinks it. On a narrow page the same panels stack.

## Overview as a report

On November 23, 2026 the owner rejected the first build as too simple and asked for the depth of Folio, tokenmaxxing.sh and Awwwards sites. The Overview is now a numbered report. A sticky report bar holds the section pager, the period control and the tool control. Nothing that the page showed before goes away.

| No. | Section | Content | Reference |
|---|---|---|---|
| 01 | Cockpit | The linked panels above. | Crossfilter, tokenmaxxing, Folio |
| 02 | Summary | A giant dot-matrix number of tokens, coloured by tool share. Eight stat cells: Tokens used, Estimated value, Top model, Active days, Longest streak, Busiest day, Cache reads and Least left now. A unit matrix of tokens that regroups by All, Tool, Model, Project and Weekday. | Folio hero, tokenmaxxing profile, Awwwards dot numerals |
| 03 | Map | Accounts with rings of what is left, the tool that each account gates, and ribbons from each tool to its models, projects, token types or weekdays. The ribbons morph between groupings. | New |
| 04 | Limits | The account cards with all their stats. Next resets on one time track. Left over time, from saved readings, on request. | Folio 100% bars |
| 05 | Daily | Tool cards, the share bar and the daily chart. Legend chips turn a tool off. Tokens and Share modes. A ranked legend with percentages. | tokenmaxxing daily bars |
| 06 | Models | Models over time in tokens or estimated value, as Bars, Share, River, or a Race with a replay. A ranked legend. | tokenmaxxing models, Folio columns |
| 07 | Token types | A 10 by 10 waffle of input, output, cache write, cache read and reasoning tokens, for all tools or one tool. Colour is the tool, the fill pattern is the type. | Folio waffle |
| 08 | Rhythm | Average tokens per weekday, stacked by tool. A 24-hour clock of the last seven days. For 7 days, a weekday by hour heatmap. | tokenmaxxing most active time |
| 09 | Year | A 365-day calendar heatmap with a threshold slider. | tokenmaxxing heatmap, Folio heatmap slider |
| 10 | Months | Tokens per month for 12 months, stacked by tool, with a total on each column. | tokenmaxxing monthly bars |
| 11 | Sessions | Each session by end time and tokens, duration or estimated value, with a floor slider. The sessions of one project join into a line. A zoomable sunburst of tools, projects and sessions. | Folio scatter |
| 12 | Index | Sortable Models, Projects and Sessions tables with inline bars and shares. | Folio sortable table |
| 13 | Account activity | The provider totals, the account chips and the account charts, as before. | |

**Models over time.** Rust gives exact models for any range, so the chart reads each slice from Rust: days up to a month, weeks up to a quarter, then months. It uses the days that the cube already holds, so no day is read two times. Without the cube it starts when the chart comes near the viewport and reads three slices at a time.

**Missing is not zero.** A day with no saved usage is a gap. A session with no start has no duration and is counted beside the chart. A tool that reports no hours shows Not available on the clock. A long silence breaks the quota line.

**Colour steps.** Each tool has three steps, and `explore.css` holds them. On November 29, 2026 the dataviz checker ran on all pairs in both themes. Every pair inside one tool, and every pair of Claude Code and Codex, passes colour vision and normal vision. Pairs across other tools did not run. The overall verdict of the checker is FAILED: the lightest and darkest steps leave its lightness band, and some are under its chroma floor. A ramp inside one hue causes both. One step of most sets is under 3:1 against the card. The ranked legend and the table therefore name each model, and colour is never alone.

**Unit matrix.** One square is a fixed number of tokens: 1, 2 or 5 times a power of ten, so that there are at most 400 squares. Each tool gets its squares once. Each grouping then shares the squares of a tool among the groups of that tool, so a square keeps its identity and can fly to its new place. A label above each group gives its name, its tokens and its share.

Usage, This device, reuses the map and sections 05 to 12 with its own date range, and it has the dock.

## Phases

| Phase | Scope | State |
|---|---|---|
| 1 | Interaction kit, header controls, stat strip, interactive daily chart, share bar and waffle | Built on November 23, 2026 |
| 1b | The report: sections 01 to 09 above, and the same sections on Usage, This device | Built on November 23, 2026 |
| 1c | The ontology as the interface: pins, the dock, Find, the map, models over time, sessions, the sunburst, the clock, the reset track and left over time | Built on November 29, 2026 |
| 1d | The cockpit | Built on November 29, 2026 |
| 2 | Usage, Provider: the account explorer with the same kit | Planned |
| 3 | Settings and dialogs: the same segmented controls and hairline sections, keyboard shortcuts | Planned |
