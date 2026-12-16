-- migration-070-folder-tree-summaries.sql
--
-- What this enables
-- -----------------
-- Two read-only helpers for the vault's folder tree, both recursive CTEs
-- over "folders"."parentId":
--
--   folder_child_summaries(tenant, parent, visible[])
--     For every child of `parent`: the files and subfolders directly inside
--     it, and the files and subfolders anywhere beneath it. The folder
--     listing used to count direct contents only, with two queries per
--     folder, so a folder whose files all sat one level down read
--     "0 files, 2 folders" — and a listing of thirty folders cost sixty
--     round-trips. This is one.
--
--   folder_ancestors(tenant, folder)
--     The chain from the root down to `folder`, for breadcrumb hydration on
--     a deep link. Replaces a JavaScript loop that ran one query per level.
--
-- Why parentId and not path
-- -------------------------
-- "folders"."path" cannot be trusted for tree walks: renaming a folder
-- rewrites its own path but not its descendants', so every folder under a
-- renamed parent carries a stale one (see the hardening plan). The foreign
-- key is the source of truth.
--
-- Visibility
-- ----------
-- Folder listings omit folders the caller cannot view so that existence is
-- not leaked by name. A total that included a hidden subfolder's files would
-- leak it by number instead, so `p_visible_ids` prunes the walk: NULL means
-- everything (the caller has bypass, or the tenant has no ACLs), otherwise
-- only listed folders are entered and counted. The route passes
-- allowed-minus-denied from get_folder_access_scope.
--
-- Grants
-- ------
-- A function is EXECUTE-able by PUBLIC unless revoked, and the anon key is
-- public by definition (docs/decisions/rls-new-tables.md). Both functions
-- are revoked from PUBLIC, anon and authenticated and granted to
-- service_role only: every caller goes through server code.
--
-- Verified
-- --------
-- Re-runnable: CREATE OR REPLACE, and REVOKE/GRANT are idempotent. After
-- pasting, `npm run probe:schema` confirms both RPCs are exposed by
-- PostgREST. Until it is pasted, the folder listing falls back to the old
-- direct-contents counts and logs a warning naming this migration.

CREATE OR REPLACE FUNCTION folder_child_summaries(
  p_tenant_id   TEXT,
  p_parent_id   TEXT,
  p_visible_ids TEXT[] DEFAULT NULL
)
RETURNS TABLE (
  "id"            TEXT,
  "directFiles"   INTEGER,
  "totalFiles"    INTEGER,
  "directFolders" INTEGER,
  "totalFolders"  INTEGER
)
LANGUAGE sql
STABLE
AS $$
  WITH RECURSIVE tree AS (
    -- Seed: the direct children of the parent. `root` remembers which child
    -- each descendant hangs under, so totals can be grouped per child.
    -- IS NOT DISTINCT FROM so a NULL parent (the top level) matches.
    SELECT f."id", f."id" AS root, 0 AS depth
    FROM "folders" f
    WHERE f."tenantId" = p_tenant_id
      AND f."parentId" IS NOT DISTINCT FROM p_parent_id
      AND (p_visible_ids IS NULL OR f."id" = ANY (p_visible_ids))
    UNION ALL
    SELECT c."id", t.root, t.depth + 1
    FROM "folders" c
    JOIN tree t ON c."parentId" = t."id"
    WHERE c."tenantId" = p_tenant_id
      AND (p_visible_ids IS NULL OR c."id" = ANY (p_visible_ids))
      -- The app cannot create a cycle through the FK; the cap makes a
      -- hand-edited one terminate instead of hanging the listing.
      AND t.depth < 64
  ),
  folder_totals AS (
    SELECT root,
           COUNT(*) FILTER (WHERE depth = 1)  AS direct_folders,
           COUNT(*) FILTER (WHERE depth >= 1) AS total_folders
    FROM tree
    GROUP BY root
  ),
  file_totals AS (
    SELECT t.root,
           COUNT(fi."id") FILTER (WHERE t.depth = 0) AS direct_files,
           COUNT(fi."id")                            AS total_files
    FROM tree t
    LEFT JOIN "files" fi
      ON fi."folderId" = t."id"
     AND fi."tenantId" = p_tenant_id
     AND fi."deletedAt" IS NULL
    GROUP BY t.root
  )
  SELECT ft.root                    AS "id",
         fi.direct_files::INTEGER   AS "directFiles",
         fi.total_files::INTEGER    AS "totalFiles",
         ft.direct_folders::INTEGER AS "directFolders",
         ft.total_folders::INTEGER  AS "totalFolders"
  FROM folder_totals ft
  JOIN file_totals fi USING (root);
$$;

CREATE OR REPLACE FUNCTION folder_ancestors(
  p_tenant_id TEXT,
  p_folder_id TEXT
)
RETURNS TABLE (
  "id"       TEXT,
  "name"     TEXT,
  "parentId" TEXT,
  "depth"    INTEGER
)
LANGUAGE sql
STABLE
AS $$
  WITH RECURSIVE up AS (
    SELECT f."id", f."name", f."parentId", 0 AS depth
    FROM "folders" f
    WHERE f."tenantId" = p_tenant_id
      AND f."id" = p_folder_id
    UNION ALL
    SELECT p."id", p."name", p."parentId", u.depth + 1
    FROM "folders" p
    JOIN up u ON p."id" = u."parentId"
    WHERE p."tenantId" = p_tenant_id
      AND u.depth < 64
  )
  -- Root first (deepest up the chain), the folder itself last.
  SELECT up."id", up."name", up."parentId", up.depth::INTEGER AS "depth"
  FROM up
  ORDER BY up.depth DESC;
$$;

REVOKE ALL ON FUNCTION folder_child_summaries(TEXT, TEXT, TEXT[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION folder_child_summaries(TEXT, TEXT, TEXT[]) TO service_role;

REVOKE ALL ON FUNCTION folder_ancestors(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION folder_ancestors(TEXT, TEXT) TO service_role;
