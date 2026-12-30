-- What owners change in their sides during a hand cricket match (docs/adr/0081): the order of the
-- batters still to come, and the Impact Player. Matches already being played have none.
ALTER TABLE tournament.hand ADD COLUMN changes jsonb NOT NULL DEFAULT '[]';
