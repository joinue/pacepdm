import { v4 as uuidv4 } from "uuid";
import { withTenant, conflict, notFound, serverError } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import type { ScopedDb } from "@/lib/tenant-db";
import { z, uuid } from "@/lib/validation";

const Params = z.object({ groupId: uuid });
const MemberSchema = z.object({ userId: uuid });

/**
 * approval_group_members has no tenantId column, so the scoped client passes
 * it through unfiltered and the FK alone won't catch cross-tenant injection.
 * Every handler here loads the group through the scoped client first.
 */
async function loadGroup(db: ScopedDb, groupId: string) {
  const { data: group, error } = await db
    .from("approval_groups")
    .select("id")
    .eq("id", groupId)
    .maybeSingle();
  if (error) throw error;
  if (!group) throw notFound("Group not found");
  return group as { id: string };
}

export const POST = withTenant(
  { permission: PERMISSIONS.ADMIN_SETTINGS, params: Params, body: MemberSchema },
  async ({ db, tenantUser, params, body }) => {
    const { groupId } = params;
    const { userId } = body;

    // Verify both the group and the target user belong to the caller's tenant
    // before wiring them together — otherwise an admin in tenant A could add
    // tenant-B users into tenant A's approver pools (or the reverse).
    await loadGroup(db, groupId);
    const { data: targetUser, error: userError } = await db
      .from("tenant_users")
      .select("id")
      .eq("id", userId)
      .maybeSingle();
    if (userError) throw userError;
    if (!targetUser) throw notFound("User not found");

    // lint-conventions-allow: child-table-direct-query — the group and the
    // user were both just loaded through the scoped client.
    const { error } = await db.from("approval_group_members").insert({
      id: uuidv4(),
      groupId,
      userId,
      createdAt: new Date().toISOString(),
    });

    if (error) {
      if (error.code === "23505") throw conflict("User already in group");
      throw error;
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "approval_group.member_add",
      entityType: "approval_group",
      entityId: groupId,
      details: { memberId: userId },
    });

    return { success: true };
  }
);

export const DELETE = withTenant(
  { permission: PERMISSIONS.ADMIN_SETTINGS, params: Params, body: MemberSchema },
  async ({ db, tenantUser, params, body }) => {
    const { groupId } = params;
    const { userId } = body;

    // Verify the group belongs to the caller's tenant before deleting any
    // membership rows — otherwise an admin could remove members from another
    // tenant's groups.
    await loadGroup(db, groupId);

    // lint-conventions-allow: child-table-direct-query — the group was just
    // loaded through the scoped client.
    const { error: removeError } = await db
      .from("approval_group_members")
      .delete()
      .eq("groupId", groupId)
      .eq("userId", userId);
    if (removeError) {
      throw serverError("Could not remove the member. They are still in the group.", removeError);
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "approval_group.member_remove",
      entityType: "approval_group",
      entityId: groupId,
      details: { memberId: userId },
    });

    return { success: true };
  }
);
