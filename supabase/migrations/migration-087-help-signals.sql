-- PACE PDM Migration 087: what readers tell us about the help center
--
-- One table, `help_signals`, written by the public route
-- POST /api/help/signals and read only by the operator page
-- /operator/help. Three kinds of row:
--
--   'helpful'      a reader answered "Was this helpful?" with Yes
--   'not_helpful'  with No, optionally with a note saying what was missing
--   'no_results'   a search in the help center that found nothing
--
-- ── No tenant, no person ────────────────────────────────────────────────
--
-- On purpose there is no tenant id, no user id and no IP address. The
-- help center is public, most readers are not signed in, and the question
-- these rows answer is which article failed, not who read it. The note is
-- free text a reader chose to write; the form says it is read by us.
--
-- ── RLS ─────────────────────────────────────────────────────────────────
--
-- Deny-all: RLS on, no policies. Reached only through server code with the
-- service role (docs/decisions/rls-new-tables.md). Added to
-- scripts/rls-probe.mjs. The anon key cannot read or write it; the public
-- route is the only way in, and it rate-limits by IP and checks the
-- article exists.
--
-- ── The app runs with or without this ───────────────────────────────────
--
-- Until it is pasted, a signal fails to save and the reader sees "Could not
-- send that"; nothing else reads the table.
--
-- ── What was verified ───────────────────────────────────────────────────
--
-- Run twice against a throwaway local PostgreSQL 15: both runs clean.
-- Checked by insert: each kind is accepted with the fields it needs; a
-- 'helpful' row with no article, a 'no_results' row with no search text, an
-- unknown kind, and a note over 2,000 characters are refused.
--
-- Idempotent.

CREATE TABLE IF NOT EXISTS "help_signals" (
  "id" text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "kind" text NOT NULL,
  "articleRef" text,
  "searchText" text,
  "note" text,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

-- What a row must carry for its kind, and bounds on what a stranger can
-- write. The route checks the same; this is the backstop.
DO $$ BEGIN
  ALTER TABLE "help_signals" DROP CONSTRAINT IF EXISTS "help_signals_kind_check";
  ALTER TABLE "help_signals"
    ADD CONSTRAINT "help_signals_kind_check" CHECK (
      ("kind" IN ('helpful', 'not_helpful') AND "articleRef" IS NOT NULL AND "searchText" IS NULL)
      OR ("kind" = 'no_results' AND "searchText" IS NOT NULL AND "articleRef" IS NULL AND "note" IS NULL)
    );
  ALTER TABLE "help_signals" DROP CONSTRAINT IF EXISTS "help_signals_length_check";
  ALTER TABLE "help_signals"
    ADD CONSTRAINT "help_signals_length_check" CHECK (
      coalesce(length("articleRef"), 0) <= 200
      AND coalesce(length("searchText"), 0) <= 200
      AND coalesce(length("note"), 0) <= 2000
    );
END $$;

-- The operator page reads the most recent signals first.
CREATE INDEX IF NOT EXISTS "help_signals_created_idx"
  ON "help_signals" ("createdAt" DESC);

ALTER TABLE "help_signals" ENABLE ROW LEVEL SECURITY;

-- PostgREST picks up the new table.
NOTIFY pgrst, 'reload schema';
