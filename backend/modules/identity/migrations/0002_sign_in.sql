-- Sign-in tables for Better Auth (P1-03; docs/adr/0016), in our own schema and snake_case.
-- Better Auth's own schema check (getMigrations) must report nothing missing; a test runs it.
ALTER TABLE identity.users
  ADD COLUMN name text NOT NULL DEFAULT '',
  ADD COLUMN email text UNIQUE,                            -- NULL only once the account is deleted
  ADD COLUMN email_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN image text,
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN deleted_at timestamptz,                       -- account deleted: personal data removed, row kept for history
  ADD CONSTRAINT live_users_have_email CHECK (deleted_at IS NOT NULL OR email IS NOT NULL);

CREATE TABLE identity.sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  ip_address text,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON identity.sessions (user_id);

CREATE TABLE identity.accounts (                          -- a sign-in method: Google, or the email code
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  account_id text NOT NULL,
  provider_id text NOT NULL,
  access_token text,
  refresh_token text,
  access_token_expires_at timestamptz,
  refresh_token_expires_at timestamptz,
  scope text,
  id_token text,
  password text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX accounts_user_idx ON identity.accounts (user_id);

CREATE TABLE identity.verifications (                     -- email sign-in codes while they are valid
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  identifier text NOT NULL,
  value text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX verifications_identifier_idx ON identity.verifications (identifier);
