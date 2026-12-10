# Web workspace requirements

Date: November 26, 2026. Scope: the owner's answers in this session, the current repository documents, and selected tokenmaxxing source files at commit [`a2d37f8`](https://github.com/851-labs/tokenmaxxing/tree/a2d37f8a9c2e623302b2354169af349812d554c5), read through the GitHub API. No tool was installed or run. No credential, browser profile, or real log was read.

This record supports [SC-033](../srs-clarifications.md#sc-033-website-workspace-in-the-first-release) and [SRS baseline 3.2](../SRS.md). It is a dated record, not an instruction.

## The requirement

The owner wants two workspaces for one user.

1. The Linux desktop app collects usage and quota, as it does today.
2. The website shows the same numbers on a phone or a laptop, after each sync.
3. Refresh on the website asks the running desktop to collect now.
4. The public leaderboard and a public profile page are separate, opt-in choices.

The finish line is one journey (AT-109). A user installs on a clean Ubuntu machine, links a phone browser, and adds usage. The user then presses Refresh and sees both screens show the same exact values. After the laptop sleeps, the phone marks the data Stale. After revocation, the phone loses access.

## How tokenmaxxing works

| Step | What happens | Source |
|---|---|---|
| Run once | `tokenmaxxing bootstrap` signs in, syncs, asks "Install automatic sync?" with Yes as the default, and opens the user's profile page | [bootstrap.ts](https://github.com/851-labs/tokenmaxxing/blob/a2d37f8a9c2e623302b2354169af349812d554c5/apps/cli/src/commands/bootstrap.ts) |
| Sign in | A device-code flow. The CLI gets a secret device code and a short user code. The signed-in user approves the code in the browser. The CLI polls every 2 seconds, and the request expires after 10 minutes. The CLI token does not expire | [clilogin/service.ts](https://github.com/851-labs/tokenmaxxing/blob/a2d37f8a9c2e623302b2354169af349812d554c5/apps/api/src/clilogin/service.ts) |
| Web account | GitHub or Google OAuth | [oauth/registry.ts](https://github.com/851-labs/tokenmaxxing/blob/a2d37f8a9c2e623302b2354169af349812d554c5/apps/api/src/oauth/registry.ts) |
| Device name | The CLI sends the machine hostname as the device name | [login.ts](https://github.com/851-labs/tokenmaxxing/blob/a2d37f8a9c2e623302b2354169af349812d554c5/apps/cli/src/commands/login.ts) |
| Keep syncing | A systemd, launchd, or Windows Task Scheduler job runs every 5 minutes. A source with unchanged logs is skipped. A slow source waits ten times its last run time. A full reconcile runs every 6 hours | [service.ts](https://github.com/851-labs/tokenmaxxing/blob/a2d37f8a9c2e623302b2354169af349812d554c5/apps/cli/src/commands/service.ts), [cadence.ts](https://github.com/851-labs/tokenmaxxing/blob/a2d37f8a9c2e623302b2354169af349812d554c5/apps/cli/src/ccusage/cadence.ts) |
| See it anywhere | The website loads a public profile at `/<login>`. A signed-in Settings page lists devices with their last sync time and a Delete control | [$user/route.tsx](https://github.com/851-labs/tokenmaxxing/blob/a2d37f8a9c2e623302b2354169af349812d554c5/apps/www/src/routes/%24user/route.tsx), [settings.tsx](https://github.com/851-labs/tokenmaxxing/blob/a2d37f8a9c2e623302b2354169af349812d554c5/apps/www/src/routes/_authed/settings.tsx) |

The [November 8 review](2026-11-08-usage-tracking-strategy.md#tokenmaxxing-findings) inspected an older commit. At that commit, the server spread unreported day tokens across models and supplied zeros for missing fields.

This review found no route that lets the website ask a machine to sync. It did not inspect every file.

## Other tools

| Tool | What it does | What it lacks for this requirement |
|---|---|---|
| ccusage | Local reports from local logs | No website, no sync, no quota |
| Tokscale | Usage history, live quotas, and an optional scheduled upload to a public service | A private phone view was not established in the [alternatives review](2026-11-08-usage-tool-alternatives.md) |
| CodexBar | Provider quotas, reset windows, and accounts in a macOS menu app and a Linux Qt app | No website or leaderboard appeared in the inspected path |

## Where OpenUsage plans to be better

These are planned claims. The private website is not built.

| Question | tokenmaxxing | OpenUsage plan |
|---|---|---|
| What did I use? | Yes, through ccusage | Yes, through the pinned ccusage and provider daily buckets |
| What do I have left? | No | Quota windows and resets. Codex works today. Claude Code quota is slice S-13 |
| Private view on a phone | No. The profile page is public | Yes. A private dashboard, separate from the public profile |
| Can the server read private data? | Yes | No. End-to-end encryption (OU-SYNC-018) |
| Refresh from the phone | No route found | Asks the running desktop, under the normal cooldown (OU-SYNC-017) |
| Public rank | Yes | Yes. Opt-in and Self-reported |
| Setup | A CLI bootstrap | The desktop app, with no terminal command (OU-SYNC-016) and no first-launch screen (SC-032) |
| Missing data | Zeros and spread estimates at the older commit | Missing is not zero (Section 3.1) |
| Device name | The hostname | Opaque identifiers only (OU-SYNC-005) |

## What exists and what is missing

Built, on synthetic Linux data: the desktop workspace, local logs for Claude Code and Codex, Codex quotas, desktop Refresh with its cooldown, the leaderboard service and client, and own rank. The [implementation status](../implementation-status.md) owns the exact scope.

Not built: the private-sync architecture decision, the encrypted snapshot contract, device and browser linking, the refresh relay, the website with its private dashboard, public profile, and install page, hosting, and the domain.

## Owner answers

| Question | Answer |
|---|---|
| When does the website ship? | In the first public download, with the leaderboard. Launch, then fix reported problems |
| What does Refresh on the website do? | It asks the linked desktop to refresh |
| What can the sync server read? | Nothing private. End-to-end encryption |
| Public profile pages? | Yes, at launch, opt-in |
| Website sign-in? | GitHub only |
| How does a browser get the key? | A QR code or a copy link from the desktop |
| Domain? | The owner buys one after the rest of the setup works |
| SRS? | Amend to baseline 3.2 now, with SC-032 |
