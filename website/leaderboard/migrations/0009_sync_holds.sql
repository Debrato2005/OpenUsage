-- Track fold progress and short-lived per-(user, month) in-flight sync holds so
-- midnight folding immediately deletes raw daily rows and flags for the general
-- population (OU-BOARD-017, AT-124) while fencing concurrent validated syncs
-- without double-counting, dropped updates, or daily-cap bypasses (OU-BOARD-009/011/014).
CREATE TABLE fold_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  folded_before TEXT CHECK (folded_before IS NULL OR length(folded_before) = 10)
) STRICT;
INSERT INTO fold_state (id, folded_before)
VALUES (1, (SELECT date(max(month) || '-01', '+1 month') FROM monthly_days));

CREATE TABLE sync_holds (
  lease_id TEXT NOT NULL CHECK (length(lease_id) = 36),
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  month TEXT NOT NULL CHECK (length(month) = 7),
  month_start TEXT NOT NULL CHECK (length(month_start) = 10 AND month_start = month || '-01'),
  month_end TEXT NOT NULL CHECK (length(month_end) = 10 AND month_end = date(month || '-01', '+1 month')),
  state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'cleanup')),
  fold_seen_at TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (lease_id, user_id, month)
) STRICT;
CREATE INDEX sync_holds_by_user_month ON sync_holds(user_id, month);
CREATE INDEX sync_holds_by_state ON sync_holds(state, fold_seen_at);
CREATE INDEX sync_holds_by_range ON sync_holds(user_id, month_start, month_end);
CREATE INDEX flags_by_date ON flags(date);
