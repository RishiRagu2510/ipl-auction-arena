-- identity: accounts, profiles, push subscriptions, admin, bans, audit log, analytics (README section 4).
CREATE SCHEMA identity;

-- Stub until P1-03: the sign-in library may reshape this table (docs/adr/0015).
CREATE TABLE identity.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE identity.user_profiles (
  user_id uuid PRIMARY KEY REFERENCES identity.users(id) ON DELETE CASCADE,
  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 60),
  age_confirmed_at timestamptz NOT NULL,                  -- the user confirmed they are 18 or older
  terms_version text NOT NULL,
  terms_accepted_at timestamptz NOT NULL,
  analytics_consent_at timestamptz,                       -- null = no consent
  email_reminders boolean NOT NULL DEFAULT true,
  push_reminders boolean NOT NULL DEFAULT true
);
CREATE TABLE identity.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  keys jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE identity.admin_users (user_id uuid PRIMARY KEY REFERENCES identity.users(id) ON DELETE CASCADE);
CREATE TABLE identity.user_bans (
  user_id uuid PRIMARY KEY REFERENCES identity.users(id) ON DELETE CASCADE,
  reason text NOT NULL,
  banned_by uuid REFERENCES identity.users(id) ON DELETE SET NULL,
  banned_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE identity.admin_audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  admin_id uuid REFERENCES identity.users(id) ON DELETE SET NULL,
  action text NOT NULL,
  target text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE identity.analytics_events (                 -- only for users who gave consent
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pseudo_user text NOT NULL,                              -- keyed hash of the user id, never the id itself
  event text NOT NULL,
  props jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX analytics_event_time_idx ON identity.analytics_events (event, created_at);
