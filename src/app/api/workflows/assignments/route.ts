import { conflict, notFound, serverError, withTenant } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { ECO_STATUSES_AWAITING_APPROVAL } from "@/lib/status-flows";
import { v4 as uuid } from "uuid";
import { logAudit } from "@/lib/audit";
import { z, uuid as uuidSchema } from "@/lib/validation";

/**
 * An assignment wires a workflow to exactly one trigger: a lifecycle
 * transition, or an ECO reaching a status that awaits approval. The engine
 * looks an assignment up by one or the other (`findWorkflowForTrigger`), so a
 * row with neither, both, or an ECO status it never asks about would never
 * fire.
 */
const CreateAssignmentSchema = z
  .object({
    workflowId: uuidSchema,
    transitionId: uuidSchema.nullable().optional(),
    ecoTrigger: z.enum(ECO_STATUSES_AWAITING_APPROVAL).nullable().optional(),
  })
  .refine((v) => !v.transitionId !== !v.ecoTrigger, {
    message: "Choose either a transition or an ECO trigger",
  });

const DeleteAssignmentSchema = z.object({ assignmentId: uuidSchema });

/** POST /api/workflows/assignments: wire a workflow to a transition or ECO trigger. */
export const POST = withTenant(
  { permission: PERMISSIONS.ADMIN_SETTINGS, body: CreateAssignmentSchema },
  async ({ db, tenantUser, body }) => {
    const { workflowId } = body;
    const transitionId = body.transitionId ?? null;
    const ecoTrigger = body.ecoTrigger ?? null;

    // Tenant scoping: the assignment row carries the caller's tenantId,
    // but the rows it references (workflows, transitions) don't get
    // checked by the FK. Without these guards, an admin in tenant A
    // could create an assignment that points at tenant B's workflow or
    // transition — corrupting the workflow lookup for either tenant.
    const { data: workflow, error: workflowError } = await db
      .from("approval_workflows")
      .select("id")
      .eq("id", workflowId)
      .maybeSingle();
    if (workflowError) throw workflowError;
    if (!workflow) throw notFound("Workflow not found");

    if (transitionId) {
      // Transitions have no tenantId; their lifecycle does. Read the
      // transition's lifecycle id, then resolve that lifecycle through the
      // scoped client.
      // lint-conventions-allow: child-table-direct-query — only the parent
      // id is read here, and it is checked against the scoped lifecycles
      // table before anything is linked.
      const { data: transition, error: transitionError } = await db
        .from("lifecycle_transitions")
        .select("id, lifecycleId")
        .eq("id", transitionId)
        .maybeSingle();
      if (transitionError) throw transitionError;
      const { data: lifecycle, error: lifecycleError } = transition
        ? await db.from("lifecycles").select("id").eq("id", transition.lifecycleId).maybeSingle()
        : { data: null, error: null };
      if (lifecycleError) throw lifecycleError;
      if (!transition || !lifecycle) throw notFound("Transition not found");
    }

    // One workflow per trigger. The engine reads one assignment per trigger
    // (`limit(1)`), so a second would make which workflow governs it
    // arbitrary.
    const existingQuery = db.from("approval_workflow_assignments").select("id");
    const { data: existing, error: existingError } = await (
      transitionId
        ? existingQuery.eq("transitionId", transitionId)
        : existingQuery.eq("ecoTrigger", ecoTrigger)
    ).limit(1);
    if (existingError) throw existingError;
    if (existing && existing.length > 0) {
      throw conflict(
        transitionId
          ? "That transition already has a workflow. Remove its assignment first."
          : "That ECO trigger already has a workflow. Remove its assignment first."
      );
    }

    const { data, error } = await db
      .from("approval_workflow_assignments")
      .insert({
        id: uuid(),
        workflowId: workflow.id,
        transitionId,
        ecoTrigger,
        createdAt: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "workflow_assignment.create",
      entityType: "workflow_assignment",
      entityId: data.id,
      details: { workflowId, transitionId, ecoTrigger },
    });

    return data;
  }
);

/** DELETE /api/workflows/assignments: unwire an assignment. */
export const DELETE = withTenant(
  { permission: PERMISSIONS.ADMIN_SETTINGS, body: DeleteAssignmentSchema },
  async ({ db, tenantUser, body: { assignmentId } }) => {
    // A delete that matched nothing used to answer success and write an
    // audit row for an assignment that never existed here.
    const { data: assignment, error: readError } = await db
      .from("approval_workflow_assignments")
      .select("id")
      .eq("id", assignmentId)
      .maybeSingle();
    if (readError) throw readError;
    if (!assignment) throw notFound("Assignment not found");

    const { error: deleteError } = await db
      .from("approval_workflow_assignments")
      .delete()
      .eq("id", assignment.id);
    if (deleteError) {
      throw serverError("Could not delete the assignment. Nothing was changed.", deleteError);
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "workflow_assignment.delete",
      entityType: "workflow_assignment",
      entityId: assignment.id,
    });

    return { success: true };
  }
);
