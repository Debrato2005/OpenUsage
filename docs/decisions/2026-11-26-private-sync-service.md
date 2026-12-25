# Private sync service architecture

Recorded November 26, 2026. Status: approved by the owner the same day, with the direction "do not over-engineer, focus on the user experience". This is the L-8a decision that OU-SYNC-015 requires before construction. It follows [SC-033](../srs-clarifications.md#sc-033-website-workspace-in-the-first-release) and SRS baseline 3.2. No code exists for it yet.

## Decision

| Question | Choice |
|---|---|
| Host | Cloudflare Workers on the Workers Free plan, in the owner's Cloudflare account that the leaderboard already needs |
| Service | One new Worker in `website/private-sync`. It serves the website files and the private API |
| Storage | One SQLite-backed Durable Object for each GitHub user. No new D1 database |
| Live path | WebSockets from the desktop and from open browsers to the user's object, with the Hibernation API |
| Encryption | AES-256-GCM. Each desktop makes its own key. The service never receives a key |
| Website | `apps/web`, built with the existing React, Vite, and Tailwind versions. It reuses the desktop components |
| Desktop client | A new Rust crate, `crates/openusage-sync` |
| Public data | Stays in `website/leaderboard`, which also serves the opt-in public profiles |

## Why

- **Isolation by construction.** Each user's data lives in that user's object. A request routed to one object cannot read another user's data (OU-SYNC-013). The public Worker has no binding to private storage (OU-WEB-006).
- **A push path.** Live updates (OU-WEB-003) and website Refresh (OU-SYNC-017) need the service to reach a running desktop. Idle hibernatable objects have no duration charge. Polling from every desktop would use the free daily requests quickly.
- **No new vendor or database product.** The leaderboard already uses Workers.

Rejected: an extended leaderboard Worker, because it mixes public and private authorization. D1 with polling, because it has no push path and costs more requests. Supabase or Firebase, because of PostgreSQL or a new vendor. A self-hosted server, because of patching, TLS, and backups.

## Identity

- One GitHub OAuth App serves the leaderboard and the desktop link, both through the device flow. No client secret exists anywhere.
- The desktop uses the device flow with no scope. It sends the GitHub token once to `POST /api/desktops`. The service reads the numeric GitHub ID and login, discards the token, and returns a desktop token.
- A browser never signs in. It links only through a one-time code from the desktop, so a phone goes from QR scan to dashboard in one step. Its credential is the cookie `__Host-ou_browser`: HttpOnly, Secure, SameSite=Strict, valid until revocation. Page scripts never see it.
- Every token has the form `ou1.<GitHub ID>.<32 random bytes, base64url>`. The Worker routes by the ID. The object stores only SHA-256 hashes. A forged ID reaches the wrong object and fails its hash check.
- A GitHub login proves the GitHub account only. It proves no provider identity (OU-SYNC-003).

## Linking a browser

1. On the desktop, Add browser calls `POST /api/links`. The object returns a one-time code, valid for 10 minutes.
2. The desktop shows a QR code and a Copy link control for `<web origin>/link#ou1.<desktop ID>.<key epoch>.<key>.<code>`. Rust draws the QR code as SVG and writes the clipboard. The renderer gets an image, not the key text.
3. The link page reads the fragment and removes it from the address bar.
4. The page sends the code to `POST /api/browsers`. The object accepts each code once, before expiry, and sets the browser cookie.
5. The page imports the key as a non-extractable WebCrypto key and saves it in IndexedDB for this origin. Forget deletes it.

A photo of a used or expired QR code gives the key but no access to ciphertext.

## Encryption and server visibility

- Each desktop makes a random 256-bit key with an epoch number (OU-SYNC-018).
- The plaintext is JSON schema 1, compressed with gzip, prefixed with its length, and padded with zeros to a multiple of 4 KiB. AES-256-GCM encrypts it with a random 96-bit nonce.
- The envelope header holds a magic value, the format, the key epoch, the revision, and the schema version. The header and the desktop ID are additional authenticated data, so the service cannot move a ciphertext to another desktop or revision.
- WebCrypto supports AES-256-GCM in current browsers with no JavaScript crypto library. The workspace already has `chacha20poly1305`, but WebCrypto has no XChaCha20. Rust uses the RustCrypto `aes-gcm` crate.
- Random nonces allow 2^32 encryptions with one key. At one upload a minute, a desktop reaches 2^31 after 4,000 years, so the desktop keeps no counter.
- The service sees the GitHub ID and login, opaque desktop and browser IDs, link and last-seen times, the key epoch, the revision, the schema version, the padded size, and the receive time. It sees no usage number, account, tool, model, or project.

## Snapshot content

- The snapshot holds the read models that the desktop renderer already receives. Rust computes them in the desktop's time zone for the periods that the desktop offers. The website renders them with the same components and does no usage arithmetic. This gives OU-SYNC-010 parity by construction. Exact counts stay decimal strings.
- It holds local usage views, quota windows and resets with opaque account IDs, source states with observation times, subscription summaries, and the last own-rank result for a joined user.
- It holds none of the OU-SYNC-006 exclusions.
- The website computes only freshness labels, from observation times, with the OU-STATE-005 and OU-STATE-006 timers.
- Each desktop is a separate view at launch. A total across desktops waits for the duplicate rules (OU-SYNC-012).

## Sync path

- A trigger is an accepted quota, activity, local log, subscription, or rank change. The desktop waits 15 seconds, uploads at most once in 60 seconds, and skips an upload when the plaintext hash matches the last accepted one.
- `PUT /api/desktops/<ID>/snapshot` sends the envelope. The revision is a saved 64-bit counter.
- A higher revision replaces the stored one. The same revision with the same bytes returns the earlier result. The same revision with other bytes, or a lower revision, returns `409` (OU-SYNC-008).
- The desktop saves the pending state in its database. It retries with the OU-MON-008 delays and 20 percent jitter. A failed upload never changes local readings (OU-SYNC-009).

## Live path and refresh

- While it runs with sync on, the desktop keeps one WebSocket to its user's object. An open dashboard keeps one too. WebSocket ping frames keep connections open and do not wake the object.
- After it accepts a snapshot, the object tells the browsers the desktop ID and revision. They fetch and decrypt it.
- Refresh sends `POST /api/refresh` with a request ID, the scope, the issue time, and an HMAC-SHA256 tag. The tag key comes from the desktop key through HKDF.
- The object forwards the request to the connected desktop. Without a connection, it answers `not_received` at once.
- The desktop checks the tag, a time window of 120 seconds, and its cache of recent request IDs. It then runs Refresh Now under OU-MON-005 for all eligible accounts, plus one local log scan.
- The desktop answers `ran`, or `deferred` with one reason: cooldown, backoff, active request, paused, or signed out. The object relays the answer.
- The desktop client uses `tungstenite` with native TLS in an owned thread, like the leaderboard worker.

## Revocation and key rotation

- Revoking a browser deletes its credential and sessions at once and closes its socket. The desktop then makes a new key epoch, and later snapshots use it. Other browsers show Link again when they meet an epoch that they lack (OU-SYNC-020).
- Revoking a desktop deletes its credential and its snapshot at once.
- Later option: wrap each new epoch key for each remaining browser's public key, so that no browser needs a new link.

## Retention, deletion, and recovery

- The object keeps only the latest accepted snapshot of each desktop.
- Delete private data calls `deleteAll()`, which is atomic for SQLite-backed objects. Point-in-time recovery keeps 30 days of history, so stored copies leave within 30 days (OU-SYNC-014). Public departure stays a separate leaderboard action.
- The service holds no recovery key. A browser that lost its key links again. A desktop that lost its key links again and uploads a new snapshot from local history.

## Limits and abuse controls

| Limit | Value |
|---|---|
| Snapshot ciphertext | 1 MiB |
| Desktops and browsers for each user | 5 and 10 |
| Uploads for each desktop | 1 in 20 seconds, 2,000 a day |
| Refresh requests for each user | 1 in 10 seconds, 60 an hour |
| Link codes for each user | 10 an hour, one use, 10 minutes |
| Desktop links and browser codes for each IP address | 10 a minute at the edge. The address is not stored |
| WebSocket messages | 4 KiB. At most 16 sockets for each user |

The API accepts no free text. It validates every JSON body strictly and refuses unknown fields. There is no admin endpoint and no request log.

## Capacity and cost

The Workers Free plan gives Durable Objects 100,000 requests and 13,000 GB-s of duration a day, and 5 GB of storage in total. Each object can hold 1 GB on that plan. WebSocket messages count as one twentieth of a request. After Slice 8 idle backoff and change-only uploads, a linked desktop with zero open browser tabs sends zero `/refresh/claim` polls, skips unchanged uploads for up to 7 days (1 keepalive/week instead of 288/day), skips Rank League reads while idle, and backs off `/state` polling from 120 s to 180 s to 240 s (at most 120–160 requests/day during an 8-hour workday, or about 360/day if left running 24 hours continuously). Static assets and bot 404s bypass the Worker (`run_worker_first = ["/api/*"]`), cold wakes perform one `schema_meta` read with zero write transactions, and `#openBrowserCount` uses one indexed query instead of per-socket JOINs. The Free plan therefore holds roughly 600–800 typical 8-hour idle desktops (or about 275 always-on 24-hour desktops); active tabs polling `/refresh/claim` every 30–60 s use proportionally more. Beyond that, the owner moves to Workers Paid.

## Website code trust limit

The Worker serves the website files. A compromised deploy or Cloudflare account can serve code that reads decrypted data in a browser. Encryption protects stored and relayed data. It cannot protect a page that runs bad code.

Controls:

- A strict content security policy: `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`.
- No third-party resource and no analytics.
- A non-extractable key, and a link fragment that the page removes at once.
- Each release publishes the SHA-256 of every website file, so anyone can compare the served files with a source build.
- The desktop never runs website code. Anyone can deploy the open source service on their own account.

## Origins and public profiles

- Configuration names `WEB_ORIGIN` and `BOARD_ORIGIN`. Before the domain exists, both use `workers.dev` addresses. On the domain, routes send `/u/*` and `/v1/*` to the leaderboard Worker and all other paths to the web Worker (OU-WEB-008). A desktop build with no origin makes no sync request.
- `website/leaderboard` adds `profile_public`, off by default, and `POST /v1/profile` with the device token. `GET /u/<login>` returns escaped HTML with no script under the existing policy. It shows daily tokens and estimates by tool for 400 days, and no model name, because public pages show no uploaded strings. Turning the profile off returns `404` at once.

## Desktop secrets

The desktop token, the link codes, and the sync keys live inside the SQLCipher database. They get the protection of the database key: the OS credential store when one exists, or the SC-032 key file. One storage path works on every machine. The leaderboard keeps its current rule.

## New dependencies

- Rust: `aes-gcm`, `tungstenite` with native TLS, `qrcode`, and the Tauri clipboard plugin.
- JavaScript: none for cryptography.
- Service: Wrangler, as for the leaderboard.

## Acceptance

L-8b to L-8g in the [build checklist](../implementation-slices.md#build-checklist) map to AT-98 to AT-110. Local tests run the Worker and object logic in Node with a SQLite stub, like the leaderboard tests. Hosted Cloudflare behavior remains a separate gate.

## Sources

Read November 26, 2026:

- Cloudflare [Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits/), [pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/), [WebSockets](https://developers.cloudflare.com/durable-objects/best-practices/websockets/), and [SQLite storage API](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/), for free-plan limits, hibernation, ping frames, point-in-time recovery, and atomic `deleteAll()`.
- Cloudflare [static assets](https://developers.cloudflare.com/workers/static-assets/), for single-page routing.
- GitHub [Authorizing OAuth apps](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps), for the device flow. The web flow needs a client secret, which this design avoids.
