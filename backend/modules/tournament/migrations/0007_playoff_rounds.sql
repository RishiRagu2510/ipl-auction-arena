-- P4-07 fix: with two meetings per pair the league stage has 10 matchdays, so the playoffs fall on
-- matchdays 11 to 13; a playoff fixture's round is its matchday (found by "Simulate the rest").
ALTER TABLE tournament.fixtures
  DROP CONSTRAINT fixtures_round_check,
  ADD CONSTRAINT fixtures_round_check CHECK (round BETWEEN 1 AND 13);
