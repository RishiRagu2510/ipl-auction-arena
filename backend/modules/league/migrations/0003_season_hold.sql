-- P1-10 (owner decision): a season whose squads cannot all reach the minimum stays in AUCTION,
-- with the short franchises named here, until the reserve list allows it to finish.
ALTER TABLE league.seasons ADD COLUMN held jsonb;  -- null: not held; else [{"franchiseId":n,"missing":m}]
