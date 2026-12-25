# Native private sync client

Set `OPENUSAGE_WEB_ORIGIN` to the canonical HTTPS origin at build time. A build with no origin returns no client. Desktop sign-in reuses the leaderboard's GitHub device flow, so a linking build also sets `OPENUSAGE_BOARD_ORIGIN` and `OPENUSAGE_GITHUB_OAUTH_CLIENT_ID`. Requests use native TLS, no proxy, and no redirects. Call the client on a background worker after an explicit desktop action. [Worker API](../../website/private-sync/README.md#api)

Enrollment sends a GitHub token with one request. The resulting desktop credential binds to that origin and desktop ID. Save it only in the encrypted workspace database.

The link request sends only the desktop ID and key epoch. Rust puts the key and returned one-time code in the link fragment for the QR and clipboard actions. The caller keeps the link text in native code.

The desktop worker claims website refresh requests every 30 seconds and reports whether each ran. A claim with a request must carry a [refresh proof](../../docs/data-contracts.md#refresh-proof). The client checks its form and the desktop checks it with its key.

Uploads take a packet from the native sealer. The client checks its desktop ID and the receipt revision. Reuse the same packet until the service accepts it. [Snapshot contract](../../docs/data-contracts.md#private-sync-snapshot)

The Linux tests use Node, OpenSSL, and temporary certificates. They run the Worker over local TLS with SQLite and a GitHub stub. Run `cargo test --locked -p openusage-sync` with the shared Cargo environment. [Acceptance evidence](../../docs/acceptance-traceability.md#evidence-log)
