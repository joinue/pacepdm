-- migration-084-search-parts-by-state.sql
--
-- What this fixes
-- ---------------
-- search_ranked applied the state filter (p_state) to files and ECOs and not
-- to parts. The route filtered parts afterwards, but by then the function had
-- already cut the list to the limit: searching "bracket" with State =
-- Released took the best 50 parts in any state and then dropped those that
-- were not Released, so the page could show three released parts when the
-- workspace had forty. The filter is now in the parts query, before the cut.
--
-- Nothing else changes. This is migration 075's search_ranked with that one
-- condition added: same signature, same return type, same tiers, same
-- helpers (not redefined here), same indexes. The route keeps its own filter,
-- which is now a no-op, so it is right whichever version is live.
--
-- Verified
-- --------
-- On a local PostgreSQL 15 with pg_trgm: 072 and 075 applied first (as
-- live), then this file twice, on stub tables with sixty parts named
-- "Bracket NN", fifty of them WIP and updated more recently than the ten
-- Released ones. search_ranked(..., 'bracket', 5, '{parts}', NULL,
-- 'Released') returned no released part before this file and five after; with
-- no state it returns five in both; files and ECOs answer as before.
-- Not run against the live database; this session cannot run SQL there.
--
-- Idempotent: CREATE OR REPLACE, and the grants are restated.

SET search_path = public, extensions;

CREATE OR REPLACE FUNCTION search_ranked(
  p_tenant_id          TEXT,
  p_term               TEXT,
  p_limit              INTEGER DEFAULT 5,
  -- Which of 'files', 'ecos', 'parts', 'boms', 'folders'. NULL is all.
  p_kinds              TEXT[]  DEFAULT NULL,
  -- Files and parts: "category".
  p_category           TEXT    DEFAULT NULL,
  -- Files and parts: "lifecycleState". ECOs: "status".
  p_state              TEXT    DEFAULT NULL,
  p_visible_folder_ids TEXT[]  DEFAULT NULL
)
RETURNS TABLE ("kind" TEXT, "id" TEXT, "score" REAL, "data" JSONB)
LANGUAGE plpgsql
-- VOLATILE: it sets the trigram threshold for the transaction (072).
VOLATILE
SET search_path = public, extensions, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_q       TEXT    := lower(btrim(regexp_replace(coalesce(p_term, ''), '\s+', ' ', 'g')));
  v_esc     TEXT;
  v_pat     TEXT;
  v_words   TEXT[];
  v_wpats   TEXT[];
  v_lpat    TEXT;
  v_multi   BOOLEAN;
  -- The four longest words, scored one by one (the rest still have to be
  -- present). Plain variables, so each row's tiers are inline expressions
  -- rather than a subquery per row.
  v_w1 TEXT; v_w2 TEXT; v_w3 TEXT; v_w4 TEXT;
  -- Each word's patterns for search_tier: prefix, word start, contains.
  v_p1 TEXT; v_p2 TEXT; v_p3 TEXT; v_p4 TEXT;
  v_s1 TEXT; v_s2 TEXT; v_s3 TEXT; v_s4 TEXT;
  v_c1 TEXT; v_c2 TEXT; v_c3 TEXT; v_c4 TEXT;
  v_qp TEXT; v_qs TEXT; v_qc TEXT;
  v_nw      INTEGER;
  v_compact TEXT;
  v_cpat    TEXT;
  v_fuzzy   BOOLEAN;
  v_limit   INTEGER := least(greatest(coalesce(p_limit, 5), 1), 50);
BEGIN
  IF v_q = '' OR p_tenant_id IS NULL THEN
    RETURN;
  END IF;
  v_esc   := search_like_escape(v_q);
  v_pat   := '%' || v_esc || '%';
  v_qp    := v_esc || '%';
  v_qs    := '% ' || v_esc || '%';
  v_qc    := v_pat;
  -- Longest first: the first drives the index scan, having the most trigrams.
  SELECT array_agg(w ORDER BY length(w) DESC, w) INTO v_words
    FROM (SELECT DISTINCT w FROM unnest(string_to_array(v_q, ' ')) AS w WHERE w <> '') d;
  SELECT array_agg('%' || search_like_escape(w) || '%') INTO v_wpats FROM unnest(v_words) AS w;
  v_lpat  := v_wpats[1];
  v_multi := array_length(v_words, 1) > 1;
  IF v_multi THEN
    v_w1 := v_words[1]; v_w2 := v_words[2]; v_w3 := v_words[3]; v_w4 := v_words[4];
    v_p1 := search_like_escape(v_w1) || '%'; v_s1 := '% ' || v_p1; v_c1 := '%' || v_p1;
    v_p2 := search_like_escape(v_w2) || '%'; v_s2 := '% ' || v_p2; v_c2 := '%' || v_p2;
    v_p3 := search_like_escape(v_w3) || '%'; v_s3 := '% ' || v_p3; v_c3 := '%' || v_p3;
    v_p4 := search_like_escape(v_w4) || '%'; v_s4 := '% ' || v_p4; v_c4 := '%' || v_p4;
    v_nw := least(array_length(v_words, 1), 4);
  END IF;
  -- Codes are compared stripped only when the term holds a digit: codes are
  -- numbered, and a word ("bracket") stripped is just itself. Three
  -- characters at least: "00" stripped is a prefix of half the codes.
  v_compact := search_compact(v_q);
  v_cpat    := CASE WHEN length(v_compact) >= 3 AND v_compact ~ '[0-9]' THEN v_compact || '%' END;
  v_fuzzy   := length(v_q) >= 4;

  -- 072 explains why the threshold is set here and not as a SET clause.
  IF v_fuzzy THEN
    PERFORM word_similarity('', '');
    PERFORM set_config('pg_trgm.word_similarity_threshold', '0.5', true);
  END IF;

  IF p_kinds IS NULL OR 'files' = ANY (p_kinds) THEN
    RETURN QUERY
    WITH base AS NOT MATERIALIZED (
      SELECT f."id", f."name", f."partNumber", f."description", f."updatedAt"
      FROM "files" f
      WHERE f."tenantId" = p_tenant_id
        AND f."deletedAt" IS NULL
        AND (p_category IS NULL OR f."category"::TEXT = p_category)
        AND (p_state IS NULL OR f."lifecycleState" = p_state)
        AND (p_visible_folder_ids IS NULL OR f."folderId" = ANY (p_visible_folder_ids))
    ),
    -- Every row holding all the words (the longest drives the index scan),
    -- or whose stripped code starts with the stripped term; scored on its
    -- phrase and code tiers and, with several words, each word's own tier
    -- (four at most). OFFSET 0 keeps each value computed once per row.
    scored AS (
      SELECT r."id", r."updatedAt",
             greatest(CASE WHEN v_multi
                             THEN search_tier(v_q, v_qp, v_qs, v_qc, r.lc, r.ln, r.ex)
                             ELSE search_phrase_tier(v_q, v_esc, r.code, r.nm, r.ex) END,
                      CASE WHEN v_cpat IS NULL THEN 0
                       WHEN search_compact(r.code) = v_compact THEN 97
                       WHEN search_compact(r.code) LIKE v_cpat THEN 78
                       ELSE 0 END) AS s0,
             CASE WHEN v_w1 IS NOT NULL THEN search_tier(v_w1, v_p1, v_s1, v_c1, r.lc, r.ln, r.ex) END AS t1,
             CASE WHEN v_w2 IS NOT NULL THEN search_tier(v_w2, v_p2, v_s2, v_c2, r.lc, r.ln, r.ex) END AS t2,
             CASE WHEN v_w3 IS NOT NULL THEN search_tier(v_w3, v_p3, v_s3, v_c3, r.lc, r.ln, r.ex) END AS t3,
             CASE WHEN v_w4 IS NOT NULL THEN search_tier(v_w4, v_p4, v_s4, v_c4, r.lc, r.ln, r.ex) END AS t4
      FROM (
        -- With several words, each row's code and name are lowercased once
        -- here for every word's tier to compare. One word is scored lazily instead
        -- (search_phrase_tier usually stops after a comparison or two).
        SELECT b."id", b."updatedAt", b."partNumber" AS code, b."name" AS nm, b."description" AS ex,
               CASE WHEN v_multi THEN lower(coalesce(b."partNumber", '')) END AS lc,
               CASE WHEN v_multi THEN lower(coalesce(b."name", '')) END AS ln
        FROM base b
        WHERE ((b."partNumber" ILIKE v_lpat OR b."name" ILIKE v_lpat OR b."description" ILIKE v_lpat)
             AND lower(concat_ws(' ', b."partNumber", b."name", b."description")) LIKE ALL (v_wpats))
         OR (v_cpat IS NOT NULL AND search_compact(b."partNumber") LIKE v_cpat)
        OFFSET 0
      ) r
      OFFSET 0
    ),
    text_hits AS (
      SELECT sc."id",
             greatest(sc.s0,
               CASE WHEN NOT v_multi OR least(sc.t1, sc.t2, sc.t3, sc.t4) = 0 THEN 0
                    ELSE greatest(12, (coalesce(sc.t1, 0) + coalesce(sc.t2, 0) + coalesce(sc.t3, 0) + coalesce(sc.t4, 0))::REAL / v_nw - 5)
               END)::REAL AS score,
             sc."updatedAt"
      FROM scored sc
      ORDER BY 2 DESC, sc."updatedAt" DESC
      LIMIT v_limit
    ),
    -- Near misses, as in 072: only when the text matches came up short and
    -- did not already find the code itself, at most 200 candidates, scored
    -- 0–10 so they sit under every real match.
    fuzzy_hits AS (
      SELECT b."id", (10 * greatest(word_similarity(v_q, coalesce(b."name", '')), word_similarity(v_q, coalesce(b."partNumber", ''))))::REAL AS score, b."updatedAt"
      FROM (
        SELECT * FROM base b
        WHERE v_fuzzy
          AND (SELECT count(*) FROM text_hits) < v_limit
          AND NOT EXISTS (SELECT 1 FROM text_hits t WHERE t.score >= 97)
          AND (v_q <% b."name" OR v_q <% b."partNumber")
          AND b."id" NOT IN (SELECT t."id" FROM text_hits t)
          AND NOT coalesce(b."partNumber" ILIKE v_pat OR b."name" ILIKE v_pat OR b."description" ILIKE v_pat, FALSE)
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
    WITH base AS NOT MATERIALIZED (
      SELECT pa."id", pa."name", pa."partNumber", pa."description", pa."updatedAt"
      FROM "parts" pa
      WHERE pa."tenantId" = p_tenant_id
        AND pa."deletedAt" IS NULL
        AND (p_category IS NULL OR pa."category" = p_category)
        -- Before the cut to the limit, not after it in the route (084).
        AND (p_state IS NULL OR pa."lifecycleState" = p_state)
    ),
    -- Every row holding all the words (the longest drives the index scan),
    -- or whose stripped code starts with the stripped term; scored on its
    -- phrase and code tiers and, with several words, each word's own tier
    -- (four at most). OFFSET 0 keeps each value computed once per row.
    scored AS (
      SELECT r."id", r."updatedAt",
             greatest(CASE WHEN v_multi
                             THEN search_tier(v_q, v_qp, v_qs, v_qc, r.lc, r.ln, r.ex)
                             ELSE search_phrase_tier(v_q, v_esc, r.code, r.nm, r.ex) END,
                      CASE WHEN v_cpat IS NULL THEN 0
                       WHEN search_compact(r.code) = v_compact THEN 97
                       WHEN search_compact(r.code) LIKE v_cpat THEN 78
                       ELSE 0 END) AS s0,
             CASE WHEN v_w1 IS NOT NULL THEN search_tier(v_w1, v_p1, v_s1, v_c1, r.lc, r.ln, r.ex) END AS t1,
             CASE WHEN v_w2 IS NOT NULL THEN search_tier(v_w2, v_p2, v_s2, v_c2, r.lc, r.ln, r.ex) END AS t2,
             CASE WHEN v_w3 IS NOT NULL THEN search_tier(v_w3, v_p3, v_s3, v_c3, r.lc, r.ln, r.ex) END AS t3,
             CASE WHEN v_w4 IS NOT NULL THEN search_tier(v_w4, v_p4, v_s4, v_c4, r.lc, r.ln, r.ex) END AS t4
      FROM (
        -- With several words, each row's code and name are lowercased once
        -- here for every word's tier to compare. One word is scored lazily instead
        -- (search_phrase_tier usually stops after a comparison or two).
        SELECT b."id", b."updatedAt", b."partNumber" AS code, b."name" AS nm, b."description" AS ex,
               CASE WHEN v_multi THEN lower(coalesce(b."partNumber", '')) END AS lc,
               CASE WHEN v_multi THEN lower(coalesce(b."name", '')) END AS ln
        FROM base b
        WHERE ((b."partNumber" ILIKE v_lpat OR b."name" ILIKE v_lpat OR b."description" ILIKE v_lpat)
             AND lower(concat_ws(' ', b."partNumber", b."name", b."description")) LIKE ALL (v_wpats))
         OR (v_cpat IS NOT NULL AND search_compact(b."partNumber") LIKE v_cpat)
        OFFSET 0
      ) r
      OFFSET 0
    ),
    text_hits AS (
      SELECT sc."id",
             greatest(sc.s0,
               CASE WHEN NOT v_multi OR least(sc.t1, sc.t2, sc.t3, sc.t4) = 0 THEN 0
                    ELSE greatest(12, (coalesce(sc.t1, 0) + coalesce(sc.t2, 0) + coalesce(sc.t3, 0) + coalesce(sc.t4, 0))::REAL / v_nw - 5)
               END)::REAL AS score,
             sc."updatedAt"
      FROM scored sc
      ORDER BY 2 DESC, sc."updatedAt" DESC
      LIMIT v_limit
    ),
    -- Near misses, as in 072: only when the text matches came up short and
    -- did not already find the code itself, at most 200 candidates, scored
    -- 0–10 so they sit under every real match.
    fuzzy_hits AS (
      SELECT b."id", (10 * greatest(word_similarity(v_q, coalesce(b."name", '')), word_similarity(v_q, coalesce(b."partNumber", ''))))::REAL AS score, b."updatedAt"
      FROM (
        SELECT * FROM base b
        WHERE v_fuzzy
          AND (SELECT count(*) FROM text_hits) < v_limit
          AND NOT EXISTS (SELECT 1 FROM text_hits t WHERE t.score >= 97)
          AND (v_q <% b."name" OR v_q <% b."partNumber")
          AND b."id" NOT IN (SELECT t."id" FROM text_hits t)
          AND NOT coalesce(b."partNumber" ILIKE v_pat OR b."name" ILIKE v_pat OR b."description" ILIKE v_pat, FALSE)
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
    WITH base AS NOT MATERIALIZED (
      SELECT e."id", e."title", e."ecoNumber", e."description", e."createdAt"
      FROM "ecos" e
      WHERE e."tenantId" = p_tenant_id
        AND e."deletedAt" IS NULL
        AND (p_state IS NULL OR e."status"::TEXT = p_state)
    ),
    -- Every row holding all the words (the longest drives the index scan),
    -- or whose stripped code starts with the stripped term; scored on its
    -- phrase and code tiers and, with several words, each word's own tier
    -- (four at most). OFFSET 0 keeps each value computed once per row.
    scored AS (
      SELECT r."id", r."createdAt",
             greatest(CASE WHEN v_multi
                             THEN search_tier(v_q, v_qp, v_qs, v_qc, r.lc, r.ln, r.ex)
                             ELSE search_phrase_tier(v_q, v_esc, r.code, r.nm, r.ex) END,
                      CASE WHEN v_cpat IS NULL THEN 0
                       WHEN search_compact(r.code) = v_compact THEN 97
                       WHEN search_compact(r.code) LIKE v_cpat THEN 78
                       ELSE 0 END) AS s0,
             CASE WHEN v_w1 IS NOT NULL THEN search_tier(v_w1, v_p1, v_s1, v_c1, r.lc, r.ln, r.ex) END AS t1,
             CASE WHEN v_w2 IS NOT NULL THEN search_tier(v_w2, v_p2, v_s2, v_c2, r.lc, r.ln, r.ex) END AS t2,
             CASE WHEN v_w3 IS NOT NULL THEN search_tier(v_w3, v_p3, v_s3, v_c3, r.lc, r.ln, r.ex) END AS t3,
             CASE WHEN v_w4 IS NOT NULL THEN search_tier(v_w4, v_p4, v_s4, v_c4, r.lc, r.ln, r.ex) END AS t4
      FROM (
        -- With several words, each row's code and name are lowercased once
        -- here for every word's tier to compare. One word is scored lazily instead
        -- (search_phrase_tier usually stops after a comparison or two).
        SELECT b."id", b."createdAt", b."ecoNumber" AS code, b."title" AS nm, b."description" AS ex,
               CASE WHEN v_multi THEN lower(coalesce(b."ecoNumber", '')) END AS lc,
               CASE WHEN v_multi THEN lower(coalesce(b."title", '')) END AS ln
        FROM base b
        WHERE ((b."ecoNumber" ILIKE v_lpat OR b."title" ILIKE v_lpat OR b."description" ILIKE v_lpat)
             AND lower(concat_ws(' ', b."ecoNumber", b."title", b."description")) LIKE ALL (v_wpats))
         OR (v_cpat IS NOT NULL AND search_compact(b."ecoNumber") LIKE v_cpat)
        OFFSET 0
      ) r
      OFFSET 0
    ),
    text_hits AS (
      SELECT sc."id",
             greatest(sc.s0,
               CASE WHEN NOT v_multi OR least(sc.t1, sc.t2, sc.t3, sc.t4) = 0 THEN 0
                    ELSE greatest(12, (coalesce(sc.t1, 0) + coalesce(sc.t2, 0) + coalesce(sc.t3, 0) + coalesce(sc.t4, 0))::REAL / v_nw - 5)
               END)::REAL AS score,
             sc."createdAt"
      FROM scored sc
      ORDER BY 2 DESC, sc."createdAt" DESC
      LIMIT v_limit
    ),
    -- Near misses, as in 072: only when the text matches came up short and
    -- did not already find the code itself, at most 200 candidates, scored
    -- 0–10 so they sit under every real match.
    fuzzy_hits AS (
      SELECT b."id", (10 * greatest(word_similarity(v_q, coalesce(b."title", '')), word_similarity(v_q, coalesce(b."ecoNumber", ''))))::REAL AS score, b."createdAt"
      FROM (
        SELECT * FROM base b
        WHERE v_fuzzy
          AND (SELECT count(*) FROM text_hits) < v_limit
          AND NOT EXISTS (SELECT 1 FROM text_hits t WHERE t.score >= 97)
          AND (v_q <% b."title" OR v_q <% b."ecoNumber")
          AND b."id" NOT IN (SELECT t."id" FROM text_hits t)
          AND NOT coalesce(b."ecoNumber" ILIKE v_pat OR b."title" ILIKE v_pat OR b."description" ILIKE v_pat, FALSE)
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
    WITH base AS NOT MATERIALIZED (
      SELECT bo."id", bo."name", bo."updatedAt"
      FROM "boms" bo
      WHERE bo."tenantId" = p_tenant_id
        AND bo."deletedAt" IS NULL
    ),
    -- Every row holding all the words (the longest drives the index scan),
    -- or whose stripped code starts with the stripped term; scored on its
    -- phrase and code tiers and, with several words, each word's own tier
    -- (four at most). OFFSET 0 keeps each value computed once per row.
    scored AS (
      SELECT r."id", r."updatedAt",
             greatest(CASE WHEN v_multi
                             THEN search_tier(v_q, v_qp, v_qs, v_qc, r.lc, r.ln, r.ex)
                             ELSE search_phrase_tier(v_q, v_esc, r.code, r.nm, r.ex) END,
                      0) AS s0,
             CASE WHEN v_w1 IS NOT NULL THEN search_tier(v_w1, v_p1, v_s1, v_c1, r.lc, r.ln, r.ex) END AS t1,
             CASE WHEN v_w2 IS NOT NULL THEN search_tier(v_w2, v_p2, v_s2, v_c2, r.lc, r.ln, r.ex) END AS t2,
             CASE WHEN v_w3 IS NOT NULL THEN search_tier(v_w3, v_p3, v_s3, v_c3, r.lc, r.ln, r.ex) END AS t3,
             CASE WHEN v_w4 IS NOT NULL THEN search_tier(v_w4, v_p4, v_s4, v_c4, r.lc, r.ln, r.ex) END AS t4
      FROM (
        -- With several words, each row's code and name are lowercased once
        -- here for every word's tier to compare. One word is scored lazily instead
        -- (search_phrase_tier usually stops after a comparison or two).
        SELECT b."id", b."updatedAt", NULL AS code, b."name" AS nm, NULL AS ex,
               CASE WHEN v_multi THEN lower(coalesce(NULL, '')) END AS lc,
               CASE WHEN v_multi THEN lower(coalesce(b."name", '')) END AS ln
        FROM base b
        WHERE ((b."name" ILIKE v_lpat)
             AND lower(b."name") LIKE ALL (v_wpats))
        OFFSET 0
      ) r
      OFFSET 0
    ),
    text_hits AS (
      SELECT sc."id",
             greatest(sc.s0,
               CASE WHEN NOT v_multi OR least(sc.t1, sc.t2, sc.t3, sc.t4) = 0 THEN 0
                    ELSE greatest(12, (coalesce(sc.t1, 0) + coalesce(sc.t2, 0) + coalesce(sc.t3, 0) + coalesce(sc.t4, 0))::REAL / v_nw - 5)
               END)::REAL AS score,
             sc."updatedAt"
      FROM scored sc
      ORDER BY 2 DESC, sc."updatedAt" DESC
      LIMIT v_limit
    ),
    -- Near misses, as in 072: only when the text matches came up short and
    -- did not already find the code itself, at most 200 candidates, scored
    -- 0–10 so they sit under every real match.
    fuzzy_hits AS (
      SELECT b."id", (10 * word_similarity(v_q, coalesce(b."name", '')))::REAL AS score, b."updatedAt"
      FROM (
        SELECT * FROM base b
        WHERE v_fuzzy
          AND (SELECT count(*) FROM text_hits) < v_limit
          AND NOT EXISTS (SELECT 1 FROM text_hits t WHERE t.score >= 97)
          AND (v_q <% b."name")
          AND b."id" NOT IN (SELECT t."id" FROM text_hits t)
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
    WITH base AS NOT MATERIALIZED (
      SELECT fo."id", fo."name", fo."path", fo."updatedAt"
      FROM "folders" fo
      WHERE fo."tenantId" = p_tenant_id
        -- The root folder is the vault itself, not a result.
        AND fo."parentId" IS NOT NULL
        AND (p_visible_folder_ids IS NULL OR fo."id" = ANY (p_visible_folder_ids))
    ),
    -- Every row holding all the words (the longest drives the index scan),
    -- or whose stripped code starts with the stripped term; scored on its
    -- phrase and code tiers and, with several words, each word's own tier
    -- (four at most). OFFSET 0 keeps each value computed once per row.
    scored AS (
      SELECT r."id", r."updatedAt",
             greatest(CASE WHEN v_multi
                             THEN search_tier(v_q, v_qp, v_qs, v_qc, r.lc, r.ln, r.ex)
                             ELSE search_phrase_tier(v_q, v_esc, r.code, r.nm, r.ex) END,
                      0) AS s0,
             CASE WHEN v_w1 IS NOT NULL THEN search_tier(v_w1, v_p1, v_s1, v_c1, r.lc, r.ln, r.ex) END AS t1,
             CASE WHEN v_w2 IS NOT NULL THEN search_tier(v_w2, v_p2, v_s2, v_c2, r.lc, r.ln, r.ex) END AS t2,
             CASE WHEN v_w3 IS NOT NULL THEN search_tier(v_w3, v_p3, v_s3, v_c3, r.lc, r.ln, r.ex) END AS t3,
             CASE WHEN v_w4 IS NOT NULL THEN search_tier(v_w4, v_p4, v_s4, v_c4, r.lc, r.ln, r.ex) END AS t4
      FROM (
        -- With several words, each row's code and name are lowercased once
        -- here for every word's tier to compare. One word is scored lazily instead
        -- (search_phrase_tier usually stops after a comparison or two).
        SELECT b."id", b."updatedAt", NULL AS code, b."name" AS nm, b."path" AS ex,
               CASE WHEN v_multi THEN lower(coalesce(NULL, '')) END AS lc,
               CASE WHEN v_multi THEN lower(coalesce(b."name", '')) END AS ln
        FROM base b
        WHERE ((b."name" ILIKE v_lpat OR b."path" ILIKE v_lpat)
             AND lower(concat_ws(' ', b."name", b."path")) LIKE ALL (v_wpats))
        OFFSET 0
      ) r
      OFFSET 0
    ),
    text_hits AS (
      SELECT sc."id",
             greatest(sc.s0,
               CASE WHEN NOT v_multi OR least(sc.t1, sc.t2, sc.t3, sc.t4) = 0 THEN 0
                    ELSE greatest(12, (coalesce(sc.t1, 0) + coalesce(sc.t2, 0) + coalesce(sc.t3, 0) + coalesce(sc.t4, 0))::REAL / v_nw - 5)
               END)::REAL AS score,
             sc."updatedAt"
      FROM scored sc
      ORDER BY 2 DESC, sc."updatedAt" DESC
      LIMIT v_limit
    ),
    -- Near misses, as in 072: only when the text matches came up short and
    -- did not already find the code itself, at most 200 candidates, scored
    -- 0–10 so they sit under every real match.
    fuzzy_hits AS (
      SELECT b."id", (10 * word_similarity(v_q, coalesce(b."name", '')))::REAL AS score, b."updatedAt"
      FROM (
        SELECT * FROM base b
        WHERE v_fuzzy
          AND (SELECT count(*) FROM text_hits) < v_limit
          AND NOT EXISTS (SELECT 1 FROM text_hits t WHERE t.score >= 97)
          AND (v_q <% b."name")
          AND b."id" NOT IN (SELECT t."id" FROM text_hits t)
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

REVOKE ALL ON FUNCTION search_ranked(TEXT, TEXT, INTEGER, TEXT[], TEXT, TEXT, TEXT[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION search_ranked(TEXT, TEXT, INTEGER, TEXT[], TEXT, TEXT, TEXT[]) TO service_role;

-- PostgREST caches the schema; the signature is unchanged, so this is only
-- to be safe.
NOTIFY pgrst, 'reload schema';
