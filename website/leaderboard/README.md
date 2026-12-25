# Leaderboard service

The opt-in OpenUsage leaderboard (SRS Section 14A), as one Cloudflare Worker and one D1 database. The [architecture decision](../../docs/decisions/2026-11-07-leaderboard-service.md) sets every rule here. The desktop app and the CLI work fully without this service (OU-BOARD-011).

## API

| Request | Result |
|---|---|
| `POST /v1/join` with `{"githubToken", "deviceId"}` | Reads the GitHub user ID and login once, discards the GitHub token, and returns a 256-bit service token for this device. Only its SHA-256 hash is stored |
| `POST /v1/sync` with `Authorization: Bearer <token>` and `{"deviceId", "rows"}` | Replaces each row for the same device, date, tool and model (OU-BOARD-009) |
| `POST /v1/leave` with `Authorization: Bearer <token>` | Deletes the account, devices, usage rows, and moderation flags at once (OU-BOARD-010) |
| `POST /v1/leave/github` with `{"githubToken"}` and an optional service bearer | Uses fresh GitHub authorization to delete the account without another enrollment |
| `GET /v1/leaderboard?period=7d\|30d\|all&metric=tokens\|value` | The top 100 and the field, titled Self-reported (OU-BOARD-007, OU-BOARD-008) |
| `GET /v1/me/rank?period=7d\|30d\|all&metric=tokens\|value` with `Authorization: Bearer <token>` | The joined user's rank across all eligible participants, including positions beyond 100 |
| `POST /v1/profile` with `Authorization: Bearer <token>` and `{"public":true}` or `{"public":false}` | Sets the account's public profile preference and returns `{"public":<boolean>}` |
| `POST /v1/weather` with `Authorization: Bearer <token>` and `{"votes":[{"provider","plan","minutes","unusual"}]}` | Capacity Weather (WB-29, SC-041). One yes or no per group and three-hour UTC block; a later vote replaces it. At most 16 votes and 12 requests an hour. Raw votes are deleted within 24 hours |
| `GET /v1/weather?provider=&plan=&minutes=` | The current block's share, else the previous block's, only with at least 25 people and 5 in each answer, rounded to 5%. `unusual` compares it with the same 3-hour slot over 8 weeks once 4 exist, else `null`. Otherwise `{"status":"not_enough"}` |
| `GET /leaderboard` or `GET /` | Public standings with the same period and metric as the JSON API |
| `GET /leaderboard.css` | The stylesheet for the public standings |
| `GET /u/<login>` | The profile's public daily aggregates, or `404` |

The public page uses the same ranking query as the API. It offers 7 days, 30 days, and all time for both metrics. Browser reads need no sign-in. The page loads one stylesheet from its own origin and runs no scripts. The shared domain still needs routes for the page and stylesheet.

`POST /v1/leave/github` accepts exactly `{"githubToken":"..."}` after explicit client consent and fresh GitHub authorization. The numeric GitHub ID selects the account. The returned login comes from that authorization and serves only as display metadata. This route creates no user, device, or service token. It works when all local credentials are lost, at the five-device cap, and when the account is already absent.

The response contains exactly `left`, `login`, and `localTokenRevoked`, with `left: true`. An optional `Authorization: Bearer <service-token>` supplies evidence for local credential cleanup. It never authorizes departure. `localTokenRevoked` is `null` without that header. It is `true` only when that exact token hash belongs to the authorized GitHub account in the deletion transaction. An unknown, rotated, or foreign token returns `false`. A malformed header returns `401 not_joined`. A device UUID or matching login cannot prove token ownership. Clients must preserve unrelated local enrollment when this value is `false` or `null`.

Both departure routes delete the account, every device, every usage row, and every moderation flag in one transaction. Foreign-key cascades enforce the deletion. Normal departure checks its service token in that transaction. Sync checks its service token again with the row writes, including an empty sync. Revocation or rotation before the transaction returns `401 not_joined`. Reused internal user IDs cannot redirect a leave, sync, or join to another GitHub account.

A row holds only `date`, `tool`, `model`, `inputTokens`, `outputTokens`, `cacheReadTokens`, `cacheWriteTokens`, `totalTokens` and `estimatedValueMicros` (OU-BOARD-003). `totalTokens` and `estimatedValueMicros` are required. A token type that a tool does not report is absent or `null`. The service stores it as `NULL` and never reads it as zero. If all four types are present, `totalTokens` equals their sum. Otherwise `totalTokens` is at least the sum of the types that are present. Migration `0003_optional_token_types.sql` rebuilds `days` with nullable type columns and the same rule as a `CHECK`. An unknown field, a wrong type, totals that do not add up, a duplicate key, a date outside the last 400 days, an unknown tool, or a model outside lowercase letters, digits, `.`, `-` and `:` rejects the whole request. The sync endpoint accepts up to 1,000 rows and 320 KiB. The desktop prepares at most 400 rows per request.

For each user and period, `estimatedValueMicros` is `null` if any included row has no estimate. Token totals remain available. A measured zero stays `0`. Value ranks put numeric estimates before unavailable estimates, then use token totals and login to break ties.

Each public entry holds `rank`, `login`, `totalTokens`, `estimatedValueMicros`, `activeDays`, and `lastActive`. `activeDays` counts the distinct dates with eligible usage in the selected period. `lastActive` is the latest eligible usage date up to the snapshot date, over all stored rows. Hidden users and flagged dates follow the ranking rules. The public page shows both as the columns Active days and Last active.

Both rank reads also return `field`. It counts all eligible participants, not only the top 100. It bins them on the ranked metric with fixed 1-2-5 edges: 0, 1, 2, 5, 10, 20, 50, and so on, in tokens or in USD millionths. Each bin is `{"low","high","count"}` with decimal strings, and it covers low up to, but not including, high. The field runs from the first to the last non-empty bin, and the bins between them can hold a count of `"0"`. For the value metric, a participant with an unavailable estimate is not counted. The field holds no login and no per-person total. Without participants, `field` is an empty list.

`GET /v1/me/rank` uses the same device token as sync (OU-BOARD-013, OU-BOARD-014). It returns `title`, `period`, `metric`, `snapshotAt`, `totalParticipants`, `entry`, and `field`. The UTC timestamp `snapshotAt` records the request time for one database snapshot. `totalParticipants` counts all users with eligible rows for that period. `entry` has the same fields as a public entry, with the ordinal rank across all eligible participants. Its rank can exceed 100.

A joined user without eligible rows receives `entry: null`. Hidden users and users with only flagged dates receive the same response shape, without moderation details.

Both rank routes default to `period=30d&metric=tokens`. Invalid or duplicate selectors and unknown query parameters return `400 invalid_request`. Each period includes the current UTC date and excludes later dates. The 7-day and 30-day periods include the previous 6 and 29 dates. All time includes every stored date through the current date.

Ranks use distinct ordinal positions. Token ranks sort by token total, estimated value, and login. Value ranks sort by estimated value, token total, and login. Totals sort from highest to lowest. Numeric estimates precede unavailable estimates.

Logins sort in SQLite's binary order. The internal user ID breaks any remaining tie. Public and authenticated reads share this order and the same row filters.

SQLite computes integer sums and returns their decimal text before the Worker converts them to JSON numbers. A returned aggregate above 9,007,199,254,740,991 or a SQLite integer overflow returns `500 unavailable`. This preserves exact values within the JSON number contract. The v1 service API keeps its existing numeric wire format. Accepted rows and retained history can exceed those aggregate bounds. An unsafe own entry returns the same error even when it falls below the public top 100.

Rust clients must convert counts and estimated values to decimal strings before the frontend boundary (OU-NUM-004). Website adapters must do the same before frontend calculation.

The service checks the device token before the aggregate query, then checks it again within the snapshot query. Leaving or token rotation before that snapshot returns `401 not_joined`. Rank reads preserve the existing hourly counters for joins and syncs.

## Leagues

Private invite-only groups beside public Rank (WB-28, [SC-041](../../docs/srs-clarifications.md#sc-041-launch-scope-and-limit-insights)). Migration `0004_leagues.sql` adds the tables. A league keeps no copy of usage. Standings read the same rows, flags and hidden accounts as public Rank, so leaving a league or the service removes the numbers from every view at once. Members appear only by a group alias. No login, no free text and no cross-group identity leaves the service.

| Request | Result |
|---|---|
| `POST /v1/join` with an extra `"listed": false` | A league-only join. A new account stays off public Rank. An existing account keeps its choice |
| `GET` or `POST /v1/listing` with `{"listed":<boolean>}` | Reads or sets whether the account appears on public Rank |
| `GET /v1/leagues` | The viewer's leagues: `id`, `name`, `alias`, `organizer`, `members` |
| `POST /v1/leagues` with `{"name","alias"}` | Creates a league with the viewer as organizer. Five per hour, ten memberships per account |
| `GET /v1/leagues/<id>?week=YYYY-MM-DD` | One UTC week, Monday to Sunday: the current week or one of the three before it. Each member has `rank`, `alias`, `organizer`, `you`, `totalTokens`, `estimatedValueMicros`, `activeDays` and `tiles` |
| `POST /v1/leagues/<id>/invites` with `{}` | Organizer only. A one-use 128-bit code that expires in 24 hours. Twenty per organizer per day. Only its hash is stored |
| `POST /v1/invites/preview` with `{"code"}` | The league name, roster aliases, week and shared fields, before anything is shared |
| `POST /v1/invites/accept` with `{"code","alias"}` | Joins, at most 32 members. Spends the code |
| `POST /v1/invites/decline` with `{"code"}` | Spends the code and shares nothing |
| `POST /v1/leagues/<id>/leave` with `{}` | Ends access at once. The earliest member leads a league with no organizer. An empty league ends |
| `POST /v1/leagues/<id>/remove` with `{"alias"}` | Organizer only. Removes and bans the member from that league |
| `POST /v1/leagues/<id>/block` with `{"alias"}` | Hides the two members from each other in that league |
| `POST /v1/leagues/<id>/report` with `{"alias","reason"}` | `implausible`, `alias`, `spam` or `other`. No free text. Kept 30 days |

Every read and write checks the device token, membership, bans and blocks in one database snapshot. An unknown league and a league the viewer is not in both return `404 not_found`. A used, expired, banned or unknown code returns `404 invite_unavailable`. Ranks use tokens, then a numeric estimate before a missing one, then alias in binary order. A member with no eligible rows has no rank and no invented zero. A tile needs a positive daily total, and a repeated sync replaces the day. The hourly schedule removes expired codes and reports older than 30 days.

## Public profiles

The profile uses the authenticated device's account. Joining and syncing leave it private. A device can change the setting without uploading any rows. A device token must still be valid when SQLite writes the setting.

The public page shows the totals, a board of the last 30 days up to the latest upload, and tokens and estimated value by UTC date and tool across devices. A day without usage is a gap on the board. It includes today and the previous 399 dates. A missing estimate stays unavailable. The page excludes flagged dates and hidden accounts. If more than one stored account matches the login, the response is `404`.

New and existing accounts start with profiles off. Opting out removes the page without deleting leaderboard totals. The page uses no cache, scripts, or external assets. Its stylesheet is at `/u/profile.css`.

## Limits

The service reads up to 320 KiB for sync and 64 KiB for other JSON requests. It cancels the stream when the next chunk exceeds the remaining space. It rejects a declared length above the cap before it reads the body. Missing or smaller length headers do not bypass the cap. Invalid JSON or UTF-8 returns `400 invalid_json`. Stream read errors return `500 unavailable`.

A failed or stalled cancellation does not delay the overflow response.

The edge limiter gives joins and GitHub departures separate keys, each with three requests per minute per IP address. The existing binding handles both routes. Cloudflare keeps the address only for the count. D1 never stores it.

Each GitHub account can join three times, sync thirty times, and request GitHub departure three times per UTC hour. Separate counters track these operations. Sync counters use the stable GitHub ID under `sync-github:`, so internal user ID reuse cannot transfer an allowance. Departure preserves the hourly counters and cannot restore the join allowance.

- A user can have at most 5 devices.
- A user day above 2 billion tokens or $10,000 in estimated value (10 billion micros) is flagged and left out of the ranks until a maintainer clears it.

Each hourly counter uses one conditional SQL update. Concurrent requests cannot spend the same remaining allowance.
The device limit and token write use one conditional SQL statement within the account transaction. A known device can rejoin at the cap and rotate its token.
Database errors return `500 unavailable`. A rejected hourly request returns `429 rate_limited`. A new device at the cap returns `409 too_many_devices`.

Successful limited requests remove counters older than the UTC hour two hours before the request. An hourly Cron Trigger runs the same deletion without traffic. Each invocation uses one SQL statement, the scheduled timestamp, and no retry loop. With a successful hourly schedule, counters expire within three hours. Database failures fail the invocation. Hosted schedule operation and retention remain launch gates.

Migration `0007_idle_account_retention.sql` adds nullable `last_upload_at` and `idle_since` columns (with indexes) to `users` for twelve-calendar-month idle account deletion (OU-BOARD-017). Every accepted `POST /v1/sync` (including an empty sync) advances `last_upload_at` in service UTC time inside the final auth-guarded batch; client row dates, logins/rejoins, and rejected or failed uploads never extend it. New accounts record `idle_since` at join time without setting `last_upload_at`. On the hourly Cron Trigger, `deleteIdleAccounts` first anchors any legacy/untracked account (`last_upload_at IS NULL AND idle_since IS NULL`) to the sweep timestamp so existing pre-migration accounts are not deleted prematurely, then deletes accounts whose `last_upload_at` (or `idle_since` when no upload has been recorded) is at or before twelve UTC calendar months before the scheduled time (clamping Feb 29 to Feb 28 in non-leap years). Deletion and `settleLeagues` run in one transaction, so foreign-key cascades remove devices, usage rows, moderation flags, monthly totals, Weather votes, and league memberships/invites/blocks/bans/reports while promoting the earliest remaining member as organizer or removing empty leagues.

Cloudflare documents [transactional batches with ordered results](https://developers.cloudflare.com/d1/worker-api/d1-database/) and [foreign-key cascades](https://developers.cloudflare.com/d1/sql-api/foreign-keys/). The service uses those guarantees for identity checks and deletion. The hourly schedule follows Cloudflare's [Cron Trigger](https://developers.cloudflare.com/workers/configuration/cron-triggers/) and [scheduled-handler](https://developers.cloudflare.com/workers/runtime-apis/handlers/scheduled/) contracts.

## Moderation

The [moderation policy](MODERATION.md) says how entries are reviewed. There is no admin endpoint. Maintainers hide an entry or clear a flag with the D1 command line under their Cloudflare login, for example:

```sh
wrangler d1 execute openusage-leaderboard --remote --command "UPDATE users SET hidden = 1 WHERE login = 'example'"
wrangler d1 execute openusage-leaderboard --remote --command "UPDATE flags SET cleared = 1 WHERE user_id = 1 AND date = '2026-11-08'"
```

## Deploy

The owner does these steps (checklist item G-L):

1. Create a Cloudflare account and a D1 database named `openusage-leaderboard`, then put its ID in `wrangler.toml`.
2. Apply the schema: `wrangler d1 migrations apply openusage-leaderboard --remote`.
3. Deploy: `wrangler deploy`.

## Tests

`node --test website/leaderboard/test/worker.test.mjs` runs the Worker against SQLite through a small D1 stand-in, with GitHub as a stub and no network.

The tests control concurrent writes to check hourly limits and the device cap. They also check token rotation, hour changes, and database errors.
The tests check exact byte limits, split UTF-8, early cancellation, stream errors, and cancellation errors for joins and authenticated syncs.
The tests check optional token types, the total rule, the database `CHECK`, the migration, active days, last active, and the field bins. The tests compare public and authenticated ranks across 105 participants, ties, periods, device sums, unavailable estimates, measured zero, hidden users, and flagged dates. They also check query refusal, token rotation, leaving, revocation during a read, database errors, and clock changes. Synthetic syncs test exact token and value sums at the JSON integer limit and refusal above it.
The tests cover fresh GitHub departure at the device cap, absent accounts, exact token ownership, renamed logins, unrelated accounts, and separate allowances. Controlled interleavings reproduce user ID reuse during leave, stalled sync, and join. Tests also cover token rotation, transactional failures, scheduled cleanup, and invalid clocks. All inputs are synthetic. Local SQLite does not establish hosted D1 or Cron Trigger acceptance.

These tests use synthetic streams and local SQLite on Linux. Hosted Workers, D1, Cron Triggers, and deployment remain unverified.
