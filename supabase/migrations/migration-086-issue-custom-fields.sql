-- PACE PDM Migration 086: a workspace's own fields on an issue
--
-- A workspace can name up to two fields of its own on an issue: a serial
-- number, a lot, an order number. The names are workspace settings
-- (`tenants.settings.issueField1` / `issueField2`, set in Admin → Settings);
-- the values are these two columns. They are kept by slot, not by name, so
-- renaming a field keeps every value, and clearing its name hides the field
-- without deleting anything.
--
-- Free text, at most 120 characters, checked by the routes (lib/issues.ts,
-- ISSUE_FIELD_VALUE_MAX). No CHECK here, the same as `customer`.
--
-- ── The app needs this before it is deployed ────────────────────────────
--
-- Every issue read selects these columns, so the code that reads them must
-- not go live before this is pasted.
--
-- ── RLS ─────────────────────────────────────────────────────────────────
--
-- No new table. `issues` keeps the deny-all set up by migration 082.
--
-- ── What was verified ───────────────────────────────────────────────────
--
-- Run twice against a throwaway local PostgreSQL 15 holding a stub `issues`
-- table: both runs clean, and the columns accept null and text.
--
-- Idempotent.

ALTER TABLE "issues" ADD COLUMN IF NOT EXISTS "customField1" text;
ALTER TABLE "issues" ADD COLUMN IF NOT EXISTS "customField2" text;

-- PostgREST picks up the new columns.
NOTIFY pgrst, 'reload schema';
