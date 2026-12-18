import { withTenant, conflict, notFound, serverError } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { fieldChanges } from "@/lib/audit-changes";
import { z, optionalString, uuid } from "@/lib/validation";

const Params = z.object({ groupId: uuid });

const UpdateGroupSchema = z
  .object({
    name: z.string().trim().min(1).optional(),
    description: optionalString,
    isActive: z.boolean().optional(),
  })
  .refine((v) => v.name !== undefined || v.description !== undefined || v.isActive !== undefined, {
    message: "At least one field is required",
  });

/**
 * Soft vs. hard delete: a group is an audit-trail anchor. If anything
 * still references it (a workflow step, a historical decision), the
 * group is archived (`isActive = false`) so the linkage stays
 * resolvable. Only never-used groups are removed outright.
 */
export const DELETE = withTenant(
  { permission: PERMISSIONS.ADMIN_SETTINGS, params: Params },
  async ({ db, tenantUser, params }) => {
    const { groupId } = params;

    const { data: group, error: loadError } = await db
      .from("approval_groups")
      .select("id, name")
      .eq("id", groupId)
      .maybeSingle();
    if (loadError) throw loadError;
    if (!group) throw notFound();

    const [steps, decisions] = await Promise.all([
      // lint-conventions-allow: child-table-direct-query — the group was just
      // loaded through the scoped client.
      db
        .from("approval_workflow_steps")
        .select("*", { count: "exact", head: true })
        .eq("groupId", groupId),
      // lint-conventions-allow: child-table-direct-query — the group was just
      // loaded through the scoped client.
      db
        .from("approval_decisions")
        .select("*", { count: "exact", head: true })
        .eq("groupId", groupId),
    ]);
    // A failed count read as zero would hard-delete a group still in use.
    if (steps.error) throw steps.error;
    if (decisions.error) throw decisions.error;
    const stepRefs = steps.count ?? 0;
    const decisionRefs = decisions.count ?? 0;

    if (stepRefs > 0 || decisionRefs > 0) {
      // Archive — preserves audit trail, removes from group pickers. Refuse
      // before the audit row: a discarded failure here writes an
      // `approval_group.archive` entry for a group still offered in every
      // picker.
      const { error: archiveError } = await db
        .from("approval_groups")
        .update({ isActive: false, updatedAt: new Date().toISOString() })
        .eq("id", groupId);
      if (archiveError) {
        throw serverError("Could not archive the group. Nothing was changed.", archiveError);
      }

      await logAudit({
        tenantId: tenantUser.tenantId,
        userId: tenantUser.id,
        action: "approval_group.archive",
        entityType: "approval_group",
        entityId: groupId,
        details: { name: group.name, stepRefs, decisionRefs },
      });

      return {
        success: true,
        archived: true,
        message: `Group archived. It is still referenced by ${stepRefs} workflow step(s) and ${decisionRefs} historical decision(s).`,
      };
    }

    // Pristine — safe to remove. Both deletes are checked: the group row is
    // referenced by workflow steps and historical decisions, so a stale
    // reference the counts above missed surfaces here as a RESTRICT violation
    // rather than a success message and an audit row for a group still present.
    // lint-conventions-allow: child-table-direct-query — the group was just
    // loaded through the scoped client.
    const { error: membersError } = await db
      .from("approval_group_members")
      .delete()
      .eq("groupId", groupId);
    if (membersError) {
      throw serverError("Could not remove the group's members. Nothing was deleted.", membersError);
    }

    const { error: groupError } = await db.from("approval_groups").delete().eq("id", groupId);
    if (groupError) {
      if (groupError.code === "23503") {
        throw conflict(
          "This group is still referenced by a workflow step or a past decision, so it was not deleted. Its members were removed. Archive it instead."
        );
      }
      throw serverError(
        "Could not delete the group. Its members were removed; the group itself is still there.",
        groupError
      );
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "approval_group.delete",
      entityType: "approval_group",
      entityId: groupId,
      details: { name: group.name },
    });

    return { success: true, archived: false };
  }
);

/** Edit group fields, including archive (isActive=false) and restore (isActive=true). */
export const PATCH = withTenant(
  { permission: PERMISSIONS.ADMIN_SETTINGS, params: Params, body: UpdateGroupSchema },
  async ({ db, tenantUser, params, body }) => {
    const { groupId } = params;

    // What it was, for the audit row's before and after.
    const { data: before, error: loadError } = await db
      .from("approval_groups")
      .select("name, description, isActive")
      .eq("id", groupId)
      .maybeSingle();
    if (loadError) throw loadError;
    if (!before) throw notFound();

    const updates: Record<string, unknown> = { updatedAt: new Date().toISOString() };
    if (body.name !== undefined) updates.name = body.name;
    if (body.description !== undefined) updates.description = body.description;
    if (body.isActive !== undefined) updates.isActive = body.isActive;

    const { data, error } = await db
      .from("approval_groups")
      .update(updates)
      .eq("id", groupId)
      .select()
      .maybeSingle();

    if (error) {
      if (error.code === "23505") throw conflict("A group with this name already exists");
      throw error;
    }
    if (!data) throw notFound();

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: body.isActive === true ? "approval_group.restore" : "approval_group.update",
      entityType: "approval_group",
      entityId: groupId,
      details: {
        name: data.name,
        changes: fieldChanges(before, updates, ["name", "description", "isActive"]),
      },
    });

    return data;
  }
);
