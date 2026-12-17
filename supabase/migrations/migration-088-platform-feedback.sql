-- PACE PDM Migration 088: bug reports and feature requests
--
-- Anyone signed in can send a bug report or a feature request from the
-- account menu. They land here, and the platform admin portal
-- (admin.pacepdm.com, open only to the emails in PACE_OPERATOR_EMAILS)
-- lists them across every workspace and moves each one through
-- open → triaged → resolved | dismissed.
--
-- This is feedback to the people who run PACE, not a workspace record: no
-- workspace user reads it back, and it is not in the audit log. `tenantId`
-- says which workspace it came from; the row outlives the workspace's users
-- (reporter set null) but goes with the workspace itself.
--
-- The reporter's name and email are copied onto the row, so a report still
-- says who sent it after the person is removed.
--
-- ── The app needs this before it is deployed ────────────────────────────
--
-- The feedback form and the portal both read and write this table.
--
-- ── RLS ─────────────────────────────────────────────────────────────────
--
-- Enabled, no policies (deny-all). Only server code with the service role
-- touches it. Listed in scripts/rls-probe.mjs.
--
-- ── What was verified ───────────────────────────────────────────────────
--
-- Run twice against a throwaway local PostgreSQL 15 holding stub `tenants`
-- and `tenant_users` tables: both runs clean, the checks refuse an unknown
-- kind and status.
--
-- Idempotent.

CREATE TABLE IF NOT EXISTS "platform_feedback" (
  "id" text PRIMARY KEY,
  "tenantId" text REFERENCES "tenants"("id") ON DELETE CASCADE,
  "reporterId" text REFERENCES "tenant_users"("id") ON DELETE SET NULL,
  "reporterName" text,
  "reporterEmail" text,
  "kind" text NOT NULL,
  "title" text NOT NULL,
  "body" text NOT NULL,
  "pageUrl" text,
  "status" text NOT NULL DEFAULT 'open',
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

DO $$ BEGIN
  ALTER TABLE "platform_feedback" DROP CONSTRAINT IF EXISTS "platform_feedback_kind_check";
  ALTER TABLE "platform_feedback"
    ADD CONSTRAINT "platform_feedback_kind_check" CHECK ("kind" IN ('bug', 'feature'));
  ALTER TABLE "platform_feedback" DROP CONSTRAINT IF EXISTS "platform_feedback_status_check";
  ALTER TABLE "platform_feedback"
    ADD CONSTRAINT "platform_feedback_status_check"
    CHECK ("status" IN ('open', 'triaged', 'resolved', 'dismissed'));
END $$;

-- What the portal does on every load: one kind, newest first.
CREATE INDEX IF NOT EXISTS "platform_feedback_kind_idx"
  ON "platform_feedback" ("kind", "createdAt" DESC);

ALTER TABLE "platform_feedback" ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
