import { v4 as uuid } from "uuid";
import { withTenant, ApiFailure, conflict, notFound } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { z, uuid as uuidSchema, nonEmptyString } from "@/lib/validation";
import { selectAll } from "@/lib/paged-query";
import { loadFile } from "@/lib/folder-access-guards";
import { ecoLockMessage, lockingEcoForPart } from "@/lib/eco-content-lock";

/**
 * /api/files/[fileId]/parts: the parts a file is linked to. The same link
 * as /api/parts/[partId]/files, made from the file's side, and held to the
 * same rules. Before this it was not:
 *
 *   - No folder ACL. A user denied a folder could still list, add and remove
 *     part links on the files in it. `loadFile` now gates view for GET and
 *     edit for the writes, like every other file route.
 *   - No ECO lock. `implement_eco` releases every file linked to a part the
 *     ECO carries, so the part side refuses link changes while one is in
 *     flight (AUD-003 CHG-2); this side let the same change through.
 */

const ParamsSchema = z.object({ fileId: uuidSchema });

const LinkPartSchema = z.object({
  partId: nonEmptyString,
  role: z.string().optional(),
});

const UnlinkPartSchema = z.object({ partId: nonEmptyString });

type FileRow = { id: string; name: string; isCheckedOut: boolean; checkedOutById: string | null };

/** Checked-out files can only have links changed by the checkout owner (or admins). */
function refuseIfCheckedOutByOther(file: FileRow, userId: string, isAdmin: boolean) {
  if (file.isCheckedOut && file.checkedOutById !== userId && !isAdmin) {
    throw new ApiFailure("File is checked out by another user", 423);
  }
}

export const GET = withTenant({ params: ParamsSchema }, async ({ db, tenantUser, params }) => {
  await loadFile(db, tenantUser, params.fileId, "view", "id, folderId");

  // Paged (src/lib/paged-query.ts): PostgREST stops at 1,000 rows with no error.
  return selectAll((from, to) =>
    // lint-conventions-allow: child-table-direct-query — keyed on the file
    // loadFile resolved through the scoped client.
    db
      .from("part_files")
      .select(
        "id, role, isPrimary, createdAt, part:parts!part_files_partId_fkey(id, partNumber, name, lifecycleState, category)"
      )
      .eq("fileId", params.fileId)
      .order("id")
      .range(from, to)
  );
});

export const POST = withTenant(
  { permission: PERMISSIONS.FILE_EDIT, params: ParamsSchema, body: LinkPartSchema },
  async ({ db, tenantUser, params, body, permissions }) => {
    const { fileId } = params;
    const file = (await loadFile(
      db,
      tenantUser,
      fileId,
      "edit",
      "id, name, folderId, isCheckedOut, checkedOutById"
    )) as FileRow;
    refuseIfCheckedOutByOther(file, tenantUser.id, permissions.includes("*"));

    const { data: part } = await db
      .from("parts")
      .select("id, partNumber, name")
      .eq("id", body.partId)
      .is("deletedAt", null)
      .maybeSingle();
    if (!part) throw notFound("Part not found");

    const lockingEco = await lockingEcoForPart(tenantUser.tenantId, body.partId);
    if (lockingEco) {
      throw conflict(ecoLockMessage(lockingEco, "This part", "given new file links"));
    }

    // lint-conventions-allow: child-table-direct-query — both ends were
    // resolved through the scoped client above.
    const { data: pf, error } = await db
      .from("part_files")
      .insert({
        id: uuid(),
        partId: body.partId,
        fileId,
        role: body.role || "DRAWING",
        isPrimary: false,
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
      entityId: body.partId,
      details: {
        partNumber: part.partNumber as string,
        fileId,
        fileName: file.name,
        role: body.role || "DRAWING",
      },
    });
    return pf;
  }
);

export const DELETE = withTenant(
  { permission: PERMISSIONS.FILE_EDIT, params: ParamsSchema, body: UnlinkPartSchema },
  async ({ db, tenantUser, params, body, permissions }) => {
    const { fileId } = params;
    const { partId } = body;
    const file = (await loadFile(
      db,
      tenantUser,
      fileId,
      "edit",
      "id, name, folderId, isCheckedOut, checkedOutById"
    )) as FileRow;
    refuseIfCheckedOutByOther(file, tenantUser.id, permissions.includes("*"));

    // Snapshot the part for the audit entry before the link is gone.
    const { data: part } = await db
      .from("parts")
      .select("partNumber, name")
      .eq("id", partId)
      .maybeSingle();

    // Unlinking drops the file from what a carrying ECO releases, after its
    // reviewers approved it as part of the change.
    const lockingEco = await lockingEcoForPart(tenantUser.tenantId, partId);
    if (lockingEco) {
      throw conflict(ecoLockMessage(lockingEco, "This part", "unlinked from its files"));
    }

    // lint-conventions-allow: child-table-direct-query — keyed on the file
    // loadFile resolved through the scoped client.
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
      details: { fileId, fileName: file.name, partNumber: part?.partNumber ?? null },
    });
    return { success: true };
  }
);
