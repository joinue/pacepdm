-- PACE PDM Migration 071: BOM line integrity
--
-- Three things, all on `bom_items`, all needed by the BOM line work that
-- ships with it (lib/bom-line-cost.ts, lib/bom-revision-links.ts and the
-- rewritten /api/boms/[bomId]/items). Needs applying before that deploys:
-- the items route writes `clientRequestKey`, and an insert naming a column
-- that does not exist fails.
--
-- 1. Idempotent line creation
-- ───────────────────────────
-- Adding a line had no retry protection, so a double-click on "Add" or a
-- retried request after a dropped connection made two identical lines.
-- `POST /api/boms/[bomId]/items` now accepts an `idempotency-key` header and
-- stores it here; the partial unique index makes a duplicate collide
-- (23505) and the route returns the line it already made. Scoped by
-- `bomId` because `bom_items` has no tenantId and a line belongs to one BOM.
-- Same shape as migrations 021 and 034.
--
-- 2. Clearing the cost and vendor copies
-- ──────────────────────────────────────
-- Adding a part to a BOM copied the part's price and primary vendor onto the
-- line. Every reader then took the copy for a deliberate override: the
-- rollup used it ahead of the part, so a part's price change never reached
-- a single rollup, while the items table preferred the live part and hid
-- any real override. Cost and vendor now resolve live, and a line holds a
-- value only when someone typed one (docs/decisions/erp-ownership.md).
--
-- So the copies have to go, and only the copies. A copy cannot be told from
-- an override by looking at it, so this clears a line's value only where it
-- still equals what the line would show without it:
--
--   - `unitCost` equal to its part's current `unitCost`
--   - `vendor` equal to its part's current primary vendor's name
--
-- Clearing those changes no total and no screen: the line resolves to the
-- same number and the same name from the part. A copy that no longer
-- matches (the part's price moved since) is left alone and now shows as an
-- override, which the table marks and one click clears. That is the
-- conservative choice: this migration never changes what a BOM costs.
--
-- A copy of a primary vendor's price (the old snapshot preferred it over the
-- part's cost) is deliberately not cleared even when it matches the vendor:
-- the part's `unitCost` is now the authority, and clearing would move the
-- total from the vendor's figure to the part's without anyone deciding to.
--
-- 3. Moving draft parents onto released sub-assembly revisions
-- ────────────────────────────────────────────────────────────
-- Releasing revision B of a sub-assembly retired A, but every parent line
-- still pointed at A. The BOM list then lost the sub-assembly from its
-- parent's tree, and showed B as an unreferenced top-level BOM. From this
-- deploy, `PUT /api/boms/[bomId]` moves DRAFT parents onto the new revision
-- at release; released parents stay on the revision they were released
-- with (as-built) and the table offers the newer one. This applies the same
-- rule once to what is already there: a DRAFT parent, not carried by a
-- submitted, in-review or approved ECO, whose line links to a superseded
-- revision, is moved to the current end of that revision's chain.
--
-- Not verified against the live database before writing: run the three
-- counts below first, and compare them with the row counts each statement
-- reports.
--
--   select count(*) from bom_items bi join parts p on p.id = bi."partId"
--     where bi."unitCost" is not null and bi."unitCost" = p."unitCost";
--   select count(*) from bom_items bi
--     join part_vendors pv on pv."partId" = bi."partId" and pv."isPrimary"
--     join vendors v on v.id = pv."vendorId"
--     where bi.vendor is not null and bi.vendor = v.name;
--   select count(*) from bom_items bi join boms child on child.id = bi."linkedBomId"
--     join boms parent on parent.id = bi."bomId"
--     where child."supersededById" is not null and parent.status = 'DRAFT';
--
-- Run in the Supabase SQL editor. Idempotent: every statement can run twice.

-- 1 ─────────────────────────────────────────────────────────────────────────

ALTER TABLE "bom_items"
  ADD COLUMN IF NOT EXISTS "clientRequestKey" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "bom_items_bomId_clientRequestKey_key"
  ON "bom_items" ("bomId", "clientRequestKey")
  WHERE "clientRequestKey" IS NOT NULL;

-- 2 ─────────────────────────────────────────────────────────────────────────

UPDATE "bom_items" bi
SET "unitCost" = NULL
FROM "parts" p
WHERE p.id = bi."partId"
  AND bi."unitCost" IS NOT NULL
  AND p."unitCost" IS NOT NULL
  AND bi."unitCost" = p."unitCost";

UPDATE "bom_items" bi
SET "vendor" = NULL
FROM "part_vendors" pv
JOIN "vendors" v ON v.id = pv."vendorId"
WHERE pv."partId" = bi."partId"
  AND pv."isPrimary" = TRUE
  AND bi."vendor" IS NOT NULL
  AND bi."vendor" = v."name";

-- 3 ─────────────────────────────────────────────────────────────────────────

WITH RECURSIVE chain AS (
  -- Every superseded BOM, one hop forward.
  SELECT b.id AS start_id, b."supersededById" AS current_id, 1 AS depth
  FROM "boms" b
  WHERE b."supersededById" IS NOT NULL
  UNION ALL
  SELECT c.start_id, nxt."supersededById", c.depth + 1
  FROM chain c
  JOIN "boms" nxt ON nxt.id = c.current_id
  WHERE nxt."supersededById" IS NOT NULL AND c.depth < 50
),
latest AS (
  -- The end of each chain: the longest hop from each start.
  SELECT DISTINCT ON (start_id) start_id, current_id
  FROM chain
  ORDER BY start_id, depth DESC
),
locked_parents AS (
  SELECT ei."bomId" AS id
  FROM "eco_items" ei
  JOIN "ecos" e ON e.id = ei."ecoId"
  WHERE ei."bomId" IS NOT NULL
    AND e."deletedAt" IS NULL
    AND e.status IN ('SUBMITTED', 'IN_REVIEW', 'APPROVED')
)
UPDATE "bom_items" bi
SET "linkedBomId" = l.current_id,
    "updatedAt" = NOW()
FROM latest l, "boms" parent, "boms" target
WHERE bi."linkedBomId" = l.start_id
  AND parent.id = bi."bomId"
  AND parent.status = 'DRAFT'
  AND parent."deletedAt" IS NULL
  AND parent.id NOT IN (SELECT id FROM locked_parents)
  AND target.id = l.current_id
  AND target."deletedAt" IS NULL
  -- Same tenant, always: a supersede chain never crosses tenants, and this
  -- makes sure a bad row could not make it.
  AND target."tenantId" = parent."tenantId"
  -- Never link a BOM to itself.
  AND l.current_id <> bi."bomId";
