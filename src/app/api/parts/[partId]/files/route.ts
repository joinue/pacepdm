import { v4 as uuid } from "uuid";
import { withTenant, ApiFailure, conflict, notFound } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { z, uuid as uuidSchema, nonEmptyString } from "@/lib/validation";
import { ecoLockMessage, lockingEcoForPart } from "@/lib/eco-content-lock";
import type { ScopedDb } from "@/lib/tenant-db";

/**
 * /api/parts/[partId]/files: link a vault file to a part (POST), or unlink
 * it (DELETE).
 *
 * The part is resolved through the scoped client before any `part_files`
 * row keyed off it is touched, so a foreign part id is a 404 rather than a
 * way to attach to, or detach from, another tenant's part. A part carried by
 * an in-flight ECO is locked: `implement_eco` releases every file linked to
 * it, so a link changed after submission would release something no reviewer
 * saw (AUD-003 CHG-2).
 */

const ParamsSchema = z.object({ partId: uuidSchema });

const LinkFileSchema = z.object({
  fileId: nonEmptyString,
  role: z.string().optional(),
  isPrimary: z.boolean().optional(),
});

const UnlinkFileSchema = z.object({ fileId: nonEmptyString });

/** A file checked out by someone else keeps its links until it is checked in. */
const CHECKED_OUT = () => new ApiFailure("File is checked out by another user", 423);

/** Resolves the part, and hands back its number for the audit row. */
async function requirePart(db: ScopedDb, partId: string): Promise<string> {
  const { data } = await db.from("parts").select("id, partNumber").eq("id", partId).maybeSingle();
  if (!data) throw notFound("Part not found");
  return (data as { partNumber: string }).partNumber;
}

export const POST = withTenant(
  { permission: PERMISSIONS.FILE_EDIT, params: ParamsSchema, body: LinkFileSchema },
  async ({ db, tenantUser, params, body, permissions }) => {
    const { partId } = params;
    const partNumber = await requirePart(db, partId);

    const lockingEco = await lockingEcoForPart(tenantUser.tenantId, partId);
    if (lockingEco) {
      throw conflict(ecoLockMessage(lockingEco, "This part", "given new file links"));
    }

    // Snapshot the file name for the audit log. The scoped read also refuses
    // a file from another tenant, whatever id is guessed.
    const { data: fileRecord } = await db
      .from("files")
      .select("id, name, isCheckedOut, checkedOutById")
      .eq("id", body.fileId)
      .is("deletedAt", null)
      .maybeSingle();
    if (!fileRecord) throw notFound("File not found");

    if (
      fileRecord.isCheckedOut &&
      fileRecord.checkedOutById !== tenantUser.id &&
      !permissions.includes("*")
    ) {
      throw CHECKED_OUT();
    }

    // A part has one primary file: setting a new one demotes the rest.
    if (body.isPrimary) {
      // lint-conventions-allow: child-table-direct-query — keyed by a part id
      // the scoped read in requirePart resolved.
      const { error: demoteError } = await db
        .from("part_files")
        .update({ isPrimary: false })
        .eq("partId", partId);
      if (demoteError) {
        throw new Error(`Could not demote the existing primary file: ${demoteError.message}`);
      }
    }

    // lint-conventions-allow: child-table-direct-query — as above.
    const { data: pf, error } = await db
      .from("part_files")
      .insert({
        id: uuid(),
        partId,
        fileId: body.fileId,
        role: body.role || "DRAWING",
        isPrimary: body.isPrimary || false,
        createdAt: new Date().toISOString(),
      })
      .select()
      .single();
    if (error) {
      if (error.code === "23505") throw conflict("This file is already linked to this part");
      throw new Error(error.message);
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "part.file_link",
      entityType: "part",
      entityId: partId,
      details: {
        partNumber,
        fileId: body.fileId,
        fileName: fileRecord.name,
        role: body.role || "DRAWING",
      },
    });
    return pf;
  }
);

export const DELETE = withTenant(
  { permission: PERMISSIONS.FILE_EDIT, params: ParamsSchema, body: UnlinkFileSchema },
  async ({ db, tenantUser, params, body, permissions }) => {
    const { partId } = params;
    const { fileId } = body;
    const partNumber = await requirePart(db, partId);

    // Unlinking a file from a carried part drops it from what the ECO
    // releases, after reviewers approved it as part of the change.
    const lockingEco = await lockingEcoForPart(tenantUser.tenantId, partId);
    if (lockingEco) {
      throw conflict(ecoLockMessage(lockingEco, "This part", "unlinked from its files"));
    }

    // Snapshot the file name before the link is gone, so the audit entry
    // stays readable even if the file is later renamed or deleted.
    const { data: fileRecord } = await db
      .from("files")
      .select("name, isCheckedOut, checkedOutById")
      .eq("id", fileId)
      .is("deletedAt", null)
      .maybeSingle();

    if (
      fileRecord?.isCheckedOut &&
      fileRecord.checkedOutById !== tenantUser.id &&
      !permissions.includes("*")
    ) {
      throw CHECKED_OUT();
    }

    // lint-conventions-allow: child-table-direct-query — keyed by a part id
    // the scoped read in requirePart resolved.
    const { error: unlinkError } = await db
      .from("part_files")
      .delete()
      .eq("partId", partId)
      .eq("fileId", fileId);
    if (unlinkError) throw conflict(`Could not unlink file: ${unlinkError.message}`);

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "part.file_unlink",
      entityType: "part",
      entityId: partId,
      details: { partNumber, fileId, fileName: fileRecord?.name ?? null },
    });
    return { success: true };
  }
);
