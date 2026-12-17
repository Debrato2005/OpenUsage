# Workbench design benchmark — December 13, 2026

This record compares the OpenUsage renderer available in Git with publicly viewable Tokenmaxxing pages. It is a design review, not a usability study or a claim that OpenUsage is better overall. See the [owner checklist](2026-12-13-workbench-build-checklist.md) for the acceptance and handoff gates.

## What we opened

- **OpenUsage:** built and ran the production desktop renderer at `05a1140` with a fixed clock and typed synthetic records. Used desktop navigation, quota details, account inspector and both Rank views at desktop and narrow widths. This is the documented reference, not the exact standalone November/December HTML, which was not available. No native capability or real provider account was tested.
- **Tokenmaxxing:** captured the styled public [home and leaderboard](https://tokenmaxxing.sh/), [representative public profile](https://tokenmaxxing.sh/startupbros) and [Stats](https://tokenmaxxing.sh/stats) at 1,440 px, and profile/Stats at 390 px. Direct browser access failed, so fetched public HTML and same-origin resources and rendered them in Chromium. Remote avatars were blocked; the narrow homepage capture timed out. Do not infer a live sync, login, upload, filter or animation pass. No install or upload was performed.

## What we saw

| Task | OpenUsage reference | Tokenmaxxing reference | Decision |
|---|---|---|---|
| Understand the first view | The giant provider-colored Total makes the count memorable. The single top strip clipped Year/Table/Left at 1,360 px. | The home page gives one short value proposition, then a separate leaderboard with sort and period together. | Keep the Total scene and colors. Give scene navigation its own visible row. |
| Read and compare quota | Squares show 62%, 41%, 8%, 77% in the fixture and mark reset times. On narrow screens the switcher overlaps two percentages. | The reviewed public pages organize usage and API-equivalent estimates, not scheduled quota. Private competitor quota flows were not tested. | Make Left discoverable. Name windows, reserve room for controls and show reset/freshness without predicting capacity. No Ghost overlay without evidence. |
| Diagnose one account | The list shows each minimum but leaves the limiting window implicit. The inspector repeats missing facts and status text with this fixture. | Public profile gives a fixed summary first, then stacked graphs one at a time with a matching legend and a time range above. | Lead the inspector with the actual limiting window and reset. Keep exact evidence and administrative actions one layer down. Borrow information order, not appearance. |
| Find or compare a ranked person | Field has a memorable position cue but stripes give little readable range context. Board shows only the selected amount; private hypothetical and published positions are easy to confuse. | Spend, Tokens, active days and last date are aligned columns. Profile is one click away. Stats explains that Spend is an API-equivalent, not a bill. | Link the real distribution to identifiable rows. Keep both metrics, label estimated value, distinguish null from zero, and never make a private projection look published. |

## Design stop rules

- Prefer one first decision per view: the usable window and reset in Left, the limiting window in Accounts, and the comparison scope in Rank.
- Preserve the square identity, readable exact details, and provider colors. Do not require a separate lesson to understand the core flow.
- A benchmark failure needs a correction or a named hold. Peer review, sampled fixture screenshots and passing tests are different kinds of evidence. Get owner feedback on the running app before broadening scope.
