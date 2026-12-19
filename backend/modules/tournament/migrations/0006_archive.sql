-- P4-06: dot balls bowled in each player's line (the MVP points), and ball-by-ball that can leave
-- the database once the season's archive file is written (README "Keeping it cheap"; docs/adr/0046).
ALTER TABLE tournament.player_lines ADD COLUMN dots integer NOT NULL DEFAULT 0 CHECK (dots BETWEEN 0 AND 24);
-- NULL once archived: the summary stays, the full scorecard with every ball is in the archive file.
ALTER TABLE tournament.results ALTER COLUMN card DROP NOT NULL;
