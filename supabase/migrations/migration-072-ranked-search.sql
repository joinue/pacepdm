-- migration-072-ranked-search.sql
--
-- What this enables
-- -----------------
-- Search that returns the BEST matches, not the most recently edited ones.
--
-- GET /api/search filtered each table with `ILIKE '%term%'`, ordered by
-- updatedAt, and cut at the limit. The ⌘K palette asks for five rows a group,
-- so an exact part-number match on a file nobody had touched lately was cut
-- before anything ranked it. `search_ranked` scores every match in the
-- database and returns the top N per kind, best first:
--
--   100  the code is the term exactly         (partNumber, ecoNumber)
--    95  the name is the term exactly          (name, title)
--    80  the code starts with the term
--    75  the name starts with the term
--    60  a word of the code or name starts with it   ("plate" in "Base plate")
--    40  the code or name contains it
--    15  only the description (or a folder's path) contains it
--  0–10  a near miss: no row text contains the term, but the name or code
--        is within trigram word similarity of it (a typo)
--
-- Ties go to the most recently updated row, which was the old order.
--
-- Typo tolerance: for terms of four letters or more, and only when the text
-- matches come up short of the limit, rows whose name or code reaches
-- pg_trgm word similarity 0.5 (`<%`, threshold set by the function) fill the
-- rest, under every text match. That catches a dropped or extra letter
-- ("bracet" and "mountng" find "Mounting bracket"); trigrams do NOT catch two
-- swapped letters ("brakcet" scores 0.375), and lowering the threshold far
-- enough to would let in noise. Shorter terms have too few trigrams to
-- compare, so they match by substring only. Cost is why the fuzzy pass runs
-- only when needed and takes at most 200 candidates: a typo of a common word
-- is "near" every row holding that word, and scoring 20k of them cost ~700 ms
-- in testing.
--
-- Rows come back as JSON in the shape the route's `.select()` produced
-- (`to_jsonb` keeps the quoted camelCase column names), with the same
-- embedded `folder.path`, `checkedOutBy.fullName` and `createdBy.fullName`,
-- so the palette and the search page read them unchanged and the search
-- stays one round trip.
--
-- Indexes
-- -------
-- GIN trigram indexes on every column the match reads. All of them, because
-- the match is an OR: one unindexed branch sends Postgres back to a
-- sequential scan of the tenant's rows. Partial on "deletedAt" IS NULL where
-- the table soft-deletes, which is the only slice search reads.
--
-- These are plain CREATE INDEX, not CONCURRENTLY: CONCURRENTLY cannot run
-- inside the transaction the SQL editor wraps a paste in. Each build holds a
-- write lock on its table while it runs, which at this data size is seconds.
-- Paste outside working hours if the vault has grown large.
--
-- Also fixed here
-- ---------------
-- `boms` has no "description" column (checked against the live PostgREST
-- schema, 2026-12-16). The old BOM branch filtered on it, PostgREST answered
-- 42703, and the route swallowed the error: BOMs have never appeared in
-- global search or on the search page. This function matches BOMs on name.
--
-- Visibility and tenancy
-- ----------------------
-- `p_tenant_id` is required and every branch filters on it. Folder ACLs:
-- `p_visible_folder_ids` NULL means everything (bypass, or a tenant with no
-- ACLs); otherwise files are kept only in listed folders, and folders only
-- when listed. The route passes allowed-minus-denied from
-- get_folder_access_scope, as it does for folder_child_summaries (070), and
-- still filters the result in memory as a second check.
--
-- Grants
-- ------
-- Revoked from PUBLIC, anon and authenticated; granted to service_role only.
-- The anon key is public (docs/decisions/rls-new-tables.md), and both
-- functions read across a tenant's rows by design.
--
-- Verified
-- --------
-- Column names checked against the live PostgREST schema on 2026-12-16
-- (files, ecos, parts, boms, folders). Executed (twice) against PGlite, which
-- is Postgres 17 with pg_trgm, on tables shaped like live, with a test suite
-- covering ranking order, the limit, tenant isolation, soft deletes, folder
-- ACLs, filters, LIKE wildcards in the term, typo matches, the JSON shape,
-- grants, and trigram index use on a 200k-row table; and re-pasted by a
-- non-superuser in a fresh session, which is how Supabase's SQL editor runs
-- it (the first version failed that with 42501; see the threshold note in
-- search_ranked). Re-runnable: IF NOT EXISTS on the
-- extension and indexes, CREATE OR REPLACE on the functions, idempotent
-- REVOKE/GRANT. After pasting, `npm run probe:schema` confirms
-- `search_ranked` is exposed. Until it is pasted, the route falls back to the
-- old per-table queries and logs a warning naming this migration.

-- Supabase installs extensions into the `extensions` schema. If pg_trgm is
-- already installed elsewhere, IF NOT EXISTS leaves it there; this
-- search_path resolves its operator classes either way.
SET search_path = public, extensions;

CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

CREATE INDEX IF NOT EXISTS "files_name_trgm_idx"
  ON "files" USING gin ("name" gin_trgm_ops) WHERE "deletedAt" IS NULL;
CREATE INDEX IF NOT EXISTS "files_partNumber_trgm_idx"
  ON "files" USING gin ("partNumber" gin_trgm_ops) WHERE "deletedAt" IS NULL;
CREATE INDEX IF NOT EXISTS "files_description_trgm_idx"
  ON "files" USING gin ("description" gin_trgm_ops) WHERE "deletedAt" IS NULL;

CREATE INDEX IF NOT EXISTS "parts_name_trgm_idx"
  ON "parts" USING gin ("name" gin_trgm_ops) WHERE "deletedAt" IS NULL;
CREATE INDEX IF NOT EXISTS "parts_partNumber_trgm_idx"
  ON "parts" USING gin ("partNumber" gin_trgm_ops) WHERE "deletedAt" IS NULL;
CREATE INDEX IF NOT EXISTS "parts_description_trgm_idx"
  ON "parts" USING gin ("description" gin_trgm_ops) WHERE "deletedAt" IS NULL;

CREATE INDEX IF NOT EXISTS "ecos_title_trgm_idx"
  ON "ecos" USING gin ("title" gin_trgm_ops) WHERE "deletedAt" IS NULL;
CREATE INDEX IF NOT EXISTS "ecos_ecoNumber_trgm_idx"
  ON "ecos" USING gin ("ecoNumber" gin_trgm_ops) WHERE "deletedAt" IS NULL;
CREATE INDEX IF NOT EXISTS "ecos_description_trgm_idx"
  ON "ecos" USING gin ("description" gin_trgm_ops) WHERE "deletedAt" IS NULL;

CREATE INDEX IF NOT EXISTS "boms_name_trgm_idx"
  ON "boms" USING gin ("name" gin_trgm_ops) WHERE "deletedAt" IS NULL;

-- Folders do not soft-delete.
CREATE INDEX IF NOT EXISTS "folders_name_trgm_idx"
  ON "folders" USING gin ("name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "folders_path_trgm_idx"
  ON "folders" USING gin ("path" gin_trgm_ops);

-- The tier of one text match (see the table at the top). `p_q` is the
-- lowercased term; `p_esc` is the same with LIKE's wildcards escaped, so a
-- term holding "%" or "_" matches those characters rather than everything.
--
-- No SET search_path, deliberately: a SET clause stops Postgres inlining a
-- SQL function, and this one runs once per matching row (inlined, a
-- 20k-match term ran ~40% faster in testing). It calls built-ins only, which
-- resolve from pg_catalog first whatever the path, it is IMMUTABLE, and it is
-- not SECURITY DEFINER. Supabase's linter will still flag
-- "function_search_path_mutable" for it; that is the reason.
CREATE OR REPLACE FUNCTION search_match_score(
  p_q     TEXT,
  p_esc   TEXT,
  p_code  TEXT,
  p_name  TEXT,
  p_extra TEXT
)
RETURNS REAL
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $$
  SELECT (
    CASE
      WHEN lower(coalesce(p_code, '')) = p_q THEN 100
      WHEN lower(coalesce(p_name, '')) = p_q THEN 95
      WHEN lower(coalesce(p_code, '')) LIKE p_esc || '%' THEN 80
      WHEN lower(coalesce(p_name, '')) LIKE p_esc || '%' THEN 75
      -- A word start: separators (space, - _ . /) become spaces, and the
      -- term must follow one.
      WHEN ' ' || regexp_replace(
             lower(coalesce(p_code, '') || ' ' || coalesce(p_name, '')),
             '[[:space:]_./-]+', ' ', 'g'
           ) LIKE '% ' || p_esc || '%' THEN 60
      WHEN lower(coalesce(p_code, '') || ' ' || coalesce(p_name, '')) LIKE '%' || p_esc || '%' THEN 40
      ELSE 15
    END
  )::REAL
$$;

-- Each kind is one query in three steps:
--
--   text   every row containing the term, tiered by search_match_score, best
--          N kept. Only these rows are scored, and the tier needs no
--          similarity maths, so a common term stays cheap.
--   fuzzy  only when `text` came up short of N (a postgres one-time filter:
--          when it has N, this scan never runs), rows that did NOT contain
--          the term but are within trigram word similarity of the name or
--          code, scored 0–10 so they always sit under every text match.
--   picked the two together; the JSON is built for these rows only.
CREATE OR REPLACE FUNCTION search_ranked(
  p_tenant_id          TEXT,
  p_term               TEXT,
  p_limit              INTEGER DEFAULT 5,
  -- Which of 'files', 'ecos', 'parts', 'boms', 'folders'. NULL is all.
  p_kinds              TEXT[]  DEFAULT NULL,
  -- Files and parts: "category". As the route's filters always did.
  p_category           TEXT    DEFAULT NULL,
  -- Files: "lifecycleState". ECOs: "status".
  p_state              TEXT    DEFAULT NULL,
  p_visible_folder_ids TEXT[]  DEFAULT NULL
)
RETURNS TABLE ("kind" TEXT, "id" TEXT, "score" REAL, "data" JSONB)
LANGUAGE plpgsql
-- VOLATILE, not STABLE: it sets the trigram threshold for the transaction
-- (below), and a function that changes a setting should not claim it has no
-- side effects.
VOLATILE
SET search_path = public, extensions, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  -- plpgsql passes these to each query as parameters, so the trigram
  -- indexes can serve the ILIKE and <% conditions below.
  v_q     TEXT    := lower(btrim(coalesce(p_term, '')));
  v_esc   TEXT;
  v_pat   TEXT;
  v_fuzzy BOOLEAN;
  v_limit INTEGER := least(greatest(coalesce(p_limit, 5), 1), 50);
BEGIN
  IF v_q = '' OR p_tenant_id IS NULL THEN
    RETURN;
  END IF;
  v_esc   := replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_');
  v_pat   := '%' || v_esc || '%';
  v_fuzzy := length(v_q) >= 4;

  -- The <% threshold, 0.5 rather than pg_trgm's 0.6 (at 0.6, "bracet" does
  -- not find "bracket"). Set here, for this transaction only, and NOT as a
  -- `SET pg_trgm.word_similarity_threshold` clause on the function: that
  -- setting only exists once the pg_trgm library is loaded in the session,
  -- and until then Postgres treats it as superuser-only. Supabase's SQL
  -- editor does not run as a superuser, so re-pasting this migration (its
  -- indexes already built, so nothing had loaded the library) failed with
  -- 42501 "permission denied to set parameter". Calling a pg_trgm function
  -- first loads it, after which any role may set it.
  IF v_fuzzy THEN
    PERFORM word_similarity('', '');
    PERFORM set_config('pg_trgm.word_similarity_threshold', '0.5', true);
  END IF;

  IF p_kinds IS NULL OR 'files' = ANY (p_kinds) THEN
    RETURN QUERY
    WITH base AS (
      SELECT f."id", f."name", f."partNumber", f."description", f."updatedAt"
      FROM "files" f
      WHERE f."tenantId" = p_tenant_id
        AND f."deletedAt" IS NULL
        AND (p_category IS NULL OR f."category"::TEXT = p_category)
        AND (p_state IS NULL OR f."lifecycleState" = p_state)
        AND (p_visible_folder_ids IS NULL OR f."folderId" = ANY (p_visible_folder_ids))
    ),
    text_hits AS (
      SELECT b."id", search_match_score(v_q, v_esc, b."partNumber", b."name", b."description") AS score, b."updatedAt"
      FROM base b
      WHERE b."name" ILIKE v_pat OR b."partNumber" ILIKE v_pat OR b."description" ILIKE v_pat
      ORDER BY 2 DESC, b."updatedAt" DESC
      LIMIT v_limit
    ),
    -- Near misses, capped at 200 candidates BEFORE scoring: a typo of a
    -- common word is "near" thousands of rows, and ranking all of them
    -- buys nothing. Without ORDER BY the scan stops at the cap.
    fuzzy_hits AS (
      SELECT b."id",
             (10 * greatest(word_similarity(v_q, b."name"),
                            word_similarity(v_q, coalesce(b."partNumber", ''))))::REAL AS score,
             b."updatedAt"
      FROM (
        SELECT * FROM base b
        WHERE v_fuzzy
          AND (SELECT count(*) FROM text_hits) < v_limit
          AND (v_q <% b."name" OR v_q <% b."partNumber")
          AND NOT coalesce(b."name" ILIKE v_pat OR b."partNumber" ILIKE v_pat OR b."description" ILIKE v_pat, FALSE)
        LIMIT 200
      ) b
      ORDER BY 2 DESC, b."updatedAt" DESC
      LIMIT v_limit
    ),
    picked AS (
      SELECT * FROM text_hits
      UNION ALL
      SELECT * FROM fuzzy_hits
      ORDER BY 2 DESC, 3 DESC
      LIMIT v_limit
    )
    SELECT 'files'::TEXT, f."id", p.score,
           to_jsonb(f) || jsonb_build_object(
             'folder', CASE WHEN fo."id" IS NULL THEN NULL
                            ELSE jsonb_build_object('path', fo."path") END,
             'checkedOutBy', CASE WHEN co."id" IS NULL THEN NULL
                                  ELSE jsonb_build_object('fullName', co."fullName") END
           )
    FROM picked p
    JOIN "files" f ON f."id" = p."id"
    LEFT JOIN "folders" fo ON fo."id" = f."folderId" AND fo."tenantId" = p_tenant_id
    LEFT JOIN "tenant_users" co ON co."id" = f."checkedOutById" AND co."tenantId" = p_tenant_id
    ORDER BY p.score DESC, p."updatedAt" DESC;
  END IF;

  IF p_kinds IS NULL OR 'parts' = ANY (p_kinds) THEN
    RETURN QUERY
    WITH base AS (
      SELECT pa."id", pa."name", pa."partNumber", pa."description", pa."updatedAt"
      FROM "parts" pa
      WHERE pa."tenantId" = p_tenant_id
        AND pa."deletedAt" IS NULL
        AND (p_category IS NULL OR pa."category" = p_category)
    ),
    text_hits AS (
      SELECT b."id", search_match_score(v_q, v_esc, b."partNumber", b."name", b."description") AS score, b."updatedAt"
      FROM base b
      WHERE b."name" ILIKE v_pat OR b."partNumber" ILIKE v_pat OR b."description" ILIKE v_pat
      ORDER BY 2 DESC, b."updatedAt" DESC
      LIMIT v_limit
    ),
    -- Near misses, capped at 200 candidates BEFORE scoring: a typo of a
    -- common word is "near" thousands of rows, and ranking all of them
    -- buys nothing. Without ORDER BY the scan stops at the cap.
    fuzzy_hits AS (
      SELECT b."id",
             (10 * greatest(word_similarity(v_q, b."name"), word_similarity(v_q, b."partNumber")))::REAL AS score,
             b."updatedAt"
      FROM (
        SELECT * FROM base b
        WHERE v_fuzzy
          AND (SELECT count(*) FROM text_hits) < v_limit
          AND (v_q <% b."name" OR v_q <% b."partNumber")
          AND NOT coalesce(b."name" ILIKE v_pat OR b."partNumber" ILIKE v_pat OR b."description" ILIKE v_pat, FALSE)
        LIMIT 200
      ) b
      ORDER BY 2 DESC, b."updatedAt" DESC
      LIMIT v_limit
    ),
    picked AS (
      SELECT * FROM text_hits
      UNION ALL
      SELECT * FROM fuzzy_hits
      ORDER BY 2 DESC, 3 DESC
      LIMIT v_limit
    )
    SELECT 'parts'::TEXT, pa."id", p.score, to_jsonb(pa)
    FROM picked p
    JOIN "parts" pa ON pa."id" = p."id"
    ORDER BY p.score DESC, p."updatedAt" DESC;
  END IF;

  IF p_kinds IS NULL OR 'ecos' = ANY (p_kinds) THEN
    RETURN QUERY
    WITH base AS (
      SELECT e."id", e."title", e."ecoNumber", e."description", e."createdAt"
      FROM "ecos" e
      WHERE e."tenantId" = p_tenant_id
        AND e."deletedAt" IS NULL
        AND (p_state IS NULL OR e."status"::TEXT = p_state)
    ),
    text_hits AS (
      SELECT b."id", search_match_score(v_q, v_esc, b."ecoNumber", b."title", b."description") AS score, b."createdAt"
      FROM base b
      WHERE b."title" ILIKE v_pat OR b."ecoNumber" ILIKE v_pat OR b."description" ILIKE v_pat
      ORDER BY 2 DESC, b."createdAt" DESC
      LIMIT v_limit
    ),
    -- Near misses, capped at 200 candidates BEFORE scoring: a typo of a
    -- common word is "near" thousands of rows, and ranking all of them
    -- buys nothing. Without ORDER BY the scan stops at the cap.
    fuzzy_hits AS (
      SELECT b."id",
             (10 * greatest(word_similarity(v_q, b."title"), word_similarity(v_q, b."ecoNumber")))::REAL AS score,
             b."createdAt"
      FROM (
        SELECT * FROM base b
        WHERE v_fuzzy
          AND (SELECT count(*) FROM text_hits) < v_limit
          AND (v_q <% b."title" OR v_q <% b."ecoNumber")
          AND NOT coalesce(b."title" ILIKE v_pat OR b."ecoNumber" ILIKE v_pat OR b."description" ILIKE v_pat, FALSE)
        LIMIT 200
      ) b
      ORDER BY 2 DESC, b."createdAt" DESC
      LIMIT v_limit
    ),
    picked AS (
      SELECT * FROM text_hits
      UNION ALL
      SELECT * FROM fuzzy_hits
      ORDER BY 2 DESC, 3 DESC
      LIMIT v_limit
    )
    SELECT 'ecos'::TEXT, e."id", p.score,
           to_jsonb(e) || jsonb_build_object(
             'createdBy', CASE WHEN cb."id" IS NULL THEN NULL
                               ELSE jsonb_build_object('fullName', cb."fullName") END
           )
    FROM picked p
    JOIN "ecos" e ON e."id" = p."id"
    LEFT JOIN "tenant_users" cb ON cb."id" = e."createdById" AND cb."tenantId" = p_tenant_id
    ORDER BY p.score DESC, p."createdAt" DESC;
  END IF;

  IF p_kinds IS NULL OR 'boms' = ANY (p_kinds) THEN
    RETURN QUERY
    WITH base AS (
      SELECT bo."id", bo."name", bo."updatedAt"
      FROM "boms" bo
      WHERE bo."tenantId" = p_tenant_id
        AND bo."deletedAt" IS NULL
    ),
    text_hits AS (
      SELECT b."id", search_match_score(v_q, v_esc, NULL, b."name", NULL) AS score, b."updatedAt"
      FROM base b
      WHERE b."name" ILIKE v_pat
      ORDER BY 2 DESC, b."updatedAt" DESC
      LIMIT v_limit
    ),
    -- Near misses, capped at 200 candidates BEFORE scoring: a typo of a
    -- common word is "near" thousands of rows, and ranking all of them
    -- buys nothing. Without ORDER BY the scan stops at the cap.
    fuzzy_hits AS (
      SELECT b."id", (10 * word_similarity(v_q, b."name"))::REAL AS score, b."updatedAt"
      FROM (
        SELECT * FROM base b
        WHERE v_fuzzy
          AND (SELECT count(*) FROM text_hits) < v_limit
          AND v_q <% b."name"
          AND NOT coalesce(b."name" ILIKE v_pat, FALSE)
        LIMIT 200
      ) b
      ORDER BY 2 DESC, b."updatedAt" DESC
      LIMIT v_limit
    ),
    picked AS (
      SELECT * FROM text_hits
      UNION ALL
      SELECT * FROM fuzzy_hits
      ORDER BY 2 DESC, 3 DESC
      LIMIT v_limit
    )
    SELECT 'boms'::TEXT, bo."id", p.score, to_jsonb(bo)
    FROM picked p
    JOIN "boms" bo ON bo."id" = p."id"
    ORDER BY p.score DESC, p."updatedAt" DESC;
  END IF;

  IF p_kinds IS NULL OR 'folders' = ANY (p_kinds) THEN
    RETURN QUERY
    WITH base AS (
      SELECT fo."id", fo."name", fo."path", fo."updatedAt"
      FROM "folders" fo
      WHERE fo."tenantId" = p_tenant_id
        -- The root folder is the vault itself, not a result.
        AND fo."parentId" IS NOT NULL
        AND (p_visible_folder_ids IS NULL OR fo."id" = ANY (p_visible_folder_ids))
    ),
    text_hits AS (
      SELECT b."id", search_match_score(v_q, v_esc, NULL, b."name", b."path") AS score, b."updatedAt"
      FROM base b
      WHERE b."name" ILIKE v_pat OR b."path" ILIKE v_pat
      ORDER BY 2 DESC, b."updatedAt" DESC
      LIMIT v_limit
    ),
    -- Near misses, capped at 200 candidates BEFORE scoring: a typo of a
    -- common word is "near" thousands of rows, and ranking all of them
    -- buys nothing. Without ORDER BY the scan stops at the cap.
    fuzzy_hits AS (
      SELECT b."id", (10 * word_similarity(v_q, b."name"))::REAL AS score, b."updatedAt"
      FROM (
        SELECT * FROM base b
        WHERE v_fuzzy
          AND (SELECT count(*) FROM text_hits) < v_limit
          AND v_q <% b."name"
          AND NOT coalesce(b."name" ILIKE v_pat OR b."path" ILIKE v_pat, FALSE)
        LIMIT 200
      ) b
      ORDER BY 2 DESC, b."updatedAt" DESC
      LIMIT v_limit
    ),
    picked AS (
      SELECT * FROM text_hits
      UNION ALL
      SELECT * FROM fuzzy_hits
      ORDER BY 2 DESC, 3 DESC
      LIMIT v_limit
    )
    SELECT 'folders'::TEXT, fo."id", p.score, to_jsonb(fo)
    FROM picked p
    JOIN "folders" fo ON fo."id" = p."id"
    ORDER BY p.score DESC, p."updatedAt" DESC;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION search_match_score(TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION search_match_score(TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;

REVOKE ALL ON FUNCTION search_ranked(TEXT, TEXT, INTEGER, TEXT[], TEXT, TEXT, TEXT[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION search_ranked(TEXT, TEXT, INTEGER, TEXT[], TEXT, TEXT, TEXT[]) TO service_role;
