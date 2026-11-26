ALTER TABLE users ADD COLUMN profile_public INTEGER NOT NULL DEFAULT 0 CHECK (profile_public IN (0, 1));
CREATE INDEX users_by_login ON users(login COLLATE NOCASE);
CREATE INDEX days_by_user_date ON days(user_id, date);
