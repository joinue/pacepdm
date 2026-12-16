import { withTenant, badRequest, conflict } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { z, nonEmptyString, uuid } from "@/lib/validation";
import { loadFolder } from "@/lib/folder-access-guards";
import { isMissingFunctionError } from "@/lib/folder-access";
import { getFolderAncestors } from "@/lib/folder-ancestors";
import { VAULT_ROOT_NAME } from "@/components/vault/vault-location";

const ParamsSchema = z.object({ folderId: uuid });
const RenameFolderSchema = z.object({ name: nonEmptyString });

type AncestorRow = { id: string; name: string; parentId: string | null; depth: number };

/**
 * GET — the folder with its ancestor chain, for breadcrumb hydration on a
 * deep link. `folder_ancestors` (migration 070) walks up the tree in one
 * query. Until that migration is applied the function does not exist, and
 * this falls back to `getFolderAncestors`, the per-level walk the vault page
 * itself uses, rather than failing every deep link.
 */
export const GET = withTenant({ params: ParamsSchema }, async ({ db, tenantUser, params }) => {
  const folder = await loadFolder(db, tenantUser, params.folderId, "view", {
    select: "id, name, parentId, path",
  });

  const { data: chain, error } = await db.rpc("folder_ancestors", {
    p_tenant_id: db.tenantId,
    p_folder_id: params.folderId,
  });
  if (error) {
    if (!isMissingFunctionError(error)) throw new Error(error.message);
    console.warn(
      "[folders] folder_ancestors RPC missing — walking per level. Apply migration 070."
    );
    const trail = await getFolderAncestors(
      db.unscoped("getFolderAncestors filters every step by the tenantId passed in"),
      db.tenantId,
      params.folderId
    );
    return { ...folder, ancestors: trail?.ancestors ?? [] };
  }

  // Root first, the folder itself last. The root shows as "Vault": it is the
  // vault, not a folder inside it.
  const ancestors = ((chain ?? []) as AncestorRow[]).map((row) => ({
    id: row.id,
    name: row.parentId ? row.name : VAULT_ROOT_NAME,
  }));

  return { ...folder, ancestors };
});

export const PUT = withTenant(
  { permission: PERMISSIONS.FOLDER_EDIT, params: ParamsSchema, body: RenameFolderSchema },
  async ({ db, tenantUser, params, body }) => {
    const folder = await loadFolder(db, tenantUser, params.folderId, "edit");
    if (!folder.parentId) throw badRequest("Cannot rename root folder");

    // Rewrites this folder's own path only. Descendants keep the old name in
    // theirs — a known gap tracked in the hardening plan; nothing that walks
    // the tree relies on `path` any more, but search and the trash still
    // display it.
    const parentPath = folder.path.substring(0, folder.path.lastIndexOf(folder.name));
    const { error } = await db
      .from("folders")
      .update({
        name: body.name,
        path: parentPath + body.name,
        updatedAt: new Date().toISOString(),
      })
      .eq("id", params.folderId);

    if (error) {
      if (error.code === "23505") throw conflict("A folder with this name already exists");
      throw new Error(error.message);
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "folder.rename",
      entityType: "folder",
      entityId: params.folderId,
      details: { oldName: folder.name, newName: body.name },
    });

    return { success: true };
  }
);

export const DELETE = withTenant(
  { permission: PERMISSIONS.FOLDER_DELETE, params: ParamsSchema },
  async ({ db, tenantUser, params }) => {
    const folder = await loadFolder(db, tenantUser, params.folderId, "edit");
    if (!folder.parentId) throw badRequest("Cannot delete root folder");

    // Check for contents.
    //
    // Counted WITHOUT the `deletedAt IS NULL` filter this used to carry.
    // `files_folderId_fkey` is ON DELETE RESTRICT, so a trashed file still
    // pins its folder — the folder looked empty to this check, Postgres
    // refused the delete, and (see below) the route reported success anyway.
    const [{ count: liveFileCount }, { count: allFileCount }, { count: childCount }] =
      await Promise.all([
        db
          .from("files")
          .select("*", { count: "exact", head: true })
          .eq("folderId", params.folderId)
          .is("deletedAt", null),
        db
          .from("files")
          .select("*", { count: "exact", head: true })
          .eq("folderId", params.folderId),
        db
          .from("folders")
          .select("*", { count: "exact", head: true })
          .eq("parentId", params.folderId),
      ]);

    if ((liveFileCount ?? 0) > 0 || (childCount ?? 0) > 0) {
      throw conflict("Folder is not empty. Move or delete contents first.");
    }

    const trashedCount = (allFileCount ?? 0) - (liveFileCount ?? 0);
    if (trashedCount > 0) {
      throw conflict(
        `This folder still holds ${trashedCount} deleted file${trashedCount === 1 ? "" : "s"} ` +
          `in the trash. Restore or permanently remove ${trashedCount === 1 ? "it" : "them"} ` +
          `before deleting the folder.`
      );
    }

    // The error was previously discarded. A RESTRICT violation therefore
    // returned success to the caller AND wrote an audit row recording a
    // deletion that never happened — the audit log is what the compliance
    // story rests on, so a false entry in it is worse than the failure.
    const { error } = await db.from("folders").delete().eq("id", params.folderId);
    if (error) throw conflict(`Could not delete folder: ${error.message}`);

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "folder.delete",
      entityType: "folder",
      entityId: params.folderId,
      details: { name: folder.name, path: folder.path },
    });

    return { success: true };
  }
);
