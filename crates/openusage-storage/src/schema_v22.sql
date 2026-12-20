ALTER TABLE settings ADD COLUMN collection_minutes INTEGER NOT NULL DEFAULT 5 CHECK(collection_minutes BETWEEN 1 AND 60);
