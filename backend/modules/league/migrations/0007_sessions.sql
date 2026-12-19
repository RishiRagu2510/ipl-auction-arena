-- P3-03: scheduled sessions and their reminders (README "Scheduled sessions and reminders";
-- docs/adr/0039). Each reminder goes to each person at most once: the row is claimed before sending.
ALTER TABLE league.scheduled_sessions ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX scheduled_sessions_upcoming_idx ON league.scheduled_sessions (status, starts_at);
CREATE INDEX scheduled_sessions_league_idx ON league.scheduled_sessions (league_id, starts_at);
CREATE TABLE league.session_reminders (
  session_id uuid NOT NULL REFERENCES league.scheduled_sessions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('EMAIL_24H', 'EMAIL_15M', 'PUSH_15M')),
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (session_id, kind, user_id)
);
