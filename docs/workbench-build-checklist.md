# Workbench build checklist

Owner direction: December 13, 2026. Scope: the desktop Workbench. This is the working checklist and handoff for this effort, not a revision of [SRS 3.2](SRS.md) or a claim that [WB-01–29](workbench-requirements.md) have shipped.

## Intent and build order

Make OpenUsage worth reopening every day. In the first few seconds it should tell me where to look, which capacity window is tight, and what I can do next. Make the interesting data inviting without making people decode the UI. Keep the good ideas; fix the parts that feel bolted together. Build and prove a small, coherent slice first. The product needs a reason to install (a clear, inviting workbench), a reason to return (answers about personal usage and capacity), and a reason to invite others (useful voluntary comparisons and identity). Keep the matte noir, typography, density, and measurement-driven squares as the floor.

1. **Overview / Left:** Preserve the good first page. Make the alternate square view, Ghost Mode, and Capacity Planner understandable without someone explaining the product. Give each scene a plain label and an obvious next action. The current reading comes first. Where eligible evidence exists, Ghost compares solid current squares with outline squares for the usual reading at the same point before reset. It should be understandable from the scene itself, with exact values and the sample explanation available on demand. No mandatory setup, tutorial, standalone demo, or sample data in the product. When evidence cannot establish comparability, show the actual reading without claiming a usual range. The planner shows actual short and weekly windows, margins, and scheduled resets separately, never a guarantee that a task fits.
2. **Accounts:** Redesign the left-hand account panel. Make scan order obvious: account and provider, tightest window, freshness, reset, then details and actions. Keep account selection and navigation predictable. Preserve real connection and reading states, sign-in/recovery and other existing actions. Use consistent provider identity colors, readable type and exact values on demand. An account without a reading still needs a clear explanation, not a zero.
3. **Rank:** Make the Field and Board easy to discover and compare; use motion to explain changes, not distract. Distinguish tokens, estimated value, and actual payment. Preserve missing estimates and public read versus opt-in contribution. Keep the Board useful without a value distribution. Do not simulate a rank race or history from a single snapshot.
4. **Feedback gate:** First capture and analyze both the running historical renderer and the public Tokenmaxxing experience. After independent review, show only the integrated, running Workbench and request feedback before broadening the build. Do not present isolated components, mock-ups, or sample-only features as progress. If only the fixture-backed renderer is verified, label it as such; do not call it native or released.
5. **Later, not part of this first handoff:** Keep all ten proposed additions traceable in the [feasibility handoff](workbench-feature-feasibility.md). Finish the Left/Accounts foundation first. Ghost is the preferred daily feature once real evidence supports it; Capacity Weather is the higher-upside community idea, not a launch shortcut. Its future public claims require explicit separate consent, comparable cohorts, minimum samples, privacy controls and statistical validation. An anomaly never proves provider intent or causation. Research replay, Spotify-style private summaries and shareable cards, race and deeper exploratory visualization, but do not replace a readable first slice with more effects or claim unimplemented features. Do not publish a card, enable hosted services, or deploy as part of this Workbench pass.

## Baseline and pass criteria

- **Owner's visual floor:** the late-November and December standalone `index.html` prototypes. Use the exact artifacts when available. They were not located in the accessible checkout, repository history or Library search in this pass. Use the documented [visual baseline](design/interactive-dashboard.md#workbench-design-baseline) at `05a1140`, plus the historical renderer commits `b87a01e` (Nov 30 Overview), `a5a577b` (Dec 1 Rank) and `ccb58a3` (Dec 11 Rank), as identified proxies. Do not describe a proxy comparison as proof against an exact HTML file.
- **Competitive bar:** See the [dated baseline comparison](reviews/2026-12-13-workbench-baseline.md). [Tokenmaxxing](https://tokenmaxxing.sh/) as identified in the repository. Inspect public home, profile and stats at desktop and narrow sizes. Learn which tasks its navigation and comparisons make easy; record both strengths and blind spots. Capture the actual running pages, or explicitly label the capture as a fetched public snapshot if live navigation is blocked. Do not copy it or assert broad superiority without a measured task comparison.
- **Tasks to compare:** (1) find the tightest reading and its reset; (2) understand what Ghost can and cannot tell you; (3) check what happens before a planned work block ends; (4) choose an account and inspect its windows; (5) move between Rank Field and Board and distinguish an unknown estimate from zero.
- **Visual gate:** Use a consistent grid, type, terms, provider colors, and screen hierarchy. Preserve useful density; remove competing labels and controls. Charts should be intuitive, interactive, and enjoyable. Use animation when it communicates change or guides attention, and avoid scroll hijacking. Do not add Three.js or any other dependency unless it improves the task and still meets readability, performance, and accessibility checks.
- **Evidence gate:** Capture before/after at fixed viewport, time, theme, and identical fixtures, including narrow widths, dark/light and reduced motion. Exercise keyboard, focus, touch-sized targets, loading, empty, stale, error, and dense states. Verify actual clicks and data, not screenshots alone. Check whether the first action takes fewer steps, whether text is readable, whether any visible screen overflows, and whether the revised UI supports the same useful outcomes. Preserve accessible alternatives to motion and avoid reliance on color alone. Record passes, failures, and unverified items separately. Use synthetic homes/data for cloud testing, not real accounts or background collection.
- **Data gate:** No invented quota, historical averages, missing values, comparisons, or rank movement. A Ghost overlay requires evidence that observations are comparable under the requirements. A clearly labeled teaching example is not a live result.

## Team and checkpoint rules

| Role | Responsibility |
|---|---|
| Overview implementer | Left views, daily comprehension, work-block interaction |
| Accounts implementer | Selected account and left panel, account interactions |
| Rank implementer | Field/Board clarity and comparison |
| Fourth agent: independent coordinator and quality reviewer | Read the product docs and newest owner direction first; brief the three implementers; challenge drift and check design/behavior against this checklist and the baseline. File evidence-backed gaps and recheck fixes. Do not approve an implementation based on its own description or use the reviewer as a second implementer. |
| Feature specialist | Read-only feasibility for all ten additions. For each, identify the minimum real inputs, limitations, consent, likely implementation path, and a proof gate. Send recommendations directly to responsible implementers. Do not implement features, produce standalone demos, or present screenshots to the owner. They see the integrated app only. |

Use Astra 6.3 persistent reasoning for the parallel review/implementation streams when available. Coordinate shared interfaces directly; keep edits separated and integrate only after independent review. Helpers can take bounded independent tasks within available capacity; no unmanaged background loop. Work in a dedicated branch, make small meaningful commits after review, and push substantial validated checkpoints on the agreed roughly one- to three-hour cadence when there are changes and the correct GitHub account has write access. No force-push, push to main, deployment or release as a side effect. If remote access blocks a push, keep clean local checkpoints and state the blocker. The owner asked for a progress check every 30 minutes while implementation is active; report material changes and actual integrated screenshots, not isolated components or repeated no-change messages.

For each checkpoint write the date/commit, implemented items, test command and result, baseline evidence, known gaps, next action and current push state. Use [implementation status](implementation-status.md) for product facts and [acceptance traceability](acceptance-traceability.md) for formal acceptance. Keep fixtures, raw screenshots and any private handoff details outside tracked source unless explicitly reviewed for publication.

## Product decisions to revisit later

- Do not change release scope or design the website as part of this pass. The eventual web experience should share visualization rules and approved data; native controls stay in the desktop app.
- Treat the two similarly named OpenUsage products as a naming decision before launch, not permission to rename the repository today.
- Motion is a means: use interruptible, linked transitions and timeline scrubbing only where they make the relationship clearer. Keep the same task possible without motion. Do not force configuration to get daily value.

## Progress

| Item | State | Evidence or next action |
|---|---|---|
| Full clone and initial repository survey | Done | `ed8b6a3`; 1,112 tracked paths. Found existing CI, Rank and private-sync gaps. |
| Scope, owner requirements and review ownership | Done | This checklist; five streams assigned with an independent quality reviewer. |
| Baseline collection | Captured | Ran the `05a1140` renderer and captured public Tokenmaxxing pages; [observations and limits](reviews/2026-12-13-workbench-baseline.md). |
| Accounts and shared Capacity Planner | Local candidate | `c8649d4`: limiting-window cues, saved age, history inspection and shared schedule-only planner. Native/provider acceptance and independent focus review remain open. |
| Overview / Left | Local candidate | `7294fd6`: visible scene controls, exact selected windows, reset timing, aligned comparison and shared planner. A live Ghost comparison is not implemented. |
| Rank | Local candidate | `d68fce3`: linked distribution and Board, local Find, both amount columns and null/zero semantics. Suite and independent check still in progress. |
| Owner preview and feedback | Pending | Launch the verified slice and pause before extras. |
| GitHub checkpoint | Local branch only | `workbench-refinement`; connected GitHub identity has read but not write access. |
