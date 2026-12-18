-- P1-13 league chat (README "Chat"; owner decisions of 18 December 2026; docs/adr/0026).
-- The sender's franchise when the message was sent (null if not known).
ALTER TABLE league.chat_messages ADD COLUMN franchise_id smallint CHECK (franchise_id BETWEEN 1 AND 10);
-- Messages are kept 30 days; the daily job deletes by age.
CREATE INDEX chat_created_idx ON league.chat_messages (created_at);

-- A mute's length is the creator's choice: 10 minutes, 1 hour, 24 hours, or 'infinity' (until unmuted).
ALTER TABLE league.chat_mutes ADD COLUMN muted_by uuid REFERENCES identity.users(id) ON DELETE SET NULL;
ALTER TABLE league.chat_mutes ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();

-- A report names a reason; `reason` holds the optional note. One report per person per message,
-- and a reported message is hidden for its reporter until an admin decides.
ALTER TABLE league.chat_reports ADD COLUMN category text NOT NULL DEFAULT 'OTHER'
  CHECK (category IN ('ABUSE','HATE','SEXUAL','SPAM','OTHER'));
ALTER TABLE league.chat_reports ALTER COLUMN category DROP DEFAULT;
CREATE UNIQUE INDEX chat_reports_once ON league.chat_reports (message_id, reporter_id);
CREATE INDEX chat_reports_open ON league.chat_reports (status, created_at) WHERE status = 'OPEN';
