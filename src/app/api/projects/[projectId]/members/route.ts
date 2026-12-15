import { withTenant, badRequest } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { notify, sideEffect } from "@/lib/notifications";
import { MEMBERS_MAX } from "@/lib/projects";
import { assertEligible, loadProject, membersOf, projectLink } from "@/lib/project-store";
import { z, nonEmptyString, uuid } from "@/lib/validation";

/**
 * A card's contributors, set as a whole.
 *
 * The lead is not one of them — it is a column on the card — so a lead sent
 * in the list is dropped rather than stored twice. Only people who can see
 * the board can be added, because adding someone emails them the card's name.
 */

const ParamsSchema = z.object({ projectId: uuid });

const SetSchema = z.object({
  memberIds: z.array(nonEmptyString).max(MEMBERS_MAX),
});

export const PUT = withTenant(
  { permission: PERMISSIONS.PROJECT_EDIT, body: SetSchema, params: ParamsSchema },
  async ({ db, tenantUser, params, body }) => {
    const project = await loadProject(db, tenantUser, params.projectId);
    if (project.archivedAt) {
      throw badRequest("This project is archived. Restore it before changing who is on it.");
    }

    const wanted = [...new Set(body.memberIds)].filter((id) => id !== project.leadId);
    const current = (await membersOf(db, [project.id])).get(project.id) ?? [];
    const added = wanted.filter((id) => !current.includes(id));
    const removed = current.filter((id) => !wanted.includes(id));
    if (added.length === 0 && removed.length === 0) return { memberIds: current };

    // Only the people being added are checked. Someone already on the card
    // who has since lost the permission stays until they are taken off.
    await assertEligible(db, added, "Every contributor");

    if (removed.length > 0) {
      const { error } = await db
        .from("project_members")
        .delete()
        .eq("projectId", project.id)
        .in("tenantUserId", removed);
      if (error) throw new Error(`Could not remove contributors: ${error.message}`);
    }
    if (added.length > 0) {
      const now = new Date().toISOString();
      const { error } = await db
        .from("project_members")
        .insert(
          added.map((tenantUserId) => ({ projectId: project.id, tenantUserId, createdAt: now }))
        );
      if (error) throw new Error(`Could not add contributors: ${error.message}`);

      await sideEffect(
        notify({
          tenantId: tenantUser.tenantId,
          userIds: added,
          title: `Added to ${project.name}`,
          message: `${tenantUser.fullName ?? "Someone"} added you to ${project.name}.`,
          type: "project",
          link: projectLink(project.id),
          refId: project.id,
          actorId: tenantUser.id,
        }),
        `notify new contributors of ${project.id}`
      );
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "project.members",
      entityType: "project",
      entityId: project.id,
      details: { name: project.name, added, removed },
    });

    return { memberIds: wanted };
  }
);
