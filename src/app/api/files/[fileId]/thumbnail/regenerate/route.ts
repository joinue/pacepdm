import { withTenant, conflict, notFound } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { extractThumbnail } from "@/lib/thumbnail";
import { loadFile } from "@/lib/folder-access-guards";
import { fileThumbnailKey } from "@/lib/vault-uploads";
import { fileChangeRefusal } from "@/lib/eco-content-lock";
import { z, uuid } from "@/lib/validation";

const ParamsSchema = z.object({ fileId: uuid });

/**
 * POST /api/files/[fileId]/thumbnail/regenerate
 *
 * Re-runs the thumbnail extraction pipeline against a file that's
 * already in storage and updates `files.thumbnailKey` in place. Critical
 * for two cases:
 *
 *   1. Files uploaded before the extraction pipeline was wired up — the
 *      `thumbnailKey` column is permanently NULL on those rows because
 *      nothing reprocesses them automatically.
 *
 *   2. Files where extraction was attempted at upload time but produced
 *      nothing (silently swallowed error, missing path, EMF-only preview,
 *      etc.). After fixing the extractor, regenerating gets them
 *      thumbnails without re-uploading.
 *
 * Auth: FILE_EDIT, and `loadFile` (tenant, soft delete, folder ACL: edit).
 * Returns 200 with the new thumbnailKey on success, 200 with
 * `regenerated: false` and a `reason` when the extractor produced no
 * thumbnail (the route still updates updatedAt so the UI gets a fresh
 * timestamp). 404 / 403 / 401 for the obvious failure modes.
 */
export const POST = withTenant(
  { permission: PERMISSIONS.FILE_EDIT, params: ParamsSchema },
  async ({ db, tenantUser, params }) => {
    const { fileId } = params;
    const file = (await loadFile(db, tenantUser, fileId, "edit")) as {
      name: string;
      isFrozen: boolean;
      currentVersion: number;
      thumbnailKey: string | null;
    };

    // Released artifact is locked — including its thumbnail. The visual
    // representation is part of what was approved.
    if (file.isFrozen) {
      throw conflict("Cannot regenerate the thumbnail of a frozen/released file. Revise it first.");
    }
    // Nor while a release of it is under review, the same rule as setting
    // one by hand: either way the picture reviewers saw would change.
    const refusal = await fileChangeRefusal(tenantUser.tenantId, fileId, "given a new thumbnail");
    if (refusal) throw conflict(refusal);

    // We need the bytes of the *current* version. The thumbnail always
    // reflects what's released today, not historical revisions.
    // lint-conventions-allow: child-table-direct-query — keyed on the file
    // loadFile resolved through the scoped client.
    const { data: version } = await db
      .from("file_versions")
      .select("storageKey")
      .eq("fileId", fileId)
      .eq("version", file.currentVersion)
      .maybeSingle();
    if (!version?.storageKey) throw notFound("No version found for this file");

    // Storage is read with the service role; the caller's access was
    // checked above (permission, tenant, folder).
    const { data: blob, error: dlError } = await db.storage
      .from("vault")
      .download(version.storageKey);
    if (dlError || !blob) {
      throw new Error(`Failed to download file from storage: ${dlError?.message ?? "no data"}`);
    }

    const thumb = await extractThumbnail(await blob.arrayBuffer(), file.name);

    if (!thumb) {
      // Extraction produced nothing. The user explicitly asked for a
      // fresh extraction, which only happens when the current thumbnail
      // is wrong or missing — leaving a stale (broken-img) thumbnailKey
      // in place is exactly the bug this endpoint exists to fix. Clear
      // it so the file-detail-panel falls into the canPreview=false
      // branch and offers the "Upload thumbnail" manual escape hatch.
      // The old object in storage is left as an orphan.
      const now = new Date().toISOString();
      const { error: clearError } = await db
        .from("files")
        .update({ thumbnailKey: null, thumbnailAttemptedAt: now, updatedAt: now })
        .eq("id", fileId);
      if (clearError) throw new Error(`Could not clear the stale thumbnail: ${clearError.message}`);
      return {
        regenerated: false,
        cleared: !!file.thumbnailKey,
        reason:
          "The extractor couldn't find a decodable embedded preview in this file. " +
          "If the SolidWorks file was saved without the 'Save preview picture' option, " +
          "there's nothing to extract — upload a thumbnail manually instead.",
      };
    }

    // A fresh key each time, so signed-URL caches don't serve the old image.
    // Built from ids, not the file name: storage refuses keys containing
    // characters common in engineering file names (AUD-003 VLT-4).
    const thumbnailKey = fileThumbnailKey(tenantUser.tenantId, fileId, thumb.ext);
    const { error: upError } = await db.storage.from("vault").upload(thumbnailKey, thumb.data, {
      contentType: thumb.mimeType,
      upsert: false,
    });
    if (upError) throw new Error(`Failed to upload new thumbnail: ${upError.message}`);

    const now = new Date().toISOString();
    const { error: linkError } = await db
      .from("files")
      .update({ thumbnailKey, thumbnailAttemptedAt: now, updatedAt: now })
      .eq("id", fileId);
    if (linkError) {
      throw new Error(`The thumbnail was regenerated but not applied: ${linkError.message}`);
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "file.thumbnail.regenerated",
      entityType: "file",
      entityId: fileId,
      details: { name: file.name, size: thumb.data.length },
    });

    return { regenerated: true, thumbnailKey, size: thumb.data.length };
  }
);
