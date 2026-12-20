# OpenUsage idea ledger

December 12, 2026

This ledger lists every idea from every chat about OpenUsage, so the owner can tick each one off. Tick `[x]` when built and verified in the app with evidence, `[~]` for a prototype only, `[ ]` for open, and ~~struck~~ for rejected. The [ontology draft](design/interactive-dashboard.md#three-nouns-one-time-axis-five-gestures) decides where each idea lives.

## Key

- A commit hash in backticks means the app has the idea. The words no commit named mean the app shows the idea but no commit is on record. The row stays open until someone finds the commit.
- `WB-xx` IDs sit in the [workbench requirements](workbench-requirements.md). `SC-xxx` IDs sit in the [SRS clarifications](srs-clarifications.md). Working tree means uncommitted and unverified code.
- Doc only means a project document names the idea. Chat only means only a chat names it. The ledger sets `[x]` from the commit record, so verify each tick in the app.
- Prototype folders sit in the git-ignored `.tools/` folder. `P1129` is `prototype-2026-11-29`. `P1201` is `prototype-accounts-2026-12-01`. `P12-12` is `prototype-2026-12-12`.
- `PCALM` is `prototype-calm-2026-12-12`. `PSPARK` is `prototype-spark-2026-12-12`. `PBASE+` is `prototype-baseline-plus-2026-12-12`.
- Dates are in 2026, as month and day. Bulk means the owner liked a group of ideas on 12-11. Via D-01 means the owner liked the whole one-screen build.
- A question mark after a place means the ontology draft does not place the idea yet.
- An ID that starts with `SH` or `N` is new in this ledger. Every other ID comes from the review of the chats.
- Five rows carry two IDs because both IDs name the same idea. X-24 sits in C-18. SH-14 sits in P-05. SH-15 sits in P-11. SH-17 sits in P-01. F-20 sits in X-18.
- The [feature catalog](feature-catalog.md) names each feature. This ledger tracks the status of each idea.

## Plans

Which account can I use, and what does each plan give me?

| Done | ID | Idea | What the user sees | Where it lives | Owner verdict | Status | Open conflict |
|---|---|---|---|---|---|---|---|
| [x] | C-01 | Left view | Squares for what is left per account | Overview, Left | 11-30 via D-01: "yes this is cool" | `b87a01e` |  |
| [x] | C-02 | Reset track | Track of the next resets | Overview, Left | no verdict | `396231d` | Time alone never confirms a reset |
| [ ] | C-03 | Command center A | Account cards with pace bars | Accounts | 11-06 chose A | superseded | Later builds replaced it |
| [ ] | C-04 | Personal quota reserve | Set a reserve level per limit | Accounts? | no verdict | `WB-05`, working tree |  |
| [ ] | C-05 | Reserve alerts | One alert when a limit hits the reserve | Accounts? | no verdict | `WB-06`, working tree | Quiet hours apply |
| [ ] | C-06 | Recovery watch | Notice when a limit recovers | Accounts? | no verdict | `WB-07` |  |
| [ ] | C-07 | Pre-task capacity check | Check limits before work by hotkey or CLI | Accounts? | no verdict | `WB-08` | Relay idea (C-16) folds in |
| [ ] | C-08 | Account comparison | Two accounts side by side on limits | Accounts | 12-11 bulk: "All these ideas are very interesting" | `WB-09`, app, no commit named |  |
| [~] | C-09 | Ghost Mode | Faint bracket shows your usual | Accounts, Ghost | 12-12 liked: "ghost mode is good" | `WB-21`, `P12-12`, `PBASE+` | Ghost race counts as play (N-02) |
| [ ] | C-10 | Predicted usage | Range for time to run out | Accounts, future zone | 12-12 liked: "My predicted usage and everything. Those are such a good feature" | `WB-19`, `SC-039`, `SC-040`, `SC-041`, chat | 12-17 locked in SC-041 |
| [~] | C-11 | Capacity Planner | Pick work hours, see headroom | Accounts, Plan block | 12-11 bulk: "All these ideas are very interesting" | `WB-23`, `P12-12` | Uses past ranges, not a forecast |
| [ ] | C-12 | Horizon scrubber | Drag a handle to see headroom later | Accounts, Scrub | no verdict | folded into `WB-18`, `WB-23` | Stops at known data |
| [ ] | C-13 | Last Call | Unspent allowance loosens toward the reset | Accounts? | no verdict | alternative in docs | No nudge to burn quota |
| [ ] | C-14 | Window Harvest, Burst Fitting | Bench fits a past burst | Accounts? | no verdict | alternative in docs | Past block implies fixed cost |
| [ ] | C-15 | Morning Call | One tap each morning, scored at reset | Accounts? | no verdict | alternative, optional experiment | No required daily check-in |
| [ ] | C-16 | Relay (account recommendation) | Suggests which account has room | Accounts? | no verdict | alternative in docs | No routing or auto-switching |
| [ ] | C-17 | Peripheral flow pacer | Ambient particles show tension | Accounts? | no verdict | alternative in docs | Numbers stay beside the motion |
| [ ] | C-18 / X-24 | Smart burn forecast (routing advisor) | Forecast of which plan to spend next | Accounts | no verdict. The assistant rejected it on 12-11 | chat only | Overlaps C-10. SRS 1.3 excludes projections |
| [ ] | C-19 | Historical task feasibility | Did similar past work fit similar limits | Accounts? | no verdict | `WB-18` |  |
| [ ] | C-20 | Subscription price comparison | Compare plan price with usage | Accounts | no verdict | SRS backlog | Billing is out of scope |
| [ ] | C-21 | Renewal alert | One alert before a renewal | Accounts | 10-21 questioned what it is | SRS 3.0 | No later verdict |
| [x] | C-22 | Provider connections with suggestions | App suggests Codex or Claude sign-in | Accounts | no verdict | `1385e06` | Zero-step rule limits gates |
| [ ] | D-05 | Individual or combined accounts | Pick one account or all | Accounts, Pin | 10-21 asked for: "i should have option to see individual accounts or combined" | app, no commit named | Missing from catalog and WB |
| [x] | D-19 | Accounts page | One page to add, sign in and remove accounts | Accounts | 12-01 asked for: usage page "useless instead make it the page to manage different accounts" | `5982608`, `1b7f3fc`, `P1201` | OU-UI-001 sets three pages |
| [ ] | D-20 | Per-account Sign in button | Each account card has Sign in | Accounts | 10-21 asked for | app, no commit named |  |
| [ ] | D-25 | Global shortcut quick view | One hotkey shows current limits | Accounts, now | no verdict | `WB-02` |  |
| [~] | D-28 | Live Workbench | Quota squares move as readings change | Accounts, now | 12-11 liked: "All these ideas are very interesting" | `WB-20`, `P12-12`, `PBASE+` |  |
| [ ] | D-29 | CLI statusline and quota status | Terminal one-liner for current limits | CLI | no verdict | doc, app, no commit named |  |
| [ ] | R-05 | Renewal review | Review plan use before renewal | Accounts, Review | no verdict | `WB-13` |  |
| [ ] | R-06 | Weekly capacity report | Weekly summary of limits | Accounts? | no verdict | `WB-14` |  |
| [~] | R-08 | Subscription Coverage | How often one account had room | Accounts, plan period | 12-11 bulk: "All these ideas are very interesting" | `WB-24`, `P12-12` | Receipt must not claim saved hours |
| [ ] | R-09 | Subscription Review | Observed use per plan before renewing | Accounts, plan period | 12-11 bulk: "All these ideas are very interesting" | `WB-25` |  |
| [ ] | R-11 | Continuity ledger (dual source) | Stranded stalls against saved coverage | Accounts? | no verdict | alternative in docs | Fails on daily value |
| [x] | R-27 | Reading evidence and audit status | Each saved reading shows source and audit state | Accounts | 11-19 asked for: "Require complete evidence for all historical readings" | `34b69f0`, `fcf5120` |  |

## Used

What did I do?

| Done | ID | Idea | What the user sees | Where it lives | Owner verdict | Status | Open conflict |
|---|---|---|---|---|---|---|---|
| [x] | D-01 | One-screen squares Overview | One screen, no scroll. Squares fly between views | Overview, Scroll | 11-30 liked: "yes this is cool" | `b87a01e`, `P1129` | Replaced the scroll report `396231d` |
| [x] | D-02 | Ten stage views | A control switches ten pictures of one pool | Overview, all chapters | 11-30 liked, via D-01 | `b87a01e` |  |
| [x] | D-04 | Estimated value switch | Tokens turn into estimated value | Overview, unit control | 12-11 asked for: "in overview u can show a dollar conversion" | `ca41882`, `SC-037` | Missing from catalog and WB |
| [x] | D-09 | Pin, dock, Find, J and K keys | Pin one thing and every picture follows | All pages, Pin | 11-29 liked the look: "look is good" | `396231d` |  |
| [x] | D-12 | Year strip, always visible | Dense year strip under the stage | Overview, time axis | 11-30 liked, via D-01 | `b87a01e`, `P1129` |  |
| [x] | D-13 | Ranked side lists | Click a ranked row to filter the stage | Overview, side column | 11-30 liked, via D-01 | `b87a01e` |  |
| [x] | D-16 | Sessions as circles | One circle per session by time and size | Overview, Rhythm | 12-10 asked for: "use circles would look better" | `313254d` |  |
| [x] | D-17 | Map matrix | Squares by tool and model | Overview, Total, Map | 12-01 asked for | `f198849`, `P1201` | Replaced the ribbons (X-11) |
| [x] | D-18 | Table and session records in Overview | Sortable table beside the picture | Overview, Total | 12-01 liked: "overview is enough" | `f198849` | Usage page retired |
| [~] | R-01 | Personal Replay | Scrub a week, watch limits rebuild | Overview, Scrub and Play | 12-11 bulk: "All these ideas are very interesting" | `WB-22`, `P12-12`, `PBASE+` | Doubted as lead concept (R-10) |
| [ ] | R-02 | Work bookmarks | Mark a moment and compare later | Overview, time strip? | no verdict | `WB-10` |  |
| [ ] | R-03 | Changes since last visit | Short list of what changed | Overview? | no verdict | `WB-11` |  |
| [ ] | R-04 | Usage spike investigation | Trace a jump to tool, model, project or session | Overview, Pin | no verdict | `WB-12` |  |
| [ ] | R-07 | Period comparison | Two periods side by side | Overview, Scrub | no verdict | `WB-17`, `f6850a7` | Commit exists. Verify in the app |
| [x] | R-12 | Flow map | Flows between tools, models and projects | Overview, Total, Map | 11-29 liked | `396231d`, `b87a01e` | Ribbons rejected later (X-11) |
| [x] | R-13 | Models over time | Bars, share or river by day | Overview, Days | 11-29 liked | `396231d` | Race part needs a check (N-02) |
| [x] | R-14 | Sunburst | Radial split of tool, model and project | Overview, Total, Parts | 11-29 liked | `b87a01e` |  |
| [x] | R-15 | 24-hour clock | Usage by hour of day | Overview, Rhythm, Clock | 11-29 liked | `b87a01e` |  |
| [x] | R-16 | Week view and weekday rhythm | Weekday and hour pattern | Overview, Rhythm, Week | 11-22 liked | `8ca57b6`, `b87a01e` | Unrecorded days show no zero average |
| [x] | R-17 | Year heatmap with threshold slider | Calendar heat with an adjustable threshold | Overview, Time, Year | 11-22 liked | `8ca57b6` |  |
| [ ] | R-18 | Blue heatmap | Calendar heat in blue shades | Overview, Time, Year | 10-21 asked for: "heatmap should have blue colors tho" | app, no commit named | Colour now means tool |
| [x] | R-19 | Token-type waffle | Waffle grid of token kinds | Overview, Total, Parts? | 11-22 liked: "waffle charts are good enough" | `8ca57b6` |  |
| [x] | R-20 | Unit matrix | Squares regroup as the scope changes | Overview, Total | 11-23 liked | `8ca57b6` |  |
| [x] | R-21 | Event line | Markers for resets and gaps | Overview, Time | no verdict | `8ca57b6` |  |
| [ ] | R-22 | Hatched incomplete days | Hatching marks partial data | Overview, Time | no verdict | app, no commit named |  |
| [ ] | R-23 | Share bar with leader labels | Stacked share bar with names | Overview, Total, Parts | 11-21 liked | app, no commit named |  |
| [x] | R-24 | Monthly totals and sortable tables | Month rollups with sort | Overview, Total, Table | no verdict | `8ca57b6` |  |
| [x] | R-25 | Oct 21 reference layout | Account donut, daily bars and table | Overview, Total | 10-21 asked for: "IMPLEMENT THE REFERENCE" | `b00aecb` era | Owner liked this look on 11-03 |
| [ ] | R-26 | Session records and reading history | Session rows and saved readings | Overview, Table | 12-01 page rejected: "usage page is looking useless" | app, no commit named | See X-13 |
| [ ] | R-28 | Spike and session drill-down | Click through to session detail | Overview, Pin | no verdict | app, no commit named |  |
| [x] | P-06 | Estimated API value (headline dollars) | One big dollar estimate with detail on click | Overview, unit control | 11-12 liked | `ca41882`, `SC-037` |  |
| [~] | P-07 | Personal Records | Records assemble from squares | Overview, ticks on the strip | 12-11 bulk: "All these ideas are very interesting" | `WB-26`, `P12-12`, working tree |  |
| [~] | P-08 | Usage Fingerprint | Radial picture, one spoke per day | Overview, Time, Ring | 12-11 bulk: "All these ideas are very interesting" | `WB-27`, `P12-12`, `f6850a7` | Commit exists. Verify in the app |
| [ ] | P-12 | Streaks, peak day, lifetime stats | Stat tiles per account | Overview, side column | 10-21 asked for | app, no commit named | No punitive streak resets |
| [ ] | P-13 | Gamified layer | Quests, duel, ghost race | Overview, Play | 12-11 asked for: "gamified version as well" | rules in docs | Game look rejected in November (X-09) |
| [ ] | P-14 | Private milestones | Milestones that only the user sees | Overview, ticks on the strip | 11-12 liked | `WB-26` |  |
| [ ] | N-02 | Race | Two slices run in lanes | Overview, Play | 12-12 liked | design draft only | No WB item, no ghost-race rule |

## Others

How do I compare?

| Done | ID | Idea | What the user sees | Where it lives | Owner verdict | Status | Open conflict |
|---|---|---|---|---|---|---|---|
| [x] | S-01 | Public leaderboard | Ranked list of people, tokens and value | Rank | 11-02 asked for: "an opt-in public leaderboard is acceptable" | `a5a577b`, `ccb58a3`, `SC-035` | Entries cannot be proven |
| [x] | S-02 | Leaderboard before joining | See the board and your place before opting in | Rank | 12-11 asked for | `300f1db`, `SC-035` | Overrides OU-BOARD-001 |
| [x] | S-03 | Field of squares | One square per person, in columns of totals | Rank | 11-30 liked | `ccb58a3` |  |
| [~] | S-04 | Own rank pinned row | Your row stays visible on scroll | Rank | 12-01 liked | `P1201` | Missing from catalog and WB |
| [ ] | S-05 | To pass | Number for the gap to the next person | Rank | no verdict | app, no commit named |  |
| [ ] | S-06 | Active days and Last active columns | Two extra columns on the board | Rank | 12-11 asked for | `SC-037` |  |
| [x] | S-07 | Own rank anywhere | Your rank shows outside the top 100 | Rank | 11-12 asked for: "at any point see his status" | `704c3da` |  |
| [x] | S-08 | Public profiles | Web page per person with charts and rank | Rank, web | 11-12 asked for | `a1197a9`, `WB-16` |  |
| [ ] | S-09 | Tool filters and weekly rankings | Filter the board by tool and week | Rank | no verdict | doc only |  |
| [ ] | S-10 | Leaderboard hooks | Extra stats beside the rank | Rank | 11-29 asked for: "cool stats and everything that will hook the user" | partly in docs | Eighteen-panel build overdid it (X-09) |
| [~] | S-11 | Friends and Leagues | Private groups compare, one tile per active day | Rank | 12-11 bulk: "All these ideas are very interesting" | `WB-28`, `P12-12` | Needs a league service (`SC-039`) |
| [~] | S-12 | Capacity Weather | You against your usual, then others | Accounts, Rank averages | 12-12 liked: "most excited" | `WB-29`, `P12-12`, `SC-041` | 12-17: personal half is Ghost badge; community thresholds in SC-041 |
| [ ] | S-13 | Peer pulse check | One click asks the community weather | Rank? | no verdict | alternative to `WB-29` |  |
| [ ] | S-14 | Provider reliability map | Provider health from reports | Rank? | no verdict | alternative to `WB-29` | Cannot prove a provider change |
| [ ] | S-15 | Group rankings | Rank inside a group | Rank | no verdict | League in docs | Seen in a competitor |
| [ ] | S-16 | Upload every tool | Public totals include every enabled tool | Rank | 12-11 asked for | `SC-037` |  |
| [ ] | S-17 | GitHub-linked verified login | Verified login, not verified usage | Rank | no verdict | `SC-033` | Logs can change |
| [ ] | S-18 | Abuse-resistant board | No free text, strict schemas, rate limits | Rank | 11-07 asked for: "no design that invites malicious activity" | doc only |  |

## Share

How do I show a picture to others?

| Done | ID | Idea | What the user sees | Where it lives | Owner verdict | Status | Open conflict |
|---|---|---|---|---|---|---|---|
| [ ] | P-02 | One print per feature | 1080 x 1920 card from any picture | Any picture, Share | 12-12 asked for: "One thing for everything, one thing for each feature" | `SC-040`, chat | OU-SHARE-001 to 010 limit fields |
| [ ] | SH-01 | Live "Right now" card | Tightest limits now, one number | Accounts, Share | no verdict (rule P-02) | `SC-040`, chat |  |
| [ ] | SH-02 | Ghost brackets card | Usual against now on one limit | Accounts, Share | no verdict (rule P-02) | `SC-040`, chat |  |
| [ ] | SH-03 | Race split-lane card | Two slices race in split lanes | Overview, Share | no verdict (rule P-02) | `SC-040`, chat | Race has no spec (N-02) |
| [ ] | SH-04 | Weather drain-curves card | Drain curves of your plan today | Accounts, Share | no verdict (rule P-02) | `SC-040`, chat | Needs the Weather consent model |
| [ ] | SH-05 | Replay frames card | Frames from a replayed week | Overview, Share | no verdict (rule P-02) | `SC-040`, chat |  |
| [ ] | SH-06 | Planner Gantt card | Planned work hours against limits | Accounts, Share | no verdict (rule P-02) | `SC-040`, chat |  |
| [ ] | SH-07 | Predicted cone card | Range to run out as a cone | Accounts, Share | no verdict (rule P-02) | `SC-040`, chat | SRS 1.3 excludes projections |
| [ ] | SH-08 | Coverage ribbon card | Days one account covered another | Accounts, Share | no verdict (rule P-02) | `SC-040`, chat | Must not claim saved hours |
| [ ] | SH-09 | Review receipt with one value-to-price ratio | Estimated value over plan price | Accounts, Share | no verdict (rule P-02) | `SC-040`, chat | Ratio must not advise |
| [ ] | SH-10 | Records dot-matrix plaque | Record day as a dot-matrix plaque | Overview, Share | no verdict (rule P-02) | `SC-040`, chat |  |
| [ ] | SH-11 | Fingerprint radial glyph | Radial glyph of one period | Overview, Share | no verdict (rule P-02) | `WB-27`, `SC-040` |  |
| [ ] | SH-12 | Friends 7-tile mosaic | One tile per day for one week | Rank, Share | no verdict (rule P-02) | `SC-040`, chat | Needs a league service |
| [ ] | SH-13 | Leaderboard five-neighbour slice | Five rows around your rank | Rank, Share | no verdict (rule P-02) | `SC-040`, chat | Standings stay self-reported |
| [ ] | P-05 / SH-14 | Estimated value receipt | Value, plan payments, tokens, model mix | Overview, Share | 11-12 liked: "all 3 things that are fun and bring traction" | doc only | Label as estimate, never money saved |
| [ ] | P-11 / SH-15 | Weekly and monthly recap | Digest of changes and rank movement | Overview, Rank, Share | 11-12 liked | chat only | Missing from catalog and WB |
| [ ] | SH-16 | Tray pocket card | Small card of limits from the tray | Accounts, Share | no verdict (rule P-02) | `SC-040`, chat |  |
| [ ] | P-01 / SH-17 | Story poster, 1080 x 1920 | Poster of your month | Overview, Share | 11-12 asked for: "shareable poster… like Spotify wraps" | chat only | Catalog lists Wrapped summaries only |
| [ ] | P-03 | Wrapped summaries and heatmap images | Shareable images of the period | Share dialog | no verdict | slice `S-19`, app, no commit named |  |
| [ ] | P-04 | README badge | Badge image for a GitHub README | Share dialog | no verdict | doc, app, no commit named | README render check still open |
| [ ] | P-09 | Daily card (Wordle-style glyph) | Spoiler-free glyph at each reset | Share? | no verdict | alternative in docs |  |
| [ ] | P-10 | Shareable generative identity | Unique art for each user | Share? | no verdict | alternative in docs | Art must not become identity |

## Platform and sync

Where does the app run, and how does it reach other devices?

| Done | ID | Idea | What the user sees | Where it lives | Owner verdict | Status | Open conflict |
|---|---|---|---|---|---|---|---|
| [x] | D-03 | Zero-step first run | Opens with data, no setup screens | First launch | 11-21 asked for: "watch how tokenmaxxing ccusage does" | `df8ea6b`, `SC-032` | Overrides OU-CRYPT-007 to 009 |
| [ ] | D-06 | Live clock and time-zone setting | Live clock. A setting switches UTC to Indian time | Settings | 10-22 asked for | chat only | Missing from every doc |
| [x] | D-21 | Settings as list and pane | Left list, right pane for one setting | Settings | 12-10 asked for: "List and pane" | `3d290da` | Tiles rejected (X-15) |
| [x] | D-22 | Every scanner tool on, no beta mark | All 18 tools active | Settings, Overview | 12-11 asked for: "this include gemini opencode and all other services" | `b47c31c`, `b4b2d22`, `SC-036` |  |
| [ ] | D-24 | Tray and background run | App stays in the tray and collects | Tray | no verdict | `WB-01`, not rechecked in the app |  |
| [ ] | D-26 | Monitoring health | Shows when collection is fresh or stuck | Settings? | no verdict | `WB-03` |  |
| [ ] | D-27 | Presentation mode | Hides private details during a screen share | All pages? | no verdict | `WB-04` |  |
| [ ] | D-30 | Per-tool controls, offline access, updates, removal | Settings for tool toggles and upkeep | Settings | no verdict | feature catalog |  |
| [x] | F-01 | Website mirror of the desktop | Phone or laptop shows the same usage | Web | 11-12 asked for: "Website is just for accessibility, and it syncs" | `1d5d64d`, `SC-033` |  |
| [x] | F-02 | End-to-end private sync, QR or link key | Scan a QR code on the desktop | Web, pairing | 11-26 asked for: "End-to-end encrypted" | `b3386e0`, `8c73fd1`, `SC-034` |  |
| [ ] | F-03 | GitHub-only website sign-in | One sign-in method | Web | 11-26 asked for: "GitHub only" | `SC-033` |  |
| [ ] | F-04 | Web Refresh asks the desktop | Refresh asks the linked desktop to collect | Web | 11-26 asked for | `SC-033` |  |
| [ ] | F-05 | Stale after sleep | Last reading stays with a Stale mark | Web | no verdict | `AT-109` |  |
| [ ] | F-06 | Revoke linked browsers | Remove the access of a browser | Settings? | no verdict | doc only |  |
| [ ] | F-07 | Run once, profile opens | One command opens your profile | Web and CLI | 11-25 asked for: "I want how token maxing works" | chat, some docs | Missing from catalog and WB |
| [ ] | F-08 | Background sync every 5 minutes | Runs in the background, like ccusage | CLI | 12-12 asked for: auto-update "is the crux" | needs OU-CLI-002 | OU-MON-016 stops monitoring on exit |
| [ ] | F-09 | Desktop runs the CLI automatically | No manual CLI step | Desktop | 11-13 asked for | doc only |  |
| [ ] | F-10 | ccusage runner | Bundled scanner gives local totals | Settings, scanner | 11-09 asked for: "ensure ccusage is used" | doc, app, no commit named | Version 20.1.2 needs telemetry-off flags |
| [x] | F-11 | Website beside the desktop, separate folders | Folders `website/` and `desktop/` | Repository | 11-26 asked for: "website is in separate folder, the app is in separate folder" | `673fc4a` |  |
| [x] | F-12 | Responsive: phone and desktop | One workspace on both | Web | 12-11 asked for: "optimise for both phone and desktop" | `1d5d64d`, `d641b59` |  |
| [ ] | F-14 | Linux first, Windows and macOS previews | First release on Linux | Release | 11-25 asked for: "people can report it to me" | doc only |  |
| [ ] | F-16 | Feedback path on the website | Bug-report link by the download | Web | no verdict | chat only |  |
| [ ] | F-18 | Duplicate-safe uploads | A repeat upload never doubles usage | Rank service | no verdict | doc only |  |
| [ ] | F-21 | Local-first, SQLCipher | Encrypted local store | Storage | 10-17 asked for: "Reject the unencrypted SQLite amendment" | doc only |  |
| [ ] | F-24 | Background collector after exit | Collect while the app is closed | Desktop | 11-13 asked for, via F-08 | chat only | OU-MON-016 stops monitoring on exit |
| [ ] | F-25 | Native mobile app later | Phone app after the web | Mobile | no verdict | chat only |  |

## Look and motion

How does the app look and move?

| Done | ID | Idea | What the user sees | Where it lives | Owner verdict | Status | Open conflict |
|---|---|---|---|---|---|---|---|
| [x] | V-01 | Matte gritty noir | Near-black, bone text, grain, no gloss | All pages | 11-13 asked for: "more noir gritty dark and matte and no glossy nothing" | `1b21bf2`, `396231d` |  |
| [x] | V-02 | No green accent | Bone or ink for active. Red for low quota only | All pages | 11-13 asked for: "dont use complete green" | `4b8afde` |  |
| [x] | V-03 | Tool colours | Orange for Claude, blue for Codex | All pages | 11-21 asked for: "blue for codex and orange for claude" | `a95bde8` |  |
| [x] | V-04 | Folio as the dashboard model | Dense, interactive, fun data | Overview | 11-21 asked for: "see folio is very interactive" | `8ca57b6` |  |
| [ ] | V-05 | tokenmaxxing.sh and Awwwards references | Hairline grids, period chips, ranked legend | All pages | 11-13 asked for | design doc |  |
| [x] | V-06 | Fluid motion with less scroll | Motion replaces scrolling | Overview, Scroll | 11-29 asked for: "more fluid motion design and less scroll" | `b87a01e` |  |
| [ ] | V-07 | Motion carries meaning | The same squares move between views | Overview | 11-30 liked | app, no commit named |  |
| [~] | V-08 | Scroll-triggered, motion-driven everything | Scroll drives each change of picture | Overview, Scroll | 12-11 asked for: "scroll trigger motion driven everything should be included" | design draft, `PBASE+` | No motion test in WB |
| [~] | V-09 | Generative particle motion | Particles form the data | Overview? | 12-11 liked: "generative particle motion design is also working" | `P12-12` | No motion test in WB |
| [ ] | V-10 | Springs, interruptible motion, reduced motion | A user can cancel motion | All pages | no verdict | app, no commit named |  |
| [ ] | V-11 | Bricolage Grotesque and DM Sans | Display numbers and interface text | All pages | no verdict | app, no commit named | Replaced the JetBrains Mono ask |
| [ ] | V-12 | Premium dev-tool look | Linear and Raycast craft, tabular numerals | All pages | 10-17 asked for | doc, OU-DES |  |
| [ ] | V-13 | True black dark mode | Dark theme like VS Code | All pages | 10-21 asked for | app, no commit named |  |
| [ ] | V-14 | Bigger and roundier | Larger, rounder cards | All pages | 10-21 asked for: "make stuff bigger and roundier" | app, no commit named | Matte noir uses square controls |
| [ ] | V-15 | Nav bar instead of sidebar | Top nav with symmetry | All pages | 10-21 asked for | superseded by the icon rail |  |
| [x] | V-16 | Phone reference | Dimmed-decimal hero, pastel cards, avatars | All pages | 11-13 asked for | `1b21bf2` | Replaced by squares |
| [ ] | V-17 | Cleaner means polish, not fewer charts | Every chart stays | All pages | 11-28 asked for: "i want em i just want em to be polished" | doc only |  |
| [~] | V-18 | Less cluttered, minimal but not sparse | Between `396231d` and the 18-panel build | Overview | 12-12 accepted: "I like this, we can keep it" | `PBASE+` |  |
| [ ] | V-20 | Transparency from an Instagram reel | Smooth, transparent look | All pages | 11-13 asked, then rejected | chat only | Glass rejected (X-01) |
| [ ] | V-21 | Icon rail and segmented view control | Narrow rail of page icons | All pages | no verdict | app, no commit named |  |
| [~] | V-22 | Four pages: Overview, Time, Me, Rank | Prototype page grouping | Pages | no verdict | `P12-12` | Built pages are Overview, Accounts, Rank, Settings |
| [ ] | D-07 | Understandable in 5 seconds | Users read it at once | All pages | 10-21 asked for: "make the app understandable in 5 seconds" | SRS 2.3 | A design rule, no test |
| [ ] | D-08 | Minimum text | No taglines or helper text | All pages | 10-22 asked for: "Cut taglines, helper text and secondary labels." | SRS 2.3, OU-DES-003, OU-DES-005 | 11-06 relaxed to one context line |
| [x] | D-10 | Dot-matrix hero number | Big number drawn in dots | Overview | 11-21 asked for: "make everything look cool interactive see folio" | `8ca57b6`, `b87a01e` |  |
| [x] | D-11 | Rolling digits | Numbers roll when the scope changes | Overview | 11-30 liked, via D-01 | `b87a01e` |  |
| [x] | D-14 | Hairline stat strip and stat row | Row of numbers above the chart | Overview | 11-21 liked | `8ca57b6` | SC-040 proposes four facts |
| [x] | D-15 | Square segmented controls, period chips | Sharp-edged period and scope controls | Overview | no verdict, kept | `8ca57b6`, `6fccb70` | Reverses roundier (V-14) |
| [ ] | P-15 | Token-maxxing mode | A mode that feels like tokenmaxxing | Overview? | 12-12 asked for this | chat only | Not defined. Missing from catalog and WB |
| [ ] | P-16 | Fun to use as the top quality | Playable, direct manipulation | All pages | 12-11 asked for: "fun to use is the most important part" | design rule in docs |  |

## Process rules

How do we build it?

| Done | ID | Idea | What the user sees | Where it lives | Owner verdict | Status | Open conflict |
|---|---|---|---|---|---|---|---|
| [ ] | V-19 | Ontology and abstraction first | One thing per concept, no docs needed | Design | 12-12 asked for: "Abstraction and ontology" | design draft |  |
| [ ] | V-23 | Screenshots, not artifacts | Local screenshots and short videos | Design review | 11-12 asked for: "don't give me Claude artifacts, show me screenshots" | process rule |  |
| [ ] | V-24 | Be way better than the current UI | The baseline is the floor | Design | 12-11 asked for: "You need to be way better than current UI UX" | doc only |  |
| [ ] | F-13 | Beat tokenmaxxing on UI and UX | Website looks better than the competitor | Web | 12-11 asked for: "our main goal is to be better than tokenmaxxing.sh" | chat only |  |
| [ ] | F-15 | Launch fast for feedback | Release when usable, then fix | Release | 11-26 asked for: "we launch it if any complaints we fix it" | `SC-033` |  |
| [ ] | F-17 | Domain later | Buy the domain last | Release | 11-26 asked for | doc only | Name collision unresolved |
| [~] | F-19 | Real-data prototypes | Prototypes use real log totals | Design | 12-12 asked for: "instead of synthetic u can work with actual data" | `PCALM` | Missing from catalog and WB |
| [ ] | F-22 | Autonomous building with a checklist | Slice after slice with no stop | Build | 11-12 asked for: "dont stop after commiting i authorize u to work autonomously" | doc, implementation slices |  |
| [ ] | F-23 | End-to-end tests only | Focus on end-to-end tests | Build | 11-12 asked for: "focus on only e2e tests" | doc only |  |
| [ ] | D-23 | Unavailable stays unavailable | A missing metric shows as unavailable | All pages | 12-11 asked for: "if something not available then it shouldnt crash tho" | SRS rule, app, no commit named |  |
| [ ] | N-01 | Playable prototype before app code | Owner tests a prototype before any app change | Design | 11-30 prototype approved: "yes this is cool" | project memory |  |

## Competitive analysis, December 20

What did the review of 47 projects add? [SC-049](srs-clarifications.md#sc-049-competitive-analysis-and-the-antigravity-rule) records the reasons.

| Done | ID | Idea | What the user sees | Where it lives | Owner verdict | Status | Open conflict |
|---|---|---|---|---|---|---|---|
| [ ] | CA-01 | Antigravity rule | Antigravity refresh by hand only, never on a schedule | Accounts | 12-20 Claude and Astra for the owner | Slice 3b, `SC-049` |  |
| [ ] | CA-02 | Approval wait time | How long a session waits for approval | Usage | 12-20 Claude and Astra for the owner | Slice 5c, `SC-049` | Only with reliable timestamps |
| [ ] | CA-03 | Notification snooze and test | Snooze presets and a test notification | Tray, Settings | 12-20 Claude and Astra for the owner | Slice 6b, `SC-049` |  |
| [ ] | CA-04 | Preview sample states | Low, stale, missing and sign-in states in the surface preview | Settings | 12-20 Claude and Astra for the owner | Slice 6b, `SC-049` |  |
| [ ] | CA-19 | Pace on every surface | Idle, On pace, Fast burn and the even-pace mark in the tray, widgets, bars and website | All surfaces | 12-20 owner | Slices 4, 6a, 6b, 8, `SC-049` | Each surface can hide it |
| [ ] | CA-05 | Provider plugins in a sandbox | Add a provider from one file that never sees the key | Accounts | 12-20 Claude and Astra for the owner | post-launch |  |
| [ ] | CA-06 | `openusage guard` | Exit code 0, 1 or 69 from saved readings for scripts | CLI | 12-20 Claude and Astra for the owner | post-launch | The caller decides |
| [ ] | CA-07 | ccusage update | Cline and DeepSeek Harness logs | Usage | 12-20 Claude and Astra for the owner | post-launch | Qualify the scanner separately |
| [ ] | CA-08 | Reset-credit expiry alerts | Alert 24 h and 1 h before a saved reset credit expires | Alerts | 12-20 Claude and Astra for the owner | post-launch | Needs reliable evidence |
| [ ] | CA-09 | Provider outage badge | A provider incident shows on the account | Accounts, tray | 12-20 Claude and Astra for the owner | post-launch | New network host |
| [ ] | CA-10 | Peak-hour badge | Why a window drains faster at peak hours | Accounts | 12-20 Claude and Astra for the owner | post-launch | Needs an official schedule |
| [ ] | CA-11 | `openusage schema` | JSON Schemas from the binary | CLI | 12-20 Claude and Astra for the owner | post-launch | Versioned JSON exists |
| [ ] | CA-12 | CLI key entry and completions | Key from standard input, shell completions | CLI | 12-20 Claude and Astra for the owner | post-launch | Secret writes need a CLI exception |
| [ ] | CA-13 | Cost per branch or pull request | Cost for each outcome | Usage | 12-20 Claude and Astra for the owner | post-launch | Needs estimate and spend kept apart |
| [ ] | CA-14 | Allowance change notice | A provider allowance seems to change | Accounts | 12-20 Claude and Astra for the owner | post-launch | Label it inferred |
| [ ] | CA-15 | Demo mode | Sample data without accounts | All pages | 12-20 Claude and Astra for the owner | post-launch |  |
| [ ] | CA-16 | NixOS and KDE Store | More install routes | Platform | 12-20 Claude and Astra for the owner | post-launch | Arch and AUR at launch (OU-PORT-001) |
| [ ] | CA-17 | Sync check | Read-only check of sync state across devices | Website | 12-20 Claude and Astra for the owner | post-launch | No repair writes |
| - | CA-18 | ~~Raw response capture for debugging~~ | Provider responses on disk | Settings | 12-20 Claude and Astra for the owner | rejected | Risks identifiers. Use allowlisted diagnostics |

## Rejected

What did the owner reject?

The design doc keeps the [rejected builds](design/interactive-dashboard.md#rejected-builds) table. Git history keeps each build.

| Done | ID | Idea | What the user sees | Where it lives | Owner verdict | Status | Open conflict |
|---|---|---|---|---|---|---|---|
| - | X-01 | ~~Glass or Gotham city noir~~ | Glossy glass and blur | All pages | 11-13 "its too bad i meant gritty noir with our old design" | `4b8afde` | Replaced by `1b21bf2` |
| - | X-02 | ~~Brand-green UI~~ | Green accent | All pages | 11-13 "dont use complete green" | - |  |
| - | X-03 | ~~S-03d build~~ | Stacked pastel cards | All pages | 11-13 "not usable" | - | Replaced by `1b21bf2` |
| - | X-04 | ~~S-01 simplicity pass~~ | Hid values and removed labels | Overview | 11-03 paraphrase: previous one good | - | Oct 21 dashboard preferred |
| - | X-05 | ~~S-03b reference layout~~ | Bare layout | Overview | 11-06 asked for something "very modern" | - |  |
| - | X-06 | ~~Dumbbell chart~~ | Dumbbell for a 30-day comparison | Overview | 11-22 "no need of the dumbell charts" | - | Waffle kept |
| - | X-07 | ~~First interactive build that hid empty sections~~ | Dumbed-down report | Overview | 11-22 "why did u simplify it so much" | replaced by `8ca57b6` |  |
| - | X-08 | ~~`396231d` as it stood~~ | Sparse page with long scroll | Overview | 11-29 "too sparse and like too much to scroll" | `396231d` | Look kept. Layout replaced |
| - | X-09 | ~~Eighteen-panel cockpit with levels, badges and confetti~~ | Packed panels with game marks | Overview | 11-29 "now its too cluttered and childish" | `568ef03`, `710b20a` |  |
| - | X-10 | ~~Calm one-page build~~ | One quiet page | Overview | 11-29 "have some taste" | `22d9821` | `e927068` restored the earlier build |
| - | X-11 | ~~Map ribbons with drifting squares~~ | Squares in random places | Overview, Map | 12-01 "this is looking ai slop" | - | Matrix Map replaced it |
| - | X-12 | ~~Rank that shows your own days~~ | Own days where the board belongs | Rank | 12-01 "the rank should show leaderboard na why does it show days?" | - |  |
| - | X-13 | ~~Usage page of record lists~~ | Records on their own page | Usage | 12-01 "usage page is looking useless" | - | Became the Accounts page |
| - | X-14 | ~~Account cards in Overview~~ | Cards out of place | Overview | 12-10 "this looks bad and out of place" | - | Moved to Accounts |
| - | X-15 | ~~Settings as tiles~~ | Tiles for each setting | Settings | 12-10 "this looks bad" | - | List and pane replaced it |
| - | X-16 | ~~Rank without a leaderboard~~ | A page with no board | Rank | 12-10 "this was supposed to be leaderboard" | - | Board restored |
| - | X-17 | ~~Workspace password and welcome screen~~ | Setup screens before data | First launch | 11-21 "we shouldnt have a workspace password" | `df8ea6b` | Pair of D-03 |
| - | X-18 / F-20 | ~~Backup feature~~ | A backup action | Settings? | 10-21 "i dont want to have backup" | no commit named | Backup code still exists |
| - | X-19 | ~~Sparse replay mockup as lead concept~~ | Plain replay picture | Overview | 12-11 "What image you showed looks bad than the current UI UX" | - |  |
| - | X-20 | ~~Calm prototype~~ | Cluttered and hard to use | Overview | 12-12 "too much cluttered hard to use" | `PCALM` |  |
| - | X-21 | ~~Spark prototype~~ | Big hero text, hollow squares, empty space | Overview | 12-12 "the baseline still looks better than the slop" | `PSPARK` |  |
| - | X-22 | ~~Generic AI look in the October builds~~ | Primitive look | All pages | 10-20 "why does it look so primitive" | - |  |
| - | X-23 | ~~Over-engineering (recovery checkpoint, extra options)~~ | Hidden complexity | All pages | 11-26 "dont over engineer stuff" | - |  |
| - | R-10 | ~~Subscription Replay as lead concept~~ | Replay of plan use | Accounts | 12-11 "I don't think the subscription replay clicks" | merged into `WB-24`, `WB-25` | Replay stays in `P12-12` and `WB-22` |

## Conflicts for the owner

Each item needs one owner decision.

1. Predicted usage (C-10, `WB-19`) conflicts with SRS 1.3, which excludes projections. Clarification `SC-039` allows an on-device experiment only. Clarification `SC-040` proposes a P20 to P80 range in the future zone.
2. OU-UI-001 sets three primary pages. The app has Overview, Accounts, Rank and Settings.
3. Clarification `SC-035` shows the board before joining. OU-BOARD-001 forbids contact before joining.
4. OU-MON-016 stops monitoring on exit. Background sync (F-08, F-24) needs collection after exit.
5. The owner demoted Subscription Replay (R-10). Replay still appears in prototype `P12-12` and in `WB-22`.
6. Another public project uses the name OpenUsage. The owner asked about it on 11-30. Name-bound work is on hold.
7. Clarification `SC-040` notes that OU-SHARE-001 to 010 list the approved share fields. A print for each feature needs an amendment.
8. Clarification `SC-040` notes that the workbench baseline keeps eight facts. The ontology draft keeps four.
9. Zero-step first run (D-03) overrides OU-CRYPT-007 to 009 until the owner amends the SRS (`SC-032`).
10. Prototype `P12-12` used the pages Overview, Time, Me and Rank. The ontology draft keeps the built pages. Confirm this choice.
