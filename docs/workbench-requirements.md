# Workbench and website requirements

December 12, 2026 · Draft for owner review against [SRS 3.2](SRS.md). The WB identifiers belong to this draft. [SC-038](srs-clarifications.md#sc-038-workbench-and-website-scope) lists the decisions that would change the baseline. No new feature or acceptance result is claimed.

## Product decision

Keep the workbench. A developer should be able to check the limit that matters, protect time for a later review and see when capacity actually returns, all without leaving the editor. Make the website the easiest place to review history across devices. Both must work for someone who never joins Rank.

A terminal-free day should look like this.

1. Install the app and open local history. Connect a supported provider to see remaining quota. Linking a browser is optional.
2. Before starting a refactor, check both the short and weekly limits from the tray. Set aside a personal margin for the evening review.
3. Close the window. Receive one warning when the margin is reached. Reopen the relevant reading directly from the notification.
4. Check the last synced summary on a phone. A sleeping laptop leaves a visible observation time and stale state. It cannot answer a new request.
5. Get a notification when fresh readings show all watched limits above the chosen margins again. Inspect the change over the work period without collecting the task text.

## Capability map

| Area | User decision | Depends on |
|---|---|---|
| local-monitor | Is the app collecting, and can I trust this reading? | Existing scheduler, evidence and local storage |
| capacity | How much of each limit can I use before reaching my margin? | local-monitor and qualified quota readings |
| review | What changed during my work, and where are the gaps? | local-monitor and retained observations |
| web | What did each linked machine last report? | local-monitor and private sync |
| experiments | How often did comparable work fit, and can a range predict exhaustion? | capacity, review and separate validation |

**First** is the recommended launch priority. **Next** can ship independently later. **Research** stays outside the release commitment. **Baseline** identifies an existing obligation, including ones still unbuilt. **Addition** requires owner adoption. See [release dependencies](implementation-slices.md#workbench-priorities-for-review).

## Local monitor

- **WB-01 · First · Baseline.** Minimize to tray keeps the same monitor running. Start at login is optional and initially off. Opening another window must not start a second collection cycle. Quit stops collection, scans and uploads. OU-UI-008/021/022/024, OU-MON-013–017.
- **WB-02 · First · Addition.** Offer an optional system shortcut to open the same compact account view as the tray. Show the lowest remaining window with its state, then each applicable limit separately. If registration fails, keep the tray and keyboard navigation usable.
- **WB-03 · First · Addition.** Show the last successful collection and the current reason a source is waiting, such as pause, offline, cooldown or sign-in required. Open the applicable recovery action. Refresh respects existing limits. A healthy tool remains usable when another fails.
- **WB-04 · First · Addition.** Offer a presentation mode. Hide account identifiers, project names and amounts in the tray, window previews and notifications. Keep collection unchanged. Where the OS cannot protect previews, hide the sensitive content in the window itself. This is display privacy only.

## Capacity

- **WB-05 · First · Addition.** Set a personal reserve per account and limit window. Show the signed difference between remaining quota and the reserve in percentage points. The provider limit never changes. No automatic switching, routing or blocking.
- **WB-06 · First · Addition.** Warn once when a fresh reading crosses down to the reserve. Respect quiet hours and dismissal. Combine a simultaneous standard threshold warning for the same window into one delivery without losing the event history.
- **WB-07 · First · Addition.** Let the user request a one-time notification when every selected window is above its reserve again. A weekly limit can keep the watch waiting after a short window resets. Missing or stale windows prevent delivery. Let the user cancel at any time.
- **WB-08 · First · Addition.** Before a work block, show each applicable window, its margin and any scheduled reset that falls inside the selected time range. Identify margins already reached. A future reset contributes no capacity. Never promise that the task will fit.
- **WB-09 · Next · Addition.** Compare user-selected alternatives side by side. Align only compatible limits under OU-UI-004. Show each source's age and constraints. Never rank unlike percentages as interchangeable work or recommend a provider whose capacity is unknown.

**Example.** With 42% remaining in a five-hour window and a 20% reserve, the margin is 22 points. With 8% remaining in the weekly window and a 10% reserve, the weekly margin is −2 points. Show both. A five-hour reset cannot clear the weekly warning.

## Review

- **WB-10 · First · Addition.** Bookmark the start and end of a work block without capturing a prompt or repository. Show observed quota movement by window and local usage in separate sections. Overlapping work can affect the account. Show actual sample times and omit unsupported attribution.
- **WB-11 · Next · Addition.** Replay changes since a bookmark or the previous visit. Separate usage changes, confirmed resets and missing observations. A retained total after a source disappears remains marked. Never draw a continuous line across missing evidence.
- **WB-12 · Next · Addition.** Open a breakdown of a jump in local usage by tool, then by the model, project or session actually recorded. Show which rows lack dates, prices or reliable deduplication. Keep an unknown contribution separate from measured zero.
- **WB-13 · Next · Addition.** Before renewal, offer a review of recorded active days, observed limit events, uncovered days and the user-entered plan price for the same interval. Reuse the one renewal reminder. Missing coverage cannot imply an unused plan. Never infer payments, savings or a cancellation recommendation.
- **WB-14 · Next · Addition.** Show a private weekly review of readings at or below the reserve, reserve crossings and confirmed recoveries. Name the sample count and gaps. Do not convert samples into hours of lost productivity or reward high consumption.

## Web

- **WB-15 · First · Baseline.** Link with the desktop QR code or link after explicit private consent. Show the approved summaries on phone and laptop, with device selection, observation time and last successful sync. Refresh reports ran, deferred or not received. Switching devices must never add their quotas. OU-SYNC-001–020, OU-WEB-001–008.
- **WB-16 · First · Baseline.** Anyone may browse public standings under SC-035. Joining, publishing a profile and linking the private dashboard are independent choices. Preserve missing estimates on the Board even when the value chart has no eligible entries. OU-BOARD-007/008/012–014.
- **WB-17 · Next · Addition.** Compare two selected periods for the same device, source and zone. Show the absolute change and coverage alongside each total. Suppress percentage change when the earlier value is zero or either period is incomplete. Use only approved snapshot fields.

## Experiments

- **WB-18 · Research · Addition.** Compare a proposed work duration with past blocks of the same duration, account, limit and plan. Show a count of comparable blocks whose eligible samples all stayed above today's chosen reserve, the denominator and exclusions. Never classify tasks by reading prompts. A historical frequency cannot guarantee completion.
- **WB-19 · Research · Addition.** Evaluate a range for time to exhaustion, separately for each supported window. Hide it when data are sparse, the pace changes abruptly, the reset comes first or the estimate fails validation. Keep forecasts out of notifications, account selection and provider measurements. Section 1.3 requires owner resolution before product use.

## Success criteria

A developer with one linked provider can check both limits, set a reserve and dismiss a warning without visiting the website. A logs-only user still gets useful history. A browser can show the last permitted summary while the desktop is asleep. Each scenario must pass the [acceptance cases](acceptance-traceability.md#workbench-acceptance-proposal) before its feature is claimed.

[Source eligibility](provider-capabilities.md#workbench-inputs-for-review) · [Calculations](data-contracts.md#workbench-derivations-for-review) · [Lifecycle](architecture.md#workbench-lifecycle-for-review) · [Interaction](design/interactive-dashboard.md#workbench-interactions-for-review) · [Privacy](security-and-privacy.md#workbench-privacy-for-review)
