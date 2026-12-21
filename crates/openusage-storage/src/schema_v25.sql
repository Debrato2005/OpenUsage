-- Persisted presentation layout for the Compare accounts roster (OU-FLEET-001, AT-139).
CREATE TABLE roster_layout (
 id INTEGER PRIMARY KEY CHECK(id=1),
 layout_json TEXT NOT NULL CHECK(length(layout_json) BETWEEN 2 AND 65536),
 updated_at TEXT NOT NULL
) STRICT;
