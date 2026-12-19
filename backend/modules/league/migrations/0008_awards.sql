-- P4-06: the season's awards (README "What happens at the end of a season"; docs/adr/0046).
-- A cap, Most Sixes or MVP can be shared (owner decisions, 19 December 2026), so one award may
-- have several rows: one per player, or one per franchise for the champion and runner-up.
ALTER TABLE league.season_awards DROP CONSTRAINT season_awards_pkey;
CREATE UNIQUE INDEX season_awards_one_each ON league.season_awards (season_id, award, coalesce(player_id, 0));
ALTER TABLE league.season_awards
  ADD CONSTRAINT season_awards_team_or_player CHECK (
    (award IN ('CHAMPION', 'RUNNER_UP')) = (player_id IS NULL) AND franchise_id IS NOT NULL
  );

-- The archive file: where it is, how big, and its SHA-256, so a read can be checked.
ALTER TABLE league.season_archives
  ADD COLUMN bytes integer NOT NULL DEFAULT 0 CHECK (bytes >= 0),
  ADD COLUMN sha256 char(64);
