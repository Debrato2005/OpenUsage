-- Preserve immutable readings while expanding the allowed provider adapters.
DROP TRIGGER reading_evidence_legacy_excludes_complete;
ALTER TABLE reading_evidence RENAME TO old_evidence;
CREATE TABLE reading_evidence (
 collection_run_id TEXT PRIMARY KEY NOT NULL REFERENCES collection_runs(id) ON DELETE CASCADE,
 adapter_id TEXT NOT NULL CHECK(adapter_id IN ('codex_app_server','claude_status_line','antigravity_cli')),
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
