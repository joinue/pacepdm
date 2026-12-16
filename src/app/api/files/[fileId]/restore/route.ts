import { reviewStateRefusal } from "@/lib/file-review-lock";
import { revisionForNewVersion } from "@/lib/file-revision";
import { v4 as uuid } from "uuid";
import { withTenant, badRequest, conflict, notFound, serverError } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { z, uuid as uuidSchema } from "@/lib/validation";
import { loadFile } from "@/lib/folder-access-guards";
import { fileChangeRefusal } from "@/lib/eco-content-lock";

const ParamsSchema = z.object({ fileId: uuidSchema });
const RestoreSchema = z.object({
  version: z.number().int().positive(),
});

/**
 * POST /api/files/[fileId]/restore: make an earlier version current again,
 * by adding a new version that points at its stored content. Nothing is
 * overwritten; the version history only grows.
 *
 * `loadFile` applies the tenant filter, the soft-delete exclusion and the
 * folder ACL (edit). A checked-out or frozen file is not restored, nor one
 * whose release is under review: the restore would become what the approval
 * releases.
 */
export const POST = withTenant(
  { permission: PERMISSIONS.FILE_CHECKIN, params: ParamsSchema, body: RestoreSchema },
  async ({ db, tenantUser, params, body }) => {
    const { fileId } = params;
    const targetVersion = body.version;

    const file = (await loadFile(db, tenantUser, fileId, "edit")) as {
      name: string;
      revision: string;
      currentVersion: number;
      thumbnailKey: string | null;
      isCheckedOut: boolean;
      isFrozen: boolean;
    };

    if (file.isCheckedOut) throw conflict("Cannot restore while file is checked out");
    if (file.isFrozen) throw conflict("Cannot restore a frozen file. Use Change State first.");

    const refusal = await fileChangeRefusal(
      tenantUser.tenantId,
      fileId,
      "restored to an earlier version"
    );
    if (refusal) throw conflict(refusal);
    const inReview = await reviewStateRefusal(
      file as unknown as { name: string; lifecycleId?: string | null; lifecycleState: string },
      "restored to an earlier version"
    );
    if (inReview) throw conflict(inReview);

    if (targetVersion >= file.currentVersion) {
      throw badRequest("Cannot restore current or future version");
    }

    // lint-conventions-allow: child-table-direct-query — keyed on the file
    // loadFile resolved through the scoped client.
    const { data: sourceVersion } = await db
      .from("file_versions")
      .select("*")
      .eq("fileId", fileId)
      .eq("version", targetVersion)
      .maybeSingle();
    if (!sourceVersion) throw notFound("Version not found");

    // A new version entry that points to the same storage key as the old one.
    const newVersion = file.currentVersion + 1;
    const now = new Date().toISOString();
    // A restore is a new version like any other: the first one after a
    // release starts the next revision (lib/file-revision.ts).
    const letter = await revisionForNewVersion(db, {
      id: fileId,
      revision: file.revision,
      releasedVersion: (file as { releasedVersion?: number | null }).releasedVersion ?? null,
    });

    // lint-conventions-allow: child-table-direct-query — as above.
    const { error: versionError } = await db.from("file_versions").insert({
      id: uuid(),
      fileId,
      version: newVersion,
      revision: letter.revision,
      storageKey: sourceVersion.storageKey,
      fileSize: sourceVersion.fileSize,
      uploadedById: tenantUser.id,
      comment: `Restored from version ${targetVersion}`,
      createdAt: now,
    });

    // Refuse before bumping the file. A restore that failed here but bumped
    // anyway would leave the file claiming a version nothing wrote — and this
    // is the recovery path, so it is the last place that should invent a new
    // way to lose a version.
    if (versionError) {
      throw serverError("Could not create the restored version.", versionError);
    }

    // Refuse before the audit row. A restore that reports success without
    // moving `currentVersion` leaves the file on the version the user was
    // trying to replace, and an audit entry saying otherwise.
    const { error: bumpError } = await db
      .from("files")
      .update({
        currentVersion: newVersion,
        ...(letter.started ? { revision: letter.revision } : {}),
        updatedAt: now,
        thumbnailKey: file.thumbnailKey, // keep current thumbnail
      })
      .eq("id", fileId);
    if (bumpError) {
      throw serverError("The restored version was created but not made current.", bumpError);
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "file.restore",
      entityType: "file",
      entityId: fileId,
      details: {
        name: file.name,
        fromVersion: targetVersion,
        newVersion,
        ...(letter.started ? { startedRevision: letter.revision } : {}),
      },
    });

    return { success: true, newVersion };
  }
);
