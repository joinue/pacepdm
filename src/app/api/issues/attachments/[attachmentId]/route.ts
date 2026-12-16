import { NextResponse } from "next/server";
import { withTenant, forbidden } from "@/lib/api-route";
import { logAudit } from "@/lib/audit";
import { previewKey } from "@/lib/change-log-preview";
import { assertOpenForAdditions, liveIssueAttachment } from "@/lib/issue-store";
import { z, uuid } from "@/lib/validation";

/**
 * One attachment on an issue: downloading it, and taking it back.
 *
 * The download redirects to a short-lived signed URL, as the vault and
 * Updates do, which keeps a 25 MB PDF off the response path. Anyone signed in
 * can read an issue, so anyone signed in can open what it carries, for as
 * long as the issue is there.
 *
 * Removing one is its uploader's alone, and only while the issue is open:
 * what an issue was closed on is part of its record.
 */

const BUCKET = "vault";
const SIGNED_URL_TTL_SECONDS = 60;
const ParamsSchema = z.object({ attachmentId: uuid });

export const GET = withTenant({ params: ParamsSchema }, async ({ db, params }) => {
  const { file } = await liveIssueAttachment(db, params.attachmentId);

  const { data, error } = await db.storage
    .from(BUCKET)
    .createSignedUrl(file.storageKey, SIGNED_URL_TTL_SECONDS, { download: file.fileName });
  if (error || !data?.signedUrl) {
    throw new Error(`Could not open ${file.fileName}: ${error?.message ?? "no signed URL"}`);
  }

  return NextResponse.redirect(data.signedUrl);
});

export const DELETE = withTenant({ params: ParamsSchema }, async ({ db, tenantUser, params }) => {
  const { file, issue } = await liveIssueAttachment(db, params.attachmentId);
  if (file.uploadedById !== tenantUser.id) {
    throw forbidden("Only the person who attached a file can remove it.");
  }
  assertOpenForAdditions(issue);

  const { error } = await db.from("issue_files").delete().eq("id", file.id);
  if (error) throw new Error(`Could not remove ${file.fileName}: ${error.message}`);

  // The row is gone, so nothing can reach these any more. Left behind they
  // would only be storage nobody can see; the two previews may not exist.
  await db.storage
    .from(BUCKET)
    .remove([
      file.storageKey,
      previewKey(file.storageKey, "thumb"),
      previewKey(file.storageKey, "full"),
    ]);

  await logAudit({
    tenantId: tenantUser.tenantId,
    userId: tenantUser.id,
    action: "issue.attachment_remove",
    entityType: "issue",
    entityId: issue.id,
    details: { number: issue.number, fileName: file.fileName },
  });

  return { success: true };
});
