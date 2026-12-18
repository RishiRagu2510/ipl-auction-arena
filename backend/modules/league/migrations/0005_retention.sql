-- P2-02 retention window (README "Retention window"; docs/adr/0031).
-- When the window closed (NULL while open). The season stays in RETENTION until its auction starts.
ALTER TABLE league.seasons ADD COLUMN retention_closed_at timestamptz;
CREATE INDEX seasons_retention_due ON league.seasons (retention_deadline)
  WHERE status = 'RETENTION' AND retention_closed_at IS NULL;

-- Each franchise's picks for a season, in pick order. Hidden from other members until the window
-- closes. source: OWNER (submitted), DEFAULT (retention_default for a missed deadline), BOT.
CREATE TABLE league.retention_picks (
  season_id uuid NOT NULL REFERENCES league.seasons(id) ON DELETE CASCADE,
  franchise_id smallint NOT NULL CHECK (franchise_id BETWEEN 1 AND 10),
  player_ids bigint[] NOT NULL CHECK (cardinality(player_ids) <= 25),
  prices integer[] NOT NULL CHECK (cardinality(prices) = cardinality(player_ids)),
  source text NOT NULL CHECK (source IN ('OWNER','DEFAULT','BOT')),
  submitted_by uuid REFERENCES identity.users(id) ON DELETE SET NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (season_id, franchise_id)
);
