import { v4 as newId } from "uuid";
import { withTenant, badRequest } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { UPDATE_FIELD_MAX, isIsoDate, isProjectHealth, type ProjectHealth } from "@/lib/projects";
import { deadlineAtOrAfter } from "@/lib/project-reminders";
import {
  UPDATE_COLUMNS,
  changeTargetDate,
  loadProject,
  loadSettings,
  setHealth,
  updateProject,
} from "@/lib/project-store";
import { z, uuid } from "@/lib/validation";

/**
 * The weekly update — the thing that replaces a status email.
 *
 * Three short fields: what changed, what happens next, and what is blocking
 * it or what decision is needed. Health and target date ride on the same form
 * so the lead answers everything in one place, in under five minutes.
 *
 * "No change" is a valid update. A missing one is not: whether a week was met
 * is worked out from the rows here (`dueFor`), never from what was emailed.
 *
 * Anyone who can edit the board may post one. The lead is the person
 * reminded, but a cover posts for an absent lead and a lead writes up a
 * contributor's work, and the update counts whoever wrote it.
 *
 * There is no DELETE, on purpose. An update is a record of what was reported.
 */

const ParamsSchema = z.object({ projectId: uuid });

const field = z.string().trim().max(UPDATE_FIELD_MAX, `Keep it to ${UPDATE_FIELD_MAX} characters`);

const PostSchema = z.object({
  changed: field.optional(),
  next: field.nullable().optional(),
  blockedOrDecision: field.nullable().optional(),
  /** The "No change" button: counts as this week's update, with a few words if wanted. */
  noChange: z.boolean().optional(),
  health: z.string().refine(isProjectHealth, "Not a health the board knows").optional(),
  targetDate: z.string().refine(isIsoDate, "Use a real date, like 2027-03-15").optional(),
  reason: z.string().nullable().optional(),
});

export const GET = withTenant(
  { permission: PERMISSIONS.PROJECT_VIEW, params: ParamsSchema },
  async ({ db, tenantUser, params }) => {
    const project = await loadProject(db, tenantUser, params.projectId);
    const { data, error } = await db
      .from("project_updates")
      .select(UPDATE_COLUMNS)
      .eq("projectId", project.id)
      .order("createdAt", { ascending: false })
      .limit(100);
    if (error) throw new Error(`Could not load the updates: ${error.message}`);
    return { updates: data ?? [] };
  }
);

export const POST = withTenant(
  { permission: PERMISSIONS.PROJECT_EDIT, body: PostSchema, params: ParamsSchema },
  async ({ db, tenantUser, params, body }) => {
    let project = await loadProject(db, tenantUser, params.projectId);
    if (project.archivedAt) {
      throw badRequest("This project is archived. Restore it before posting an update.");
    }

    const noChange = body.noChange === true;
    const changed = (body.changed ?? "").trim() || (noChange ? "No change" : "");
    if (!changed) {
      throw badRequest("Say what changed this week, or choose No change.", { field: "changed" });
    }

    // Before the update is written, so that a date corrected on a card's very
    // first update is still a correction (the baseline is fixed from the
    // first update on, not during it).
    if (body.targetDate !== undefined) {
      project = await changeTargetDate(db, tenantUser, project, body.targetDate, body.reason);
    }
    if (body.health !== undefined) {
      project = await setHealth(db, tenantUser, project, body.health as ProjectHealth);
    }

    const now = new Date();
    const { schedule } = await loadSettings(db);
    const { data: update, error } = await db
      .from("project_updates")
      .insert({
        id: newId(),
        projectId: project.id,
        authorId: tenantUser.id,
        // The next deadline at or after now. A late update therefore counts
        // toward the coming deadline, and the one it missed stays missed.
        dueFor: deadlineAtOrAfter(now, schedule),
        health: project.health,
        changed,
        next: body.next?.trim() || null,
        blockedOrDecision: body.blockedOrDecision?.trim() || null,
        noChange,
        createdAt: now.toISOString(),
      })
      .select(UPDATE_COLUMNS)
      .single();
    if (error) throw new Error(`Could not save the update: ${error.message}`);

    project = await updateProject(db, project, { lastUpdateAt: now.toISOString() });

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "project.update",
      entityType: "project",
      entityId: project.id,
      details: { name: project.name, dueFor: update.dueFor, noChange, health: project.health },
    });

    return { update, project };
  }
);
