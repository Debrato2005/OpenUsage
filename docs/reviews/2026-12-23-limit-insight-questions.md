# Three limit insight questions, 23 December 2026

The owner asked what competitors do and for a debate between Opus 5.6 (extra high) and Astra (medium). Each answered alone first, then read the other's answer and the replay below. The decision is in [SC-058](../srs-clarifications.md#sc-058-pace-period-one-prediction-and-weather-votes).

## What competitors do

Read from source, except where marked.

| Tool | Weekly pace after a gap | History against pace | Unusual use |
|---|---|---|---|
| [CodexBar](https://github.com/steipete/CodexBar/tree/3320fb53470de6536691c42612e14e74c1181d38) | Shown. Average since the window began. | From three past weeks on, history replaces the pace in both directions (`HistoricalUsagePace.swift`, Codex weekly). One statement. | Not flagged |
| [OpenUsage for macOS](https://github.com/robinebers/openusage/tree/c36bce4a1aedcc653fc05c0df09b2ec10f034373) | Shown. Average since the window began. | Pace only | Unused quota near the reset is a separate notice |
| [limitcast](https://www.npmjs.com/package/limitcast/v/0.26.4) 0.26.4 | Shown. Last full day, idle time included, no gap check. | Pace only | Not flagged |
| [tokensleft](https://github.com/tokensleft/tokensleft/tree/c8d9987c9c7eb9c1a49568a2b53e38ab8801239d) | Shown. Average since the window began. | Pace only | Not flagged |
| [Runway](https://github.com/s3ntin3l8/runway-ai-usage-tracker/tree/a97c2da5803243ccc36fd6cb072a88c3df99ad4a) | Median slope. Hidden for few or coarse readings. | One trend line | High use only |
| [TokenNibbler](https://tokennibbler.com/docs/use/alerts) (documentation only) | Not checked | Not checked | At least twice as fast as usual only |

No tool found asks people for a yes or no on unusual use. The search was short.

## Replay of disagreements

Synthetic people with 10 to 30 past windows each. Pace, gaps and the OU-INS-002 qualification follow the code and SC-058. "History" is what most past windows predict from today's reading. A tie leaves the pace in charge. The script and its output are kept outside Git in `.tools/limit-insight-replay/`.

How often history was right when the two disagreed, with the number of readings:

| Current window against past windows | Pace runs out, history lasts | Pace lasts, history runs out |
|---|---:|---:|
| Week, usual | 88% (149) | 99% (87) |
| Week, amounts vary | 94% (52) | 91% (33) |
| Week, half or double the amount | 95% (44) | 50% (4) |
| Week, changed to steady use | 2% (210) | 26% (42) |
| Week, changed to another routine | 0% (37) | 75% (16) |
| 5 hours, usual | 72% (203) | 94% (35) |
| 5 hours, amounts vary | 82% (67) | 100% (13) |
| 5 hours, half or double the amount | 93% (61) | 17% (6) |
| 5 hours, changed to steady use | 2% (570) | 33% (9) |
| 5 hours, changed to another routine | 58% (142) | 75% (4) |

Missed run-outs and false alarms, over all readings with a qualified history:

| Case | Pace | History | Warn if either runs out |
|---|---:|---:|---:|
| Week, usual | 16% / 67% | 11% / 38% | 10% / 67% |
| Week, amounts vary | 15% / 48% | 11% / 31% | 11% / 49% |
| Week, half or double the amount | 3% / 9% | 3% / 5% | 2% / 9% |
| Week, changed to steady use | 4% / 1% | 21% / 8% | 3% / 9% |
| Week, changed to another routine | 27% / 20% | 29% / 21% | 26% / 21% |
| 5 hours, usual | 5% / 61% | 6% / 36% | 4% / 61% |
| 5 hours, amounts vary | 4% / 34% | 4% / 24% | 3% / 34% |
| 5 hours, half or double the amount | 1% / 9% | 2% / 5% | 1% / 9% |
| 5 hours, changed to steady use | 1% / 1% | 29% / 1% | 1% / 2% |
| 5 hours, changed to another routine | 21% / 45% | 26% / 25% | 20% / 45% |

The routines are invented, readings from one window are not independent, and nobody knows how often a real routine changes. Several cells hold few readings. The first run counted ties as lasting and mixed the two kinds of changed routine. The debaters found both, and these tables have the corrections.

## Result

Both chose the same rule. Astra moved from pace always, Opus from history always. History may add a warning and never removes one. The cost is that false alarms stay as frequent as with the pace alone.
