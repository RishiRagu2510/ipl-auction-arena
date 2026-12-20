-- The trade window (owner decisions, 20 December 2026; docs/adr/0065): after each season's auction
-- the season waits in TRADES while human owners swap players; the creator starts the season, or it
-- starts by itself at trade_deadline (48 hours). A traded player's contract carries source TRADE
-- and the franchise he came from.
ALTER TABLE league.seasons DROP CONSTRAINT seasons_status_check;
ALTER TABLE league.seasons ADD CONSTRAINT seasons_status_check
  CHECK (status IN ('SETUP','RETENTION','AUCTION','TRADES','LEAGUE_STAGE','PLAYOFFS','COMPLETE','ARCHIVED'));
ALTER TABLE league.seasons ADD COLUMN trade_deadline timestamptz;

ALTER TABLE league.contracts DROP CONSTRAINT contracts_source_check;
ALTER TABLE league.contracts ADD CONSTRAINT contracts_source_check
  CHECK (source IN ('AUCTION','ACCELERATED','RETAINED','RTM','FILL','TRADE'));
ALTER TABLE league.contracts ADD COLUMN traded_from smallint;  -- the franchise a TRADE came from

-- One offer: `from_franchise` gives `give` and receives `take` from `to_franchise`.
CREATE TABLE league.trades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  season_id uuid NOT NULL REFERENCES league.seasons(id) ON DELETE CASCADE,
  league_id uuid NOT NULL REFERENCES league.leagues(id) ON DELETE CASCADE,
  from_franchise smallint NOT NULL,
  to_franchise smallint NOT NULL CHECK (to_franchise <> from_franchise),
  give bigint[] NOT NULL CHECK (cardinality(give) BETWEEN 1 AND 25),
  take bigint[] NOT NULL CHECK (cardinality(take) BETWEEN 1 AND 25),
  -- PENDING until answered; VOID when a player in it moved in another trade, or the window closed.
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING','ACCEPTED','DECLINED','WITHDRAWN','VOID')),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz
);
CREATE INDEX trades_by_season ON league.trades (season_id, status);
