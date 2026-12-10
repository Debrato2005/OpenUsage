CREATE TABLE private_sync_state (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 origin TEXT NOT NULL CHECK(length(origin) BETWEEN 9 AND 512),
 desktop_id TEXT NOT NULL CHECK(length(desktop_id)=36),
 desktop_token TEXT NOT NULL CHECK(length(desktop_token) BETWEEN 49 AND 64),
 key_epoch TEXT NOT NULL CHECK(length(key_epoch) BETWEEN 1 AND 20),
 snapshot_key BLOB NOT NULL CHECK(length(snapshot_key)=32),
 enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
 revision TEXT NOT NULL DEFAULT '0' CHECK(length(revision) BETWEEN 1 AND 20),
 packet BLOB CHECK(length(packet) BETWEEN 4146 AND 1048576),
 retry_at_ms INTEGER CHECK(retry_at_ms BETWEEN 1 AND 9007199254740991),
 last_sync_at_ms INTEGER CHECK(last_sync_at_ms BETWEEN 1 AND 9007199254740991),
 CHECK(packet IS NOT NULL OR retry_at_ms IS NULL),
 CHECK(enabled=1 OR packet IS NULL)
) STRICT;
