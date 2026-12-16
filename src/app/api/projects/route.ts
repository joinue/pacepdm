import { v4 as newId } from "uuid";
import { withTenant, serverError } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { notify, sideEffect } from "@/lib/notifications";
import {
  DEFAULT_HEALTH,
  MEMBERS_MAX,
  PROJECT_NAME_MAX,
  isIsoDate,
  isProjectHealth,
  isProjectSourcing,
} from "@/lib/projects";
import { firstDueFor } from "@/lib/project-reminders";
import {
  PROJECT_COLUMNS,
  assertEligible,
  assertLiveItem,
  leadPausesOf,
  listProjects,
  loadSettings,
  membersOf,
  namesOf,
  overdueProjectIds,
  projectLink,
  type ProjectRow,
} from "@/lib/project-store";
import { issueOpenForLinking, linkNewWorkToIssue } from "@/lib/issue-store";
import { z, nonEmptyString, optionalString, uuid } from "@/lib/validation";

/**
 * The project board: every live card, and creating one.
 *
 * A card is a coordination record. It approves nothing, releases nothing and
 * locks nothing (docs/plans/project-board.md, 1.4).
 *
 * Unlike the change log, reading is not open to any session: the board holds
 * unreleased work and early dates, so it needs `project.view`, which the
 * viewer and sales roles do not hold.
 */

const ListQuerySchema = z.object({ archived: z.enum(["0", "1"]).optional() });

/**
 * What a card needs before it can exist: a name, a column, a stage, a lead
 * and a target date. Nothing else is required, and nothing else should
 * become so without the owner deciding it — the card has to take under five
 * minutes a week to keep.
 */
const CreateSchema = z.object({
  name: nonEmptyString.max(PROJECT_NAME_MAX, `Keep the name to ${PROJECT_NAME_MAX} characters`),
  description: optionalString,
  productLineId: uuid,
  stageId: uuid,
  leadId: nonEmptyString,
  targetDate: z.string().refine(isIsoDate, "Use a real date, like 2027-03-15"),
  health: z.string().refine(isProjectHealth, "Not a health the board knows").optional(),
  sourcing: z.string().refine(isProjectSourcing, "Use BUILT or SOURCED").nullable().optional(),
  isAccessory: z.boolean().optional(),
  customerName: optionalString,
  memberIds: z.array(nonEmptyString).max(MEMBERS_MAX).optional(),
  /** The issue this project is being started from. It is linked as the work that answers it. */
  issueId: uuid.optional(),
});

export const GET = withTenant(
  { permission: PERMISSIONS.PROJECT_VIEW, query: ListQuerySchema },
  async ({ db, tenantUser, query }) => {
    const projects = await listProjects(db, tenantUser, {
      includeArchived: query.archived === "1",
    });
    const members = await membersOf(
      db,
      projects.map((project) => project.id)
    );
    const now = new Date();
    const [overdue, pauses] = await Promise.all([
      overdueProjectIds(db, projects, now),
      leadPausesOf(db, projects, now),
    ]);
    const people = await namesOf(db, [
      ...projects.map((project) => project.leadId),
      ...[...members.values()].flat(),
      // A cover is named on the card, so their name has to come with it.
      ...[...pauses.values()].map((pause) => pause.coverId),
    ]);

    return {
      projects: projects.map((project) => ({
        ...project,
        memberIds: members.get(project.id) ?? [],
        // Worked out here rather than on the card, with the rule the reminder
        // job uses, so the board and the emails cannot disagree.
        updateOverdue: overdue.has(project.id),
        leadRemindersPaused: (project.leadId && pauses.get(project.leadId)) || null,
      })),
      people,
    };
  }
);

export const POST = withTenant(
  { permission: PERMISSIONS.PROJECT_EDIT, body: CreateSchema },
  async ({ db, tenantUser, permissions, body, request }) => {
    // Started from an issue: whether it may be linked is settled before
    // anything is created, so a refusal leaves no card behind. The link is
    // written once the card exists, on a replay too.
    const fromIssue = body.issueId
      ? await issueOpenForLinking(db, tenantUser, permissions, body.issueId)
      : null;
    const linked = async (project: { id: string; name: string }) => {
      if (fromIssue) {
        await linkNewWorkToIssue(
          db,
          tenantUser,
          permissions,
          fromIssue,
          { projectId: project.id },
          project.name
        );
      }
    };

    // A retried create returns the card the first attempt made, rather than
    // a second one. src/app/api/boms/route.ts is the reference for both
    // halves: this pre-check, and the 23505 race below.
    const idempotencyKey = request.headers.get("idempotency-key") || null;
    const findByKey = async (): Promise<ProjectRow | null> => {
      const { data, error } = await db
        .from("projects")
        .select(PROJECT_COLUMNS)
        .eq("clientRequestKey", idempotencyKey)
        .maybeSingle();
      if (error) throw new Error(`Could not check for an earlier attempt: ${error.message}`);
      return (data as ProjectRow | null) ?? null;
    };
    if (idempotencyKey) {
      const earlier = await findByKey();
      if (earlier) {
        await linked(earlier);
        const members = await membersOf(db, [earlier.id]);
        return { ...earlier, memberIds: members.get(earlier.id) ?? [] };
      }
    }

    await assertLiveItem(db, "product_lines", body.productLineId, "productLineId");
    await assertLiveItem(db, "project_stages", body.stageId, "stageId");

    // The lead is a column on the card, not a contributor row.
    const memberIds = [...new Set(body.memberIds ?? [])].filter((id) => id !== body.leadId);
    await assertEligible(db, [body.leadId], "The lead");
    await assertEligible(db, memberIds, "Every contributor");

    const { schedule } = await loadSettings(db);
    const now = new Date();
    const stamp = now.toISOString();

    const { data: created, error } = await db
      .from("projects")
      .insert({
        id: newId(),
        name: body.name,
        description: body.description ?? null,
        productLineId: body.productLineId,
        stageId: body.stageId,
        leadId: body.leadId,
        health: body.health ?? DEFAULT_HEALTH,
        sourcing: body.sourcing ?? null,
        isAccessory: body.isAccessory ?? false,
        customerName: body.customerName ?? null,
        targetDate: body.targetDate,
        // The date the card starts reporting with. It moves with the target
        // date until the first weekly update, and is fixed from then on.
        baselineTargetDate: body.targetDate,
        firstDueFor: firstDueFor(now, schedule),
        createdById: tenantUser.id,
        clientRequestKey: idempotencyKey,
        createdAt: stamp,
        updatedAt: stamp,
      })
      .select(PROJECT_COLUMNS)
      .single();
    if (error) {
      if (error.code === "23505" && idempotencyKey) {
        const winner = await findByKey();
        if (winner) {
          await linked(winner);
          const members = await membersOf(db, [winner.id]);
          return { ...winner, memberIds: members.get(winner.id) ?? [] };
        }
      }
      throw new Error(`Could not create ${body.name}: ${error.message}`);
    }
    const project = created as ProjectRow;

    if (memberIds.length > 0) {
      const { error: memberError } = await db.from("project_members").insert(
        memberIds.map((tenantUserId) => ({
          projectId: project.id,
          tenantUserId,
          createdAt: stamp,
        }))
      );
      if (memberError) {
        throw serverError(
          `${project.name} was created, but its contributors could not be saved. ` +
            "Open the card and add them again.",
          memberError
        );
      }
    }

    const who = tenantUser.fullName ?? "Someone";
    await sideEffect(
      notify({
        tenantId: tenantUser.tenantId,
        userIds: [body.leadId],
        title: `You lead ${project.name}`,
        message: `${who} made you the lead of ${project.name}. Its weekly update is yours.`,
        type: "project",
        link: projectLink(project.id),
        refId: project.id,
        actorId: tenantUser.id,
      }),
      `notify the lead of new project ${project.id}`
    );
    if (memberIds.length > 0) {
      await sideEffect(
        notify({
          tenantId: tenantUser.tenantId,
          userIds: memberIds,
          title: `Added to ${project.name}`,
          message: `${who} added you to ${project.name}.`,
          type: "project",
          link: projectLink(project.id),
          refId: project.id,
          actorId: tenantUser.id,
        }),
        `notify the contributors of new project ${project.id}`
      );
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "project.create",
      entityType: "project",
      entityId: project.id,
      details: {
        name: project.name,
        targetDate: project.targetDate,
        leadId: body.leadId,
        contributors: memberIds.length,
      },
    });

    // Last: the card is complete by now, so if this fails the person is told
    // the card exists and only the link is missing.
    await linked(project);

    return { ...project, memberIds };
  }
);
