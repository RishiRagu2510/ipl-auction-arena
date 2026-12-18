-- Decision D1 (A): the owner's reserve list of real uncapped Indian players. Never auctioned;
-- used only to complete squads still below the minimum (docs/data/reserve-players.md).
ALTER TABLE catalog.players ADD COLUMN is_reserve boolean NOT NULL DEFAULT false;
ALTER TABLE catalog.players ADD CONSTRAINT reserves_are_not_in_the_pool CHECK (NOT (is_reserve AND in_2027_pool));
