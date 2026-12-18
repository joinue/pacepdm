import { badRequest, conflict, notFound, serverError, withTenant } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { fieldChanges } from "@/lib/audit-changes";
import { z, optionalString, uuid } from "@/lib/validation";

const Params = z.object({ workflowId: uuid });

const UpdateWorkflowSchema = z
  .object({
    name: z.string().trim().min(1).optional(),
    description: optionalString,
    isActive: z.boolean().optional(),
  })
  .refine((v) => v.name !== undefined || v.description !== undefined || v.isActive !== undefined, {
    message: "At least one field is required",
  });

/** PUT /api/workflows/[workflowId]: rename, describe, or switch a workflow on or off. */
export const PUT = withTenant(
  { permission: PERMISSIONS.ADMIN_SETTINGS, params: Params, body: UpdateWorkflowSchema },
  async ({ db, tenantUser, params: { workflowId }, body }) => {
    // What it was, for the audit row's before and after, and the 404: an
    // update that matches no row would otherwise surface as `.single()`'s
    // "expected 1 row" error, a 500.
    const { data: before, error: readError } = await db
      .from("approval_workflows")
      .select("name, description, isActive")
      .eq("id", workflowId)
      .maybeSingle();
    if (readError) throw readError;
    if (!before) throw notFound("Workflow not found");

    const updates: Record<string, unknown> = { updatedAt: new Date().toISOString() };
    if (body.name !== undefined) updates.name = body.name;
    if (body.description !== undefined) updates.description = body.description;
    if (body.isActive !== undefined) updates.isActive = body.isActive;

    const { data, error } = await db
      .from("approval_workflows")
      .update(updates)
      .eq("id", workflowId)
      .select()
      .maybeSingle();

    if (error) {
      if (error.code === "23505") throw conflict("Name already exists");
      throw error;
    }
    if (!data) throw notFound("Workflow not found");

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "workflow.update",
      entityType: "workflow",
      entityId: workflowId,
      details: {
        name: data.name,
        changes: fieldChanges(before, updates, ["name", "description", "isActive"]),
      },
    });

    return data;
  }
);

/**
 * DELETE /api/workflows/[workflowId]: remove a workflow that was never used,
 * or archive one that was.
 *
 * Pending requests are a hard block. Historical requests are kept resolvable:
 * a workflow with any is deactivated and unassigned instead of deleted.
 */
export const DELETE = withTenant(
  { permission: PERMISSIONS.ADMIN_SETTINGS, params: Params },
  async ({ db, tenantUser, params: { workflowId } }) => {
    const { data: workflow, error: readError } = await db
      .from("approval_workflows")
      .select("id, name")
      .eq("id", workflowId)
      .maybeSingle();
    if (readError) throw readError;
    if (!workflow) throw notFound("Not found");

    // Pending requests are a hard block — there's a real user waiting
    // on this workflow to resolve right now.
    const { count: pendingCount, error: pendingError } = await db
      .from("approval_requests")
      .select("*", { count: "exact", head: true })
      .eq("workflowId", workflowId)
      .eq("status", "PENDING");
    if (pendingError) throw pendingError;

    if (pendingCount && pendingCount > 0) {
      throw badRequest(
        `${pendingCount} pending approval request(s) use this workflow, so it cannot be deleted.`
      );
    }

    // A workflow wired to a lifecycle transition is that transition's
    // approval gate. Archiving cleared the assignment and deleting cascaded
    // it, so a transition not marked "Requires approval" then ran with no
    // approval at all (AUD-003 CHG-5). Taking the gate away is now its own
    // step: remove the workflow from those transitions first. ECO triggers
    // are not counted: an ECO with no workflow is still decided by whoever
    // holds the approve permission.
    const { count: transitionCount, error: transitionError } = await db
      .from("approval_workflow_assignments")
      .select("id", { count: "exact", head: true })
      .eq("workflowId", workflowId)
      .not("transitionId", "is", null);
    if (transitionError) {
      throw serverError(
        "Could not check which transitions use this workflow. Nothing was changed.",
        transitionError
      );
    }
    if (transitionCount && transitionCount > 0) {
      throw conflict(
        `"${workflow.name}" approves ${transitionCount} lifecycle transition` +
          `${transitionCount === 1 ? "" : "s"}. Remove it from ` +
          `${transitionCount === 1 ? "that transition" : "them"} under Admin, Workflows first, so ` +
          `that taking away their approval is its own step.`
      );
    }

    // Historical (non-pending) requests preserve the audit trail. If
    // any exist we soft-delete (deactivate) so the request → workflow
    // linkage stays resolvable forever. Only never-used workflows are
    // removed outright.
    const { count: historyCount, error: historyError } = await db
      .from("approval_requests")
      .select("*", { count: "exact", head: true })
      .eq("workflowId", workflowId);
    if (historyError) throw historyError;

    if (historyCount && historyCount > 0) {
      // Checked for the same reason the assignment delete below is: an
      // archive that reports success while `isActive` stays true leaves the
      // workflow in every picker it was meant to leave.
      const { error: archiveError } = await db
        .from("approval_workflows")
        .update({ isActive: false, updatedAt: new Date().toISOString() })
        .eq("id", workflowId);
      if (archiveError) {
        throw serverError("Could not archive the workflow. Nothing was changed.", archiveError);
      }

      // Drop the assignments so it's no longer wired to any transition
      // or ECO trigger — archiving means "don't use for new requests".
      // Checked, because an archive that left the assignments in place would
      // report success while the workflow kept firing on every transition.
      const { error: assignmentsError } = await db
        .from("approval_workflow_assignments")
        .delete()
        .eq("workflowId", workflowId);
      if (assignmentsError) {
        throw serverError(
          "The workflow was archived, but its assignments could not be cleared. Delete it again to finish.",
          assignmentsError
        );
      }

      await logAudit({
        tenantId: tenantUser.tenantId,
        userId: tenantUser.id,
        action: "workflow.archive",
        entityType: "workflow",
        entityId: workflowId,
        details: { name: workflow.name, historyCount },
      });

      return {
        success: true,
        archived: true,
        message: `Workflow archived — preserves ${historyCount} historical approval request(s).`,
      };
    }

    const { error: deleteError } = await db
      .from("approval_workflows")
      .delete()
      .eq("id", workflowId);
    if (deleteError) {
      if (deleteError.code === "23503") {
        throw conflict(
          "The workflow is still referenced by another record, so it was not deleted."
        );
      }
      throw serverError("Could not delete the workflow. Nothing was deleted.", deleteError);
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "workflow.delete",
      entityType: "workflow",
      entityId: workflowId,
      details: { name: workflow.name },
    });

    return { success: true, archived: false };
  }
);
