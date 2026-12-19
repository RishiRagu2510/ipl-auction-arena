-- P4-04: the playoffs and each player's line in every match (README "Playoffs"; docs/adr/0044).
-- Owner decisions (19 December 2026): 3 playoff matchdays after the league stage (Qualifier 1 and
-- the Eliminator, then Qualifier 2, then the Final), each with lineups and a ready check.

-- Playoff fixtures live beside the league's: stage says which match it is; only league matches
-- belong to Table A or B. Up to 40 league matches plus 4 playoffs over up to 13 matchdays.
ALTER TABLE tournament.fixtures
  ADD COLUMN stage text NOT NULL DEFAULT 'LEAGUE' CHECK (stage IN ('LEAGUE', 'Q1', 'ELIM', 'Q2', 'FINAL')),
  ALTER COLUMN tbl DROP NOT NULL,
  DROP CONSTRAINT fixtures_match_no_check,
  DROP CONSTRAINT fixtures_matchday_check,
  ADD CONSTRAINT fixtures_match_no_check CHECK (match_no BETWEEN 1 AND 44),
  ADD CONSTRAINT fixtures_matchday_check CHECK (matchday BETWEEN 1 AND 13),
  ADD CONSTRAINT fixtures_table_check CHECK ((stage = 'LEAGUE') = (tbl IS NOT NULL));
CREATE UNIQUE INDEX fixtures_one_per_playoff ON tournament.fixtures (tournament_id, stage) WHERE stage <> 'LEAGUE';

ALTER TABLE tournament.stage
  DROP CONSTRAINT stage_matchday_check,
  ADD CONSTRAINT stage_matchday_check CHECK (matchday BETWEEN 1 AND 13),
  -- The playoff seeds, once the league stage is over (#1 to #4).
  ADD COLUMN seeds smallint[] CHECK (seeds IS NULL OR cardinality(seeds) = 4);
ALTER TABLE tournament.lineups
  DROP CONSTRAINT lineups_matchday_check,
  ADD CONSTRAINT lineups_matchday_check CHECK (matchday BETWEEN 1 AND 13);
ALTER TABLE tournament.ready
  DROP CONSTRAINT ready_matchday_check,
  ADD CONSTRAINT ready_matchday_check CHECK (matchday BETWEEN 1 AND 13);

-- Each player's batting and bowling in a match (20-over innings only; Super Overs never count).
-- The caps read these; phase 5's Arena record and rating update will too.
CREATE TABLE tournament.player_lines (
  tournament_id uuid NOT NULL,
  match_no smallint NOT NULL,
  player_id bigint NOT NULL,
  franchise_id smallint NOT NULL CHECK (franchise_id BETWEEN 1 AND 10),
  batted boolean NOT NULL,
  runs integer NOT NULL CHECK (runs >= 0),
  balls integer NOT NULL CHECK (balls >= 0),
  fours integer NOT NULL CHECK (fours >= 0),
  sixes integer NOT NULL CHECK (sixes >= 0),
  out boolean NOT NULL,
  balls_bowled integer NOT NULL CHECK (balls_bowled BETWEEN 0 AND 24),
  runs_conceded integer NOT NULL CHECK (runs_conceded >= 0),
  wickets integer NOT NULL CHECK (wickets BETWEEN 0 AND 10),
  PRIMARY KEY (tournament_id, match_no, player_id),
  FOREIGN KEY (tournament_id, match_no) REFERENCES tournament.results (tournament_id, match_no) ON DELETE CASCADE
);
