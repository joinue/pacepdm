-- PACE PDM Migration 093: direct reads of files and folders respect folder access
--
-- Idempotent: CREATE OR REPLACE for the function, DROP POLICY IF EXISTS before
-- each CREATE POLICY. Safe to paste twice.
--
-- What this closes (AUD-003 ACL-3)
-- --------------------------------
-- Migration 023 let a signed-in browser SELECT `files` and `folders` for its
-- whole workspace: the policies checked the tenant claim and nothing else.
-- They exist so realtime subscriptions work (the vault subscribes to changes
-- on files, folders and file_versions), and realtime only delivers a change
-- to a subscriber whose SELECT policy admits the row.
--
-- The anon key ships in the JS bundle, so anyone signed in could call
-- PostgREST directly with their own session and read the name, folder,
-- state and metadata of every file in folders they cannot open, and their
-- browser received every change to them over realtime. The app's own routes
-- apply folder access (src/lib/folder-access.ts); these policies did not.
--
-- What changes
-- ------------
-- 1. `app_viewable_folder_ids()` returns the folders the caller may open, by
--    the same resolver the app uses (`get_folder_access_scope`, migration
--    012), or NULL for "every folder of the workspace" (the caller bypasses
--    folder access, or the workspace has no rules). It reads the caller from
--    the JWT claims migration 022 injects, and their role from tenant_users.
--    An inactive or unknown member gets an empty list.
--
--    SECURITY DEFINER, so that it reads folders, folder_access and
--    tenant_users as its owner: the folders policy below calls it, and a
--    function that read folders under that policy would call itself.
--
-- 2. The SELECT policies on `files` and `folders` add the folder check to the
--    tenant check. The function is wrapped in a scalar subquery so Postgres
--    evaluates it once per statement, not once per row, and cast to TEXT[]:
--    without the cast, `= ANY ((SELECT ...))` reads as "any row of the
--    subquery" and compares text with text[] (error 42883).
--
-- 3. `file_versions` needs no change. Its policy (migration 023) checks
--    EXISTS on `files`, and a policy's subquery is itself subject to the
--    policies of the tables it reads, so a version of a file the caller
--    cannot see is hidden with it. Same for eco_items, bom_items and the
--    other parent-scoped policies, which do not reach files.
--
-- Cost: one folder-scope resolution per statement and per realtime event per
-- subscriber. The resolver walks the folder tree once; for a workspace of a
-- few thousand folders that is milliseconds. The fast path (no rules in the
-- workspace) skips the walk.
--
-- Verify after pasting
-- --------------------
-- As a member who cannot open some restricted folder (replace the ids):
--
--   begin;
--   set local role authenticated;
--   set local request.jwt.claims =
--     '{"app_metadata":{"tenantId":"<tenant id>","tenantUserId":"<tenant_users id>"}}';
--   select count(*) from files;           -- fewer than the workspace holds
--   select count(*) from files where "folderId" = '<restricted folder id>';  -- 0
--   rollback;
--
-- And as a member who bypasses folder access, the first count is every file
-- of the workspace. `npm run probe:rls` (anon, no session) must still read
-- nothing.

CREATE OR REPLACE FUNCTION app_viewable_folder_ids()
RETURNS TEXT[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant TEXT := auth.jwt() -> 'app_metadata' ->> 'tenantId';
  v_member TEXT := auth.jwt() -> 'app_metadata' ->> 'tenantUserId';
  v_role   TEXT;
  v_perms  JSONB;
  v_active BOOLEAN;
  v_scope  JSONB;
BEGIN
  IF v_tenant IS NULL OR v_member IS NULL THEN
    RETURN ARRAY[]::TEXT[];
  END IF;

  SELECT tu."roleId", r."permissions", tu."isActive"
    INTO v_role, v_perms, v_active
    FROM "tenant_users" tu
    LEFT JOIN "roles" r ON r."id" = tu."roleId"
   WHERE tu."id" = v_member
     AND tu."tenantId" = v_tenant;
  -- Removal (migration 091) also sets isActive false.
  IF NOT FOUND OR NOT COALESCE(v_active, FALSE) THEN
    RETURN ARRAY[]::TEXT[];
  END IF;

  -- The same rule as hasPermission in src/lib/permissions.ts.
  IF COALESCE(v_perms ? '*' OR v_perms ? 'folder.bypass_access', FALSE) THEN
    RETURN NULL;
  END IF;

  v_scope := get_folder_access_scope(v_tenant, v_member, v_role, FALSE);
  IF NOT COALESCE((v_scope ->> 'restrictedAny')::BOOLEAN, FALSE) THEN
    RETURN NULL;
  END IF;

  RETURN ARRAY(
    SELECT jsonb_array_elements_text(v_scope -> 'allowed')
    EXCEPT
    SELECT jsonb_array_elements_text(v_scope -> 'denied')
  );
END;
$$;

REVOKE ALL ON FUNCTION app_viewable_folder_ids() FROM PUBLIC;
-- anon too: a policy evaluated for a request with no session calls it, and
-- without EXECUTE that read would fail with an error instead of returning no
-- rows. With no claims it returns an empty list.
GRANT EXECUTE ON FUNCTION app_viewable_folder_ids() TO anon, authenticated, service_role;

DROP POLICY IF EXISTS "files_tenant_select" ON "files";
CREATE POLICY "files_tenant_select" ON "files" FOR SELECT
  USING (
    "tenantId" = (auth.jwt() -> 'app_metadata' ->> 'tenantId')
    AND (
      (SELECT app_viewable_folder_ids()) IS NULL
      OR "folderId" = ANY ((SELECT app_viewable_folder_ids())::TEXT[])
    )
  );

DROP POLICY IF EXISTS "folders_tenant_select" ON "folders";
CREATE POLICY "folders_tenant_select" ON "folders" FOR SELECT
  USING (
    "tenantId" = (auth.jwt() -> 'app_metadata' ->> 'tenantId')
    AND (
      (SELECT app_viewable_folder_ids()) IS NULL
      OR "id" = ANY ((SELECT app_viewable_folder_ids())::TEXT[])
    )
  );

NOTIFY pgrst, 'reload schema';
