-- A missing-input day has raw evidence but no disjoint component row (OU-LOG-011).
ALTER TABLE local_usage_differences RENAME TO old_usage_differences;
CREATE TABLE local_usage_differences (
 id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
 log_source_id TEXT NOT NULL,
 local_date TEXT NOT NULL,
 model TEXT NOT NULL,
 saved_total_tokens TEXT NOT NULL CHECK(length(saved_total_tokens) BETWEEN 1 AND 19 AND saved_total_tokens NOT GLOB '*[^0-9]*'),
 new_total_tokens TEXT NOT NULL CHECK(length(new_total_tokens) BETWEEN 1 AND 19 AND new_total_tokens NOT GLOB '*[^0-9]*'),
 scan_at_utc TEXT NOT NULL,
 FOREIGN KEY(log_source_id) REFERENCES log_sources(id),
 -- A repeated lower scan saves no second copy of the same difference.
 UNIQUE(log_source_id,local_date,model,saved_total_tokens,new_total_tokens)
) STRICT;

INSERT INTO local_usage_differences SELECT * FROM old_usage_differences;
DROP TABLE old_usage_differences;
