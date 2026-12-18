-- P1-14: an uploaded data file waits here between its preview and Apply (README "Admin page":
-- "a data import shows a preview and changes nothing until confirmed"; docs/adr/0027).
CREATE TABLE catalog.pending_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('players','teams')),
  csv text NOT NULL,
  -- A fingerprint of the previewed changes: Apply refuses if the catalog moved since.
  plan_hash text NOT NULL,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  applied_at timestamptz
);
