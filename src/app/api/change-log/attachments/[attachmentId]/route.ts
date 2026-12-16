import { NextResponse } from "next/server";
import { withTenant } from "@/lib/api-route";
import { liveAttachment } from "@/lib/change-log-attachments";
import { z, uuid } from "@/lib/validation";

/**
 * Download an attachment.
 *
 * Redirects to a short-lived signed URL rather than streaming the bytes
 * through the function: the same approach the vault takes, and it keeps a
 * 25 MB PDF off the response path. Anyone signed in can read the change log,
 * so anyone signed in can open what a post carries, for as long as the post
 * is there.
 */

const BUCKET = "vault";
const SIGNED_URL_TTL_SECONDS = 60;
const ParamsSchema = z.object({ attachmentId: uuid });

export const GET = withTenant({ params: ParamsSchema }, async ({ db, params }) => {
  const file = await liveAttachment(db, params.attachmentId);

  const { data, error } = await db.storage
    .from(BUCKET)
    .createSignedUrl(file.storageKey, SIGNED_URL_TTL_SECONDS, { download: file.fileName });
  if (error || !data?.signedUrl) {
    throw new Error(`Could not open ${file.fileName}: ${error?.message ?? "no signed URL"}`);
  }

  return NextResponse.redirect(data.signedUrl);
});
