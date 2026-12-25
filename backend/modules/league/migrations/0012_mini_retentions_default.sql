ALTER TABLE league.leagues
  ALTER COLUMN mini_max_retentions SET DEFAULT 6;

UPDATE league.leagues
  SET mini_max_retentions = 6
  WHERE mini_max_retentions = 5;
