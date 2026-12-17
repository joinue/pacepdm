-- PACE PDM Migration 089: screenshots on a bug report
--
-- A bug report sent from the account menu can carry up to three screenshots
-- (FEEDBACK_SCREENSHOTS_MAX in lib/platform-feedback.ts, checked by
-- /api/feedback/[feedbackId]/screenshots). The pictures live in the `vault`
-- bucket under `platform-feedback/<tenantId>/<feedbackId>/`, as issue
-- attachments live under `issues/`; this column lists their storage keys in
-- the order they were sent. The platform admin portal shows them through
-- short-lived signed links.
--
-- ── The app needs this before screenshots can be sent ───────────────────
--
-- Until it is pasted, a report still sends; its screenshots are refused
-- with a message. The portal reads the table with `*`, so it shows reports
-- either way.
--
-- ── RLS ─────────────────────────────────────────────────────────────────
--
-- No new table. `platform_feedback` keeps the deny-all set by migration 088.
--
-- ── What was verified ───────────────────────────────────────────────────
--
-- Run twice against a throwaway local PostgreSQL 15 holding the table as
-- migration 088 makes it: both runs clean, an existing row reads `{}`.
--
-- Idempotent.

ALTER TABLE "platform_feedback"
  ADD COLUMN IF NOT EXISTS "screenshotKeys" text[] NOT NULL DEFAULT '{}';

NOTIFY pgrst, 'reload schema';
