import {
  badRequest,
  conflict,
  notFound,
  serverError,
  withTenant,
  type TenantUser,
} from "@/lib/api-route";
import type { ScopedDb } from "@/lib/tenant-db";
import { PERMISSIONS } from "@/lib/permissions";
import { v4 as uuid } from "uuid";
import { logAudit } from "@/lib/audit";
import { z, uuid as uuidSchema } from "@/lib/validation";

const Params = z.object({ workflowId: uuidSchema });

const AddStepSchema = z.object({
  groupId: uuidSchema,
  stepOrder: z.number().int().positive().optional(),
  approvalMode: z.enum(["ANY", "ALL", "MAJORITY"]).optional(),
  signatureLabel: z.string().optional(),
  deadlineHours: z.number().positive().nullable().optional(),
});

const RemoveStepSchema = z.object({ stepId: uuidSchema });

/**
 * The workflow, through the scoped client. Steps have no tenantId of their
 * own; they inherit it from the workflow, so every step query below is keyed
 * on a workflow id that has passed through here first.
 */
async function loadWorkflow(db: ScopedDb, workflowId: string): Promise<{ id: string }> {
  const { data, error } = await db
    .from("approval_workflows")
    .select("id")
    .eq("id", workflowId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw notFound("Workflow not found");
  return data;
}

/**
 * Request statuses still walking this workflow's steps. A REWORK request is
 * resubmitted onto the decisions it already has, each tied to its step.
 */
const IN_FLIGHT_STATUSES = ["PENDING", "REWORK"];

/**
 * Refuse to change a workflow's steps while a request is on it.
 *
 * A request walks the steps by their order, and its decisions point at them.
 * Removing a step cleared that link on the decisions (`ON DELETE SET NULL`),
 * so the request could stall or skip a sign-off, and a resubmitted rework
 * failed on the missing step. Adding one changed the rules partway through:
 * a request near its end gained a sign-off it was not started with. Changes
 * wait until the requests on the workflow are decided or recalled.
 */
async function refuseWhileInFlight(db: ScopedDb, workflowId: string) {
  const { count, error } = await db
    .from("approval_requests")
    .select("id", { count: "exact", head: true })
    .eq("workflowId", workflowId)
    .in("status", IN_FLIGHT_STATUSES);
  if (error) {
    throw serverError(
      "Could not check for approvals on this workflow. Nothing was changed.",
      error
    );
  }
  if (count && count > 0) {
    throw conflict(
      `${count} approval request${count === 1 ? " is" : "s are"} in progress on this workflow, so its steps cannot change until ${count === 1 ? "it is" : "they are"} decided or recalled. To use different steps now, create a new workflow.`
    );
  }
}

async function audit(
  tenantUser: TenantUser,
  action: string,
  stepId: string,
  details: Record<string, string>
) {
  await logAudit({
    tenantId: tenantUser.tenantId,
    userId: tenantUser.id,
    action,
    entityType: "workflow_step",
    entityId: stepId,
    details,
  });
}

/** POST /api/workflows/[workflowId]/steps: append an approval step. */
export const POST = withTenant(
  { permission: PERMISSIONS.ADMIN_SETTINGS, params: Params, body: AddStepSchema },
  async ({ db, tenantUser, params: { workflowId }, body }) => {
    // The group is tenant-scoped too: without the scoped read an admin could
    // wire another tenant's group into this workflow and route approvals to
    // people in another org.
    const [workflow, { data: group, error: groupError }] = await Promise.all([
      loadWorkflow(db, workflowId),
      db
        .from("approval_groups")
        .select("id, isActive")
        .eq("id", body.groupId)
        .maybeSingle() as Promise<{
        data: { id: string; isActive: boolean } | null;
        error: unknown;
      }>,
    ]);
    if (groupError) throw groupError;
    if (!group) throw notFound("Group not found");
    if (!group.isActive) throw badRequest("Cannot add an archived group to a workflow");
    await refuseWhileInFlight(db, workflow.id);

    // Next step order.
    // lint-conventions-allow: child-table-direct-query — keyed on a workflow
    // id loaded through the scoped client above.
    const { data: existing, error: orderError } = await db
      .from("approval_workflow_steps")
      .select("stepOrder")
      .eq("workflowId", workflow.id)
      .order("stepOrder", { ascending: false })
      .limit(1);
    if (orderError) throw orderError;

    const nextOrder = (existing && existing.length > 0 ? existing[0].stepOrder : 0) + 1;

    // lint-conventions-allow: child-table-direct-query — the workflow was
    // loaded through the scoped client, and the group checked the same way.
    const { data: step, error } = await db
      .from("approval_workflow_steps")
      .insert({
        id: uuid(),
        workflowId: workflow.id,
        groupId: group.id,
        stepOrder: body.stepOrder ?? nextOrder,
        approvalMode: body.approvalMode || "ANY",
        signatureLabel: body.signatureLabel?.trim() || "Approved",
        deadlineHours: body.deadlineHours ?? null,
        createdAt: new Date().toISOString(),
      })
      .select("*, group:approval_groups!approval_workflow_steps_groupId_fkey(id, name)")
      .single();

    if (error) throw error;

    await audit(tenantUser, "workflow_step.create", step.id, { workflowId, groupId: group.id });

    return step;
  }
);

/** DELETE /api/workflows/[workflowId]/steps: remove a step and renumber the rest. */
export const DELETE = withTenant(
  { permission: PERMISSIONS.ADMIN_SETTINGS, params: Params, body: RemoveStepSchema },
  async ({ db, tenantUser, params: { workflowId }, body: { stepId } }) => {
    const workflow = await loadWorkflow(db, workflowId);

    // The step must be one of this workflow's: a delete keyed on an id that
    // matched nothing used to answer success and write an audit row for it.
    // lint-conventions-allow: child-table-direct-query — keyed on a workflow
    // id loaded through the scoped client above.
    const { data: step, error: stepError } = await db
      .from("approval_workflow_steps")
      .select("id")
      .eq("id", stepId)
      .eq("workflowId", workflow.id)
      .maybeSingle();
    if (stepError) throw stepError;
    if (!step) throw notFound("Step not found");
    await refuseWhileInFlight(db, workflow.id);

    // No request is on the workflow now (checked above). A decided one's
    // decisions keep their history; the foreign key is the backstop.
    // lint-conventions-allow: child-table-direct-query — scoped to the
    // workflow loaded above.
    const { error: deleteError } = await db
      .from("approval_workflow_steps")
      .delete()
      .eq("id", step.id)
      .eq("workflowId", workflow.id);
    if (deleteError) {
      if (deleteError.code === "23503") {
        throw conflict("An approval still references this step, so it was not deleted.");
      }
      throw serverError("Could not delete the step. Nothing was changed.", deleteError);
    }

    // Re-order remaining steps. A workflow's steps are tenant configuration,
    // bounded by construction (docs/decisions/postgrest-row-cap.md).
    // lint-conventions-allow: child-table-direct-query — keyed on a workflow
    // id loaded through the scoped client above.
    const { data: remaining, error: remainingError } = await db
      .from("approval_workflow_steps")
      .select("id")
      .eq("workflowId", workflow.id)
      .order("stepOrder");
    if (remainingError) {
      throw serverError(
        "The step was deleted but the remaining steps could not be renumbered. Check the step order before using this workflow.",
        remainingError
      );
    }

    for (const [i, row] of ((remaining ?? []) as { id: string }[]).entries()) {
      // A partial renumber leaves a gap or a duplicate in `stepOrder`,
      // which is what the engine walks to find the next step. Stop and say
      // so rather than leave the sequence half-applied.
      // lint-conventions-allow: child-table-direct-query — ids read from
      // this workflow's steps just above.
      const { error: reorderError } = await db
        .from("approval_workflow_steps")
        .update({ stepOrder: i + 1 })
        .eq("id", row.id)
        .eq("workflowId", workflow.id);
      if (reorderError) {
        throw serverError(
          "The step was deleted but the remaining steps could not be renumbered. Check the step order before using this workflow.",
          reorderError
        );
      }
    }

    await audit(tenantUser, "workflow_step.delete", step.id, { workflowId });

    return { success: true };
  }
);
