-- P1-07: seconds between one lot closing and the next opening (owner decision: 3 by default).
ALTER TABLE league.leagues
  ADD COLUMN lot_gap_seconds smallint NOT NULL DEFAULT 3 CHECK (lot_gap_seconds BETWEEN 0 AND 30);
