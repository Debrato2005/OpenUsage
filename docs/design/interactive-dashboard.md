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
| Model | A model that a tool used | The colour of its tool, with a fill pattern |
| Project | A folder that a tool worked in | The colour of its tool, with a fill pattern |
| Account | A provider sign-in with a plan | The colour of the tool that the account gates |
| Window | One limit period, such as Five-hour | Ink, red at 10% left or less, amber at 25% or less |
| Estimated value | Tokens priced at public API rates. It is not money paid. | None |

**Colour means tool.** A colour never means an account or a rank. Today every account is an OpenAI account, so every account card uses the Codex blue. The card name and the monogram tell accounts apart. `local-tools.ts` maps a provider connection to its tool, so a new tool needs no UI change (OU-DES-011).

## Interaction grammar

The same four gestures work on every chart. Nothing else is interactive.

1. **Hover or focus** a mark, a legend row or a tool card. That entity lights up in every chart on the page, and the other entities dim. One tooltip shows the exact value.
2. **Click a number** to open its detail panel (OU-DES-007).
3. **Segmented controls** set the scope: the period (7 days, 30 days, 90 days, 1 year), the tool (All tools or one tool), and the grouping (Models or Projects).
4. **Arrow keys** move the focus across the columns of a chart. The tooltip follows the focus.

Motion makes a change easy to follow. Big numbers count to their new value in 450 ms. Bars grow from the baseline when the period changes. Waffle squares change colour in a ripple. With reduced motion, the final state shows at once. There is no glow, blur, gradient or scroll reveal.

The tooltip is a copy of data that the page already gives in a detail panel, an accessible name or a screen-reader table. It is never the only place for a value.

## Overview, top to bottom

1. **Header.** The page title, the period control, the tool control and Share. These controls set the scope for the full page.
2. **Stat strip.** Four cells with hairline dividers, as in Folio: Tokens used, Estimated value, Active days, and Least left now. Each cell shows a big number, its name and one context line, such as the change against the period before or the account and window. With no account, the fourth cell shows Busiest day. Each cell opens its detail panel.
3. **Left.** One card per account, in the colour of its tool. Each window shows the percent left, the reset countdown and a meter with the even-pace tick. A tooltip on the meter gives left, used, even pace and the reset time. When the tool control excludes the tool that an account gates, its card dims.
4. **Used.** The tool cards act as the legend. A share bar with leader labels shows the part of each tool. Below it, the daily chart stacks tokens by tool. A crosshair column, a tooltip, a dashed average line and a label on the peak day make the chart easy to read. Today shows hatched because the day is not complete.
5. **Where it went.** A 10 by 10 waffle. One square is 1% of the tokens in scope. The Models and Projects controls regroup the squares. A big number gives the share of the group under the pointer, or of the largest group. Each model or project uses the colour of its tool and a fill pattern: solid, then hatched. Small groups join Other, which shows as an outline. Tokens with no project show as their own group.
6. **Account activity.** The account chips, the provider totals, the tokens per day by account, the week rhythm, the period comparison and the year heatmap. This section shows only when an account has saved activity, because the stat strip and Left already answer the account questions. Its charts still use the account slot colours. Phase 2 moves them to neutral ink steps, so that a hue always means a tool.

## Phases

| Phase | Scope | State |
|---|---|---|
| 1 | Interaction kit, the Overview order above, the interactive daily chart (it is also on Usage, This device), the waffle and the share bar | Built on November 23, 2026 |
| 2 | Usage: drill-down from a waffle group, sortable sessions with bars, an hour and weekday rhythm for 7 days | Planned |
| 3 | Settings and dialogs: the same segmented controls and hairline sections, keyboard shortcuts | Planned |
