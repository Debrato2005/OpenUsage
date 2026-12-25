-- Slice 8 backend: last accepted sharing send timestamps (OU-SEC-023)
-- and durable pending v2 multipart private sync uploads (OU-SCALE-002, SRS §17).
CREATE TABLE sharing_receipts (
  service TEXT PRIMARY KEY NOT NULL CHECK (service IN ('rank', 'weather')),
  last_sent_at_ms INTEGER NOT NULL CHECK (last_sent_at_ms BETWEEN 1 AND 9007199254740991)
) STRICT;

CREATE TABLE private_sync_parts (
  part_index INTEGER PRIMARY KEY NOT NULL CHECK (part_index BETWEEN 0 AND 15),
  revision TEXT NOT NULL,
  part_count INTEGER NOT NULL CHECK (part_count BETWEEN 2 AND 16),
  snapshot_id TEXT NOT NULL CHECK (length(snapshot_id) = 64),
  packet BLOB NOT NULL
) STRICT;

-- Rebuild private_sync_state so retry_at_ms is permitted for pending v2 multipart uploads
-- (where packet is NULL and pending_format = 2) and disabled sync clears both.
CREATE TABLE private_sync_state_v30 (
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
  reviewed INTEGER NOT NULL DEFAULT 0 CHECK(reviewed IN (0,1)),
  excluded TEXT NOT NULL DEFAULT '[]' CHECK(length(excluded) BETWEEN 2 AND 65536),
  pending_format INTEGER CHECK(pending_format IS NULL OR pending_format = 2),
  pending_snapshot_id TEXT CHECK(pending_snapshot_id IS NULL OR length(pending_snapshot_id) = 64),
  pending_part_count INTEGER CHECK(pending_part_count IS NULL OR pending_part_count BETWEEN 2 AND 16),
  CHECK(packet IS NOT NULL OR pending_format IS NOT NULL OR retry_at_ms IS NULL),
  CHECK(enabled=1 OR (packet IS NULL AND pending_format IS NULL))
) STRICT;
INSERT INTO private_sync_state_v30 (
  singleton, origin, desktop_id, desktop_token, key_epoch, snapshot_key,
  enabled, revision, packet, retry_at_ms, last_sync_at_ms, reviewed, excluded,
  pending_format, pending_snapshot_id, pending_part_count
)
SELECT
  singleton, origin, desktop_id, desktop_token, key_epoch, snapshot_key,
  enabled, revision, packet, retry_at_ms, last_sync_at_ms, reviewed, excluded,
  NULL, NULL, NULL
FROM private_sync_state;
DROP TABLE private_sync_state;
ALTER TABLE private_sync_state_v30 RENAME TO private_sync_state;
