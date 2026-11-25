# Private web sync architecture

November 26, 2026. The owner authorized autonomous construction after review of L-8a. This record sets the design under OU-SYNC-015. [SRS Sections 14B and 14C](../SRS.md#14b-private-sync) · [Build checklist](../implementation-slices.md#build-checklist)

## Hosts and access

Use Cloudflare Workers for the website and sync API. Use a separate D1 database for private sync. Use one Durable Object per linked desktop for live Refresh delivery. Reuse the leaderboard's deployment tooling and SQLite test pattern. Keep its database, credentials, and deployment permissions separate from private sync. [Leaderboard decision](2026-11-07-leaderboard-service.md) · [D1 security](https://developers.cloudflare.com/d1/reference/data-security/) · [Durable Object WebSockets](https://developers.cloudflare.com/durable-objects/best-practices/websockets/)

The public origin serves installation, the leaderboard, and opt-in profiles. A separate origin serves the dashboard and browser link page. The dashboard calls the private Worker through a same-origin route. It can call the leaderboard through a separate route that checks its own permission. Use HTTPS and WSS. Set both origins in deployment configuration. Keep synthetic origins, GitHub apps, and storage separate from production.

Private sync stays off until the user enables it. The desktop starts GitHub device sign-in only after that choice. The website uses GitHub's authorization code flow with a fixed callback, one-use state, and PKCE with SHA-256. Keep the OAuth secret in the Worker. Read the numeric GitHub ID and discard the GitHub token. Sign-in can identify the same user for both features. It grants public writes and private sync only through their own consent and credentials. These flows leave Codex provider sign-in under its existing isolation rules. [GitHub OAuth flows](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps) · [SC-005](../srs-clarifications.md#sc-005-browser-callback-isolation-remains-unresolved)

Give each desktop and browser a random ID and a separate revocable credential. Store only credential hashes in D1. Keep desktop credentials under the Rust key boundary. Use host-only, Secure, HttpOnly cookies for browser sessions. Check the exact request origin on browser writes. Check account, client, link, and scope at the primary database on each private read or write. Do not cache private responses at the edge. Public routes cannot read the private database.

## Browser links and encryption

After consent and the field preview, Rust creates a random 256-bit root key for one desktop and browser link. The desktop shows it in the fragment of a link or QR code. Rust owns the clipboard write and keeps the raw key out of renderer messages. The link expires in five minutes and the desktop can approve it once. The link page clears the fragment before any API call or sign-in redirect. The browser imports the root as a non-exportable Web Crypto key and saves it in origin-scoped IndexedDB. A pending key expires with the offer. The browser's claim uses HMAC-SHA-256 to bind the offer, configured origin, and both client IDs. The desktop verifies the proof and approves the claim before the service activates the link. Both clients must belong to the same GitHub user. The service stores the offer and proof with opaque IDs and never receives the root. Link each desktop once to each browser that should see its readings. [Web Crypto key storage](https://www.w3.org/TR/webcrypto/#concepts-key-storage)

Rust projects the approved local fields once from the accepted readings. It seals a copy for each active browser link with AES-256-GCM. The browser opens its own copy with Web Crypto. Use HKDF-SHA-256 to derive separate keys for the link proof, snapshots, refresh requests, and refresh receipts. Bind the configured origin, link, key generation, message kind, and revision or request ID to each authenticated envelope. Use random 96-bit nonces and full 128-bit tags. Cap each derived encryption key at 2²⁰ seals and advance its generation before the cap. Reuse the sealed bytes on retry. L-8b owns the byte encoding and cross-client test vectors. [HKDF](https://www.rfc-editor.org/rfc/rfc5869) · [AES-GCM](https://csrc.nist.gov/pubs/sp/800/38/d/final) · [Web Crypto algorithms](https://www.w3.org/TR/webcrypto/#algorithms)

The service sees the authorized user, opaque routing IDs, revision, schema version, size, and receive time. It also holds the records needed for sign-in, revocation, and refresh delivery. It cannot read private amounts, capture times, refresh targets, or source fields. The browser uses the same display definitions as the desktop. Keep exact integers as decimal strings and preserve nulls, scope, and coverage. Keep unproven overlap between desktops separate.

## Revisions, limits, and recovery

Keep only the latest accepted snapshot for each desktop and browser link. Check authorization, key generation, and revision in the same transaction as replacement. A retry of the same revision and sealed bytes returns the prior result. Refuse older revisions and conflicting bytes. The browser refuses a revision older than the one it last accepted. Keep a durable queue in Rust with at most one pending revision per link. A newer local projection can replace a pending revision with a higher revision. A failed upload leaves the local readings intact.

Start with these limits. Measure representative histories and hosted request volume before launch. [D1 limits](https://developers.cloudflare.com/d1/platform/limits/)

| Item | Limit |
| --- | --- |
| Active clients per user | 5 desktops and 5 browsers |
| Snapshot | 512 KiB sealed per link, including protocol overhead |
| Snapshot writes | 120 revisions per desktop per hour, including retries that reach the database |
| Link attempts | 5 per GitHub user per hour, plus an edge limit for unauthenticated requests |
| Refresh | 1 in flight per desktop and 2 requests per minute per browser and per desktop. Each frame is at most 4 KiB |
| Refresh metadata and receipt | Expire within 5 minutes |

Stream and bound bodies before parsing. Reject an oversized snapshot as a whole and keep the last accepted one. Apply per-user limits atomically and use edge limits to reject abusive traffic early. Use a bounded delay for retries and reconnects. Poll private snapshot revisions only while the dashboard is visible. Fetch ciphertext only when a revision changes. Source observation time controls the Stale mark.

Revocation removes authorization and unclaimed refreshes in one write. A browser revocation invalidates each affected link and advances the surviving links' key generation on those desktops. A desktop revocation invalidates all its links. The service refuses writes from a revoked client or an old generation. Each desktop drops revoked roots and reseals from local readings after it sees the change. The revoked browser never held any surviving link's root. An offline desktop cannot upload until it checks the new generation. It does not need to share new keys through the service.

Forget clears the browser key, session, and any displayed readings. If the key is lost, the user links that browser again from the desktop. The desktop uses local history to rebuild the snapshot. Do not include link keys or pending uploads in app backups. A restored desktop creates fresh links. Copies that a browser already decrypted remain outside remote revocation.

Delete private cloud data and revoke sync access in one transaction. This leaves public enrollment and local history under their own controls. Keep no export backups of the private database. Verify before launch that all provider copies expire within 30 days of deletion. D1 Time Travel is always on and currently retains 7 days on Free or 30 days on Paid. Do not restore private production data from Time Travel. Recover by linking again and uploading from the desktop. [D1 backup retention](https://developers.cloudflare.com/d1/reference/time-travel/)

## Website Refresh

An eligible desktop opens an authenticated outbound WebSocket to its relay. The browser submits one encrypted request for that live connection. Its body contains the approved target scope and request time. The authentication tag proves the browser holds the link key. The request binds a random request ID and the current connection to the envelope. The relay sends it only to that connection and never queues it for reconnect. An offer expires in 10 seconds. The desktop verifies the envelope and claims the request once against the current authorization and connection.

The Rust coordinator checks consent, scope, and readiness again before collection. Drop pending requests on disconnect, suspend, pause, or exit. On resume, create a new connection ID before accepting a request. Use the existing Refresh Now path for active requests, provider backoff, and the 30-second per-profile cooldown. Run one local log scan for an accepted refresh action and sync through the normal queue. The desktop seals a receipt for ran or deferred. If no valid receipt arrives by the deadline, the website shows no delivery confirmation. Only a new accepted snapshot can update readings. [Refresh and acceptance requirements](../SRS.md#14b-private-sync)

## Trust and release checks

Anyone can read the website and service source. A copied database holds ciphertext and routing metadata. Someone who can change the live dashboard code can use the browser key or read decrypted data. Use separate deploy roles for the dashboard and the sync relay. Require owner-controlled, reviewed deployments and multi-factor authentication on deployment accounts. Use a strict Content Security Policy, same-origin assets, no third-party scripts, and no key in logs, URLs sent to a server, or build output. Keep the private origin free of service workers and cross-origin key sharing. The relay can delay or withhold traffic. Its authorization checks must work for server-side revocation to take effect. [Threat model](../threat-model.md) · [Web Crypto security considerations](https://www.w3.org/TR/webcrypto/#security-considerations)

A shared key would save storage but require a new key transfer to everyone after one browser revocation. Per-link keys cost more storage and uploads, with limits set by the client caps. A polled mailbox would add recurring desktop requests and would need to guard against pickup after sleep or reconnect. The live relay sends only to the current connection.

Before launch, run the L-8 acceptance cases. Include revoked-link races, replay after resume, source value parity, and inspection of service storage and traffic with synthetic data. Verify hosted OAuth, D1 cleanup, and the access boundary between the two deployments. The existing local leaderboard tests do not establish private sync acceptance. [Snapshot contract](../data-contracts.md#private-sync-snapshot)
