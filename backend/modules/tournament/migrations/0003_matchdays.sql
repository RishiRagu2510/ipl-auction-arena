-- P4-03: running the league stage matchday by matchday (README "Live sessions": lineups 3 minutes,
-- ready check 45 seconds; docs/adr/0043). Owner decisions (19 December 2026): the creator starts
-- the matches once and they run on their own (pausable); the ready check is a presence check;
-- a missed lineup reuses the owner's last one, else the AI's.

-- Where the league stage is. One row per tournament once its matches have started.
CREATE TABLE tournament.stage (
  tournament_id uuid PRIMARY KEY REFERENCES tournament.tournaments(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('RUNNING', 'PAUSED', 'DONE')),
  matchday smallint NOT NULL CHECK (matchday BETWEEN 1 AND 10),
  step text CHECK (step IN ('LINEUPS', 'READY')),
  deadline timestamptz,
  remaining_ms integer CHECK (remaining_ms >= 0),
  -- Frozen when the matches start, so every match of the season uses the same inputs.
  base_rates_version text NOT NULL,
  ratings_version text NOT NULL,
  -- How long each step lasts (README: lineups 3 minutes, ready check 45 seconds).
  lineup_ms integer NOT NULL CHECK (lineup_ms > 0),
  ready_ms integer NOT NULL CHECK (ready_ms > 0),
  started_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'RUNNING') = (deadline IS NOT NULL)),
  CHECK ((status = 'PAUSED') = (remaining_ms IS NOT NULL)),
  CHECK ((status = 'DONE') = (step IS NULL))
);

-- The lineup each franchise used (or has submitted so far) on a matchday.
CREATE TABLE tournament.lineups (
  tournament_id uuid NOT NULL REFERENCES tournament.tournaments(id) ON DELETE CASCADE,
  matchday smallint NOT NULL CHECK (matchday BETWEEN 1 AND 10),
  franchise_id smallint NOT NULL CHECK (franchise_id BETWEEN 1 AND 10),
  batting_order bigint[] NOT NULL CHECK (cardinality(batting_order) = 11),
  substitutes bigint[] NOT NULL CHECK (cardinality(substitutes) <= 5),
  captain_id bigint NOT NULL,
  keeper_id bigint NOT NULL,
  -- OWNER: submitted; LAST: the owner's last submitted lineup; AI: picked by the AI.
  source text NOT NULL CHECK (source IN ('OWNER', 'LAST', 'AI')),
  submitted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tournament_id, matchday, franchise_id),
  CHECK (captain_id = ANY (batting_order) AND keeper_id = ANY (batting_order))
);

-- Owners who pressed Ready in a matchday's ready check.
CREATE TABLE tournament.ready (
  tournament_id uuid NOT NULL REFERENCES tournament.tournaments(id) ON DELETE CASCADE,
  matchday smallint NOT NULL CHECK (matchday BETWEEN 1 AND 10),
  franchise_id smallint NOT NULL CHECK (franchise_id BETWEEN 1 AND 10),
  ready_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tournament_id, matchday, franchise_id)
);

-- A played match: the seed and engine version (README "Keeping it cheap": a match can be rebuilt),
-- the summary the table and screens read, and the full scorecard with every ball.
CREATE TABLE tournament.results (
  tournament_id uuid NOT NULL,
  match_no smallint NOT NULL,
  seed bigint NOT NULL CHECK (seed BETWEEN 0 AND 4294967295),
  engine_version text NOT NULL,
  winner smallint CHECK (winner BETWEEN 1 AND 10),
  home_covered boolean NOT NULL,
  away_covered boolean NOT NULL,
  summary jsonb NOT NULL,
  card jsonb NOT NULL,
  played_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tournament_id, match_no),
  FOREIGN KEY (tournament_id, match_no) REFERENCES tournament.fixtures (tournament_id, match_no) ON DELETE CASCADE
);
