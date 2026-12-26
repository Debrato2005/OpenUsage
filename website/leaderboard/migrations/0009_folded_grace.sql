-- Keep a bounded grace window of folded daily rows and flags so late syncs that passed
-- validation before a midnight fold still deduplicate, enforce daily caps across devices
-- and tools, and recompute monthly_days atomically without double counting.
ALTER TABLE monthly_days ADD COLUMN backed INTEGER NOT NULL DEFAULT 0 CHECK (backed IN (0, 1));
CREATE INDEX monthly_days_by_backed_month ON monthly_days(month) WHERE backed = 1;

CREATE TABLE fold_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  folded_before TEXT CHECK (folded_before IS NULL OR length(folded_before) = 10),
  pruned_before TEXT CHECK (pruned_before IS NULL OR length(pruned_before) = 10)
) STRICT;
INSERT INTO fold_state (id, folded_before, pruned_before)
VALUES (1, (SELECT date(max(month) || '-01', '+1 month') FROM monthly_days), NULL);

CREATE TABLE folded_days (
  user_id INTEGER NOT NULL,
  device_id TEXT NOT NULL,
  date TEXT NOT NULL CHECK (length(date) = 10),
  month TEXT NOT NULL CHECK (length(month) = 7 AND month = substr(date, 1, 7)),
  tool TEXT NOT NULL CHECK (length(tool) BETWEEN 1 AND 32),
  model TEXT NOT NULL CHECK (length(model) BETWEEN 1 AND 64),
  input_tokens INTEGER CHECK (input_tokens IS NULL OR input_tokens BETWEEN 0 AND 1000000000000),
  output_tokens INTEGER CHECK (output_tokens IS NULL OR output_tokens BETWEEN 0 AND 1000000000000),
  cache_read_tokens INTEGER CHECK (cache_read_tokens IS NULL OR cache_read_tokens BETWEEN 0 AND 1000000000000),
  cache_write_tokens INTEGER CHECK (cache_write_tokens IS NULL OR cache_write_tokens BETWEEN 0 AND 1000000000000),
  total_tokens INTEGER NOT NULL CHECK (total_tokens BETWEEN 0 AND 1000000000000),
  estimated_value_micros INTEGER CHECK (estimated_value_micros IS NULL OR estimated_value_micros BETWEEN 0 AND 1000000000000),
  CHECK (total_tokens >= coalesce(input_tokens, 0) + coalesce(output_tokens, 0) + coalesce(cache_read_tokens, 0) + coalesce(cache_write_tokens, 0)),
  CHECK (input_tokens IS NULL OR output_tokens IS NULL OR cache_read_tokens IS NULL OR cache_write_tokens IS NULL
    OR total_tokens = input_tokens + output_tokens + cache_read_tokens + cache_write_tokens),
  PRIMARY KEY (user_id, device_id, date, tool, model),
  FOREIGN KEY (user_id, device_id) REFERENCES devices(user_id, device_id) ON DELETE CASCADE
) STRICT;
CREATE INDEX folded_days_by_date ON folded_days(date);
CREATE INDEX folded_days_by_user_date ON folded_days(user_id, date);
CREATE INDEX folded_days_by_user_month ON folded_days(user_id, month);

CREATE TABLE folded_flags (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL CHECK (length(date) = 10),
  cleared INTEGER NOT NULL DEFAULT 0 CHECK (cleared IN (0, 1)),
  PRIMARY KEY (user_id, date)
) STRICT;
CREATE INDEX folded_flags_by_date ON folded_flags(date);
CREATE INDEX flags_by_date ON flags(date);
