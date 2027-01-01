-- Tournament matches in 3D (docs/adr/0110): an owner may choose one at the ready check, next to hand cricket.
ALTER TABLE tournament.ready
  DROP CONSTRAINT IF EXISTS ready_mode_check,
  ADD CONSTRAINT ready_mode_check CHECK (mode IN ('QUICK', 'TACTICAL', 'THREED'));
CREATE TABLE tournament.timed (
  tournament_id uuid NOT NULL,
  match_no smallint NOT NULL,
  status text NOT NULL CHECK (status IN ('TOSS', 'PLAYING', 'DONE')),
  humans smallint[] NOT NULL CHECK (cardinality(humans) BETWEEN 1 AND 2),
  toss_winner smallint NOT NULL,
  chose_to text CHECK (chose_to IN ('BAT', 'BOWL')),
  surface text NOT NULL CHECK (surface IN ('NORMAL', 'FLAT', 'GREEN', 'DRY')),
  -- Both elevens as they stood when the match began: a match is its seed, its sides and its balls.
  sides jsonb NOT NULL,
  balls jsonb NOT NULL DEFAULT '[]',
  pending jsonb NOT NULL DEFAULT '{}',
  missed jsonb NOT NULL DEFAULT '{}',
  deadline timestamptz,
  touched_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tournament_id, match_no),
  FOREIGN KEY (tournament_id, match_no) REFERENCES tournament.fixtures (tournament_id, match_no) ON DELETE CASCADE
);
