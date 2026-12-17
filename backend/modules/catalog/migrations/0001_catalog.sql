-- catalog: franchises, players, approved role ratings and base rates (README sections 2 and 10).
CREATE SCHEMA catalog;

CREATE TABLE catalog.franchises (                        -- from data/input/teams.csv
  id smallint PRIMARY KEY CHECK (id BETWEEN 1 AND 10),
  team_name text NOT NULL UNIQUE,
  short_code text NOT NULL UNIQUE,
  primary_colour text CHECK (primary_colour ~ '^#[0-9A-F]{6}$'),
  secondary_colour text CHECK (secondary_colour ~ '^#[0-9A-F]{6}$')
);
CREATE TABLE catalog.players (                           -- from data/input/players.csv
  id bigint PRIMARY KEY,                                  -- player_id: the auction list's number
  name text NOT NULL,
  country text NOT NULL,
  is_overseas boolean NOT NULL,
  is_capped boolean NOT NULL,
  role text NOT NULL CHECK (role IN ('BAT','WK','AR','PACE','SPIN')),
  bowling_style text CHECK (bowling_style IN ('PACE','SPIN')),
  batting_hand text NOT NULL CHECK (batting_hand IN ('L','R')),
  current_ipl_team text,
  in_2027_pool boolean NOT NULL,
  auction_set integer NOT NULL CHECK (auction_set > 0),
  set_code text NOT NULL,
  base_price_lakh integer NOT NULL CHECK (base_price_lakh >= 30),
  is_active boolean NOT NULL DEFAULT true,                -- retired players leave future pools (yearly import)
  hidden boolean NOT NULL DEFAULT false,                  -- removed from future pools by an admin
  display_name_override text,                             -- placeholder name set from the admin page
  -- A bowler's style matches his role, and an all-rounder bowls. COALESCE: a NULL check would pass.
  CHECK (role NOT IN ('PACE','SPIN') OR COALESCE(bowling_style = role, false)),
  CHECK (role <> 'AR' OR bowling_style IS NOT NULL)
);
CREATE TABLE catalog.role_ratings (                      -- from data/out/role-ratings-v1.json (approved)
  version text NOT NULL,
  role text NOT NULL CHECK (role IN ('BAT','WK','AR','PACE','SPIN')),
  bat smallint NOT NULL CHECK (bat BETWEEN 0 AND 99),
  bowl smallint NOT NULL CHECK (bowl BETWEEN 0 AND 99),
  PRIMARY KEY (version, role)
);
CREATE TABLE catalog.rating_models (
  version text PRIMARY KEY,
  boundary smallint NOT NULL,
  wicket smallint NOT NULL,
  dot smallint NOT NULL,
  approved_on date NOT NULL
);
CREATE TABLE catalog.base_rates (                        -- from data/out/base-rates.json
  version text PRIMARY KEY,                               -- sha-256 of the source zip
  schema_version integer NOT NULL,
  data jsonb NOT NULL,
  loaded_at timestamptz NOT NULL DEFAULT now()
);
