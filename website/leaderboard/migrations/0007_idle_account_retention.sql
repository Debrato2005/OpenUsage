-- Track the last successful upload in service time so accounts idle for twelve calendar months can be deleted.
-- Existing rows stay NULL until either a successful upload records last_upload_at or the first post-migration
-- sweep anchors idle_since conservatively, avoiding premature deletion of legacy accounts.
ALTER TABLE users ADD COLUMN last_upload_at TEXT;
ALTER TABLE users ADD COLUMN idle_since TEXT;
CREATE INDEX users_by_last_upload ON users(last_upload_at);
CREATE INDEX users_by_idle_since ON users(idle_since) WHERE last_upload_at IS NULL;
