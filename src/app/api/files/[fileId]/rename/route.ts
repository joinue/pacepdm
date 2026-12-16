import { withTenant, ApiFailure, conflict } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { z, uuid, nonEmptyString } from "@/lib/validation";
import { loadFile } from "@/lib/folder-access-guards";
import { fileChangeRefusal } from "@/lib/eco-content-lock";

const ParamsSchema = z.object({ fileId: uuid });
const RenameSchema = z.object({ name: nonEmptyString });

/**
 * PUT /api/files/[fileId]/rename. `loadFile` applies the tenant filter, the
 * soft-delete exclusion and the folder ACL (edit). A frozen file is never
 * renamed, nor one whose release is under review; one checked out by
 * someone else only by an admin.
 */
export const PUT = withTenant(
  { permission: PERMISSIONS.FILE_EDIT, params: ParamsSchema, body: RenameSchema },
  async ({ db, tenantUser, params, body, permissions }) => {
    const { fileId } = params;
    const { name } = body;

    const file = (await loadFile(db, tenantUser, fileId, "edit")) as {
      name: string;
      isFrozen: boolean;
      isCheckedOut: boolean;
      checkedOutById: string | null;
    };

    // Released/Obsolete files are immutable — name is part of the
    // audit trail. Use Revise to drop back to WIP first.
    if (file.isFrozen) throw conflict("Cannot rename a frozen/released file. Revise it first.");

    // Nor while a release of it is under review: the name reviewers approved
    // is the name that should be released.
    const refusal = await fileChangeRefusal(tenantUser.tenantId, fileId, "renamed");
    if (refusal) throw conflict(refusal);

    if (file.isCheckedOut && file.checkedOutById !== tenantUser.id && !permissions.includes("*")) {
      throw new ApiFailure("File is checked out by another user", 423);
    }

    const oldName = file.name;
    const { error } = await db
      .from("files")
      .update({ name, updatedAt: new Date().toISOString() })
      .eq("id", fileId);
    if (error) {
      if (error.code === "23505") throw conflict("A file with this name already exists");
      throw new Error(error.message);
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "file.rename",
      entityType: "file",
      entityId: fileId,
      details: { oldName, newName: name },
    });
    return { success: true };
  }
);
