-- A tool that reports no token types uploads its total only (SC-037). A missing type stays NULL.
-- It never becomes zero. SQLite cannot change a CHECK in place, so this migration rebuilds days.
CREATE TABLE days_new (
  user_id INTEGER NOT NULL,
  device_id TEXT NOT NULL,
  date TEXT NOT NULL CHECK (length(date) = 10),
  tool TEXT NOT NULL CHECK (length(tool) BETWEEN 1 AND 32),
  model TEXT NOT NULL CHECK (length(model) BETWEEN 1 AND 64),
  input_tokens INTEGER CHECK (input_tokens IS NULL OR input_tokens BETWEEN 0 AND 1000000000000),
  output_tokens INTEGER CHECK (output_tokens IS NULL OR output_tokens BETWEEN 0 AND 1000000000000),
  cache_read_tokens INTEGER CHECK (cache_read_tokens IS NULL OR cache_read_tokens BETWEEN 0 AND 1000000000000),
  cache_write_tokens INTEGER CHECK (cache_write_tokens IS NULL OR cache_write_tokens BETWEEN 0 AND 1000000000000),
  total_tokens INTEGER NOT NULL CHECK (total_tokens BETWEEN 0 AND 1000000000000),
  estimated_value_micros INTEGER CHECK (estimated_value_micros IS NULL OR estimated_value_micros BETWEEN 0 AND 1000000000000),
  -- The total covers the reported types. It equals their sum when all four types are present.
  CHECK (total_tokens >= coalesce(input_tokens, 0) + coalesce(output_tokens, 0) + coalesce(cache_read_tokens, 0) + coalesce(cache_write_tokens, 0)),
  CHECK (input_tokens IS NULL OR output_tokens IS NULL OR cache_read_tokens IS NULL OR cache_write_tokens IS NULL
    OR total_tokens = input_tokens + output_tokens + cache_read_tokens + cache_write_tokens),
  PRIMARY KEY (user_id, device_id, date, tool, model),
  FOREIGN KEY (user_id, device_id) REFERENCES devices(user_id, device_id) ON DELETE CASCADE
) STRICT;
INSERT INTO days_new SELECT user_id, device_id, date, tool, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, total_tokens, estimated_value_micros FROM days;
DROP TABLE days;
ALTER TABLE days_new RENAME TO days;
CREATE INDEX days_by_date ON days(date);
CREATE INDEX days_by_user_date ON days(user_id, date);
