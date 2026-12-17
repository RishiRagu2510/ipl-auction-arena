-- tournament: one per season (README "tournaments"); fixtures and results arrive with phase 4.
CREATE SCHEMA tournament;
CREATE TABLE tournament.tournaments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  season_id uuid NOT NULL UNIQUE REFERENCES league.seasons(id),  -- no cascade: see auction.rooms
  created_at timestamptz NOT NULL DEFAULT now()
);
