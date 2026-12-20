# Workbench and website requirements

December 12, 2026 · Draft for owner review against [SRS 3.2](SRS.md). The WB identifiers belong to this draft. [SC-038](srs-clarifications.md#sc-038-workbench-and-website-scope) records the original proposal. The release scope below supersedes its timing. No new feature or acceptance result is claimed.

See the [full feature catalog](feature-catalog.md) for existing capabilities, all 29 requirements by name and the disposition of earlier ideas.

## Product decision

Build the workbench and companion website together for one release. The desktop sets the interaction standard. The daily reason to open it is to see which limit is tight, how today compares with a normal day and when capacity actually returns. The website should offer the same visual interactions for approved synced data. Both must work for someone who never joins Rank.

The [ten additions](#playful-workbench) extend WB-01–19. Live Workbench and Ghost Mode form the everyday view. All ten features belong to the same release. Keep the current interface as the [minimum design standard](design/interactive-dashboard.md#workbench-design-baseline). [SC-039](srs-clarifications.md#sc-039-playful-workbench-and-community-scope) distinguishes design direction from permission to build or collect data.

A terminal-free day should look like this.

1. Install the app and open local history. Connect a supported provider to see remaining quota. Linking a browser is optional.
2. Before starting a refactor, check both the short and weekly limits. The historical comparison appears when enough readings exist. A personal margin for the evening review is optional.
3. Close the window to the tray. If a margin is set, receive one warning when it is reached. Reopen the relevant reading directly from the notification.
4. Check the last synced summary on a phone. A sleeping laptop leaves a visible observation time and stale state. It cannot answer a new request.
5. Get a notification when fresh readings show all watched limits above the chosen margins again. Inspect the change over the work period without collecting the task text.

## Capability map

| Area | User decision | Depends on |
|---|---|---|
| local-monitor | Is the app collecting, and can I trust this reading? | Existing scheduler, evidence and local storage |
| capacity | How much of each limit can I use before reaching my margin? | local-monitor and qualified quota readings |
| review | What changed during my work, and where are the gaps? | local-monitor and retained observations |
| personal history | What is typical for me, and what stands out? | review and comparable readings for each measure |
| community | What do friends or comparable participants see? | Separate permissions and service decisions for each use |
| web | What did each linked machine last report? | local-monitor and private sync |
| planning | How often did comparable work fit, and can a range predict exhaustion? | capacity, review and separate validation |

WB-01–29 share one proposed release and one acceptance decision. **Baseline** identifies existing obligations. Additions that need a specification change stay explicit in [SC-039](srs-clarifications.md#sc-039-playful-workbench-and-community-scope). A failed gate blocks the release until resolved or the owner changes scope. See the [coordinated build](implementation-slices.md#workbench-priorities-for-review).

## Local monitor

- **WB-01 · Baseline.** Support widget, panel, tray and icon-only use from setup through recovery and export under OU-PORT-004–006. Minimize to tray keeps the same monitor running. Start at login is optional and initially off. Opening another window must not start a second collection cycle. Quit stops collection, scans and uploads. OU-UI-008/021/022/024, OU-MON-013–017.
- **WB-02 · Addition.** Offer an optional system shortcut to open the same compact account view as the tray. Show the lowest remaining window with its state, then each applicable limit separately. If registration fails, keep the tray and keyboard navigation usable.
- **WB-03 · Addition.** Show the last successful collection and the current reason a source is waiting, such as pause, offline, cooldown or sign-in required. Open the applicable recovery action. Refresh respects existing limits. A healthy tool remains usable when another fails.
- **WB-04 · Addition.** Offer a presentation mode. Hide account identifiers, project names and amounts in widgets, panel items, the tray, window previews and notifications. Keep collection unchanged. Where the OS cannot protect previews, hide the sensitive content in the window itself. This is display privacy only.

## Capacity

- **WB-05 · Addition.** Set a personal reserve per account and limit window. Show the signed difference between remaining quota and the reserve in percentage points. The provider limit never changes. No automatic switching, routing or blocking.
- **WB-06 · Addition.** Warn once when a fresh reading crosses down to the reserve. Respect quiet hours and dismissal. Combine a simultaneous standard threshold warning for the same window into one delivery without losing the event history.
- **WB-07 · Addition.** Let the user request a one-time notification when every selected window is above its reserve again. A weekly limit can keep the watch waiting after a short window resets. Missing or stale windows prevent delivery. Let the user cancel at any time.
- **WB-08 · Addition.** Before a work block, show each applicable window, its margin and any scheduled reset that falls inside the selected time range. Identify margins already reached. A future reset contributes no capacity. Never promise that the task will fit.
- **WB-09 · Addition.** Compare user-selected alternatives side by side. Align only compatible limits under OU-UI-004. Show each source's age and constraints. Never rank unlike percentages as interchangeable work or recommend a provider whose capacity is unknown.

**Example.** With 42% remaining in a five-hour window and a 20% reserve, the margin is 22 points. With 8% remaining in the weekly window and a 10% reserve, the weekly margin is −2 points. Show both. A five-hour reset cannot clear the weekly warning.

## Review

- **WB-10 · Addition.** Bookmark the start and end of a work block without capturing a prompt or repository. Show observed quota movement by window and local usage in separate sections. Overlapping work can affect the account. Show actual sample times and omit unsupported attribution.
- **WB-11 · Addition.** Replay changes since a bookmark or the previous visit. Separate usage changes, confirmed resets and missing observations. A retained total after a source disappears remains marked. Never draw a continuous line across missing evidence.
- **WB-12 · Addition.** Open a breakdown of a jump in local usage by tool, then by the model, project or session actually recorded. Show which rows lack dates, prices or reliable deduplication. Keep an unknown contribution separate from measured zero.
- **WB-13 · Addition.** Before renewal, offer a review of recorded active days, observed limit events, uncovered days and the user-entered plan price for the same interval. Reuse the one renewal reminder. Missing coverage cannot imply an unused plan. Never infer payments, savings or a cancellation recommendation.
- **WB-14 · Addition.** Show a private weekly review of readings at or below the reserve, reserve crossings and confirmed recoveries. Name the sample count and gaps. Do not convert samples into hours of lost productivity or reward high consumption.

## Web

- **WB-15 · Baseline.** Link with the desktop QR code or link after explicit private consent. Show the approved summaries on phone and laptop, with device selection, observation time and last successful sync. Refresh reports ran, deferred or not received. Switching devices must never add their quotas. OU-SYNC-001–020, OU-WEB-001–008.
- **WB-16 · Baseline.** Anyone may browse public standings under SC-035. Joining, publishing a profile and linking the private dashboard are independent choices. Preserve missing estimates on the Board even when the value chart has no eligible entries. OU-BOARD-007/008/012–014.
- **WB-17 · Addition.** Compare two selected periods for the same device, source and zone. Show the absolute change and coverage alongside each total. Suppress percentage change when the earlier value is zero or either period is incomplete. Use only approved snapshot fields.

## Historical comparisons and forecasts

- **WB-18 · Addition.** Compare a proposed work duration with past blocks of the same duration, account, limit and plan. Show a count of comparable blocks whose eligible samples all stayed above today's chosen reserve, the denominator and exclusions. Never classify tasks by reading prompts. A historical frequency cannot guarantee completion.
- **WB-19 · Addition.** Show when each limit will run out, from the person's own readings on the device. Start with a pace line, then show a range once past windows prove it beats pace. Hide it on gaps or abrupt changes. Keep it out of notifications, account choice and provider readings. [SC-041](srs-clarifications.md#sc-041-launch-scope-and-limit-insights) sets the rules.

## Playful workbench

These are proposed product requirements. The current desktop already has moving squares, session timelines, saved records and share images. Extend them in place. No additional primary page, mandatory setup, daily check-in or second sign-in is needed for the personal features.

### Use it every day

- **WB-20 · Live Workbench.** On opening Overview, show saved values immediately. On each accepted revision, move only the marks that changed. The side column keeps separate short and weekly readings in sight while the main stage explores usage. Selecting a low reading opens its window in Left. A sleeping collector leaves the last observation and its state visible.
- **WB-21 · Ghost Mode.** Give each eligible limit a quiet reference showing the usual remaining percentage at the same point in earlier windows. Make the actual value readable first. Select the reference to reveal the comparison set. Show an Unusual badge when the value stays outside the usual band, which replaces personal Capacity Weather ([SC-041](srs-clarifications.md#sc-041-launch-scope-and-limit-insights)). Keep this automatic and dismissible. A user without enough history still gets the complete current view.
- **WB-22 · Personal Replay.** Extend WB-11 with a local replay of the selected day or week. Step through observed changes, milestones, gaps and confirmed resets. Pause on a moment, open its source and return to the same frame. A replay never sends a notification or changes the live state.
- **WB-23 · Capacity Planner.** Extend WB-08 by dragging a work interval over the reset timeline. Show the scheduled boundaries inside that interval and the current margins for each limit. An optional comparison opens corresponding past intervals. Keep unknowns visible. WB-18/19 require validation in the same release.

### Decide what to keep

- **WB-24 · Subscription Coverage.** Show when both selected subscriptions, only one, or neither cleared their respective reserves. Count unknown checks separately. Temporarily hide a plan to highlight observations where it alone cleared its limits. Preserve the original usage of the other plan. Restore both in one action.
- **WB-25 · Subscription Review.** Extend WB-13/14 with a renewal view. Bring together the entered price and billing period, recorded activity, confirmed limits and the coverage contribution of each plan. Open any finding in Replay. A user with one plan still gets a useful review. No automatic keep, downgrade or cancel verdict.

### Make progress personal

- **WB-26 · Personal Records.** Extend the existing active days, streak and busiest day records with a timeline of firsts and personal bests. On reaching a milestone, briefly assemble its date or count from the existing squares. Select it to revisit the underlying days. Recalculate after corrections. Give no points for consuming more tokens.
- **WB-27 · Usage Fingerprint.** Turn the selected period into a repeatable piece of generative art. Arrange daily columns in a circle. Activity sets the length of each spoke and tool shares determine the bands. Select a column to unfold that day on the stage. Offer a local, redacted preview in Share. Saving or publishing always requires a separate action.

### Optional community features

- **WB-28 · Friends and Leagues.** Let a user accept an invitation to compare a week with friends. Members share the same numbers as public Rank, visible only to the group: weekly tokens, estimated value and one tile per active day. Standings reset each UTC week. Joining never requires a public profile. A private group requires its own membership, visibility, reporting and departure controls ([SC-041](srs-clarifications.md#sc-041-launch-scope-and-limit-insights)).
- **WB-29 · Capacity Weather.** Answer “Are others seeing this too?” An opted-in desktop sends one yes or no per three-hour block: whether Ghost Mode marks its drain as unusual. Show the share of comparable participants answering yes once enough report, with the sample size. Never attribute a cause to the provider or imply that another user's plan will perform the same way. The personal half is Ghost Mode's Unusual badge ([SC-041](srs-clarifications.md#sc-041-launch-scope-and-limit-insights)).

### Rules for play

Opt-in describes a user's choice. All community features must be ready at launch.

The reward is discovering a pattern. A person can see a milestone, open the day behind it and turn the week into a picture. Each step is optional. Preserve the existing public ranking metrics. Keep quota, price and rank separate from personal milestones. Avoid daily chores, points for spending, punitive streak resets, forced sharing and interruption during work. All functional views remain available with motion disabled.

## Success criteria

A developer with one linked provider can check both limits, set a reserve and dismiss a warning without visiting the website. A logs-only user still gets useful history. A browser can show the last permitted summary while the desktop is asleep. The complete build must pass all [acceptance cases](acceptance-traceability.md#workbench-acceptance-proposal) and the [design comparison](design/interactive-dashboard.md#how-to-judge-an-improvement) together.

[Source eligibility](provider-capabilities.md#workbench-inputs-for-review) · [Calculations](data-contracts.md#workbench-derivations-for-review) · [Lifecycle](architecture.md#workbench-lifecycle-for-review) · [Interaction](design/interactive-dashboard.md#workbench-interactions-for-review) · [Privacy](security-and-privacy.md#workbench-privacy-for-review)
