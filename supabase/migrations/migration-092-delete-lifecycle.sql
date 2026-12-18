-- PACE PDM Migration 092: a lifecycle is deleted in one transaction
--
-- Idempotent: CREATE OR REPLACE, then grants. Safe to paste twice.
--
-- What this closes
-- ----------------
-- DELETE /api/lifecycle/[lifecycleId] removed a lifecycle in three statements
-- from the app: its transitions, then its states, then the lifecycle. Each
-- was its own transaction, so a failure partway (a dropped connection, a
-- timeout, a foreign key) left a lifecycle with states and no transitions, or
-- with nothing in it at all. Files cannot move through a lifecycle like that,
-- and it shows as an empty state list rather than as an error anyone can act
-- on. The route said which parts had gone, but could not put them back.
--
-- `delete_lifecycle` does the same three deletes in one function call, so
-- they all happen or none do. It also re-checks, under a lock on the
-- lifecycle row, the two things the route checks first:
--
--   - the lifecycle belongs to the caller's workspace (the route passes the
--     tenant from the session, never from the request), and
--   - no live file uses it. A file created into the lifecycle between the
--     route's count and the delete now makes the delete refuse instead of
--     leaving that file with no lifecycle.
--
-- Order matters inside the function too: transitions name their states with
-- ON DELETE RESTRICT, so transitions go first. Anything that hangs off a
-- transition (workflow assignments, approval rules) is ON DELETE CASCADE and
-- goes with it, as it did before. Files in the trash keep their row and lose
-- the lifecycle (files."lifecycleId" is ON DELETE SET NULL), as before.
--
-- Errors the route maps
-- ---------------------
--   P0002 (no_data_found)  the lifecycle is not this workspace's  -> 404
--   55006 (object_in_use)  live files use it                       -> 409
--
-- Verified
-- --------
-- Written against the constraints in migration-001 (lifecycle_states and
-- lifecycle_transitions cascade from lifecycles; transitions RESTRICT their
-- states; files SET NULL), migration-002 (approval rules cascade from
-- transitions) and migration-006 (workflow assignments cascade from
-- transitions). The route's tests cover the calls and the error mapping
-- against a fake client. Applied to the live database 2026-12-17. To check
-- it is there:
--
--   select proname from pg_proc where proname = 'delete_lifecycle';
--
-- Called only by the service role, like implement_eco; PUBLIC, anon and
-- authenticated cannot execute it.

CREATE OR REPLACE FUNCTION delete_lifecycle(p_tenant_id TEXT, p_lifecycle_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_files INT;
  v_transitions INT;
  v_states INT;
BEGIN
  -- The row lock serialises this with a file being created into the
  -- lifecycle: that insert takes a key-share lock on the same row.
  PERFORM 1
    FROM "lifecycles"
   WHERE "id" = p_lifecycle_id
     AND "tenantId" = p_tenant_id
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lifecycle not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT count(*) INTO v_files
    FROM "files"
   WHERE "lifecycleId" = p_lifecycle_id
     AND "deletedAt" IS NULL;
  IF v_files > 0 THEN
    RAISE EXCEPTION 'Cannot delete: % file(s) use this lifecycle', v_files
      USING ERRCODE = '55006';
  END IF;

  DELETE FROM "lifecycle_transitions" WHERE "lifecycleId" = p_lifecycle_id;
  GET DIAGNOSTICS v_transitions = ROW_COUNT;

  DELETE FROM "lifecycle_states" WHERE "lifecycleId" = p_lifecycle_id;
  GET DIAGNOSTICS v_states = ROW_COUNT;

  DELETE FROM "lifecycles" WHERE "id" = p_lifecycle_id AND "tenantId" = p_tenant_id;

  RETURN jsonb_build_object('transitions', v_transitions, 'states', v_states);
END;
$$;

REVOKE ALL ON FUNCTION delete_lifecycle(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION delete_lifecycle(TEXT, TEXT) TO service_role;

-- PostgREST caches the schema. Without this the app can get
-- "PGRST202 — function does not exist" for a function that is genuinely
-- there.
NOTIFY pgrst, 'reload schema';
