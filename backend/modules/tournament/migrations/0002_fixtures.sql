-- P4-01: a season's league-stage fixtures (README "Tournament"; docs/adr/0041). Made from the Table
-- A/B draw when the season is created: each team plays the other 4 in its table once (or twice with
-- group_meetings 2), 2 home and 2 away per meeting, at most one match per team per matchday.
CREATE TABLE tournament.fixtures (
  tournament_id uuid NOT NULL REFERENCES tournament.tournaments(id) ON DELETE CASCADE,
  match_no smallint NOT NULL CHECK (match_no BETWEEN 1 AND 40),
  matchday smallint NOT NULL CHECK (matchday BETWEEN 1 AND 10),
  round smallint NOT NULL CHECK (round BETWEEN 1 AND 10),
  tbl char(1) NOT NULL CHECK (tbl IN ('A', 'B')),
  home smallint NOT NULL CHECK (home BETWEEN 1 AND 10),
  away smallint NOT NULL CHECK (away BETWEEN 1 AND 10),
  status text NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN ('SCHEDULED', 'PLAYED', 'NO_RESULT')),
  PRIMARY KEY (tournament_id, match_no),
  UNIQUE (tournament_id, matchday, home),
  UNIQUE (tournament_id, matchday, away),
  CHECK (home <> away)
);
ALTER TABLE tournament.tournaments ADD COLUMN group_meetings smallint NOT NULL DEFAULT 1 CHECK (group_meetings IN (1, 2));
