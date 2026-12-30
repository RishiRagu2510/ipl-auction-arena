-- Both sides' stars in a hand cricket match (docs/adr/0085), fixed when it begins. Matches already being
-- played have none.
ALTER TABLE tournament.hand ADD COLUMN stars jsonb NOT NULL DEFAULT '[]';
