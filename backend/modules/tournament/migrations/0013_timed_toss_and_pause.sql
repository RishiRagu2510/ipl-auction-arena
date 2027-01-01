-- Matches in 3D (docs/adr/0112): a toss that is called, pausing, and the rules a match was begun with.
ALTER TABLE tournament.timed
  ALTER COLUMN toss_winner DROP NOT NULL,
  ADD COLUMN caller smallint,
  ADD COLUMN call text CHECK (call IN ('HEADS', 'TAILS')),
  ADD COLUMN paused_by smallint,
  ADD COLUMN paused_until timestamptz,
  -- 1: begun before no-balls by the computer; such a match must be worked out as it began.
  ADD COLUMN rules smallint NOT NULL DEFAULT 1;
