-- Nonces of the website refresh proofs that this key epoch accepted, oldest first, 12 bytes each (OU-SYNC-018, SC-070).
ALTER TABLE private_sync_state ADD COLUMN refresh_nonces BLOB NOT NULL DEFAULT x'' CHECK(length(refresh_nonces) <= 3072 AND length(refresh_nonces) % 12 = 0);
