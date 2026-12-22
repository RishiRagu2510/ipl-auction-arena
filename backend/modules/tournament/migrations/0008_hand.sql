-- Hand cricket and the toss: every match with a human owner is played as hand cricket after a toss.
CREATE TABLE IF NOT EXISTS tournament.hand (
  tournament_id uuid NOT NULL,
  match_no smallint NOT NULL,
  status text NOT NULL CHECK (status IN ('TOSS_CALL', 'TOSS_CHOICE', 'PLAYING', 'DONE')),
  humans smallint[] NOT NULL CHECK (cardinality(humans) BETWEEN 1 AND 2),
  caller smallint NOT NULL,
  call text CHECK (call IN ('HEADS', 'TAILS')),
  coin text CHECK (coin IN ('HEADS', 'TAILS')),
  toss_winner smallint,
  chose_to text CHECK (chose_to IN ('BAT', 'BOWL')),
  balls jsonb NOT NULL DEFAULT '[]',
  bowlers jsonb NOT NULL DEFAULT '[]',
  pending jsonb NOT NULL DEFAULT '{}',
  deadline timestamptz,
  remaining_ms integer,
  PRIMARY KEY (tournament_id, match_no),
  FOREIGN KEY (tournament_id, match_no) REFERENCES tournament.fixtures (tournament_id, match_no) ON DELETE CASCADE
);
