# Design requirements from the owner

What the owner asked for in the thread `Design Prototype to Real` (26 to 28 December 2026), read from all 34 of their messages on 29 December. Implicit requirements are marked. [SC-061](srs-clarifications.md#sc-061-machine-prototype-three-is-the-target-design) holds the design rules. This file is the checklist: the design thread updates the State column with evidence, and Slice 5 closes only when no row is open.

| ID | Requirement | State on 29 December |
|---|---|---|
| DR-01 | Every screen, button and small detail looks and behaves like Prototype 4, at every window size. No approval for each screen: the design thread judges it as [below](#how-a-screen-is-judged) | Open. Main screens ported |
| DR-02 | Every page of the prototype was opened, every button pressed, and what appears was compared | Open. The full run in the real app was cut off by the restart |
| DR-03 | Settings looks like Prototype 5. Every setting works. The owner gets a list of what does not | Open. The list is still owed |
| DR-04 | Every control is connected to the backend and works from end to end. Nothing is a dead button | Open |
| DR-05 | A control that the backend cannot support gets its backend, in a thread of its own. It is not dropped in silence | Open. See the list below |
| DR-06 | The app reacts at once: a key lights 10 to 15 ms after the click, also on a slow processor | Met on 27 December (2 ms, and 15 ms at a quarter of the speed). Repeat on the final build |
| DR-07 | It runs well on a low-end computer and uses very little memory | Open. On 27 December one run used 212 MB at the start and about 420 MB after all views, by proportional set size. OU-NFR-017 allows 200 MiB when open and idle. Measure as AT-125 says and fix it |
| DR-08 | Motion and graphics are those of the prototype, without a loss of quality | Open. Compare with motion on |
| DR-09 | The app never looks duller than the prototype: backgrounds, glow, texture, contrast and the strength of text (raised twice) | Partly. The phone background and one text style are fixed. The owner's pictures of 27 December show more causes: the longest bar on Parts fills less than half of the board, the Sessions board is smaller than its frame, few keys reach full brightness, and Codex has no hours, so its colour is missing. Check each one |
| DR-10 | Typography is right everywhere: family, size, weight, line and digit width | Partly. The digit 5 and the short `font:` rules are fixed. Compare every page for it |
| DR-11 | No glitches: no broken rows, cut text, shifted boards or jumps | Open at 1280×800 and on phones |
| DR-12 | The person is never buried in internal details or documentation, on any screen. Report where it was found | Open. The report is still owed |
| DR-13 | Every old function works in the new version, or the owner agreed to remove it. Think and discuss before something is removed. Opus 5.5 may argue against it. "No screen opens it" and "the prototype does not show it" are not reasons | Standing rule. `scripts/lost-functions.py` checks it at each merge |
| DR-14 | The ten rules of the video that the owner shared: no coloured left borders, delete extra text, never a dialog inside a dialog, plain words, look again and delete more, badges only for exceptions, no layout shift, the whole row reacts to a click, study real apps, one skeleton for all pages | Open. Includes two agreed differences from the prototype: no Offline badge on each account when the top bar says it, and model names without the date code |
| DR-15 | No "New screens" button. Its error and other states appear through their real causes | Button gone. The states are open |
| DR-16 | Pages load when they are needed, and a part that fails does not take the rest down. It can be tried again | Partly. One broken page no longer stops the app. Share Story has no recovery from a slow first drawing |
| DR-17 | Use the real local logs wherever possible, not synthetic data, to judge and to test (owner, 29 December, [SC-072](srs-clarifications.md#sc-072-release-evidence-and-platforms)). Token counts, models and times only, never message text. Nothing of it goes into Git, reports or uploads. Frozen tests keep synthetic data | Open |
| DR-18 | All 24 share cards | 22 of 24. The rose window card and the Rank card are open |
| DR-19 | The desktop first, then the website, both from end to end | Website open |
| DR-20 | Each backend change has its own thread, and design threads stay short | Standing rule |
| DR-21 | Implicit: the entry in the application menu opens the current app | Open. It points to an old debug build |
| DR-22 | Implicit: sign-out, tray, offline, empty and error states, keyboard, focus and reduced motion work | Open |
| DR-23 | Implicit: a board looks alive for every person, not only for heavy use. Check a light user, one tool, many tools, one day of history and a full year | Open |
| DR-24 | Implicit: whole journeys work, not only single buttons. First start to first number, add an account to its limits, a limit alert to its account, a tool off and on again, export, backup and restore, a share card saved as a picture, no network and back | Open |
| DR-25 | Implicit: the same period shows the same number on Overview, account, tray, widget, share card and website | Open |
| DR-26 | Implicit: long names, very large numbers and other time zones do not break a screen. The place in a list and the chosen view survive a visit to another page | Open |
| DR-27 | No function is lost by the port ("every old function must work in the new one", owner, 29 December) | Open. The first four are back since `2247623e`. The full check found more: [functions to bring back](#functions-to-bring-back) |
| DR-28 | Number of sessions for each tool, and average tokens for each active day (from `T3 Code feature coverage`) | Open. Now before launch, because the app already reads both numbers. One line each in the details of a tool and of Active days |

## How a screen is judged

**Owner decision, 29 December.** The owner does not approve each screen. They set the standard, and the design thread uses its own judgement and taste to meet it.

1. **The prototype has it.** Show the same real data in both, with motion on, at 1440, 1280×800 and 390 px. It is done when nobody could tell which one is the app. Compare what the eye notices first: how full the board is, how many keys glow, text size and weight, space, and the reaction to a press.
2. **The prototype does not have it.** Build it from the prototype's parts, and make it at least as good. Be creative inside that language. A screen answers one question, shows one main thing and names each button by what it does for the person.
3. **A stranger understands it.** Someone who has never heard of adapters, scanners, status lines or log sources knows what the screen says and what to do next. When a word explains how the app works and not what it does for the person, it goes.
4. **Look again and delete.** After it works, remove what nobody would miss. When it could matter to someone, let Opus 5.5 argue for keeping it first.
5. **Press everything** in the real app, with real logs.

Astra still reviews each finished part. Publishing still needs the owner.

## What the backend lacked, and the decision

Decided on 29 December from the requirements, because the owner allows the missing parts to be built.

| Missing | Decision |
|---|---|
| Hours for each model | Build. SC-061 item 7 asks for Models on Clock, Week and Year |
| Hours and projects for Codex | Build. Without hours, its colour is missing on Table, Sessions and Clock. Project names keep the same consent as for Claude Code. Check SC-021 first |
| Rank share card | Build, in the design thread, because it needs no backend. It uses the standing from the last time the person opened Rank, because OU-BOARD-001 allows no other read |
| Rank: tool split and days of another person | Build for people who turned on their public profile, because OU-BOARD-012 allows these fields there. For everyone else the panel shows what it has, without empty boxes. Leagues keep to OU-LEAGUE-001 |
| Rank: a Friends view | No separate key. A private league is the friends view (OU-LEAGUE-001) |
| Weather: number of votes | Leave out. OU-INS-006 allows only a rounded share from at least 25 people, and a count would weaken that |

## Functions to bring back

Read from the code of `main` `f9371c2f` and `design-p4-parity` `2247623e` on 29 December, not from the running app. Numbers are those of the private report `.recovery/function-check-20261229.md`, which has file and line for each. All of them have their backend. A number or an action goes where a person looks for it, in the parts of Prototype 4, and no page gets fuller.

| Part | What a person must be able to do again |
|---|---|
| Accounts | Read older limit and activity readings of an account, not only the newest (3, 4, 12). See when two entries are the same account, counted once (6). See that a spending limit is reached (11, OU-CREDIT-009). Switch between left and used, see when a limit runs out, and reset the layout (19, OU-FLEET-003) |
| Plans | Choose once, or every N days, weeks, months or years, and enter a cancellation date (20, OU-BILL-002) |
| Export and backup | Export the full history of limits and activity as CSV or JSON, also of an archived account (1, 2). See what an export leaves out (9). Look into a backup before restoring it (7) |
| Rank | Find a person, see when they were last active, and see your own place before joining (15, 28). After a failed leave or upload, say so when the public result is unknown |
| Overview | Sessions as a timeline and by tokens or duration, and Records on Days, which are built but have no key (17). Thinking tokens of one session (13). Delete a work block (14). What happens to coverage without one account (18). Accounts that need sign-in and the current streak (23). Cost details for each billing channel (30) |
| Share | README badge and heatmap banner as SVG (21, OU-SHARE-001, OU-SHARE-006), next to the Rank card of DR-18. **The story that plays by itself.** `main` had it on 14 December, five slides with Play, Pause, arrow keys and a jump to the card. `93e8f300` deleted it as unused 26 minutes after its key was gone. Take the function from `git show 93e8f300^:desktop/src/report/story.tsx`, the look from Prototype 4 and its share cards. Last in the order |
| Consent | How long Weather votes are kept, before the person agrees (29) |
| Version | The schema version, as one more line (22, OU-UI-035) |

**Stay out of sight,** because the owner wants no internal details on screen: reading and connection references, format fingerprints, checkpoint IDs, file hashes and sizes (5, 8, 10, 25). Copy details keeps them.

**Same function in another form,** so nothing to bring back: one Refresh in place of three keys (24), models over time on Map and Race (16), names hidden in presentation mode (26), the search that appears from 11 accounts (27), the pinned part shown in the frame (31), grouped export columns (32), sign-in when an account is added (33), one lane for usage without a project (34). The reviewer confirms each one before it gets a line in `scripts/removed-functions.txt`.

## First update after launch

From the comparison with the Wrapped story of T3 Code (29 December). The slides moved up to [Functions to bring back](#functions-to-bring-back). Not needed for launch: a title such as "Night Shift", a Copy image key, and the most agents at work at the same time. Two items wait for the owner: a saved count of prompts, never their text (OU-ACT-011 does not allow it today), and a place among all users such as "Top 8%", which needs a published comparison table.
