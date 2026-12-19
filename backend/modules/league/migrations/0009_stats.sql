-- P5-01: the Arena record (README "Player stats shown while bidding"; docs/adr/0049), written after
-- every match, Super Overs excluded, fixed once the season is archived. Owner decision (19
-- December 2026): no fielding figures (the simulator names no fielders), so catches, stumpings and
-- run_outs stay 0. mvp_points is in tenths (P4-06 weights) so it stays a whole number.
ALTER TABLE league.league_player_season_stats
  ADD COLUMN highest_not_out boolean NOT NULL DEFAULT false,
  ADD COLUMN maidens smallint NOT NULL DEFAULT 0,
  ADD COLUMN four_wickets smallint NOT NULL DEFAULT 0,
  ADD COLUMN five_wickets smallint NOT NULL DEFAULT 0,
  ADD CONSTRAINT stats_counts_add_up CHECK (
    matches >= 0 AND bat_innings <= matches AND not_outs <= bat_innings AND bowl_innings <= matches
    AND runs >= 0 AND balls_faced >= 0 AND balls_bowled >= 0 AND wickets >= 0
    AND fifties + hundreds <= bat_innings AND four_wickets + five_wickets <= bowl_innings
  );
CREATE INDEX league_player_season_stats_career ON league.league_player_season_stats (league_id, player_id);
