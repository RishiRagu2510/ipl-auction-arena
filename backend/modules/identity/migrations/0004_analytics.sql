-- P2-07: opt-in usage analytics (README "Usage analytics"; docs/adr/0035). An account that consents
-- gets a random pseudonym; its events carry only that, never the user id, an IP address, chat text
-- or a password. Withdrawing consent deletes the account's events and drops the pseudonym (owner
-- decision, 19 Dec 2026). Events older than 12 months are deleted by a daily job.
ALTER TABLE identity.user_profiles ADD COLUMN analytics_id uuid UNIQUE;
ALTER TABLE identity.user_profiles ADD CONSTRAINT analytics_id_with_consent
  CHECK ((analytics_id IS NULL) = (analytics_consent_at IS NULL));
-- The README's fixed event list. Session and match events arrive with their phases.
ALTER TABLE identity.analytics_events ADD CONSTRAINT analytics_event_known CHECK (event IN (
  'SIGNED_UP', 'LEAGUE_CREATED', 'LEAGUE_JOINED', 'SESSION_SCHEDULED', 'SESSION_STARTED',
  'AUCTION_STARTED', 'AUCTION_FINISHED', 'RETENTION_SUBMITTED', 'MATCH_PLAYED', 'MATCH_PAUSED', 'ERROR'
));
CREATE INDEX analytics_by_pseudonym_idx ON identity.analytics_events (pseudo_user);
CREATE INDEX analytics_by_time_idx ON identity.analytics_events (created_at);
