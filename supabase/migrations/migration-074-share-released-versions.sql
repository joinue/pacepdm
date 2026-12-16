-- migration-074-share-released-versions.sql
--
-- What this closes
-- ----------------
-- 1. A file share link showed whatever was checked in last.
--
--    /api/public/share/[token]/content served `files.currentVersion` whatever
--    the file's lifecycle state. Share a released drawing with a vendor, let
--    an engineer reopen it and check in an edit, and the vendor's link now
--    shows the unfinished edit with nothing to say so. Part shares never had
--    this problem: they release released work only, and stamp anything else
--    PRELIMINARY (docs/decisions/supplier-access.md). File shares now follow
--    the same rule.
--
--    `file_versions` has no lifecycle state of its own, and the two release
--    paths bump the revision at different moments (the transition route on
--    reopen, implement_eco at release), so "which version was released"
--    cannot be inferred from history reliably. It is recorded instead:
--
--      files."releasedVersion"   the version that was current the last time
--                                the file sat in the Released state.
--
--    A trigger stamps it rather than the routes, so every write path is
--    covered — the transition and bulk-transition routes, the approval
--    engine, and implement_eco, which is SQL and never passes through
--    TypeScript. NULL means the file has never been seen Released.
--
-- 2. The share-link access counter lost visits under concurrency.
--
--    bumpAccessCount read accessCount, added one in JavaScript and wrote it
--    back, so two guests opening a link together counted once.
--    share_token_record_access() does it in one UPDATE.
--
-- One-time backfill, and why it is gated
-- --------------------------------------
-- File links are now released-only unless the link opted into work in
-- progress (`includeWip`, which migration 050 introduced for part shares).
-- As of 2026-08 every file at PACE is WIP, so without a backfill every live
-- file link would stop showing its drawing. Live file links to files with no
-- released version are therefore opted in: they keep working, and the viewer
-- now stamps what they show PRELIMINARY — which is what it always was.
--
-- That backfill must run once only. Re-run after deploy, it would quietly
-- opt in links that a sender created as released-only. So it lives inside
-- the block that adds the column, and a second paste skips it.
--
-- Verified
-- --------
-- Re-runnable: the column and backfills are gated on the column's absence;
-- the functions are CREATE OR REPLACE; the trigger is dropped and recreated;
-- REVOKE/GRANT are idempotent. The app tolerates this migration not having
-- been applied yet: it reads `releasedVersion` through select("*") and falls
-- back to "Released now means currentVersion", and falls back to the old
-- read-modify-write when the counter function is missing (PGRST202).
--
-- After pasting, check:
--   select count(*) from files where "lifecycleState" = 'Released'
--     and "releasedVersion" is distinct from "currentVersion";      -- 0
--   select "resourceType", "includeWip", count(*) from share_tokens
--     where "revokedAt" is null group by 1, 2;

-- ─── 1. files.releasedVersion ──────────────────────────────────────────────

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'files' AND column_name = 'releasedVersion'
  ) THEN
    ALTER TABLE "files" ADD COLUMN "releasedVersion" INTEGER;

    -- Files that are Released now: their current version is the released one.
    UPDATE "files"
       SET "releasedVersion" = "currentVersion"
     WHERE "lifecycleState" = 'Released';

    -- Live file links whose file has no released version keep working, now
    -- labelled PRELIMINARY. See the header for why this runs once.
    UPDATE "share_tokens" st
       SET "includeWip" = true
     WHERE st."resourceType" = 'file'
       AND st."revokedAt" IS NULL
       AND st."includeWip" = false
       AND EXISTS (
         SELECT 1 FROM "files" f
          WHERE f."id" = st."resourceId"
            AND f."tenantId" = st."tenantId"
            AND f."releasedVersion" IS NULL
       );
  END IF;
END $$;

COMMENT ON COLUMN "files"."releasedVersion" IS
  'The version that was current the last time this file was in the Released state. NULL: never seen Released. Stamped by trigger files_stamp_released_version; read by file share links. See migration 074.';

CREATE OR REPLACE FUNCTION files_stamp_released_version()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW."lifecycleState" = 'Released' THEN
    NEW."releasedVersion" := NEW."currentVersion";
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS files_stamp_released_version ON "files";
CREATE TRIGGER files_stamp_released_version
  BEFORE INSERT OR UPDATE OF "lifecycleState", "currentVersion" ON "files"
  FOR EACH ROW EXECUTE FUNCTION files_stamp_released_version();

COMMENT ON COLUMN "share_tokens"."includeWip" IS
  'Part and file shares. When true the link shows work in progress and the viewer stamps it PRELIMINARY. Defaults false: released only. See docs/decisions/supplier-access.md.';

-- ─── 2. Atomic access counter ──────────────────────────────────────────────

CREATE OR REPLACE FUNCTION share_token_record_access(p_token_id TEXT)
RETURNS void
LANGUAGE sql
SET search_path = public, pg_temp
AS $$
  UPDATE "share_tokens"
     SET "accessCount" = "accessCount" + 1,
         "lastAccessedAt" = now()
   WHERE "id" = p_token_id;
$$;

-- The anon key is public; only the server calls this.
REVOKE ALL ON FUNCTION share_token_record_access(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION share_token_record_access(TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';
