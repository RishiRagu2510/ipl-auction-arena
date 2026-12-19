-- P4-05: the tactical match center (docs/adr/0045). Owner decisions (19 December 2026): at the
-- ready check an owner chooses to play over by over or to simulate quickly; before each over a
-- tactical owner calls the batting intent, the bowler and the Impact swap within 20 seconds
-- (missed calls are the AI's); the matchday waits for tactical matches.
ALTER TABLE tournament.ready
  ADD COLUMN mode text NOT NULL DEFAULT 'QUICK' CHECK (mode IN ('QUICK', 'TACTICAL'));

ALTER TABLE tournament.stage
  DROP CONSTRAINT stage_step_check,
  ADD CONSTRAINT stage_step_check CHECK (step IN ('LINEUPS', 'READY', 'PLAYING')),
  -- How long a call window lasts (20 seconds).
  ADD COLUMN call_ms integer NOT NULL DEFAULT 20000 CHECK (call_ms > 0);

-- A match being played over by over. The match is always the seed, the lineups and these calls:
-- the server replays it to the current window, so nothing else needs storing.
CREATE TABLE tournament.live (
  tournament_id uuid NOT NULL,
  match_no smallint NOT NULL,
  tactical smallint[] NOT NULL CHECK (cardinality(tactical) BETWEEN 1 AND 2),
  status text NOT NULL CHECK (status IN ('LIVE', 'DONE')),
  -- The call window now: the over about to be bowled (innings 2 over 0 is the innings break).
  innings smallint CHECK (innings IN (1, 2)),
  over smallint CHECK (over BETWEEN 0 AND 19),
  batting smallint,
  fielding smallint,
  deadline timestamptz,
  confirmed smallint[] NOT NULL DEFAULT '{}',
  calls jsonb NOT NULL DEFAULT '[]',
  started_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tournament_id, match_no),
  FOREIGN KEY (tournament_id, match_no) REFERENCES tournament.fixtures (tournament_id, match_no) ON DELETE CASCADE,
  CHECK ((status = 'LIVE') = (deadline IS NOT NULL))
);
