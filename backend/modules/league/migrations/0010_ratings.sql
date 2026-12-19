-- P5-05: league ratings (README "Ratings after each season"; docs/adr/0052, 0053). A season's
-- rows are written once, when the season is created, and never changed: past seasons keep their
-- ratings. Deleting stays possible (a league's deletion cascades).
CREATE INDEX league_player_ratings_season ON league.league_player_ratings (league_id, season_no);
CREATE FUNCTION league.ratings_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'league ratings are frozen once written';
END $$;
CREATE TRIGGER ratings_frozen BEFORE UPDATE ON league.league_player_ratings
  FOR EACH ROW EXECUTE FUNCTION league.ratings_frozen();
