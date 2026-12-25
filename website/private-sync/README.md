# Private web sync service

The Worker verifies desktop enrollment with GitHub's authenticated-user endpoint. It routes the numeric GitHub ID to one SQLite Durable Object. It discards the GitHub token and login after that check. The object keeps the SHA-256 hashes of desktop tokens, browser tokens, and unused link codes. The public leaderboard has its own service and storage. [GitHub authenticated user](https://docs.github.com/en/rest/users/users#get-the-authenticated-user) · [SQLite Durable Object storage](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/)

## API

The API works at the exact configured HTTPS `WEB_ORIGIN`. Desktop calls use `Authorization: Bearer <desktop token>`. Browser calls use `__Host-ou_browser`, a host-only Secure, HttpOnly, SameSite=Strict cookie with a 400-day maximum age. Browser writes require the exact origin. Responses use `Cache-Control: no-store`.

| Request | Access and result |
|---|---|
| `POST /api/desktops` with `githubToken` | GitHub OAuth app token. Returns a desktop ID, token, and key epoch. |
| `GET /api/desktops` | A desktop lists enrolled desktop IDs and key epochs for its account. |
| `GET /api/desktops/<id>/state` | The named desktop reads its current key epoch and linked browser IDs. |
| `POST /api/links` with `desktopId` and `keyEpoch` | The named desktop receives a one-time `code` and `expiresAtMs`. |
| `POST /api/browsers` with `code` | Redeems a code and sets the browser cookie. Returns `browserId`, `desktopId`, and `keyEpoch`. |
| `GET /api/browsers/session` | The browser lists its linked desktops, epochs, accepted snapshot revisions and receive times, and each desktop's latest `refresh` request, claim time and result. |
| `GET /api/browsers/updates` | A same-origin browser session opens a receive-only WebSocket. An accepted revision sends a change signal to browsers linked to that desktop. Session revocation sends an end signal. |
| `PUT /api/desktops/<id>/snapshot` | The named desktop sends `application/octet-stream`. Returns `revision` and `receivedAtMs`. |
| `PUT /api/desktops/<id>/snapshot/parts/<index>` | The named desktop sends one part of a [multipart snapshot](../../docs/data-contracts.md#multipart-snapshot). Returns `202` while parts are missing and commits the revision with the last one. |
| `DELETE /api/desktops/<id>/snapshot/parts` | The named desktop discards its staged parts. |
| `GET /api/desktops/<id>/snapshot` | A browser linked to that desktop receives the unchanged encrypted packet. A multipart snapshot returns JSON with `format`, `revision`, `keyEpoch`, `snapshotId`, `partCount` and `receivedAtMs`. |
| `GET /api/desktops/<id>/snapshot/revisions/<revision>/parts/<index>` | A browser linked to that desktop receives one unchanged part. A superseded revision returns `404`. |
| `POST /api/desktops/<id>/refresh` with `proof` | A same-origin browser linked to that desktop asks it to refresh (OU-SYNC-017). One request a minute. Returns `requestedAtMs`. The service checks only the form of the [refresh proof](../../docs/data-contracts.md#refresh-proof), because it has no key. |
| `POST /api/desktops/<id>/refresh/claim` | The named desktop takes an unclaimed request once. Returns `requested`, and `proof` when there is one. |
| `POST /api/desktops/<id>/refresh/result` with `ran` | The named desktop reports whether the claimed request ran. |
| `DELETE /api/desktops/<id>/browsers/<browserId>` | A desktop revokes a browser linked to it. |
| `DELETE /api/browsers/session` | A browser revokes its own session and clears its cookie. |
| `DELETE /api/desktops/<id>` | An enrolled desktop revokes a desktop in its account and removes its snapshot. |
| `DELETE /api/account` | An enrolled desktop deletes private storage for its account and revokes its credentials. |

A browser can redeem another code for the same account with its existing cookie. This adds one desktop to its access. Revoking that browser removes the credential and advances the required epoch for each desktop it could read. Earlier link codes for those desktops expire at once. The desktop linking workflow creates the new keys. Account deletion uses `deleteAll()` on the account's object. Hosted backup expiry remains a launch check. [Storage deletion](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/#deleteall)

## Snapshot admission and limits

One transaction checks the desktop credential and key epoch, compares the revision, and saves the packet and counter. An exact retry returns the first receipt. An older revision or different bytes at the same revision fail. The store keeps one packet for each desktop. It stores the revision as decimal text and compares it with `BigInt`.

The store admits five desktops and ten browsers per account. It issues ten codes per UTC hour. A code expires after ten minutes or one redemption. The edge limiter shares ten attempts per minute across desktop and browser enrollment for each IP address. The SQLite store does not keep IP addresses.

New snapshots from a desktop must be at least 20 seconds apart. The desktop can save up to 2,000 per UTC day. Exact retries do not spend this allowance and never extend retention lifetime. A snapshot that no newer revision replaces for 90 days (measured from `received_at_ms`) is deleted, along with expired snapshotless desktops (measured from `upload_day`, falling back to `seen_day` recorded at registration — or backfilled on open for legacy rows with both columns null) and unlinked browsers; only a newer accepted revision starts a fresh 90-day window. The account Durable Object schedules its single cleanup alarm at the earliest due time across its stored snapshots, snapshotless desktops, and any transient `link_offers` or `link_limits` rows rounded up to the next UTC day boundary (at most one transient alarm write per UTC day, and none once those tables are empty), so frequent uploads from another linked device cannot push cleanup forward. `PrivateWorkspace.request` (and `handle()` for direct `Workspace` instances) runs through `Workspace.requestDurable`, waiting for the durable cleanup alarm before acknowledging `register`, `upload` (including `duplicate` retries), and `issueLink`; `setAlarm` (or `getAlarm`) failures reject and surface as HTTP `503`, and retrying an identical snapshot packet repairs the alarm without advancing retention. When `storage.getAlarm` is present, scheduling checks it after restarts to skip redundant `setAlarm` writes; `Workspace.request` remains synchronous for direct callers. `PrivateWorkspace` forwards `alarm(alarmInfo)` to `Workspace`, which ignores the `alarmInfo` shape as a timestamp, deletes expired rows, and re-arms the next earliest expiry (without skipping `setAlarm` via `getAlarm`) or clears storage when no desktops remain. [Snapshot protocol](../../docs/data-contracts.md#private-sync-snapshot)

## Website

The Worker reads public standings through the `BOARD` service binding to `openusage-leaderboard`. Cloudflare refuses a public fetch between two workers.dev Workers on one account. Without the binding, the Worker fetches `BOARD_ORIGIN` over HTTPS.


The Worker serves the `apps/web/dist` build. The site shares the theme, the machine parts, the key board, number formats and the Field chart with the desktop. Overview and Accounts open the selected desktop's snapshots with an origin-scoped, non-extractable key. Grouped and legacy sources stay separate. The browser checks the current session after a change signal or when the tab returns to the foreground. A revoked browser loses its socket and access. The account object admits up to 16 update sockets.

Weather on Accounts reads one group through `GET /api/public/weather` with a provider, a plan and a window. It sends no cookie. The pace choices stay in the browser's local storage.

Rank reads the public leaderboard through `GET /api/public/leaderboard`. The Worker forwards only the period and metric to `BOARD_ORIGIN`. The leaderboard and public profiles keep their own service and data.

## Verification and hosting

Run `node --test 'website/private-sync/test/*.test.mjs'` from the project root. The tests use synthetic ciphertext, a GitHub stub, and SQLite. Run `bun run build:web` before `bun run test:web`. Browser checks use local HTTPS, Chromium, WebKit, synthetic desktop uploads, and a WebSocket bridge.

The Worker configuration leaves `WEB_ORIGIN` and `BOARD_ORIGIN` unset until the owner selects HTTPS origins. Build the website before starting a Worker with its asset directory. Hosted acceptance remains open. [Acceptance record](../../docs/acceptance-traceability.md#evidence-log)
