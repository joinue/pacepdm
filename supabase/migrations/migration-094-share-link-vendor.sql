-- PACE PDM Migration 094: which supplier a share link was sent to
--
-- Enables docs/plans/share-packages.md, Step 2, "Who it was for".
--
-- A share link names its recipient only in a free-text label, so nothing can
-- answer "what have we sent Acme", and the Shared page cannot say which
-- supplier is working from a revision that has since moved on. This adds an
-- optional link from a share link to a vendor record.
--
--   share_tokens."vendorId"  text, nullable, references vendors(id).
--                            ON DELETE SET NULL: deleting a vendor must not
--                            delete or break the links it was sent; the
--                            label and the access log still say who it was.
--   share_tokens_vendor_idx  (tenantId, vendorId), for a vendor's record
--                            listing what it has been sent.
--
-- The vendor is checked against the caller's workspace by the route that
-- writes it (a foreign key alone would accept another workspace's vendor id).
--
-- No new table, so no new RLS: share_tokens has RLS on with no policies
-- (migration 039) and is only reached through server code.
--
-- Re-runnable: every statement checks before it acts.
--
-- Verified on a throwaway local PostgreSQL 15 cluster with stub tenants,
-- vendors and share_tokens: runs twice without error; a link keeps working
-- with no vendor; deleting the vendor leaves the link with vendorId null.

ALTER TABLE "share_tokens" ADD COLUMN IF NOT EXISTS "vendorId" text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'share_tokens_vendorId_fkey'
  ) THEN
    ALTER TABLE "share_tokens"
      ADD CONSTRAINT "share_tokens_vendorId_fkey"
      FOREIGN KEY ("vendorId") REFERENCES "vendors"("id") ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "share_tokens_vendor_idx"
  ON "share_tokens" ("tenantId", "vendorId")
  WHERE "vendorId" IS NOT NULL;

COMMENT ON COLUMN "share_tokens"."vendorId" IS
  'The supplier this link was sent to, when the sender named one. Optional; the label still says who it was for. Set null when the vendor is deleted.';
