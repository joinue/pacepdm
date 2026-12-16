-- PACE PDM Migration 079: implement_eco stamps only the versions it released
--
-- SUPERSEDED BY MIGRATION 081, which replaces this function again and contains
-- everything below. If 081 is being pasted, this one does not need to be.
-- Pasting both, in order, is harmless.
--
-- Replaces the function from migration 056. Everything not named below is
-- unchanged, including the BOM branch that src/lib/status-flows.test.ts reads
-- and the part-revision rules from 056.
--
-- What this closes
-- ----------------
-- `implement_eco` set `file_versions."ecoId"` on the current version of every
-- file an ECO reached (listed on it, or linked to a part it lists) whenever
-- that version had no ECO yet. Whether the function had released the file or
-- left it exactly as it was made no difference.
--
-- So an ECO raised against a drawing that was already Released, and had not
-- been touched, ended with that drawing's only version reading "Released by
-- ECO-0012": a change order credited with a release it did not make, on a
-- version that had been released months earlier by someone else. The file's
-- Versions tab and the ECO link on it both come from this column.
--
-- A version is now stamped only inside the branch that moves its file from
-- WIP to Released, in the same call. A file the ECO leaves alone keeps
-- whatever stamp it had, which is usually none. It still gets its
-- 'file.eco_implemented' audit row, with "transitioned": false, which is the
-- honest record: the ECO listed it and did not change it.
--
-- The app closes the larger hole on its own, without this migration: an ECO
-- that would change nothing at all is refused at Submit and at Implement
-- (src/lib/eco-release-check.ts). This is for the mixed case that is still
-- allowed and correct: a part with two documents, one revised, one untouched.
-- Only the revised one is this ECO's release.
--
-- Existing stamps are not rewritten
-- ---------------------------------
-- Versions already stamped by an ECO that did not release them stay as they
-- are. Clearing them is a judgement about history that belongs to a person
-- looking at the list, not to a migration. This READ-ONLY query lists them:
--
--   select a."createdAt"            as implemented_at,
--          a."details"->>'ecoNumber' as eco,
--          a."details"->>'name'      as file,
--          a."details"->>'version'   as version
--     from "audit_logs" a
--     join "file_versions" v
--       on v."fileId" = a."entityId"
--      and v."version" = (a."details"->>'version')::int
--      and v."ecoId"   = a."details"->>'ecoId'
--    where a."action" = 'file.eco_implemented'
--      and a."details"->>'transitioned' = 'false'
--    order by a."createdAt";
--
-- Each row is a version that reads "Released by <eco>" although that ECO left
-- the file as it found it. (Only ECOs implemented since migration 056 are
-- listed: before it, the row did not record whether the file moved.)
--
-- Order of deployment
-- -------------------
-- Either order works. The app does not read anything this changes: the
-- function's arguments and the keys it returns are the same as 056's.
-- `filesStamped` now counts only versions of files this call released, so it
-- can no longer exceed `filesTransitioned`.
--
-- To check which version is live:
--
--   select position('Stamped only here' in prosrc) > 0 as stamps_only_what_it_released
--     from pg_proc where proname = 'implement_eco';
--
-- Verified
-- --------
-- Generated from migration 056's text with the two stamping blocks moved
-- inside their release branches and nothing else touched, then run twice on a
-- throwaway PostgreSQL 15 cluster with stub tables: an ECO listing one WIP
-- file and one already-Released file released and stamped the first, left the
-- second's version unstamped, and wrote both audit rows.
-- Not verified against the live database; this session cannot run SQL there.
--
-- Idempotent: DROP FUNCTION IF EXISTS, then CREATE OR REPLACE.

DROP FUNCTION IF EXISTS implement_eco(TEXT, TEXT);

CREATE OR REPLACE FUNCTION implement_eco(p_eco_id TEXT, p_user_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_eco RECORD;
  v_user_tenant TEXT;
  v_item RECORD;
  v_file RECORD;
  v_part RECORD;
  v_bom RECORD;
  v_pf RECORD;
  v_version_id TEXT;
  v_next_rev TEXT;
  v_files_transitioned INT := 0;
  v_files_stamped INT := 0;
  v_parts_released INT := 0;
  v_boms_released INT := 0;
  v_boms_already INT := 0;
  v_now TIMESTAMP(3) := CURRENT_TIMESTAMP;
BEGIN
  SELECT "tenantId" INTO v_user_tenant FROM "tenant_users" WHERE "id" = p_user_id;
  IF v_user_tenant IS NULL THEN
    RAISE EXCEPTION 'Unknown user %', p_user_id USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_eco FROM "ecos" WHERE "id" = p_eco_id FOR UPDATE;
  IF v_eco IS NULL THEN
    RAISE EXCEPTION 'ECO not found' USING ERRCODE = '22023';
  END IF;
  IF v_eco."tenantId" <> v_user_tenant THEN
    RAISE EXCEPTION 'ECO not found' USING ERRCODE = '22023';
  END IF;
  IF v_eco."status" <> 'APPROVED' THEN
    RAISE EXCEPTION 'ECO must be in APPROVED status to implement (current: %)', v_eco."status"
      USING ERRCODE = '22023';
  END IF;

  -- Each row is exactly one of a part item, a file item or a BOM item —
  -- guaranteed by eco_items_target_one above.
  FOR v_item IN
    SELECT "id", "partId", "fileId", "bomId", "toRevision"
      FROM "eco_items"
      WHERE "ecoId" = p_eco_id
  LOOP
    -- ─── Part item: bump revision, cascade to linked files ────────────
    IF v_item."partId" IS NOT NULL THEN
      SELECT * INTO v_part FROM "parts" WHERE "id" = v_item."partId" FOR UPDATE;
      IF v_part IS NULL THEN
        CONTINUE; -- Part was deleted after ECO was created; skip silently
      END IF;
      IF v_part."tenantId" <> v_user_tenant THEN
        RAISE EXCEPTION 'ECO references a part from another tenant — refusing'
          USING ERRCODE = '22023';
      END IF;

      -- The item carries the revision the part becomes: submitting the ECO
      -- writes it by the rules in src/lib/revision.ts, and the implement
      -- route writes it for an ECO submitted before that. This used to bump
      -- by incrementing the letter itself. See the header.
      v_next_rev := NULLIF(trim(COALESCE(v_item."toRevision", '')), '');
      IF v_next_rev IS NULL THEN
        RAISE EXCEPTION
          'ECO % lists part % without the revision it becomes. Implement it from the app, which sets one.',
          v_eco."ecoNumber", v_part."partNumber"
          USING ERRCODE = '22023';
      END IF;
      IF lower(v_next_rev) = lower(COALESCE(trim(v_part."revision"), '')) THEN
        RAISE EXCEPTION
          'ECO % would release part % as revision %, which it is already at.',
          v_eco."ecoNumber", v_part."partNumber", v_next_rev
          USING ERRCODE = '22023';
      END IF;

      UPDATE "parts"
        SET "revision" = v_next_rev,
            "lifecycleState" = 'Released',
            "updatedAt" = v_now
        WHERE "id" = v_part."id";

      UPDATE "eco_items"
        SET "fromRevision" = COALESCE("fromRevision", v_part."revision"),
            "toRevision"   = v_next_rev
        WHERE "id" = v_item."id";

      FOR v_pf IN
        SELECT "fileId" FROM "part_files" WHERE "partId" = v_part."id"
      LOOP
        SELECT * INTO v_file FROM "files" WHERE "id" = v_pf."fileId" FOR UPDATE;
        IF v_file IS NULL THEN CONTINUE; END IF;
        IF v_file."tenantId" <> v_user_tenant THEN CONTINUE; END IF;

        IF v_file."lifecycleState" = 'WIP' AND NOT v_file."isCheckedOut" THEN
          UPDATE "files"
            SET "lifecycleState" = 'Released',
                "isFrozen" = TRUE,
                "updatedAt" = v_now
            WHERE "id" = v_file."id";
          v_files_transitioned := v_files_transitioned + 1;

          -- Stamped only here, where this call released the file. See the
          -- header: a file left as it was is not this ECO's release.
          UPDATE "file_versions"
            SET "ecoId" = p_eco_id
            WHERE "fileId" = v_file."id"
              AND "version" = v_file."currentVersion"
              AND "ecoId" IS NULL
            RETURNING "id" INTO v_version_id;
          IF v_version_id IS NOT NULL THEN
            v_files_stamped := v_files_stamped + 1;
          END IF;
        END IF;

        -- The same row a listed file gets, naming the part it came through.
        -- Without it the file's own history showed no release at all.
        INSERT INTO "audit_logs" ("id", "tenantId", "userId", "action", "entityType", "entityId", "details", "createdAt")
        VALUES (
          gen_random_uuid()::text,
          v_user_tenant,
          p_user_id,
          'file.eco_implemented',
          'file',
          v_file."id",
          jsonb_build_object(
            'name', v_file."name",
            'revision', v_file."revision",
            'version', v_file."currentVersion",
            'ecoId', p_eco_id,
            'ecoNumber', v_eco."ecoNumber",
            'transitioned', v_file."lifecycleState" = 'WIP' AND NOT v_file."isCheckedOut",
            'partId', v_part."id",
            'partNumber', v_part."partNumber"
          ),
          v_now
        );
      END LOOP;

      INSERT INTO "audit_logs" ("id", "tenantId", "userId", "action", "entityType", "entityId", "details", "createdAt")
      VALUES (
        gen_random_uuid()::text,
        v_user_tenant,
        p_user_id,
        'part.eco_released',
        'part',
        v_part."id",
        jsonb_build_object(
          'partNumber', v_part."partNumber",
          'name', v_part."name",
          'fromRevision', v_part."revision",
          'toRevision', v_next_rev,
          'ecoId', p_eco_id,
          'ecoNumber', v_eco."ecoNumber"
        ),
        v_now
      );
      v_parts_released := v_parts_released + 1;

    -- ─── BOM item: release the revision this ECO carries ──────────────
    ELSIF v_item."bomId" IS NOT NULL THEN
      SELECT * INTO v_bom FROM "boms" WHERE "id" = v_item."bomId" FOR UPDATE;
      IF v_bom IS NULL THEN
        CONTINUE; -- BOM deleted after the ECO was authored; skip silently
      END IF;
      IF v_bom."tenantId" <> v_user_tenant THEN
        RAISE EXCEPTION 'ECO references a BOM from another tenant — refusing'
          USING ERRCODE = '22023';
      END IF;
      IF v_bom."deletedAt" IS NOT NULL THEN
        CONTINUE;
      END IF;

      IF v_bom."status" = 'RELEASED' THEN
        -- Already released by hand before the ECO was implemented. Nothing
        -- to do, and not an error — this is what makes a re-run safe.
        v_boms_already := v_boms_already + 1;

      ELSIF v_bom."status" = 'OBSOLETE' THEN
        RAISE EXCEPTION
          'ECO % carries BOM % rev % which is OBSOLETE — revise it before implementing',
          v_eco."ecoNumber", v_bom."name", v_bom."revision"
          USING ERRCODE = '22023';

      ELSE
        -- DRAFT / IN_REVIEW / APPROVED. See the header note on why this
        -- crosses BOM_STATUS_FLOW deliberately.
        UPDATE "boms"
          SET "status" = 'RELEASED',
              "updatedAt" = v_now
          WHERE "id" = v_bom."id";

        -- Retire the revision this one came from. Mirrors the release
        -- branch of PUT /api/boms/[bomId].
        IF v_bom."previousRevisionId" IS NOT NULL THEN
          UPDATE "boms"
            SET "supersededById" = v_bom."id",
                "status" = CASE WHEN "status" = 'RELEASED' THEN 'OBSOLETE' ELSE "status" END,
                "updatedAt" = v_now
            WHERE "id" = v_bom."previousRevisionId"
              AND "tenantId" = v_user_tenant;
        END IF;

        UPDATE "eco_items"
          SET "toRevision" = COALESCE("toRevision", v_bom."revision")
          WHERE "id" = v_item."id";

        INSERT INTO "audit_logs" ("id", "tenantId", "userId", "action", "entityType", "entityId", "details", "createdAt")
        VALUES (
          gen_random_uuid()::text,
          v_user_tenant,
          p_user_id,
          'bom.eco_released',
          'bom',
          v_bom."id",
          jsonb_build_object(
            'name', v_bom."name",
            'revision', v_bom."revision",
            'fromStatus', v_bom."status",
            'previousRevisionId', v_bom."previousRevisionId",
            'ecoId', p_eco_id,
            'ecoNumber', v_eco."ecoNumber"
          ),
          v_now
        );
        v_boms_released := v_boms_released + 1;
      END IF;

    -- ─── File item ────────────────────────────────────────────────────
    ELSE
      SELECT * INTO v_file FROM "files" WHERE "id" = v_item."fileId" FOR UPDATE;
      IF v_file IS NULL THEN
        CONTINUE;
      END IF;
      IF v_file."tenantId" <> v_user_tenant THEN
        RAISE EXCEPTION 'ECO references a file from another tenant — refusing'
          USING ERRCODE = '22023';
      END IF;

      IF v_file."lifecycleState" = 'WIP' AND NOT v_file."isCheckedOut" THEN
        UPDATE "files"
          SET "lifecycleState" = 'Released',
              "isFrozen" = TRUE,
              "updatedAt" = v_now
          WHERE "id" = v_file."id";
        v_files_transitioned := v_files_transitioned + 1;

        -- Stamped only here, where this call released the file.
        UPDATE "file_versions"
          SET "ecoId" = p_eco_id
          WHERE "fileId" = v_file."id"
            AND "version" = v_file."currentVersion"
            AND "ecoId" IS NULL
          RETURNING "id" INTO v_version_id;
        IF v_version_id IS NOT NULL THEN
          v_files_stamped := v_files_stamped + 1;
        END IF;
      END IF;

      INSERT INTO "audit_logs" ("id", "tenantId", "userId", "action", "entityType", "entityId", "details", "createdAt")
      VALUES (
        gen_random_uuid()::text,
        v_user_tenant,
        p_user_id,
        'file.eco_implemented',
        'file',
        v_file."id",
        jsonb_build_object(
          'name', v_file."name",
          'revision', v_file."revision",
          'version', v_file."currentVersion",
          'ecoId', p_eco_id,
          'ecoNumber', v_eco."ecoNumber",
          'transitioned', v_file."lifecycleState" = 'WIP' AND NOT v_file."isCheckedOut"
        ),
        v_now
      );
    END IF;
  END LOOP;

  -- Finalize the ECO.
  UPDATE "ecos"
    SET "status" = 'IMPLEMENTED',
        "implementedAt" = v_now,
        "implementedById" = p_user_id,
        "updatedAt" = v_now
    WHERE "id" = p_eco_id;

  INSERT INTO "audit_logs" ("id", "tenantId", "userId", "action", "entityType", "entityId", "details", "createdAt")
  VALUES (
    gen_random_uuid()::text,
    v_user_tenant,
    p_user_id,
    'eco.implemented',
    'eco',
    p_eco_id,
    jsonb_build_object(
      'ecoNumber', v_eco."ecoNumber",
      'partsReleased', v_parts_released,
      'bomsReleased', v_boms_released,
      'bomsAlreadyReleased', v_boms_already,
      'filesTransitioned', v_files_transitioned,
      'filesStamped', v_files_stamped
    ),
    v_now
  );

  -- Same keys as migration 049, so existing callers keep working unchanged.
  RETURN jsonb_build_object(
    'success', true,
    'ecoId', p_eco_id,
    'ecoNumber', v_eco."ecoNumber",
    'partsReleased', v_parts_released,
    'bomsReleased', v_boms_released,
    'bomsAlreadyReleased', v_boms_already,
    'filesTransitioned', v_files_transitioned,
    'filesStamped', v_files_stamped,
    'implementedAt', v_now
  );
END;
$$;

GRANT EXECUTE ON FUNCTION implement_eco(TEXT, TEXT) TO service_role;

-- PostgREST caches the schema. Without this the app can get
-- "PGRST202 — function does not exist" for a function that is genuinely
-- there. See docs/plans/codebase-hardening.md.
NOTIFY pgrst, 'reload schema';
