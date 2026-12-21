-- Verified identity metadata for deduplication/attribution (OU-DUP-001, OU-DUP-002, OU-ID-013, AT-07, AT-63, AT-64)
-- and provider account IDs extracted from local session metadata (OQ-1).
CREATE TABLE profile_identities (
 profile_id TEXT PRIMARY KEY NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
 provider_group TEXT NOT NULL CHECK(length(provider_group) BETWEEN 1 AND 64),
 source_label TEXT NOT NULL CHECK(length(source_label) BETWEEN 1 AND 128),
 source_level TEXT NOT NULL CHECK(source_level IN ('official','unofficial','provisional')),
 returned_email TEXT CHECK(returned_email IS NULL OR length(returned_email) BETWEEN 1 AND 254),
 verified_account_id TEXT CHECK(verified_account_id IS NULL OR (source_level = 'official' AND length(verified_account_id) BETWEEN 1 AND 128)),
 activity_tokens TEXT CHECK(activity_tokens IS NULL OR (length(activity_tokens) BETWEEN 1 AND 39 AND activity_tokens NOT GLOB '*[^0-9]*')),
 updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE local_session_accounts (
 log_source_id TEXT NOT NULL,
 tool TEXT NOT NULL,
 session_key TEXT NOT NULL CHECK(length(session_key) BETWEEN 1 AND 256),
 provider_account_id TEXT NOT NULL CHECK(length(provider_account_id) BETWEEN 1 AND 128),
 updated_at_utc TEXT NOT NULL,
 PRIMARY KEY (log_source_id, session_key),
 FOREIGN KEY (log_source_id, session_key) REFERENCES local_usage_sessions(log_source_id, session_key) ON DELETE CASCADE
) STRICT;
