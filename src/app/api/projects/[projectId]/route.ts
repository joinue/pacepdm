import { withTenant, badRequest } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { tellIssueOwners } from "@/lib/issue-store";
import { log } from "@/lib/log";
import { notify, sideEffect } from "@/lib/notifications";
import {
  PROJECT_NAME_MAX,
  isIsoDate,
  isProjectHealth,
  isProjectSourcing,
  type ProjectHealth,
} from "@/lib/projects";
import { deadlinePassed } from "@/lib/project-reminders";
import {
  CHANGE_COLUMNS,
  UPDATE_COLUMNS,
  assertEligible,
  assertLiveItem,
  changeTargetDate,
  loadProject,
  loadSettings,
  membersOf,
  namesOf,
  projectLink,
  restartReporting,
  setHealth,
  updateProject,
} from "@/lib/project-store";
import { z, nonEmptyString, optionalString, uuid } from "@/lib/validation";

/**
 * One card: what the drawer shows, editing it, and archiving it.
 *
 * Stage is not changed here — it carries an approver, so it has a route of
 * its own (`./stage`). Health and target date are, but only through the
 * functions in lib/project-store.ts that write the card's history and send
 * the alert a slip or a block owes.
 */

const ParamsSchema = z.object({ projectId: uuid });

const EditSchema = z
  .object({
    name: nonEmptyString
      .max(PROJECT_NAME_MAX, `Keep the name to ${PROJECT_NAME_MAX} characters`)
      .optional(),
    description: optionalString,
    productLineId: uuid.optional(),
    leadId: nonEmptyString.optional(),
    health: z.string().refine(isProjectHealth, "Not a health the board knows").optional(),
    sourcing: z.string().refine(isProjectSourcing, "Use BUILT or SOURCED").nullable().optional(),
    isAccessory: z.boolean().optional(),
    customerName: optionalString,
    targetDate: z.string().refine(isIsoDate, "Use a real date, like 2027-03-15").optional(),
    /** The one line a target-date change must carry once the card is reporting. */
    reason: z.string().nullable().optional(),
    /** `false` restores an archived card. Archiving is DELETE. */
    archived: z.literal(false).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "No changes specified" });

export const GET = withTenant(
  { permission: PERMISSIONS.PROJECT_VIEW, params: ParamsSchema },
  async ({ db, tenantUser, params }) => {
    const project = await loadProject(db, tenantUser, params.projectId);

    const [members, updates, changes, settings] = await Promise.all([
      membersOf(db, [project.id]),
      db
        .from("project_updates")
        .select(UPDATE_COLUMNS)
        .eq("projectId", project.id)
        .order("createdAt", { ascending: false })
        .limit(20),
      db
        .from("project_changes")
        .select(CHANGE_COLUMNS)
        .eq("projectId", project.id)
        .order("createdAt", { ascending: false })
        .limit(50),
      loadSettings(db),
    ]);
    if (updates.error) throw new Error(`Could not load the updates: ${updates.error.message}`);
    if (changes.error) throw new Error(`Could not load the history: ${changes.error.message}`);

    const memberIds = members.get(project.id) ?? [];
    const updateRows = (updates.data ?? []) as Array<{ authorId: string | null; dueFor: string }>;
    const changeRows = (changes.data ?? []) as Array<{
      changedById: string | null;
      approvedById: string | null;
    }>;

    const people = await namesOf(db, [
      project.leadId,
      project.createdById,
      ...memberIds,
      ...updateRows.map((update) => update.authorId),
      ...changeRows.flatMap((change) => [change.changedById, change.approvedById]),
    ]);

    // Which updates the caller may still correct: their own, before the
    // deadline they count toward. The PATCH route enforces the same rule; this
    // only decides where the drawer offers the button.
    const now = new Date();
    const updatesOut = updateRows.map((update) => ({
      ...update,
      correctable:
        update.authorId === tenantUser.id && !deadlinePassed(update.dueFor, now, settings.schedule),
    }));

    return { project: { ...project, memberIds }, updates: updatesOut, changes: changeRows, people };
  }
);

export const PATCH = withTenant(
  { permission: PERMISSIONS.PROJECT_EDIT, body: EditSchema, params: ParamsSchema },
  async ({ db, tenantUser, params, body }) => {
    let project = await loadProject(db, tenantUser, params.projectId);

    const restoring = body.archived === false && project.archivedAt !== null;
    if (project.archivedAt && !restoring) {
      throw badRequest("This project is archived. Restore it before changing it.");
    }

    const plain: Record<string, unknown> = {};
    if (restoring) {
      // Back on the board, it starts reporting again with a new card's grace.
      plain.archivedAt = null;
      plain.firstDueFor = await restartReporting(db);
    }
    if (body.name !== undefined) plain.name = body.name;
    if (body.description !== undefined) plain.description = body.description;
    if (body.customerName !== undefined) plain.customerName = body.customerName;
    if (body.isAccessory !== undefined) plain.isAccessory = body.isAccessory;
    if (body.sourcing !== undefined) plain.sourcing = body.sourcing;
    if (body.productLineId !== undefined && body.productLineId !== project.productLineId) {
      await assertLiveItem(db, "product_lines", body.productLineId, "productLineId");
      plain.productLineId = body.productLineId;
    }

    const newLeadId =
      body.leadId !== undefined && body.leadId !== project.leadId ? body.leadId : null;
    if (newLeadId) {
      await assertEligible(db, [newLeadId], "The lead");
      plain.leadId = newLeadId;
    }

    const changed = Object.keys(plain);
    if (changed.length > 0) project = await updateProject(db, project, plain);

    if (newLeadId) {
      // The lead is a column on the card, so a contributor who takes it over
      // stops being a contributor.
      const { error } = await db
        .from("project_members")
        .delete()
        .eq("projectId", project.id)
        .eq("tenantUserId", newLeadId);
      if (error) {
        log.error("could not drop the new lead's contributor row", error, {
          tenantId: tenantUser.tenantId,
          userId: tenantUser.id,
          route: "PATCH /api/projects/[projectId]",
          projectId: project.id,
        });
      }

      await sideEffect(
        notify({
          tenantId: tenantUser.tenantId,
          userIds: [newLeadId],
          title: `You now lead ${project.name}`,
          message:
            `${tenantUser.fullName ?? "Someone"} made you the lead of ${project.name}. ` +
            `Its weekly update is yours.`,
          type: "project",
          link: projectLink(project.id),
          refId: project.id,
          actorId: tenantUser.id,
        }),
        `notify the new lead of ${project.id}`
      );
    }

    if (changed.length > 0) {
      await logAudit({
        tenantId: tenantUser.tenantId,
        userId: tenantUser.id,
        action: restoring ? "project.restore" : "project.edit",
        entityType: "project",
        entityId: project.id,
        details: { name: project.name, changed },
      });
    }

    // Each of these writes its own history and audit row, and sends the
    // alert a blocked card or a slipped date owes.
    if (body.health !== undefined) {
      project = await setHealth(db, tenantUser, project, body.health as ProjectHealth);
    }
    if (body.targetDate !== undefined) {
      project = await changeTargetDate(db, tenantUser, project, body.targetDate, body.reason);
    }

    return project;
  }
);

/** Archive. Nothing on the board is ever deleted; an archived card can be restored. */
export const DELETE = withTenant(
  { permission: PERMISSIONS.PROJECT_EDIT, params: ParamsSchema },
  async ({ db, tenantUser, params }) => {
    const project = await loadProject(db, tenantUser, params.projectId);
    if (project.archivedAt) return;

    await updateProject(db, project, { archivedAt: new Date().toISOString() });
    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "project.archive",
      entityType: "project",
      entityId: project.id,
      details: { name: project.name },
    });

    // An issue this project answered now has no work behind it. The project
    // is not named: whoever manages issues may not be able to see the board.
    await sideEffect(
      tellIssueOwners({
        tenantId: tenantUser.tenantId,
        actorId: tenantUser.id,
        target: { projectId: project.id },
        outcome: "stopped",
        what: "The linked project was archived",
      }),
      `tell issue owners that project ${project.id} was archived`
    );
  }
);
