import { withTenant, ApiFailure, conflict } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { z, uuid, nonEmptyString } from "@/lib/validation";
import { loadFile, loadFolder } from "@/lib/folder-access-guards";

const ParamsSchema = z.object({ fileId: uuid });
const MoveSchema = z.object({ folderId: nonEmptyString });

/**
 * PUT /api/files/[fileId]/move: put a file in another folder. Allowed for a
 * released file too: a move changes where it is filed, not what was released.
 *
 * A move is a delete from the source folder and an insert into the
 * destination, so it needs edit on both: `loadFile` gates the source and
 * `loadFolder` the destination, each through the scoped client, so another
 * tenant's file or folder is a 404 like any unknown id.
 */
export const PUT = withTenant(
  { permission: PERMISSIONS.FILE_EDIT, params: ParamsSchema, body: MoveSchema },
  async ({ db, tenantUser, params, body, permissions }) => {
    const { fileId } = params;
    const { folderId } = body;

    const file = (await loadFile(db, tenantUser, fileId, "edit")) as {
      name: string;
      isFrozen: boolean;
      isCheckedOut: boolean;
      checkedOutById: string | null;
    };
    const folder = (await loadFolder(db, tenantUser, folderId, "edit", {
      select: "id, path",
      notFoundMessage: "Target folder not found",
    })) as { path: string };

    // A released or obsolete file can be moved. Where a file is filed is not
    // part of what was released: its content, name and revision are, and a
    // move changes none of them. This used to be refused "until it is
    // revised", so reorganising folders cost a revision of every released
    // drawing in them. The audit row keeps where it was and where it went.

    // Checked-out files can only be moved by the checkout owner (or admins)
    if (file.isCheckedOut && file.checkedOutById !== tenantUser.id && !permissions.includes("*")) {
      throw new ApiFailure("File is checked out by another user", 423);
    }

    const { error } = await db
      .from("files")
      .update({ folderId, updatedAt: new Date().toISOString() })
      .eq("id", fileId);
    if (error) {
      if (error.code === "23505") {
        throw conflict("A file with this name already exists in the target folder");
      }
      throw new Error(error.message);
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "file.move",
      entityType: "file",
      entityId: fileId,
      details: {
        name: file.name,
        toFolder: folder.path,
        ...(file.isFrozen ? { whileReleased: true } : {}),
      },
    });

    return { success: true };
  }
);
