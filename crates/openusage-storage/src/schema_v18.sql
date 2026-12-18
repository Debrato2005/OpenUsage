-- Community Capacity Weather (WB-29, SC-041) is off until the person opts in for this account.
ALTER TABLE workbench_preferences ADD COLUMN weather INTEGER NOT NULL DEFAULT 0 CHECK(weather IN (0,1));
