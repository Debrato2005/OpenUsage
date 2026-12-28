# Design requirements from the owner

What the owner asked for in the thread `Design Prototype to Real` (26 to 28 December 2026), read from all 34 of their messages on 29 December. Implicit requirements are marked. [SC-061](srs-clarifications.md#sc-061-machine-prototype-three-is-the-target-design) holds the design rules. This file is the checklist: the design thread updates the State column with evidence, and Slice 5 closes only when no row is open.

| ID | Requirement | State on 29 December |
|---|---|---|
| DR-01 | Every screen, button and small detail looks and behaves like Prototype 4, at every window size | Open. Main screens ported, no screen approved by the owner |
| DR-02 | Every page of the prototype was opened, every button pressed, and what appears was compared | Open. The full run in the real app was cut off by the restart |
| DR-03 | Settings looks like Prototype 5. Every setting works. The owner gets a list of what does not | Open. The list is still owed |
| DR-04 | Every control is connected to the backend and works from end to end. Nothing is a dead button | Open |
| DR-05 | A control that the backend cannot support gets its backend, in a thread of its own. It is not dropped in silence | Open. See the list below |
| DR-06 | The app reacts at once: a key lights 10 to 15 ms after the click, also on a slow processor | Met on 27 December (2 ms, and 15 ms at a quarter of the speed). Repeat on the final build |
| DR-07 | It runs well on a low-end computer and uses very little memory | Open. On 27 December one run used 212 MB at the start and about 420 MB after all views, by proportional set size. OU-NFR-017 allows 200 MiB when open and idle. Measure as AT-125 says and fix it |
| DR-08 | Motion and graphics are those of the prototype, without a loss of quality | Open. Compare with motion on |
| DR-09 | The app never looks duller than the prototype: backgrounds, glow, texture, contrast and the strength of text (raised twice) | Partly. The phone background and one text style are fixed. Compare every page for it |
| DR-10 | Typography is right everywhere: family, size, weight, line and digit width | Partly. The digit 5 and the short `font:` rules are fixed. Compare every page for it |
| DR-11 | No glitches: no broken rows, cut text, shifted boards or jumps | Open at 1280×800 and on phones |
| DR-12 | The person is never buried in internal details or documentation, on any screen. Report where it was found | Open. The report is still owed |
| DR-13 | Think and discuss before something is removed, because it may matter. Opus 5.5 may argue against a removal | Standing rule |
| DR-14 | After parity, the rules of the video that the owner shared: no extra text, plain words, badges only for exceptions, no layout shift, the whole row reacts to a click, no dialog inside a dialog | Open. Includes two agreed differences from the prototype: no Offline badge on each account when the top bar says it, and model names without the date code |
| DR-15 | No "New screens" button. Its error and other states appear through their real causes | Button gone. The states are open |
| DR-16 | Pages load when they are needed, and a part that fails does not take the rest down. It can be tried again | Partly. One broken page no longer stops the app. Share Story has no recovery from a slow first drawing |
| DR-17 | The app is checked against real Codex logs, token counts only. The private copy is deleted afterwards | Open |
| DR-18 | All 24 share cards | 22 of 24. The rose window card and the Rank card are open |
| DR-19 | The desktop first, then the website, both from end to end | Website open |
| DR-20 | Each backend change has its own thread, and design threads stay short | Standing rule |
| DR-21 | Implicit: the entry in the application menu opens the current app | Open. It points to an old debug build |
| DR-22 | Implicit: sign-out, tray, offline, empty and error states, keyboard, focus and reduced motion work | Open |

## What the backend lacks today

The design leaves these out for now. The owner wants no loss of function for the launch, so each one is built, or the owner agrees that it stays out.

- Rank: the tool split and daily amounts of other people. This is also a question of privacy.
- Rank: a separate Friends view. OU-LEAGUE-001 covers friends through private leagues.
- Rank share card: no saved standing reaches Share Story.
- Overview: hours for each model, and projects and hours for Codex.
- Weather: the number of votes.
