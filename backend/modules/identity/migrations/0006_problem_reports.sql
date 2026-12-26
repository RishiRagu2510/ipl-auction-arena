-- What people send the owner with "Report a problem" (docs/adr/0073): their words, the page, and the
-- browser. Kept 90 days (an hourly job), and deleted with the account.
CREATE TABLE identity.problem_reports (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  message text NOT NULL CHECK (length(message) BETWEEN 1 AND 1000),
  page text NOT NULL CHECK (length(page) <= 200),
  browser text NOT NULL CHECK (length(browser) <= 300),
  screen text NOT NULL CHECK (length(screen) <= 20),
  last_error text CHECK (length(last_error) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  closed_by uuid REFERENCES identity.users(id) ON DELETE SET NULL
);
CREATE INDEX problem_reports_open ON identity.problem_reports (created_at DESC) WHERE closed_at IS NULL;
