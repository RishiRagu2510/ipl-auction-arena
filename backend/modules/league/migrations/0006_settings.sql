-- P3-01: league settings the creator can change (owner decisions, 19 Dec 2026; docs/adr/0037).
-- A mega auction every 2 to 10 seasons; a mini season keeps at most 10 players.
ALTER TABLE league.leagues ADD CONSTRAINT mega_every_range CHECK (mega_every BETWEEN 2 AND 10);
ALTER TABLE league.leagues ADD CONSTRAINT mini_max_retentions_range CHECK (mini_max_retentions BETWEEN 0 AND 10);
ALTER TABLE league.leagues ADD CONSTRAINT purse_range CHECK (purse_base BETWEEN 1000 AND 50000 AND purse_growth <= 5000);
