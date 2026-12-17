-- migration-085-sso-domain-claim.sql
--
-- What this closes
-- ----------------
-- Migration 031 made "domain" UNIQUE across every tenant and every status.
-- A row is created in `pending_verification` before anyone has proved they
-- own the domain, so any workspace could type "acme.com" into the SSO page
-- and the real Acme could then never register it: their insert hit the
-- unique constraint and the squatter never had to verify anything.
--
-- Now only a claim that has been proved holds the domain:
--   * one row per domain among 'verified', 'active' and 'error' (error is
--     only ever reached from verified, by a failed activation), across all
--     tenants;
--   * one row per (tenantId, domain), so a workspace cannot add the same
--     domain twice;
--   * any number of other workspaces may hold a pending, unproved row.
-- The verify route refuses when another workspace already holds a proved
-- claim, and this index catches the race between two verifications.
-- The routes run correctly before and after this file; before it, the old
-- constraint still refuses the second pending row.
--
-- Verified
-- --------
-- On a local PostgreSQL 15: 031 and 032's table shape, then this file twice.
-- Two tenants could each insert a pending 'acme.com'; the same tenant could
-- not insert it twice; promoting the second tenant's row to 'verified' after
-- the first had verified failed with 23505.
-- Applied to the live database by the owner on 2026-12-16.
--
-- Idempotent: DROP CONSTRAINT IF EXISTS, CREATE UNIQUE INDEX IF NOT EXISTS.

ALTER TABLE "tenant_sso_domains"
  DROP CONSTRAINT IF EXISTS "tenant_sso_domains_domain_key";

CREATE UNIQUE INDEX IF NOT EXISTS "tenant_sso_domains_tenant_domain_key"
  ON "tenant_sso_domains" ("tenantId", "domain");

CREATE UNIQUE INDEX IF NOT EXISTS "tenant_sso_domains_proved_domain_key"
  ON "tenant_sso_domains" ("domain")
  WHERE "status" <> 'pending_verification';
