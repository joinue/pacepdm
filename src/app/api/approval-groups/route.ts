import { v4 as uuidv4 } from "uuid";
import { withTenant, conflict } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { selectAllIn } from "@/lib/paged-query";
import { z, nonEmptyString, optionalString } from "@/lib/validation";

const CreateGroupSchema = z.object({
  name: nonEmptyString,
  description: optionalString,
});

const ListQuerySchema = z.object({
  activeOnly: z.string().optional(),
});

type GroupRow = { id: string } & Record<string, unknown>;
type MemberRow = { groupId: string } & Record<string, unknown>;

/**
 * Every approval group in the tenant, each with its members and how many
 * workflow steps use it.
 *
 * Read is gated the same as write (POST below). Both consumers — the
 * approval-groups admin page and the workflow editor's group picker — already
 * require ADMIN_SETTINGS, and the response carries every group's membership,
 * which is a roster of who approves what.
 */
export const GET = withTenant(
  { permission: PERMISSIONS.ADMIN_SETTINGS, query: ListQuerySchema },
  async ({ db, query }) => {
    // The workflow editor's group picker passes activeOnly=true so archived
    // groups can't be wired into new workflow steps. The approval-groups admin
    // page omits the flag to show everything.
    const activeOnly = query.activeOnly === "true";

    let groupsQuery = db.from("approval_groups").select("*").order("name").limit(200);
    if (activeOnly) groupsQuery = groupsQuery.eq("isActive", true);

    const { data, error } = await groupsQuery;
    if (error) throw error;
    const groups = (data ?? []) as GroupRow[];
    if (groups.length === 0) return [];

    const groupIds = groups.map((g) => g.id);

    // Members and usage (the number of workflow steps that reference the
    // group), read for every group at once rather than two queries per group.
    // The admin UI uses usageCount to tell archive (referenced) from delete
    // (pristine) before the user clicks.
    const [members, steps] = await Promise.all([
      selectAllIn<MemberRow>(groupIds, (chunk, from, to) =>
        // lint-conventions-allow: child-table-direct-query — keyed on group
        // ids just read through the scoped client.
        db
          .from("approval_group_members")
          .select("*, user:tenant_users!approval_group_members_userId_fkey(id, fullName, email)")
          .in("groupId", chunk)
          .order("id")
          .range(from, to)
      ),
      selectAllIn<{ groupId: string }>(groupIds, (chunk, from, to) =>
        // lint-conventions-allow: child-table-direct-query — keyed on group
        // ids just read through the scoped client.
        db
          .from("approval_workflow_steps")
          .select("id, groupId")
          .in("groupId", chunk)
          .order("id")
          .range(from, to)
      ),
    ]);

    const membersByGroup = new Map<string, MemberRow[]>();
    for (const m of members) {
      const list = membersByGroup.get(m.groupId) ?? [];
      list.push(m);
      membersByGroup.set(m.groupId, list);
    }
    const usageByGroup = new Map<string, number>();
    for (const s of steps) usageByGroup.set(s.groupId, (usageByGroup.get(s.groupId) ?? 0) + 1);

    return groups.map((group) => ({
      ...group,
      members: membersByGroup.get(group.id) ?? [],
      usageCount: usageByGroup.get(group.id) ?? 0,
    }));
  }
);

export const POST = withTenant(
  { permission: PERMISSIONS.ADMIN_SETTINGS, body: CreateGroupSchema },
  async ({ db, tenantUser, body }) => {
    const { name, description } = body;
    const now = new Date().toISOString();

    const { data: group, error } = await db
      .from("approval_groups")
      .insert({
        id: uuidv4(),
        name,
        description: description ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .select()
      .single();

    if (error) {
      if (error.code === "23505") throw conflict("A group with this name already exists");
      throw error;
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "approval_group.create",
      entityType: "approval_group",
      entityId: group.id,
      details: { name },
    });

    return { ...group, members: [] };
  }
);
