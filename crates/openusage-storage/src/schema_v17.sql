-- What a linked desktop may share. Nothing uploads until the user reviews it once per link.
ALTER TABLE private_sync_state ADD COLUMN reviewed INTEGER NOT NULL DEFAULT 0 CHECK(reviewed IN (0,1));
ALTER TABLE private_sync_state ADD COLUMN excluded TEXT NOT NULL DEFAULT '[]' CHECK(length(excluded) BETWEEN 2 AND 65536);
