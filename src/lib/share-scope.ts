import type { SupabaseClient } from "@supabase/supabase-js";
import { folderFilter, getFolderAccessScope, type FolderFilter } from "@/lib/folder-access";
import type { ShareTokenRow } from "@/lib/share-tokens";

/**
 * Which folders a share link may serve files from: the ones its creator can
 * open now.
 *
 * A part or release link served every file in the package, whatever folder
 * it was in, so a link reached files in restricted folders that the person
 * who made it could not open themselves, and nor could anyone else outside
 * those folders (AUD-003 ACL-2). A file link already checked its creator at
 * creation; these are checked at every request instead, because a package
 * changes after the link is made, and so does the creator's access.
 *
 * A creator who has been deactivated or removed, or is not known, holds no
 * grants: the link keeps serving files in unrestricted folders and nothing
 * from restricted ones. A person who has left should not go on publishing a
 * restricted folder through a link they made while they were here.
 */
export async function shareFolderFilter(
  db: SupabaseClient,
  row: Pick<ShareTokenRow, "tenantId" | "createdById">
): Promise<FolderFilter> {
  const creator = row.createdById ? await loadActiveCreator(db, row) : null;
  const scope = await getFolderAccessScope(
    creator ?? { id: "", tenantId: row.tenantId, roleId: "", role: { permissions: [] } }
  );
  return folderFilter(scope);
}

async function loadActiveCreator(
  db: SupabaseClient,
  row: Pick<ShareTokenRow, "tenantId" | "createdById">
) {
  const { data, error } = await db
    .from("tenant_users")
    .select(
      "id, tenantId, roleId, isActive, removedAt, role:roles!tenant_users_roleId_fkey(permissions)"
    )
    .eq("id", row.createdById as string)
    .eq("tenantId", row.tenantId)
    .maybeSingle();
  // A failed read must not widen the link: treat it as a creator with no
  // grants, which serves only what is unrestricted.
  if (error || !data) return null;
  const member = data as unknown as {
    id: string;
    tenantId: string;
    roleId: string;
    isActive: boolean;
    removedAt: string | null;
    role: { permissions: unknown } | null;
  };
  if (!member.isActive || member.removedAt) return null;
  return {
    id: member.id,
    tenantId: member.tenantId,
    roleId: member.roleId,
    role: { permissions: member.role?.permissions ?? [] },
  };
}
