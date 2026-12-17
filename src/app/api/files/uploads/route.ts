import { randomUUID } from "node:crypto";
import { withTenant, badRequest, conflict, forbidden, notFound } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { canEditFolder, canViewFolder, getFolderAccessScope } from "@/lib/folder-access";
import { uploadLimitProblem } from "@/lib/upload-limits";
import { z, nonEmptyString } from "@/lib/validation";
import {
  createUploadTarget,
  fileNameProblem,
  loadUploadLimits,
  vaultObjectKey,
} from "@/lib/vault-uploads";

const BodySchema = z.object({
  folderId: nonEmptyString,
  fileName: z.string(),
  // Over 5 GB is refused by uploadLimitProblem, in words that name the file.
  size: z.number().int().min(0),
});

/**
 * Step 1 of uploading a new file: check everything that can be checked before
 * any bytes move, then hand back a signed storage URL and an upload grant.
 * The browser uploads to storage directly and commits with POST /api/files.
 * See lib/vault-uploads.ts.
 *
 * The duplicate-name check happens here, so the "upload as a new version?"
 * prompt appears before a large file has been sent anywhere.
 */
export const POST = withTenant(
  { permission: PERMISSIONS.FILE_UPLOAD, body: BodySchema },
  async ({ db, tenantUser, body }) => {
    const nameProblem = fileNameProblem(body.fileName);
    if (nameProblem) throw badRequest(nameProblem);
    const limitProblem = uploadLimitProblem(await loadUploadLimits(db), body);
    if (limitProblem) throw badRequest(limitProblem);

    const { data: folder } = await db
      .from("folders")
      .select("id")
      .eq("id", body.folderId)
      .maybeSingle();
    if (!folder) throw notFound("Folder not found");

    // "Can't see it" and "can see but can't write" are told apart: a user who
    // navigated into the folder already knows it exists.
    const scope = await getFolderAccessScope(tenantUser);
    if (!canViewFolder(scope, body.folderId)) throw notFound("Folder not found");
    if (!canEditFolder(scope, body.folderId)) throw forbidden();

    const { data: existingFile } = await db
      .from("files")
      .select("id, name, currentVersion, isCheckedOut, checkedOutById, isFrozen, lifecycleState")
      .is("deletedAt", null)
      .eq("folderId", body.folderId)
      .eq("name", body.fileName)
      .maybeSingle();
    if (existingFile) {
      throw conflict("A file with this name already exists in this folder", {
        code: "DUPLICATE_FILE",
        existingFile,
      });
    }

    const fileId = randomUUID();
    return createUploadTarget(db.storage, {
      purpose: "new",
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      fileId,
      folderId: body.folderId,
      key: vaultObjectKey(tenantUser.tenantId, fileId),
      name: body.fileName,
      size: body.size,
    });
  }
);
