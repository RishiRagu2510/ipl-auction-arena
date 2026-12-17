-- auction: one room per season (README "rooms"); lots and the bid ledger arrive with P1-07.
CREATE SCHEMA auction;
CREATE TABLE auction.rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  season_id uuid NOT NULL UNIQUE REFERENCES league.seasons(id),  -- no cascade: league deletion needs the purge job (README)
  created_at timestamptz NOT NULL DEFAULT now()
);
