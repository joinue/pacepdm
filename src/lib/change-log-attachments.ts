/**
 * Finding an attachment someone asked for by id.
 *
 * Server only. The download route and the picture route both start here, so
 * they agree on what can still be opened.
 */

import { notFound } from "@/lib/api-route";
import type { ScopedDb } from "@/lib/tenant-db";

export interface StoredAttachment {
  id: string;
  postId: string;
  storageKey: string;
  fileName: string;
  contentType: string | null;
}

/**
 * An attachment on a post that is still in Updates, or a 404.
 *
 * A withdrawn post keeps its row and its files, but nobody is shown it, so
 * nobody is handed what it carried either: withdrawing is how a price sheet
 * posted by mistake is taken back.
 */
export async function liveAttachment(
  db: ScopedDb,
  attachmentId: string
): Promise<StoredAttachment> {
  // lint-conventions-allow: child-table-direct-query — change_log_files is
  // tenant-scoped by the client, so this read cannot cross a tenant.
  const { data: file } = await db
    .from("change_log_files")
    .select("id, postId, storageKey, fileName, contentType")
    .eq("id", attachmentId)
    .maybeSingle();
  if (!file) throw notFound("That attachment is not here");

  const { data: post } = await db
    .from("change_log_posts")
    .select("id")
    .eq("id", file.postId)
    .is("deletedAt", null)
    .maybeSingle();
  if (!post) throw notFound("That attachment is not here");

  return file as StoredAttachment;
}
