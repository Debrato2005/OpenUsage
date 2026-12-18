-- Community Capacity Weather (WB-29, SC-041). A joined person who opts in sends one yes or no
-- per group and three-hour UTC block: whether their own Unusual badge is on. No amounts or times.
-- Raw votes are deleted within 24 hours. Only publishable block totals stay, with no person.
CREATE TABLE weather_votes (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  grp TEXT NOT NULL CHECK (length(grp) BETWEEN 1 AND 64),
  block INTEGER NOT NULL CHECK (block >= 0),
  unusual INTEGER NOT NULL CHECK (unusual IN (0, 1)),
  PRIMARY KEY (user_id, grp, block)
) STRICT;
CREATE INDEX weather_votes_by_block ON weather_votes(block);
CREATE TABLE weather_blocks (
  grp TEXT NOT NULL CHECK (length(grp) BETWEEN 1 AND 64),
  block INTEGER NOT NULL CHECK (block >= 0),
  participants INTEGER NOT NULL CHECK (participants >= 25),
  unusual INTEGER NOT NULL CHECK (unusual >= 5 AND participants - unusual >= 5),
  PRIMARY KEY (grp, block)
) STRICT;
