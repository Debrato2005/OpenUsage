-- Private, local-only planning state. No provider content or inferred work labels.
CREATE TABLE reserves (
 profile_id TEXT NOT NULL,
 binding_id TEXT NOT NULL,
 limit_id TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('primary','secondary')),
 duration INTEGER NOT NULL CHECK(duration BETWEEN 1 AND 9007199254740991),
 reserve INTEGER NOT NULL CHECK(reserve BETWEEN 0 AND 99),
 alerts INTEGER NOT NULL CHECK(alerts IN (0,1)),
 enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
 baseline TEXT NOT NULL,
 PRIMARY KEY(profile_id,limit_id,role),
 FOREIGN KEY(baseline,profile_id,binding_id,limit_id) REFERENCES quota_limits(collection_run_id,profile_id,binding_id,limit_id),
 FOREIGN KEY(baseline,limit_id,role) REFERENCES quota_reset_assessments(collection_run_id,limit_id,window_role)
) STRICT;
CREATE TABLE recovery_watches (
 profile_id TEXT NOT NULL,
 watch_id TEXT NOT NULL CHECK(length(watch_id)=36),
 limit_id TEXT NOT NULL,
 role TEXT NOT NULL,
 armed_run TEXT NOT NULL,
 armed_at TEXT NOT NULL,
 PRIMARY KEY(profile_id,limit_id,role),
 FOREIGN KEY(profile_id,limit_id,role) REFERENCES reserves(profile_id,limit_id,role),
 FOREIGN KEY(armed_run,limit_id,role) REFERENCES quota_reset_assessments(collection_run_id,limit_id,window_role)
) STRICT;
CREATE TABLE work_blocks (
 id TEXT PRIMARY KEY CHECK(length(id)=36),
 profile_id TEXT NOT NULL,
 binding_id TEXT NOT NULL,
 started_at TEXT NOT NULL,
 ended_at TEXT CHECK(ended_at IS NULL OR ended_at >= started_at),
 FOREIGN KEY(binding_id,profile_id) REFERENCES profile_identity_events(id,profile_id)
) STRICT;
CREATE UNIQUE INDEX active_block ON work_blocks(profile_id) WHERE ended_at IS NULL;
CREATE INDEX block_history ON work_blocks(profile_id,started_at DESC);
CREATE TABLE workbench_preferences (
 profile_id TEXT PRIMARY KEY REFERENCES profiles(id),
 visited_at TEXT,
 ghost INTEGER NOT NULL DEFAULT 1 CHECK(ghost IN (0,1)),
 renewal INTEGER NOT NULL DEFAULT 0 CHECK(renewal IN (0,1))
) STRICT;
CREATE TABLE workbench_events (
 id TEXT PRIMARY KEY CHECK(length(id)=36),
 profile_id TEXT NOT NULL REFERENCES profiles(id),
 kind TEXT NOT NULL CHECK(kind IN ('reserve','recovered','renewal')),
 reference TEXT NOT NULL CHECK(length(reference)=36),
 observed_at TEXT NOT NULL,
 run_id TEXT,
 limit_id TEXT,
 role TEXT,
 reserve INTEGER,
 deadline TEXT,
 state TEXT NOT NULL CHECK(state IN ('queued','combined','dismissed','uncertain','submitted','failed','suppressed')),
 FOREIGN KEY(run_id,limit_id,role) REFERENCES quota_reset_assessments(collection_run_id,limit_id,window_role),
 CHECK((kind='reserve' AND run_id IS NOT NULL AND limit_id IS NOT NULL AND role IS NOT NULL AND reserve IS NOT NULL AND reserve BETWEEN 0 AND 99 AND deadline IS NULL)
 OR (kind='recovered' AND run_id IS NOT NULL AND limit_id IS NULL AND role IS NULL AND reserve IS NULL AND deadline IS NULL)
 OR (kind='renewal' AND run_id IS NULL AND limit_id IS NULL AND role IS NULL AND reserve IS NULL AND deadline IS NOT NULL AND length(deadline)=10))
) STRICT;
CREATE UNIQUE INDEX one_margin_warning ON workbench_events(profile_id,reference,limit_id,role) WHERE kind='reserve';
CREATE UNIQUE INDEX one_watch_delivery ON workbench_events(reference) WHERE kind='recovered';
CREATE UNIQUE INDEX one_renewal_warning ON workbench_events(reference,deadline) WHERE kind='renewal';
CREATE INDEX workbench_queue ON workbench_events(state,observed_at);
CREATE INDEX workbench_history ON workbench_events(profile_id,observed_at DESC);
