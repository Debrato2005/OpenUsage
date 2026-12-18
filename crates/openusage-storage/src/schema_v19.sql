-- Multi-provider accounts (SC-042): record provider and auth mode on every profile.
ALTER TABLE profiles ADD COLUMN provider TEXT NOT NULL DEFAULT 'codex' CHECK(provider IN ('codex','claude','gemini','antigravity'));
ALTER TABLE profiles ADD COLUMN auth_mode TEXT NOT NULL DEFAULT 'device_code' CHECK(auth_mode IN ('device_code','browser','status_line','cli','local_only'));
