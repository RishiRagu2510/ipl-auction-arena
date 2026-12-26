-- Match predictions (docs/adr/0074): each member's pick of a match's winner, for points only. The
-- person, not the franchise, holds it: points stay with whoever picked when a team changes hands.
CREATE TABLE tournament.predictions (
  tournament_id uuid NOT NULL,
  match_no smallint NOT NULL,
  user_id uuid NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  pick smallint NOT NULL CHECK (pick BETWEEN 1 AND 10),
  picked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tournament_id, match_no, user_id),
  FOREIGN KEY (tournament_id, match_no) REFERENCES tournament.fixtures (tournament_id, match_no) ON DELETE CASCADE
);
CREATE INDEX predictions_user_idx ON tournament.predictions (user_id);
