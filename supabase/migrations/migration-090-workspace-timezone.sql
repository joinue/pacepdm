-- PACE PDM Migration 090: the workspace timezone, copied from project reporting
--
-- Enables the move described in docs/plans/timezones.md, Stage 3. Before
-- this, the only timezone a workspace had was project reporting's own,
-- `project_settings.timezone`. A workspace now has one zone, in
-- `tenants.settings.timezone`, used for what counts as late, when reporting
-- sends its email, and as the clock for anyone whose browser has not said.
--
-- Not required for anything to work. The app reads the workspace zone and
-- falls back to `project_settings.timezone` when it is empty, so reporting
-- kept its schedule from the first deploy whether or not this was pasted.
-- What this does is make the move complete, so the fallback can be removed
-- later (after the live schema shows every reporting zone was copied).
--
-- What it does: for each workspace whose settings have no timezone, and
-- whose reporting row has one, copy that zone into the settings. Nothing
-- else changes. `project_settings.timezone` is left in place, unread once
-- the fallback goes, for a later cleanup.
--
-- Idempotent: a workspace that already has a zone is skipped, so a second
-- paste changes nothing. A zone an admin has set since is never overwritten.
--
-- Verified before writing: `tenants.settings` is `jsonb NOT NULL DEFAULT
-- '{}'`, and `project_settings` has one row per tenant ("tenantId" is its primary key).
-- Test-run on a throwaway local Postgres 15 with: a workspace with only a
-- reporting zone (copied), one with its own zone (kept), one with neither
-- (untouched), and a second run (no change).

update tenants t
set settings = coalesce(t.settings, '{}'::jsonb) || jsonb_build_object('timezone', ps.timezone),
    "updatedAt" = now()
from project_settings ps
where ps."tenantId" = t.id
  and ps.timezone is not null
  and btrim(ps.timezone) <> ''
  and coalesce(btrim(t.settings ->> 'timezone'), '') = '';
