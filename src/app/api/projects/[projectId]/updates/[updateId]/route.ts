import { withTenant, badRequest, forbidden, notFound } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { UPDATE_FIELD_MAX } from "@/lib/projects";
import { deadlinePassed } from "@/lib/project-reminders";
import { UPDATE_COLUMNS, loadProject, loadSettings } from "@/lib/project-store";
import { z, uuid } from "@/lib/validation";

/**
 * Correcting a weekly update.
 *
 * Its author may fix it until the deadline it counts toward has passed —
 * after that it is what was reported that week, and the weekly digest may
 * already have quoted it. An edit is marked (`editedAt`); an update is never
 * deleted.
 */

const ParamsSchema = z.object({ projectId: uuid, updateId: uuid });

const field = z.string().trim().max(UPDATE_FIELD_MAX, `Keep it to ${UPDATE_FIELD_MAX} characters`);

const EditSchema = z
  .object({
    changed: field.min(1, "Say what changed").optional(),
    next: field.nullable().optional(),
    blockedOrDecision: field.nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "No changes specified" });

export const PATCH = withTenant(
  { permission: PERMISSIONS.PROJECT_EDIT, body: EditSchema, params: ParamsSchema },
  async ({ db, tenantUser, params, body }) => {
    const project = await loadProject(db, tenantUser, params.projectId);

    const { data: existing, error: readError } = await db
      .from("project_updates")
      .select(UPDATE_COLUMNS)
      .eq("id", params.updateId)
      .eq("projectId", project.id)
      .maybeSingle();
    if (readError) throw new Error(`Could not load the update: ${readError.message}`);
    if (!existing) throw notFound("That update does not exist");

    if (existing.authorId !== tenantUser.id) {
      throw forbidden("Only the person who wrote an update can correct it.");
    }
    const { schedule } = await loadSettings(db);
    if (deadlinePassed(existing.dueFor, new Date(), schedule)) {
      throw badRequest(
        "That week's deadline has passed, so this update is now the record. Post a new one instead."
      );
    }

    const updates: Record<string, unknown> = { editedAt: new Date().toISOString() };
    if (body.changed !== undefined) updates.changed = body.changed;
    if (body.next !== undefined) updates.next = body.next?.trim() || null;
    if (body.blockedOrDecision !== undefined) {
      updates.blockedOrDecision = body.blockedOrDecision?.trim() || null;
    }

    const { data: updated, error } = await db
      .from("project_updates")
      .update(updates)
      .eq("id", existing.id)
      .select(UPDATE_COLUMNS)
      .single();
    if (error) throw new Error(`Could not save the correction: ${error.message}`);

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "project.update_edit",
      entityType: "project",
      entityId: project.id,
      details: { name: project.name, updateId: existing.id, dueFor: existing.dueFor },
    });

    return updated;
  }
);
