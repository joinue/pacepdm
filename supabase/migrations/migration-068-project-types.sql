-- PACE PDM Migration 068: project types, each with its own stages
--
-- Enables docs/plans/project-board.md, 1.11.
--
-- The board was built around one kind of work: a product moving from Concept
-- to Launched. What it is used for is wider than that: design changes,
-- quality improvements, documentation, anything an engineer is working on.
-- Those do not share stages. A manual has no Prototype; a quality fix has no
-- Launch. With one list of stages for the whole workspace, every kind of
-- work was forced through the product's.
--
-- A PROJECT TYPE is a kind of work with its own ordered stages. A stage
-- belongs to exactly one type. A project has no type column of its own: its
-- type is its stage's type, so the two cannot disagree and moving a project
-- to another type is moving it to one of that type's stages.
--
-- What this does:
--
--   1. `project_types`: per workspace, named, coloured, ordered, archived
--      rather than deleted, like product lines and stages. RLS on, no
--      policies: reached only through server code with the service role.
--   2. `project_types.stageApproval`: whether a stage move in this type must
--      name who approved it. Until now every move had to. A type the
--      workspace adds starts without it; the type made here keeps it, so
--      nothing changes for the stages a workspace already has.
--   3. `project_stages.projectTypeId`.
--   4. Every workspace gets one type, "Product development", and every stage
--      it already has goes into it. A workspace renames it and adds others
--      on the board's settings page.
--   5. A stage's name is unique within its type, where it was unique across
--      the workspace: two types can each have a "Review" or a "Done".
--
-- SAFE TO PASTE BEFORE THE APP THAT USES IT IS DEPLOYED, and that is the
-- order to do it in. The app deployed before this migration does not know
-- the new table or column and does not need to:
--
--   - `projectTypeId` is NULLABLE, on purpose. The older app adds a stage
--     (the settings page) and seeds five (a new workspace) without one, and
--     NOT NULL would turn both into errors for as long as the two are out of
--     step. The newer app puts any stage it finds without a type into the
--     workspace's first type when it loads the board's lists
--     (`loadBoardLists` in src/lib/project-store.ts), and creates that type
--     first if a workspace made in the meantime has none. Re-running this
--     file does the same. A later migration can make the column NOT NULL
--     once no deployed code writes a stage without one.
--   - The older app still checks a stage's name across the whole workspace
--     before saving, which is stricter than the new index, so dropping the
--     old index opens nothing.
--
-- `projectTypeId` carries no ON DELETE for the reason `projects.stageId`
-- has none (migration 066, section 3): types are archived, never deleted,
-- and NO ACTION is checked at the end of the statement, so deleting a
-- workspace, which cascades to its types and its stages together, still
-- works.
--
-- Run twice, on 2026-12-15, against a throwaway local PostgreSQL 15 with
-- migrations 066 and 067 applied and three workspaces in it, one of them
-- with a stage added afterwards and one with a stage name used twice across
-- archived rows: both runs succeed; each workspace ends with exactly one
-- type holding all of its stages; a second run changes no row; a stage
-- inserted without a type afterwards (the older app) is accepted and is
-- adopted by the next run; a workspace created afterwards with stages and
-- no type (the older app again) gets its type and has its stages adopted by
-- the next run; two types can hold a stage of the same name and one type
-- cannot; a type cannot be deleted while a stage points at it; deleting a
-- workspace removes its types and stages together; RLS is on for
-- `project_types` with no policies.
--
-- Idempotent. NOT verified against the live database.

-- ── 1. Project types ────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "project_types" (
  "id" text PRIMARY KEY,
  "tenantId" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "tone" text NOT NULL DEFAULT 'muted',
  "sortOrder" integer NOT NULL DEFAULT 0,
  -- Must a stage move in this type name who approved it?
  "stageApproval" boolean NOT NULL DEFAULT false,
  "archivedAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

-- One live type per name. Partial, so an archived "Documentation" does not
-- stop a new one being created.
CREATE UNIQUE INDEX IF NOT EXISTS "project_types_name_key"
  ON "project_types" ("tenantId", lower("name"))
  WHERE "archivedAt" IS NULL;

-- Deny-all: RLS on, no policies. Only the service role reaches this table.
ALTER TABLE "project_types" ENABLE ROW LEVEL SECURITY;

-- ── 2. A stage belongs to a type ────────────────────────────────────────

ALTER TABLE "project_stages"
  ADD COLUMN IF NOT EXISTS "projectTypeId" text REFERENCES "project_types"("id");

-- A type's stages, in order.
CREATE INDEX IF NOT EXISTS "project_stages_type_idx"
  ON "project_stages" ("tenantId", "projectTypeId", "sortOrder");

-- ── 3. One type for every workspace, holding the stages it has ──────────
--
-- Only for a workspace with no type at all, archived ones included: a
-- workspace that has renamed or archived its first type is left alone on a
-- second run. `stageApproval` is true here because every stage move has
-- required an approver until now.

INSERT INTO "project_types" ("id", "tenantId", "name", "tone", "sortOrder", "stageApproval")
SELECT gen_random_uuid()::text, t."id", 'Product development', 'muted', 0, true
  FROM "tenants" t
 WHERE NOT EXISTS (
   SELECT 1 FROM "project_types" pt WHERE pt."tenantId" = t."id"
 );

-- Stages with no type go into the workspace's first live type. On the first
-- run that is every stage; on a later one, any the older app has added since.
UPDATE "project_stages" ps
   SET "projectTypeId" = (
         SELECT pt."id"
           FROM "project_types" pt
          WHERE pt."tenantId" = ps."tenantId"
            AND pt."archivedAt" IS NULL
          ORDER BY pt."sortOrder", pt."createdAt", pt."id"
          LIMIT 1
       ),
       "updatedAt" = now()
 WHERE ps."projectTypeId" IS NULL
   AND EXISTS (
     SELECT 1 FROM "project_types" pt
      WHERE pt."tenantId" = ps."tenantId" AND pt."archivedAt" IS NULL
   );

-- ── 4. A stage's name is unique within its type ─────────────────────────

DROP INDEX IF EXISTS "project_stages_name_key";

CREATE UNIQUE INDEX IF NOT EXISTS "project_stages_type_name_key"
  ON "project_stages" ("tenantId", "projectTypeId", lower("name"))
  WHERE "archivedAt" IS NULL;

-- ── Verification ────────────────────────────────────────────────────────
--
-- Each workspace has one type, and no stage is without one:
--
--   SELECT t."name" AS workspace,
--          (SELECT count(*) FROM "project_types" pt
--            WHERE pt."tenantId" = t."id")                        AS types,
--          (SELECT count(*) FROM "project_stages" ps
--            WHERE ps."tenantId" = t."id")                        AS stages,
--          (SELECT count(*) FROM "project_stages" ps
--            WHERE ps."tenantId" = t."id"
--              AND ps."projectTypeId" IS NULL)                    AS stages_without_a_type
--     FROM "tenants" t
--    ORDER BY 1;
--
-- RLS is on, with no policies (expect: true, 0):
--
--   SELECT c.relrowsecurity,
--          (SELECT count(*) FROM pg_policies p WHERE p.tablename = 'project_types')
--     FROM pg_class c
--    WHERE c.relname = 'project_types';
