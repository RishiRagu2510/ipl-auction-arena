-- P1-14 admin page (README "Admin page"; docs/adr/0027). The allow-list follows ADMIN_EMAILS;
-- the audit log is read newest first; a user search looks up by email or name.
CREATE INDEX admin_audit_recent ON identity.admin_audit_log (created_at DESC, id DESC);
CREATE INDEX users_email_lower ON identity.users (lower(email));
