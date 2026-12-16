-- migration-077-file-released-at.sql
--
-- What this enables
-- -----------------
-- A released file can say WHEN it was released.
--
-- Migration 074 recorded which version of a file is the released one
-- (`files."releasedVersion"`). Nothing recorded when. A supplier opening a
-- file link saw "Rev B" and a Download button: not that the drawing was
-- released, and not how recent that release was. Inside the app the file panel
-- says "Released: Rev B (version 3)" with no date either. The only date to
-- hand was the version's check-in date, which is when the bytes were uploaded,
-- not when anyone approved them, and can be weeks earlier.
--
--   files."releasedAt"   when the file last entered the Released state.
--                        NULL: never released, or released before this
--                        migration with no audit row to date it from.
--
-- The same trigger that stamps `releasedVersion` stamps it, so every release
-- path is covered: the transition and bulk-transition routes, the approval
-- engine, an admin loading a file as Released, and `implement_eco`, which is
-- SQL and never passes through TypeScript.
--
-- It is stamped on a release, not on every write of a Released row: when a row
-- is inserted Released, when its state becomes Released, or when its current
-- version changes while it is Released (not expected, a released file is
-- frozen, but that would be a different released version).
--
-- Backfill
-- --------
-- Files released before this migration take their date from the audit log:
-- the newest row that recorded the file being released. Five actions do:
--
--   file.transition            details.to = 'Released'
--   file.bulk_transition       details.to = 'Released'
--   file.transition.approved   details.newState = 'Released'
--   file.eco_implemented       details.transitioned = true
--   file.upload                details.initialState = 'Released'
--
-- A released file with no such row keeps NULL, and the app then shows the
-- revision without a date. It does not borrow the upload date.
--
-- Verified
-- --------
-- Run twice on a throwaway PostgreSQL 15 cluster with stub `files` and
-- `audit_logs` tables: the second run changes nothing. Checked there: an
-- insert as Released, a WIP -> Released update and a reopen -> release each
-- stamp a new date; an unrelated update of a Released row (a rename) leaves
-- the date alone; a reopen leaves both `releasedVersion` and `releasedAt` as
-- they were.
--
-- Re-runnable: ADD COLUMN IF NOT EXISTS; the backfill only fills NULLs; the
-- function is CREATE OR REPLACE; the trigger is dropped and recreated. No new
-- table, so no RLS change: `files` keeps the policies it has.
--
-- The app tolerates this migration not having been applied yet. It reads
-- `releasedAt` through select("*") and shows no date when the column is
-- absent.
--
-- After pasting, check:
--   select count(*) filter (where "releasedAt" is not null) as dated,
--          count(*) filter (where "releasedAt" is null)     as undated
--     from files where "releasedVersion" is not null;
--   -- `undated` is the number of files released with no audit row to date
--   -- them from. Expect 0 or close to it.

-- ─── 1. The column ─────────────────────────────────────────────────────────

-- TIMESTAMP(3) without time zone, holding UTC, like every other timestamp on
-- this table.
ALTER TABLE "files" ADD COLUMN IF NOT EXISTS "releasedAt" TIMESTAMP(3);

COMMENT ON COLUMN "files"."releasedAt" IS
  'When this file last entered the Released state (UTC). NULL: never released, or released before migration 077 with no audit row to date it from. Stamped by trigger files_stamp_released_version alongside releasedVersion.';

-- ─── 2. Backfill from the audit log ────────────────────────────────────────

UPDATE "files" f
   SET "releasedAt" = r.released_at
  FROM (
    SELECT a."tenantId", a."entityId" AS file_id, max(a."createdAt") AS released_at
      FROM "audit_logs" a
     WHERE a."entityType" = 'file'
       AND (
            (a."action" IN ('file.transition', 'file.bulk_transition')
               AND a."details"->>'to' = 'Released')
         OR (a."action" = 'file.transition.approved'
               AND a."details"->>'newState' = 'Released')
         OR (a."action" = 'file.eco_implemented'
               AND a."details"->>'transitioned' = 'true')
         OR (a."action" = 'file.upload'
               AND a."details"->>'initialState' = 'Released')
       )
     GROUP BY a."tenantId", a."entityId"
  ) r
 WHERE f."id" = r.file_id
   AND f."tenantId" = r."tenantId"
   AND f."releasedVersion" IS NOT NULL
   AND f."releasedAt" IS NULL;

-- ─── 3. The trigger stamps both ────────────────────────────────────────────

CREATE OR REPLACE FUNCTION files_stamp_released_version()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW."lifecycleState" = 'Released' THEN
    -- A release, as opposed to any other write of a row that is Released.
    IF TG_OP = 'INSERT' THEN
      NEW."releasedAt" := (now() AT TIME ZONE 'UTC');
    ELSIF OLD."lifecycleState" IS DISTINCT FROM 'Released'
       OR OLD."currentVersion" IS DISTINCT FROM NEW."currentVersion" THEN
      NEW."releasedAt" := (now() AT TIME ZONE 'UTC');
    END IF;
    NEW."releasedVersion" := NEW."currentVersion";
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS files_stamp_released_version ON "files";
CREATE TRIGGER files_stamp_released_version
  BEFORE INSERT OR UPDATE OF "lifecycleState", "currentVersion" ON "files"
  FOR EACH ROW EXECUTE FUNCTION files_stamp_released_version();

NOTIFY pgrst, 'reload schema';
