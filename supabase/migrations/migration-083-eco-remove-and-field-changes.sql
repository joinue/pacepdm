-- PACE PDM Migration 083: an ECO item's Remove makes it obsolete, and a part item carries its field changes
--
-- Replaces the function from migration 081. It contains everything 081 does,
-- so a database that never had 081 applied needs only this one. Everything
-- not named below is unchanged, including the BOM release branch that
-- src/lib/status-flows.test.ts reads.
--
-- What this closes
-- ----------------
-- 1. An ECO item is added as Add, Modify or Remove, and the choice was never
--    read: a part put on an ECO as "Remove" was released like any other.
--    There was also no way at all to make a part obsolete. Now, when the ECO
--    is implemented, a Remove item is made Obsolete instead of released:
--
--      part   lifecycleState -> 'Obsolete', revision unchanged. Its linked
--             files are left alone (a drawing can document other parts).
--      file   lifecycleState -> 'Obsolete', frozen. Refused while checked out.
--      BOM    RELEASED -> OBSOLETE. Refused for a BOM that was never released.
--
--    Each writes its own audit row (part.eco_obsoleted, file.eco_obsoleted,
--    bom.eco_obsoleted) and is counted in the result.
--
-- 2. A released part's name, description, category, material, weight and unit
--    are locked in the app with "raise an ECO", and an ECO had nowhere to put
--    the change. eco_items gains "proposedChanges" (jsonb, nullable): the new
--    values of those fields for a part item. They are applied with the
--    release, and the part.eco_released audit row records them beside the
--    values they replaced. Only those seven keys are read.
--
-- implement_eco_capabilities() now also answers removeMakesObsolete and
-- itemCarriesChanges. Until it does, the app refuses to submit or implement
-- an ECO with a Remove item (it would be released), and does not offer field
-- changes on an item, so nothing depends on this before it is applied.
--
-- To check which version is live:
--
--   select implement_eco_capabilities();
--
-- Verified
-- --------
-- Generated from migration 081's text, then run twice on a throwaway
-- PostgreSQL 15 cluster with stub tables:
--   - Remove on a Released part at Rev B: Obsolete, still Rev B, its linked
--     file still Released, one part.eco_obsoleted row. Removing it again on a
--     later ECO did nothing and was not an error.
--   - Modify at B with {name, material, weight, description: null, and two
--     keys that are not design fields}: released at B with the three new
--     values, description cleared, part number and state untouched, and the
--     audit row holding the new values beside the old.
--   - An empty name and a null unit in the changes left both as they were.
--   - A part item with no changes: released as before, no "changes" key.
--   - Remove on a file: Obsolete and frozen; on a checked-out file: refused,
--     ECO still APPROVED. Remove on a RELEASED BOM: OBSOLETE; on a DRAFT one:
--     refused, ECO still APPROVED.
--   - A BOM item and a file item that are not Remove: released as before.
-- Not verified against the live database; this session cannot run SQL there.
--
-- Idempotent: ADD COLUMN IF NOT EXISTS, DROP FUNCTION IF EXISTS, then
-- CREATE OR REPLACE.

-- eco_items has no tenantId and is reached only through server code: RLS is
-- already on with no policies (migration 039), and a new column changes
-- nothing about that.
ALTER TABLE "eco_items" ADD COLUMN IF NOT EXISTS "proposedChanges" JSONB;

COMMENT ON COLUMN "eco_items"."proposedChanges" IS
  'For a part item: the design fields this ECO changes and their new values, applied by implement_eco at release.';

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
  v_parts_obsoleted INT := 0;
  v_files_obsoleted INT := 0;
  v_boms_obsoleted INT := 0;
  v_changes JSONB;
  v_previous JSONB;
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
    SELECT "id", "partId", "fileId", "bomId", "toRevision", "changeType", "proposedChanges"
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

      -- Remove: the part is made Obsolete at the revision it is at. Nothing
      -- is released and its linked files are left alone: a drawing can
      -- document other parts. (migration 083; this item used to be released
      -- like any other, whatever it said.)
      IF v_item."changeType" = 'REMOVE' THEN
        IF v_part."lifecycleState" <> 'Obsolete' THEN
          UPDATE "parts"
            SET "lifecycleState" = 'Obsolete',
                "updatedAt" = v_now
            WHERE "id" = v_part."id";

          UPDATE "eco_items"
            SET "fromRevision" = COALESCE("fromRevision", v_part."revision"),
                "toRevision"   = v_part."revision"
            WHERE "id" = v_item."id";

          INSERT INTO "audit_logs" ("id", "tenantId", "userId", "action", "entityType", "entityId", "details", "createdAt")
          VALUES (
            gen_random_uuid()::text,
            v_user_tenant,
            p_user_id,
            'part.eco_obsoleted',
            'part',
            v_part."id",
            jsonb_build_object(
              'partNumber', v_part."partNumber",
              'name', v_part."name",
              'revision', v_part."revision",
              'fromState', v_part."lifecycleState",
              'ecoId', p_eco_id,
              'ecoNumber', v_eco."ecoNumber"
            ),
            v_now
          );
          v_parts_obsoleted := v_parts_obsoleted + 1;
        END IF;
        CONTINUE;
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
      -- A part that has never been released may be released at the revision
      -- it was created with: its first release is not a change to it. Only a
      -- part that is already Released has to move to a later revision.
      -- (migration 081; the app checks the same rule before it gets here.)
      IF v_part."lifecycleState" = 'Released'
         AND lower(v_next_rev) = lower(COALESCE(trim(v_part."revision"), '')) THEN
        RAISE EXCEPTION
          'ECO % would release part % as revision %, which it is already at.',
          v_eco."ecoNumber", v_part."partNumber", v_next_rev
          USING ERRCODE = '22023';
      END IF;

      -- The design fields this item changes, applied with the release. A
      -- released part's name, material and the rest are locked in the app
      -- with "raise an ECO"; until now an ECO had nowhere to put the change.
      -- Only these keys are read, whatever the column holds. (migration 083)
      SELECT COALESCE(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
        INTO v_changes
        FROM jsonb_each(COALESCE(v_item."proposedChanges", '{}'::jsonb)) AS e
        WHERE e.key IN ('name', 'description', 'category', 'material', 'weight', 'weightUnit', 'unit');
      SELECT COALESCE(jsonb_object_agg(k, to_jsonb(v_part) -> k), '{}'::jsonb)
        INTO v_previous
        FROM jsonb_object_keys(v_changes) AS k;

      UPDATE "parts"
        SET "revision" = v_next_rev,
            "lifecycleState" = 'Released',
            -- NOT NULL columns keep their value when the item gives none.
            "name" = COALESCE(NULLIF(trim(v_changes->>'name'), ''), "name"),
            "category" = COALESCE(NULLIF(trim(v_changes->>'category'), ''), "category"),
            "unit" = COALESCE(NULLIF(trim(v_changes->>'unit'), ''), "unit"),
            -- Nullable ones can be cleared: a key present with null clears it.
            "description" = CASE WHEN v_changes ? 'description' THEN v_changes->>'description' ELSE "description" END,
            "material" = CASE WHEN v_changes ? 'material' THEN v_changes->>'material' ELSE "material" END,
            "weightUnit" = CASE WHEN v_changes ? 'weightUnit' THEN v_changes->>'weightUnit' ELSE "weightUnit" END,
            "weight" = CASE WHEN v_changes ? 'weight' THEN (v_changes->>'weight')::double precision ELSE "weight" END,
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
        ) || CASE
          WHEN v_changes <> '{}'::jsonb
            THEN jsonb_build_object('changes', v_changes, 'previous', v_previous)
          ELSE '{}'::jsonb
        END,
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

      -- Remove: a released BOM is made Obsolete. One that was never released
      -- has nothing to withdraw, and saying so beats releasing it. (083)
      IF v_item."changeType" = 'REMOVE' THEN
        IF v_bom."status" = 'RELEASED' THEN
          UPDATE "boms"
            SET "status" = 'OBSOLETE',
                "updatedAt" = v_now
            WHERE "id" = v_bom."id";

          UPDATE "eco_items"
            SET "toRevision" = COALESCE("toRevision", v_bom."revision")
            WHERE "id" = v_item."id";

          INSERT INTO "audit_logs" ("id", "tenantId", "userId", "action", "entityType", "entityId", "details", "createdAt")
          VALUES (
            gen_random_uuid()::text,
            v_user_tenant,
            p_user_id,
            'bom.eco_obsoleted',
            'bom',
            v_bom."id",
            jsonb_build_object(
              'name', v_bom."name",
              'revision', v_bom."revision",
              'ecoId', p_eco_id,
              'ecoNumber', v_eco."ecoNumber"
            ),
            v_now
          );
          v_boms_obsoleted := v_boms_obsoleted + 1;
        ELSIF v_bom."status" <> 'OBSOLETE' THEN
          RAISE EXCEPTION
            'ECO % removes BOM % rev %, which has not been released. Delete the draft, or take it off the ECO.',
            v_eco."ecoNumber", v_bom."name", v_bom."revision"
            USING ERRCODE = '22023';
        END IF;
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

      -- Remove: the file is made Obsolete, and frozen as a released one is.
      -- Share links stop serving an Obsolete file. (migration 083)
      IF v_item."changeType" = 'REMOVE' THEN
        IF v_file."lifecycleState" <> 'Obsolete' THEN
          IF v_file."isCheckedOut" THEN
            RAISE EXCEPTION
              'ECO % makes file % obsolete, but it is checked out. Undo the checkout first.',
              v_eco."ecoNumber", v_file."name"
              USING ERRCODE = '22023';
          END IF;

          UPDATE "files"
            SET "lifecycleState" = 'Obsolete',
                "isFrozen" = TRUE,
                "updatedAt" = v_now
            WHERE "id" = v_file."id";

          INSERT INTO "audit_logs" ("id", "tenantId", "userId", "action", "entityType", "entityId", "details", "createdAt")
          VALUES (
            gen_random_uuid()::text,
            v_user_tenant,
            p_user_id,
            'file.eco_obsoleted',
            'file',
            v_file."id",
            jsonb_build_object(
              'name', v_file."name",
              'revision', v_file."revision",
              'version', v_file."currentVersion",
              'fromState', v_file."lifecycleState",
              'ecoId', p_eco_id,
              'ecoNumber', v_eco."ecoNumber"
            ),
            v_now
          );
          v_files_obsoleted := v_files_obsoleted + 1;
        END IF;
        CONTINUE;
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
      'filesStamped', v_files_stamped,
      'partsObsoleted', v_parts_obsoleted,
      'filesObsoleted', v_files_obsoleted,
      'bomsObsoleted', v_boms_obsoleted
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
    'partsObsoleted', v_parts_obsoleted,
    'filesObsoleted', v_files_obsoleted,
    'bomsObsoleted', v_boms_obsoleted,
    'implementedAt', v_now
  );
END;
$$;

GRANT EXECUTE ON FUNCTION implement_eco(TEXT, TEXT) TO service_role;

-- What this version of implement_eco can do, for the app to ask before it
-- relies on it (src/lib/eco-capabilities.ts). Each key was added by the
-- migration that made it true: firstReleaseKeepsRevision by 081, the other
-- two by this one. The app offers a rule only when its key answers, so an
-- approved ECO is never stranded on a database one step behind.
CREATE OR REPLACE FUNCTION implement_eco_capabilities()
RETURNS JSONB
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT jsonb_build_object(
    'firstReleaseKeepsRevision', true,
    'removeMakesObsolete', true,
    'itemCarriesChanges', true
  );
$$;

REVOKE ALL ON FUNCTION implement_eco_capabilities() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION implement_eco_capabilities() TO service_role;

-- PostgREST caches the schema. Without this the app can get
-- "PGRST202 — function does not exist" for a function that is genuinely
-- there. See docs/plans/codebase-hardening.md.
NOTIFY pgrst, 'reload schema';
