-- PACE PDM Migration 096: share packages, one link to many parts and files
--
-- Enables docs/plans/share-packages.md, Step 3.
--
-- Sourcing sends a supplier twelve parts for one quote, which today is twelve
-- links in an email. A package is a saved list of parts, files and BOMs; a
-- share link can now point at one (resourceType 'package'), and each supplier
-- gets their own link to it, with its own password, expiry, access log and
-- revoke. Each item resolves on every request by the rule its own link would
-- follow (docs/decisions/supplier-access.md): a package is a live view, not a
-- frozen set. A frozen set is a release.
--
--   share_packages        id, tenantId, name, note, createdById, createdAt,
--                         updatedAt, deletedAt, clientRequestKey.
--                         Soft-deleted: links to a deleted package stop
--                         working, and its name stays readable in the audit
--                         trail and the Shared page's ended links.
--                         clientRequestKey + a partial unique index make a
--                         retried create land once (AGENTS.md, Idempotency).
--   share_package_items   id, tenantId, packageId, itemType ('part' | 'file'
--                         | 'bom'), itemId, position, addedById, addedAt.
--                         One row per record per package (unique). itemId is
--                         polymorphic, like share_tokens.resourceId, so it
--                         has no foreign key; the routes check each id
--                         through the scoped client before storing it.
--
-- Both tables get RLS on with no policies, in this migration: they are only
-- reached through server code with the service role (rls-new-tables.md).
--
-- The two resourceType CHECKs (share_tokens, and the access log that mirrors
-- it, migration 037) are widened to 'package'. Forgetting the access log's is
-- silent: logShareAccess is void-called, so a refused insert is just lost.
--
-- Re-runnable: every statement checks before it acts.
--
-- Verified on a throwaway local PostgreSQL 15 cluster with stub tenants,
-- tenant_users, share_tokens and share_token_access: runs twice without
-- error; a duplicate item and a second package with the same request key are
-- refused; deleting a package deletes its items; a 'package' link and its
-- access row are accepted, and an unknown type still is not.

CREATE TABLE IF NOT EXISTS "share_packages" (
  "id" text PRIMARY KEY,
  "tenantId" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "note" text,
  "createdById" text REFERENCES "tenant_users"("id") ON DELETE SET NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "deletedAt" timestamptz,
  "clientRequestKey" text
);

CREATE INDEX IF NOT EXISTS "share_packages_tenant_created_idx"
  ON "share_packages" ("tenantId", "createdAt" DESC);

CREATE UNIQUE INDEX IF NOT EXISTS "share_packages_tenant_request_key"
  ON "share_packages" ("tenantId", "clientRequestKey")
  WHERE "clientRequestKey" IS NOT NULL;

CREATE TABLE IF NOT EXISTS "share_package_items" (
  "id" text PRIMARY KEY,
  "tenantId" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "packageId" text NOT NULL REFERENCES "share_packages"("id") ON DELETE CASCADE,
  "itemType" text NOT NULL,
  "itemId" text NOT NULL,
  "position" integer NOT NULL DEFAULT 0,
  "addedById" text REFERENCES "tenant_users"("id") ON DELETE SET NULL,
  "addedAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "share_package_items_itemType_check"
    CHECK ("itemType" IN ('part', 'file', 'bom'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "share_package_items_unique"
  ON "share_package_items" ("packageId", "itemType", "itemId");

-- Which packages carry a record: the release notice and the pre-send check
-- ask this.
CREATE INDEX IF NOT EXISTS "share_package_items_item_idx"
  ON "share_package_items" ("tenantId", "itemType", "itemId");

ALTER TABLE "share_packages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "share_package_items" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "share_tokens"
  DROP CONSTRAINT IF EXISTS "share_tokens_resourceType_check";
ALTER TABLE "share_tokens"
  ADD CONSTRAINT "share_tokens_resourceType_check"
  CHECK ("resourceType" IN ('file', 'bom', 'release', 'part', 'package'));

ALTER TABLE "share_token_access"
  DROP CONSTRAINT IF EXISTS "share_token_access_resourceType_check";
ALTER TABLE "share_token_access"
  ADD CONSTRAINT "share_token_access_resourceType_check"
  CHECK ("resourceType" IN ('file', 'bom', 'release', 'part', 'package'));
