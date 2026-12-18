-- PACE PDM Migration 095: metadata fields that point at records, and units
--
-- A file's custom properties were all free text underneath. "Project" took
-- any words, not a project on the board; "Vendor" took any words, not a
-- vendor from the Vendors list; and "Weight" was a bare number with nothing
-- to say grams or pounds. Every default field was also marked "System",
-- which did nothing but stop an admin deleting it.
--
--   metadata_fields."fieldType"  enum "MetadataType" -> text with a CHECK.
--                                Adds 'VENDOR' (a vendors.id) and 'PROJECT'
--                                (a projects.id). Text, not ALTER TYPE ADD
--                                VALUE: a new enum value cannot be used in
--                                the transaction that adds it, and the SQL
--                                editor runs a paste as one transaction.
--   metadata_fields."unit"       text, nullable. What a NUMBER field's values
--                                are measured in ("kg", "mm", "days"). Shown
--                                beside the value; nothing is converted.
--   metadata_fields."isSystem"   set false everywhere. The column stays (the
--                                app no longer reads it).
--
-- Existing workspaces' default fields are converted:
--   "Project" (TEXT)          -> PROJECT. A value naming a project is
--                                rewritten to that project's id; any other
--                                value is removed, since the field can only
--                                hold a project now.
--   "Vendor" (TEXT)           -> VENDOR, the same way against vendors.
--   "Lead Time (days)"        -> "Lead Time", unit "days".
--   "Unit Cost"               -> unit "USD".
-- Verified on the live database on 2026-12-18 that no workspace had a value
-- in Project or Vendor, so nothing is removed today.
--
-- The route that writes a value checks a vendor or project id against the
-- caller's workspace; there is no foreign key, since one column holds text,
-- numbers, dates and both kinds of id.
--
-- No new table, so no new RLS.
--
-- Re-runnable: every statement checks before it acts, and the conversions
-- match only fields still in their old shape.

-- 1. fieldType becomes text with a CHECK.
ALTER TABLE "metadata_fields" ALTER COLUMN "fieldType" DROP DEFAULT;
ALTER TABLE "metadata_fields"
  ALTER COLUMN "fieldType" TYPE text USING "fieldType"::text;
ALTER TABLE "metadata_fields" ALTER COLUMN "fieldType" SET DEFAULT 'TEXT';

ALTER TABLE "metadata_fields" DROP CONSTRAINT IF EXISTS "metadata_fields_fieldType_check";
ALTER TABLE "metadata_fields"
  ADD CONSTRAINT "metadata_fields_fieldType_check"
  CHECK ("fieldType" IN ('TEXT', 'NUMBER', 'DATE', 'BOOLEAN', 'SELECT', 'URL', 'VENDOR', 'PROJECT'));

DROP TYPE IF EXISTS "MetadataType";

-- 2. Units.
ALTER TABLE "metadata_fields" ADD COLUMN IF NOT EXISTS "unit" text;

-- 3. No field is locked against deletion.
UPDATE "metadata_fields" SET "isSystem" = false WHERE "isSystem";

-- 4. "Project": names become project ids, then the type changes.
UPDATE "metadata_values" mv
SET "value" = p."id"
FROM "metadata_fields" f, "projects" p
WHERE mv."fieldId" = f."id"
  AND f."name" = 'Project' AND f."fieldType" = 'TEXT'
  AND p."tenantId" = f."tenantId"
  AND lower(trim(p."name")) = lower(trim(mv."value"));

DELETE FROM "metadata_values" mv
USING "metadata_fields" f
WHERE mv."fieldId" = f."id"
  AND f."name" = 'Project' AND f."fieldType" = 'TEXT'
  AND NOT EXISTS (
    SELECT 1 FROM "projects" p WHERE p."id" = mv."value" AND p."tenantId" = f."tenantId"
  );

UPDATE "metadata_fields" SET "fieldType" = 'PROJECT', "updatedAt" = now()
WHERE "name" = 'Project' AND "fieldType" = 'TEXT';

-- 5. "Vendor": names become vendor ids, then the type changes.
UPDATE "metadata_values" mv
SET "value" = v."id"
FROM "metadata_fields" f, "vendors" v
WHERE mv."fieldId" = f."id"
  AND f."name" = 'Vendor' AND f."fieldType" = 'TEXT'
  AND v."tenantId" = f."tenantId"
  AND lower(trim(v."name")) = lower(trim(mv."value"));

DELETE FROM "metadata_values" mv
USING "metadata_fields" f
WHERE mv."fieldId" = f."id"
  AND f."name" = 'Vendor' AND f."fieldType" = 'TEXT'
  AND NOT EXISTS (
    SELECT 1 FROM "vendors" v WHERE v."id" = mv."value" AND v."tenantId" = f."tenantId"
  );

UPDATE "metadata_fields" SET "fieldType" = 'VENDOR', "updatedAt" = now()
WHERE "name" = 'Vendor' AND "fieldType" = 'TEXT';

-- 6. Units on the old defaults. "Lead Time" is only taken when free.
UPDATE "metadata_fields" f SET "name" = 'Lead Time', "unit" = 'days', "updatedAt" = now()
WHERE f."name" = 'Lead Time (days)'
  AND NOT EXISTS (
    SELECT 1 FROM "metadata_fields" o WHERE o."tenantId" = f."tenantId" AND o."name" = 'Lead Time'
  );

UPDATE "metadata_fields" SET "unit" = 'USD', "updatedAt" = now()
WHERE "name" = 'Unit Cost' AND "fieldType" = 'NUMBER' AND "unit" IS NULL;
