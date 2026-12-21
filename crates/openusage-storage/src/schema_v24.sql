-- Extend profile providers and reading evidence adapters for Slice 3b routes.
ALTER TABLE profiles ADD COLUMN new_provider TEXT NOT NULL DEFAULT 'codex'
 CHECK(new_provider IN ('codex','claude','gemini','antigravity','fixture_api','fixture_device','github-copilot','kiro','openrouter','glm','deepseek','kimi','minimax','cline'));
UPDATE profiles SET new_provider=provider;
ALTER TABLE profiles DROP COLUMN provider;
ALTER TABLE profiles RENAME COLUMN new_provider TO provider;

DROP TRIGGER reading_evidence_legacy_excludes_complete;
ALTER TABLE reading_evidence RENAME TO old_evidence;
CREATE TABLE reading_evidence (
 collection_run_id TEXT PRIMARY KEY NOT NULL REFERENCES collection_runs(id) ON DELETE CASCADE,
 adapter_id TEXT NOT NULL CHECK(adapter_id IN ('codex_app_server','claude_status_line','antigravity_cli','key_api','github_copilot_device','kiro_cli','openrouter_credits','glm_quota','deepseek_balance','kimi_balance','minimax_token_plan','cline_pass')),
 adapter_revision INTEGER NOT NULL CHECK(adapter_revision BETWEEN 1 AND 65535),
 projection_version INTEGER NOT NULL CHECK(projection_version=1),
 source_level TEXT NOT NULL CHECK(source_level IN ('official','unofficial')),
 reading_status TEXT NOT NULL CHECK(reading_status IN ('official','unofficial')),
 check_results TEXT NOT NULL CHECK(length(check_results) BETWEEN 2 AND 512),
 comparison_result TEXT NOT NULL CHECK(comparison_result='not_performed'),
 redacted_response_hash TEXT NOT NULL CHECK(length(redacted_response_hash)=64 AND redacted_response_hash NOT GLOB '*[^0-9a-f]*'),
 format_fingerprint TEXT NOT NULL CHECK(length(format_fingerprint)=64 AND format_fingerprint NOT GLOB '*[^0-9a-f]*'),
 unused_fields TEXT NOT NULL CHECK(length(unused_fields) BETWEEN 2 AND 2048)
) STRICT;
INSERT INTO reading_evidence SELECT * FROM old_evidence;
DROP TABLE old_evidence;
CREATE TRIGGER reading_evidence_immutable BEFORE UPDATE ON reading_evidence
BEGIN SELECT RAISE(ABORT,'immutable reading evidence'); END;
CREATE TRIGGER reading_evidence_no_replacement BEFORE INSERT ON reading_evidence
WHEN EXISTS(SELECT 1 FROM reading_evidence WHERE collection_run_id=NEW.collection_run_id)
BEGIN SELECT RAISE(ABORT,'immutable reading evidence'); END;
CREATE TRIGGER reading_evidence_excludes_legacy BEFORE INSERT ON reading_evidence
WHEN EXISTS(SELECT 1 FROM reading_evidence_legacy WHERE collection_run_id=NEW.collection_run_id)
BEGIN SELECT RAISE(ABORT,'conflicting evidence availability'); END;
CREATE TRIGGER reading_evidence_legacy_excludes_complete BEFORE INSERT ON reading_evidence_legacy
WHEN EXISTS(SELECT 1 FROM reading_evidence WHERE collection_run_id=NEW.collection_run_id)
BEGIN SELECT RAISE(ABORT,'conflicting evidence availability'); END;

-- Per-adapter user enable/disable state (OU-FLEET-006, OU-SRC-004).
CREATE TABLE adapter_settings (
 adapter_id TEXT PRIMARY KEY NOT NULL CHECK(length(adapter_id) BETWEEN 1 AND 64),
 enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
 updated_at TEXT NOT NULL
) STRICT;

-- Exact decimal balance readings per profile (AT-13 sparse preservation, missing != zero).
CREATE TABLE profile_balances (
 profile_id TEXT PRIMARY KEY NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
 observed_at_utc TEXT NOT NULL
) STRICT;

CREATE TABLE profile_balance_entries (
 profile_id TEXT NOT NULL REFERENCES profile_balances(profile_id) ON DELETE CASCADE,
 entry_key TEXT NOT NULL CHECK(length(entry_key) BETWEEN 1 AND 64),
 kind TEXT NOT NULL CHECK(length(kind) BETWEEN 1 AND 64),
 unit TEXT NOT NULL CHECK(length(unit) BETWEEN 1 AND 16),
 amount TEXT NOT NULL CHECK(length(amount) BETWEEN 1 AND 64),
 observed_at_utc TEXT NOT NULL,
 PRIMARY KEY (profile_id, entry_key)
) STRICT;

-- Field-name-only schema change log (AT-46, AT-57, AT-58, AT-59).
CREATE TABLE adapter_changes (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
 observed_at_utc TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('added_field','changed_field','missing_method')),
 fields_json TEXT NOT NULL CHECK(length(fields_json) BETWEEN 2 AND 4096)
) STRICT;

-- Non-email provider account identifier for wrong-account detection (AT-141).
CREATE TABLE provider_account_ids (
 profile_id TEXT PRIMARY KEY NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
 account_id TEXT NOT NULL CHECK(length(account_id) BETWEEN 1 AND 128)
) STRICT;
