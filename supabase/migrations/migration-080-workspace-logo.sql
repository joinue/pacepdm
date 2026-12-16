-- PACE PDM Migration 080: a logo per workspace
--
-- Enables workspace logos. An admin uploads one in Admin > Settings, and it is
-- drawn beside the workspace's name in the header, the way a profile picture
-- is drawn beside a person's.
--
-- `logoKey` is the path of the logo inside the private "vault" storage bucket:
--
--   {tenantId}/logo/logo-{timestamp}.webp
--
-- Null means no logo, which is every existing row, so there is nothing to
-- backfill. The row never holds image bytes or a URL: POST /api/settings/logo
-- re-encodes the upload to a 256px WebP, stores it, and writes the key here;
-- GET /api/workspace-logo/[name] serves it to signed-in members of the same
-- workspace. See docs/decisions/user-avatars.md.
--
-- No new table, so no RLS change: `tenants` is already deny-all to the anon
-- and authenticated roles (migration 039) and a new column inherits that. No
-- storage policy either: the bucket is private and only the service role
-- reads or writes it.
--
-- The app offers the upload only once this column exists: the settings page
-- checks for it on the tenant row the session already read with `select *`.
--
-- Idempotent.

ALTER TABLE "tenants"
  ADD COLUMN IF NOT EXISTS "logoKey" text;

-- ── Verification ────────────────────────────────────────────────────────
--
--   select column_name, data_type, is_nullable
--     from information_schema.columns
--    where table_name = 'tenants' and column_name = 'logoKey';
--   -- one row: logoKey | text | YES
