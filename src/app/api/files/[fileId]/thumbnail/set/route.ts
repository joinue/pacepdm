import { withTenant, badRequest, conflict, serverError } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { extractThumbnail } from "@/lib/thumbnail";
import { loadFile } from "@/lib/folder-access-guards";
import { fileChangeRefusal } from "@/lib/eco-content-lock";
import { fileThumbnailKey } from "@/lib/vault-uploads";
import { z, uuid } from "@/lib/validation";

const ParamsSchema = z.object({ fileId: uuid });
const MAX_BYTES = 10 * 1024 * 1024;

/**
 * POST /api/files/[fileId]/thumbnail/set
 *
 * Manual thumbnail upload. This is the escape hatch for files whose
 * automatic extraction failed or was impossible in the first place —
 * e.g., SolidWorks files saved without the "Save preview picture"
 * option, STEP files, DWG files, anything where pure-JS extraction
 * can't produce a raster from what's in the file.
 *
 * Accepts a multipart form with a single "image" field. Runs it through
 * the same image-thumbnail resizer the upload path uses (sharp, 400px
 * bounded, PNG output) so the result is normalised regardless of what
 * the user uploaded. Stores it at the usual tenant-scoped storage path
 * and updates `files.thumbnailKey`.
 *
 * Auth: FILE_EDIT, and `loadFile` (tenant, soft delete, folder ACL: edit).
 * Same bar as regenerate. The body is multipart, so it is read here rather
 * than declared as a schema on the wrapper, which parses JSON.
 */
export const POST = withTenant(
  { permission: PERMISSIONS.FILE_EDIT, params: ParamsSchema },
  async ({ db, tenantUser, params, request }) => {
    const { fileId } = params;
    const file = (await loadFile(db, tenantUser, fileId, "edit")) as {
      name: string;
      isFrozen: boolean;
    };

    // Released artifact is locked — including its thumbnail. The visual
    // representation is part of what was approved.
    if (file.isFrozen) {
      throw conflict("Cannot change the thumbnail of a frozen/released file. Revise it first.");
    }
    // For the same reason, it cannot change while that approval is pending.
    const refusal = await fileChangeRefusal(tenantUser.tenantId, fileId, "given a new thumbnail");
    if (refusal) throw conflict(refusal);

    const formData = await request.formData();
    const image = formData.get("image") as globalThis.File | null;
    if (!image) throw badRequest("Missing 'image' field");

    // Sanity-check content type and size. The extractor itself rejects
    // garbage (sharp throws on non-images), but failing fast here is
    // cheaper and gives a clearer error.
    const contentType = image.type || "";
    if (!/^image\//.test(contentType)) {
      throw badRequest(`Unsupported image content-type: ${contentType || "(unknown)"}`);
    }
    if (image.size > MAX_BYTES)
      throw badRequest("That image is over 10 MB, the largest a thumbnail can be.");

    // Normalise via the dispatcher: the same 400px-bounded PNG the extracted
    // thumbnails get, so manual uploads look consistent with them.
    const thumb = await extractThumbnail(await image.arrayBuffer(), image.name || "upload.png");
    if (!thumb) {
      throw badRequest("Could not process the uploaded image (not a supported raster format?)");
    }

    // A fresh key each time, so signed-URL caches don't serve the old image.
    // Built from ids, not the file name: storage refuses keys containing
    // characters common in engineering file names (AUD-003 VLT-4).
    const thumbnailKey = fileThumbnailKey(tenantUser.tenantId, fileId, thumb.ext);
    const { error: upError } = await db.storage.from("vault").upload(thumbnailKey, thumb.data, {
      contentType: thumb.mimeType,
      upsert: false,
    });
    if (upError) throw new Error(`Failed to upload thumbnail to storage: ${upError.message}`);

    // The image is in storage; without this row nothing points at it, so the
    // user is told their thumbnail was set and sees the old one.
    const { error: linkError } = await db
      .from("files")
      .update({ thumbnailKey, updatedAt: new Date().toISOString() })
      .eq("id", fileId);
    if (linkError) {
      throw serverError("The thumbnail was uploaded but not applied.", linkError);
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "file.thumbnail.manual_upload",
      entityType: "file",
      entityId: fileId,
      details: { name: file.name, size: thumb.data.length, source: image.name || "upload" },
    });

    return { success: true, thumbnailKey, size: thumb.data.length };
  }
);
