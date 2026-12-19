-- P3-05: which privacy policy version each person has seen (docs/adr/0040). Everyone so far
-- signed up under version 0.1 ("I accept the terms ... and have read the privacy policy").
ALTER TABLE identity.user_profiles ADD COLUMN privacy_version text NOT NULL DEFAULT '0.1';
ALTER TABLE identity.user_profiles ALTER COLUMN privacy_version DROP DEFAULT;
ALTER TABLE identity.user_profiles ADD COLUMN privacy_seen_at timestamptz;
UPDATE identity.user_profiles SET privacy_seen_at = terms_accepted_at WHERE privacy_seen_at IS NULL;
ALTER TABLE identity.user_profiles ALTER COLUMN privacy_seen_at SET NOT NULL;
