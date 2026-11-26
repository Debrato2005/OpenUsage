# Private snapshot store

`SnapshotStore` uses one user's SQLite Durable Object storage. The future Worker must verify the GitHub user before it routes to that user's object and enrolls a desktop. The snapshot store receives the desktop ID, credential hash, packet, and server receive time. [Snapshot protocol](../../docs/data-contracts.md#private-sync-snapshot) · [SQLite Durable Object storage](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/)

One transaction checks the desktop credential and key epoch, compares the revision, and saves the packet and counter. An exact retry returns the first receipt. An older revision or different bytes at the same revision fail. The store keeps one packet for each desktop. It stores the revision as decimal text and compares it with `BigInt`.

The store admits five desktops per user. New snapshots from a desktop must be at least 20 seconds apart. The desktop can save up to 2,000 per UTC day. Exact retries do not spend this allowance. Advancing the epoch refuses further uploads under the old epoch. Desktop revocation removes its credential and packet in one transaction.

Run `node --test 'services/web/test/*.test.mjs'` from the project root. The tests use synthetic ciphertext and SQLite. The Worker, browser credentials, account deletion, and hosted acceptance remain open.
