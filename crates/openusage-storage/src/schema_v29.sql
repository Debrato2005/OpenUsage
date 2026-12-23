-- Project names need a choice for each tool (OU-PROJ-001 to OU-PROJ-003, SC-060). The older columns
-- local_usage_sessions.project_name and local_usage_records.project only hold raw names from before that choice.
CREATE TABLE project_consents (
 tool TEXT PRIMARY KEY NOT NULL CHECK(length(tool) BETWEEN 1 AND 32),
 -- A new ID for each choice, so that a scan from before a change cannot save a name.
 grant_id TEXT NOT NULL CHECK(length(grant_id)=36),
 granted_at_utc TEXT NOT NULL CHECK(length(granted_at_utc)=24)
) STRICT;

CREATE TABLE projects (
 id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=64 AND id NOT GLOB '*[^0-9a-f]*'),
 tool TEXT NOT NULL CHECK(length(tool) BETWEEN 1 AND 32),
 alias TEXT NOT NULL CHECK(length(alias) BETWEEN 1 AND 512),
 -- The project whose alias a linked group shows. An unlinked project names itself.
 group_id TEXT NOT NULL CHECK(length(group_id)=64)
) STRICT;

CREATE TABLE project_sessions (
 tool TEXT NOT NULL CHECK(length(tool) BETWEEN 1 AND 32),
 -- Empty for a tool whose folders one scan reads together.
 log_source_id TEXT NOT NULL CHECK(length(log_source_id) IN (0,36)),
 session_key TEXT NOT NULL CHECK(length(session_key) BETWEEN 1 AND 256),
 project_id TEXT NOT NULL REFERENCES projects(id),
 -- 1 when project_days already holds the tokens of the session.
 by_day INTEGER NOT NULL CHECK(by_day IN (0,1)),
 PRIMARY KEY(tool,log_source_id,session_key)
) STRICT;

CREATE TABLE project_days (
 log_source_id TEXT NOT NULL REFERENCES log_sources(id),
 project_id TEXT NOT NULL REFERENCES projects(id),
 local_date TEXT NOT NULL CHECK(length(local_date)=10),
 model TEXT NOT NULL CHECK(length(model) BETWEEN 1 AND 128),
 input_tokens TEXT NOT NULL CHECK(length(input_tokens) BETWEEN 1 AND 19 AND input_tokens NOT GLOB '*[^0-9]*'),
 output_tokens TEXT NOT NULL CHECK(length(output_tokens) BETWEEN 1 AND 19 AND output_tokens NOT GLOB '*[^0-9]*'),
 cache_write_tokens TEXT NOT NULL CHECK(length(cache_write_tokens) BETWEEN 1 AND 19 AND cache_write_tokens NOT GLOB '*[^0-9]*'),
 cache_read_tokens TEXT NOT NULL CHECK(length(cache_read_tokens) BETWEEN 1 AND 19 AND cache_read_tokens NOT GLOB '*[^0-9]*'),
 total_tokens TEXT NOT NULL CHECK(length(total_tokens) BETWEEN 1 AND 19 AND total_tokens NOT GLOB '*[^0-9]*'),
 estimated_value_usd_micros TEXT CHECK(estimated_value_usd_micros IS NULL OR (length(estimated_value_usd_micros) BETWEEN 1 AND 19 AND estimated_value_usd_micros NOT GLOB '*[^0-9]*')),
 PRIMARY KEY(log_source_id,local_date,model,project_id)
) STRICT;

CREATE INDEX idx_project_days_date ON project_days(local_date);
