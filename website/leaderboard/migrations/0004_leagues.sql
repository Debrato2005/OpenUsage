-- Friends and Leagues (WB-28, SC-041). Private invite-only groups beside public Rank.
-- A league stores no copy of usage. Standings read the same rows as public Rank, so leaving
-- a league or the service removes the member's numbers from every league at once.

-- Joining for a league alone never lists the account on public Rank. Existing accounts stay listed.
ALTER TABLE users ADD COLUMN listed INTEGER NOT NULL DEFAULT 1 CHECK (listed IN (0, 1));

CREATE TABLE leagues (
  id INTEGER PRIMARY KEY,
  -- A random public handle. The internal ID never leaves the service.
  handle TEXT NOT NULL UNIQUE CHECK (length(handle) = 24),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE league_members (
  league_id INTEGER NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- A group alias. The GitHub login never appears in a league.
  alias TEXT NOT NULL CHECK (length(alias) BETWEEN 1 AND 24),
  organizer INTEGER NOT NULL DEFAULT 0 CHECK (organizer IN (0, 1)),
  joined_at TEXT NOT NULL,
  PRIMARY KEY (league_id, user_id),
  UNIQUE (league_id, alias)
) STRICT;
CREATE INDEX league_members_by_user ON league_members(user_id);

-- One-use invitations. Only the SHA-256 of the code is stored.
CREATE TABLE league_invites (
  code_hash TEXT PRIMARY KEY CHECK (length(code_hash) = 64),
  league_id INTEGER NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  -- Set once when the invitation is accepted or declined. A used invitation never works again.
  used_at TEXT
) STRICT;
CREATE INDEX league_invites_by_creator ON league_invites(created_by, created_at);

-- A block hides two members from each other in that league. Removal by the organizer bans a return.
CREATE TABLE league_blocks (
  league_id INTEGER NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  blocker INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (league_id, blocker, blocked)
) STRICT;
CREATE TABLE league_bans (
  league_id INTEGER NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (league_id, user_id)
) STRICT;

-- Reports hold a fixed reason and no free text. The hourly cleanup removes them after 30 days.
CREATE TABLE league_reports (
  id INTEGER PRIMARY KEY,
  league_id INTEGER NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  reporter INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reported INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (reason IN ('implausible', 'alias', 'spam', 'other')),
  created_at TEXT NOT NULL,
  UNIQUE (league_id, reporter, reported)
) STRICT;
