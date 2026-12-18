-- Monthly folded totals keep long-term all-time standings bounded as raw daily rows age out.
CREATE TABLE monthly_days (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  month TEXT NOT NULL CHECK (length(month) = 7),
  total_tokens INTEGER NOT NULL CHECK (total_tokens >= 0),
  estimated_value_micros INTEGER CHECK (estimated_value_micros IS NULL OR estimated_value_micros >= 0),
  row_count INTEGER NOT NULL CHECK (row_count >= 1),
  valued_count INTEGER NOT NULL CHECK (valued_count BETWEEN 0 AND row_count),
  active_days INTEGER NOT NULL CHECK (active_days >= 0),
  last_active TEXT NOT NULL CHECK (length(last_active) = 10),
  PRIMARY KEY (user_id, month)
) STRICT;
