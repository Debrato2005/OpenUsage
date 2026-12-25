-- Indexes for hourly maintenance pruning (OU-NFR-017/018) and a tiny version counter
-- for multi-DC cache invalidation without scanning days or rankings (OU-BOARD-010).
CREATE INDEX limits_by_hour ON limits(hour);
CREATE INDEX league_invites_by_expires ON league_invites(expires_at);
CREATE INDEX league_reports_by_created ON league_reports(created_at);

CREATE TABLE board_meta (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  version INTEGER NOT NULL DEFAULT 1
) STRICT;
INSERT INTO board_meta (id, version) VALUES (1, 1);
