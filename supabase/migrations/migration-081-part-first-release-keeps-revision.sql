-- PACE PDM Migration 081: a part's first release keeps the revision it was created with
--
-- Replaces the function from migration 079 (which replaced 056's). It
-- contains everything 079 does, so a database that never had 079 applied needs
-- only this one. Everything not named below is unchanged, including the BOM
-- branch that src/lib/status-flows.test.ts reads.
--
-- What this enables
-- -----------------
-- A new part is created at Rev A and released by its first ECO. The function
-- refused to release a part "as revision A, which it is already at", so the
-- first released revision of every part was B and Rev A never existed on
-- paper. That check was written for a part that is already Released, where
-- releasing it again at the same revision would publish a change under the
-- revision it replaces. For a part that has never been released there is no
-- earlier release to confuse it with: its first release is not a change.
--
-- The check now applies only to a part whose lifecycleState is 'Released'.
-- Decided in docs/decisions/revisions.md (question 2).
--
-- It also adds implement_eco_capabilities(), a one-line function the app calls
-- to learn that this rule is live. Until it is, the app keeps asking for a
-- later revision on a first release, exactly as before, so nothing is
-- approved that the database would then refuse.
--
-- To check which version is live:
--
--   select implement_eco_capabilities();
--
-- Verified
-- --------
-- Generated from migration 079's text with that one condition changed and
-- the capabilities function added, then run twice on a throwaway PostgreSQL 15
-- cluster with stub tables: an ECO listing a never-released part at Rev A
-- released it as A; the same ECO shape on an already-Released part at R2
-- naming R2 was refused with the message above; naming Z was accepted.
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

-- What this version of implement_eco can do, for the app to ask before it
-- relies on it. The app lets a never-released part keep its revision only
-- when this answers; without the function (this migration not yet applied) it
-- keeps the old rule, so an approved ECO is never stranded on a database one
-- step behind. See src/lib/eco-capabilities.ts.
CREATE OR REPLACE FUNCTION implement_eco_capabilities()
RETURNS JSONB
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT jsonb_build_object('firstReleaseKeepsRevision', true);
$$;

REVOKE ALL ON FUNCTION implement_eco_capabilities() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION implement_eco_capabilities() TO service_role;

-- PostgREST caches the schema. Without this the app can get
-- "PGRST202 — function does not exist" for a function that is genuinely
-- there. See docs/plans/codebase-hardening.md.
NOTIFY pgrst, 'reload schema';
