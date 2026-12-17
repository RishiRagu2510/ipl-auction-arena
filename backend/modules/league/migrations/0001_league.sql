-- league: leagues, seasons, contracts, retentions, history, chat, sessions (README section 4).
CREATE SCHEMA league;

CREATE TABLE league.leagues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  owner_id uuid NOT NULL REFERENCES identity.users(id),
  room_code char(8) NOT NULL UNIQUE CHECK (room_code ~ '^[A-HJ-NP-Z2-9]{8}$'),  -- never expires
  join_password_hash text NOT NULL,                       -- hashed, never stored or logged in plain text
  mega_every smallint NOT NULL DEFAULT 3 CHECK (mega_every >= 2),
  mini_max_retentions smallint NOT NULL DEFAULT 5 CHECK (mini_max_retentions BETWEEN 0 AND 25),
  rtm_in_mini boolean NOT NULL DEFAULT true,
  retention_minutes smallint NOT NULL DEFAULT 10 CHECK (retention_minutes BETWEEN 1 AND 10080),
  bid_timer_seconds smallint NOT NULL DEFAULT 10 CHECK (bid_timer_seconds BETWEEN 5 AND 60),
  group_meetings smallint NOT NULL DEFAULT 1 CHECK (group_meetings IN (1,2)),
  retention_default text NOT NULL DEFAULT 'AUTO_TOP' CHECK (retention_default IN ('AUTO_TOP','NONE')),
  accelerated_round boolean NOT NULL DEFAULT true,
  purse_base integer NOT NULL DEFAULT 12000 CHECK (purse_base > 0),
  purse_growth integer NOT NULL DEFAULT 500 CHECK (purse_growth >= 0),
  max_league_adjustment smallint NOT NULL DEFAULT 15 CHECK (max_league_adjustment BETWEEN 0 AND 99),
  ruleset jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE league.league_franchises (
  league_id uuid NOT NULL REFERENCES league.leagues(id) ON DELETE CASCADE,
  franchise_id smallint NOT NULL REFERENCES catalog.franchises(id),
  owner_user_id uuid REFERENCES identity.users(id),       -- NULL means a bot runs the team
  last_active_at timestamptz,
  PRIMARY KEY (league_id, franchise_id),
  UNIQUE (league_id, owner_user_id)
);
CREATE TABLE league.seasons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  league_id uuid NOT NULL REFERENCES league.leagues(id) ON DELETE CASCADE,
  season_no smallint NOT NULL CHECK (season_no >= 1),
  kind text NOT NULL CHECK (kind IN ('MEGA','MINI')),
  -- ARCHIVED added: the README's state diagram needs it but its CHECK left it out (docs/adr/0015).
  status text NOT NULL CHECK (status IN ('SETUP','RETENTION','AUCTION','LEAGUE_STAGE','PLAYOFFS','COMPLETE','ARCHIVED')),
  purse integer NOT NULL CHECK (purse > 0),
  ruleset jsonb NOT NULL DEFAULT '{}',                    -- frozen copy of the rules used, including ratings_version
  retention_deadline timestamptz,
  champion_id smallint,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (league_id, season_no),
  UNIQUE (id, league_id)
);
CREATE TABLE league.contracts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  league_id uuid NOT NULL,
  franchise_id smallint NOT NULL,
  player_id bigint NOT NULL REFERENCES catalog.players(id),
  from_season smallint NOT NULL,
  to_season smallint,                                     -- NULL while the player is still with the team
  price integer NOT NULL CHECK (price >= 0),              -- lakh
  source text NOT NULL CHECK (source IN ('AUCTION','ACCELERATED','RETAINED','RTM','FILL')),
  CHECK (to_season IS NULL OR to_season >= from_season),
  FOREIGN KEY (league_id, franchise_id) REFERENCES league.league_franchises (league_id, franchise_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX one_active_contract_per_player ON league.contracts (league_id, player_id) WHERE to_season IS NULL;
CREATE INDEX contracts_by_team_idx ON league.contracts (league_id, franchise_id, from_season);

CREATE TABLE league.season_retentions (
  season_id uuid NOT NULL REFERENCES league.seasons(id) ON DELETE CASCADE,
  franchise_id smallint NOT NULL,
  player_id bigint NOT NULL REFERENCES catalog.players(id),
  price integer NOT NULL CHECK (price >= 0),
  PRIMARY KEY (season_id, player_id)
);
CREATE FUNCTION league.check_retention_cap() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cap int; n int;
BEGIN
  SELECT CASE WHEN s.kind = 'MEGA' THEN 6 ELSE l.mini_max_retentions END INTO cap
    FROM league.seasons s JOIN league.leagues l ON l.id = s.league_id WHERE s.id = NEW.season_id;
  SELECT count(*) INTO n FROM league.season_retentions
    WHERE season_id = NEW.season_id AND franchise_id = NEW.franchise_id;
  IF n > cap THEN RAISE EXCEPTION 'TOO_MANY_RETENTIONS'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER retention_cap AFTER INSERT ON league.season_retentions
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION league.check_retention_cap();

CREATE TABLE league.season_awards (
  season_id uuid NOT NULL REFERENCES league.seasons(id) ON DELETE CASCADE,
  award text NOT NULL CHECK (award IN ('CHAMPION','RUNNER_UP','ORANGE_CAP','PURPLE_CAP','MOST_SIXES','MVP')),
  franchise_id smallint,
  player_id bigint REFERENCES catalog.players(id),
  value numeric(8,1),
  PRIMARY KEY (season_id, award)
);
CREATE TABLE league.season_archives (
  season_id uuid PRIMARY KEY REFERENCES league.seasons(id) ON DELETE CASCADE,
  object_key text NOT NULL,
  engine_version text NOT NULL,
  archived_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE league.league_player_season_stats (          -- the Arena record, one row per player per season
  league_id uuid NOT NULL REFERENCES league.leagues(id) ON DELETE CASCADE,
  season_id uuid NOT NULL REFERENCES league.seasons(id) ON DELETE CASCADE,
  player_id bigint NOT NULL REFERENCES catalog.players(id),
  franchise_id smallint NOT NULL,
  matches smallint NOT NULL DEFAULT 0,
  bat_innings smallint NOT NULL DEFAULT 0, not_outs smallint NOT NULL DEFAULT 0,
  runs integer NOT NULL DEFAULT 0, balls_faced integer NOT NULL DEFAULT 0, highest_score smallint NOT NULL DEFAULT 0,
  fours smallint NOT NULL DEFAULT 0, sixes smallint NOT NULL DEFAULT 0,
  fifties smallint NOT NULL DEFAULT 0, hundreds smallint NOT NULL DEFAULT 0,
  bowl_innings smallint NOT NULL DEFAULT 0, balls_bowled integer NOT NULL DEFAULT 0,
  runs_conceded integer NOT NULL DEFAULT 0, wickets smallint NOT NULL DEFAULT 0,
  best_wickets smallint NOT NULL DEFAULT 0, best_runs smallint NOT NULL DEFAULT 0,
  catches smallint NOT NULL DEFAULT 0, stumpings smallint NOT NULL DEFAULT 0, run_outs smallint NOT NULL DEFAULT 0,
  mvp_points integer NOT NULL DEFAULT 0,
  PRIMARY KEY (season_id, player_id)
);
CREATE TABLE league.season_groups (
  season_id uuid NOT NULL REFERENCES league.seasons(id) ON DELETE CASCADE,
  franchise_id smallint NOT NULL,
  grp char(1) NOT NULL CHECK (grp IN ('A','B')),
  PRIMARY KEY (season_id, franchise_id)
);
CREATE TABLE league.league_player_ratings (
  league_id uuid NOT NULL REFERENCES league.leagues(id) ON DELETE CASCADE,
  player_id bigint NOT NULL REFERENCES catalog.players(id),
  season_no smallint NOT NULL,
  bat smallint NOT NULL CHECK (bat BETWEEN 0 AND 99),
  bowl smallint NOT NULL CHECK (bowl BETWEEN 0 AND 99),
  vs_pace smallint NOT NULL CHECK (vs_pace BETWEEN 0 AND 99),
  vs_spin smallint NOT NULL CHECK (vs_spin BETWEEN 0 AND 99),
  adj_bat smallint NOT NULL DEFAULT 0 CHECK (adj_bat BETWEEN -15 AND 15),
  adj_bowl smallint NOT NULL DEFAULT 0 CHECK (adj_bowl BETWEEN -15 AND 15),
  start_version text NOT NULL,                            -- which approved role-ratings file supplied the start
  source text NOT NULL CHECK (source IN ('ROLE_DEFAULT','ARENA_UPDATE')),
  PRIMARY KEY (league_id, player_id, season_no)
);
CREATE TABLE league.chat_messages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  league_id uuid NOT NULL REFERENCES league.leagues(id) ON DELETE CASCADE,
  user_id uuid REFERENCES identity.users(id) ON DELETE SET NULL,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 300),
  hidden boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_recent_idx ON league.chat_messages (league_id, id DESC);
CREATE TABLE league.chat_mutes (
  league_id uuid NOT NULL REFERENCES league.leagues(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  muted_until timestamptz NOT NULL,
  PRIMARY KEY (league_id, user_id)
);
CREATE TABLE league.chat_reports (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  message_id bigint NOT NULL REFERENCES league.chat_messages(id) ON DELETE CASCADE,
  reporter_id uuid REFERENCES identity.users(id) ON DELETE SET NULL,
  reason text NOT NULL CHECK (char_length(reason) <= 300),
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','ACTIONED','DISMISSED')),
  handled_by uuid REFERENCES identity.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE league.scheduled_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  league_id uuid NOT NULL REFERENCES league.leagues(id) ON DELETE CASCADE,
  starts_at timestamptz NOT NULL,
  note text CHECK (char_length(note) <= 200),
  created_by uuid REFERENCES identity.users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN ('SCHEDULED','STARTED','CANCELLED'))
);
