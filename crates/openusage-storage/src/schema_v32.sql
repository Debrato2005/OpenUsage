-- Index grouped session activity lookups so bounded window reads stay proportional to matches.
CREATE INDEX local_usage_records_by_activity ON local_usage_records(tool,kind,last_activity_utc);
