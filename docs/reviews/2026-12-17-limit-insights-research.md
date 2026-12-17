# Limit insights: research and trade-offs

> Dated record. December 17, 2026. Public web sources read on that date. Supports [SC-041](../srs-clarifications.md#sc-041-launch-scope-and-limit-insights). Check [implementation status](../implementation-status.md) for current facts.

## Question

The owner asked whether pace, predicted usage, Ghost Mode, personal Capacity Weather and community Capacity Weather overlap. All five start from one input: how fast a quota window is draining. They differ only in the question answered.

| Feature | Question | Example |
|---|---|---|
| Pace | How fast am I going now? | 10% per 30 minutes |
| Predicted usage (WB-19) | When will I run out? | Runs out 8:50 to 9:50 pm |
| Ghost Mode (WB-21) | Am I ahead of or behind my usual? | 62% left; usually 59% here |
| Weather, personal (WB-29) | Is today unusual for me? | Draining 2× faster than usual |
| Weather, community (WB-29) | Are others seeing this too? | 38% of Pro users see unusual drain |

## Decision

Keep three features: Predicted usage, Ghost Mode and community Weather. Pace becomes the first stage of Predicted usage. Personal Weather becomes Ghost Mode's Unusual badge. Owner approved on December 17, 2026.

## Evidence

**Demand for run-out prediction is proven.** [Claude Code Usage Monitor](https://github.com/Maciek-roboblog/Claude-Code-Usage-Monitor) takes the last hour's tokens per minute and predicts when the session runs out. It uses the 90th percentile of past sessions for custom limits. [ccburn](https://github.com/mscharley/ccburn) draws burn-up charts against the limit. Both project a single point. Neither tests whether its prediction beats plain pace, and both read local logs rather than the provider's quota percentage.

**Unusual drain is a recurring real event.** [TechCrunch, July 2025](https://techcrunch.com/2025/07/17/anthropic-tightens-usage-limits-for-claude-code-without-telling-users/): limits tightened without notice. [The Register, January 2026](https://www.theregister.com/2026/01/05/claude_devs_usage_limits/): surprise limits after a holiday bonus expired. [MacRumors, March 2026](https://www.macrumors.com/2026/03/26/claude-code-users-rapid-rate-limit-drain-bug/): rapid drain, suspected bug. [The Decoder, April 2026](https://the-decoder.com/anthropic-says-claude-codes-usage-drain-comes-down-to-peak-hour-caps-and-ballooning-contexts/): Anthropic attributed drain to tighter peak-hour limits and larger contexts. [OpenAI community](https://community.openai.com/t/codex-limits-spark-frustration-among-subscribers/1390408?page=2): similar Codex complaints. Each time, users asked whether it was only them.

**Crowd signals cry wolf when built from complaints.** [Downdetector](https://1-12b.pages.dev/help/guides/how-does-downdetector-determine-if-theres-an-incident) compares reports with a baseline for the same time of day over the past year. [The Star, November 2026](https://www.thestar.com.my/tech/tech-news/2026/11/22/when-downdetector-warns-of-an-outage-some-hear-it-crying-wolf) reports false positives: one provider's outage raises reports for healthy neighbours, because reports measure perception.

## Pros and cons

**Predicted usage**

- Pro: The most requested capability among comparable tools. OpenUsage can use the provider's own quota percentage and show an honest range.
- Con: Peak-hour limits change the drain rate by time of day, so extending recent pace can be wrong when a window crosses peak hours. The range absorbs part of this because past misses include peak-hour windows.
- Con: Coding is bursty. A 30-minute pace swings. The cone and abstention rules exist for this.
- Con: The frozen evaluation protocol needs 30 calibration and 100 evaluation windows per stratum. For a weekly limit that is over two years, so no one would see the range. SC-041 replaces it with a per-user check.

**Ghost Mode with the Unusual badge**

- Pro: Needs no server and no prediction. Answers the personal half of Weather with data already shown.
- Con: People whose work varies a lot would see the badge often. The badge needs a wide band and two consecutive readings to avoid flicker.
- Con: Peak-hour limits can make every afternoon look unusual. Comparison stays within the same window type; time-of-day comparison is left for after launch.

**Community Weather**

- Pro: The only one of the three that tells a person something their own data cannot.
- Pro: Each vote is computed from measured drain against that person's own usual, not a complaint click. This avoids the Downdetector perception problem.
- Con: Daily peak-hour limits would make the share high every afternoon. Compare the share with its own usual share for the same hour of the week, as Downdetector does, once four weeks exist.
- Con: Cold start. With few users, groups stay below the minimum. Show "Not enough reports yet".
- Con: Lower minimums (25 people, 5 in each answer) weaken anonymity compared with the earlier draft. Each person still sends one yes or no and no amounts. The owner chose this over an outside review.
- Con: Fake votes. One vote per signed-in account per group and block.

## Not adopted

- A separate Pace feature. It lives inside Predicted usage.
- Personal Weather as its own view. It is Ghost Mode's badge.
- The 100-participant hourly threshold and pre-collection outside review from the December 12 proposal.
