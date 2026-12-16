-- migration-076-user-preferences.sql
--
-- What this enables
-- -----------------
-- A place for the small choices a person makes about their own account
-- (docs/plans/user-settings.md). The first is muting a notification type in
-- the app: `preferences.mutedInApp` is a list of notification types whose
-- rows are written already read, so they raise no badge. The row is still
-- written, which keeps the email and the history working.
--
-- One jsonb column on "tenant_users", not a table: a person has one active
-- workspace, and the session resolver already selects the whole member row,
-- so this rides along on every request with no extra query. That is also its
-- limit: small scalar choices only. Anything that grows (starred items,
-- saved views) gets a table of its own.
--
-- "emailPrefs" is deliberately left alone. Its reader treats each value as
-- true or false, so nothing new is folded into it.
--
-- Security
-- --------
-- "tenant_users" has had row-level security on with no policies since
-- migration 039: it is reached only through the service role. A new column
-- changes nothing about who can read or write the row, so there is no policy
-- here and nothing to add to `npm run probe:rls`.
--
-- Safe to run twice
-- -----------------
-- ADD COLUMN IF NOT EXISTS. Existing rows take the default, an empty object,
-- which the app reads as "nothing muted".
--
-- Verified
-- --------
-- Run twice on a local PostgreSQL 15 against a stub "tenant_users": the
-- second run changes nothing, an existing row reads '{}', and a row can
-- store and return a muted list.

ALTER TABLE "tenant_users"
  ADD COLUMN IF NOT EXISTS "preferences" jsonb NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN "tenant_users"."preferences" IS
  'Small per-person choices, read with defaults merged over it. See src/lib/user-preferences.ts.';

-- PostgREST caches the schema; without this a write to the new column is
-- refused until the cache next reloads on its own.
NOTIFY pgrst, 'reload schema';
