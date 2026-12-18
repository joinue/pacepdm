import { NextResponse } from "next/server";
import { v4 as newId } from "uuid";
import { badRequest, conflict, notFound, serverError, withTenant } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import type { ScopedDb } from "@/lib/tenant-db";
import { z, nonEmptyString, uuid } from "@/lib/validation";

const Params = z.object({ lifecycleId: uuid });

const CreateTransitionSchema = z.object({
  fromStateId: uuid,
  toStateId: uuid,
  name: nonEmptyString,
  requiresApproval: z.boolean().optional(),
});

const DeleteTransitionSchema = z.object({ transitionId: uuid });

// The read that used to live here (`GET ?fromState=`) is gone: its one caller,
// the vault's Change State dialog, now asks about the file instead
// (`GET /api/files/[fileId]/transitions`), which also says which moves need
// approval and from whom.

/**
 * The lifecycle, through the scoped client: the tenant check both handlers
 * make before they touch `lifecycle_transitions`, which has no tenantId.
 */
async function loadLifecycle(db: ScopedDb, lifecycleId: string) {
  const { data } = await db.from("lifecycles").select("id").eq("id", lifecycleId).maybeSingle();
  if (!data) throw notFound("Lifecycle not found");
  return data as { id: string };
}

/** POST /api/lifecycle/[lifecycleId]/transitions: add a move between two of its states. */
export const POST = withTenant(
  { permission: PERMISSIONS.ADMIN_LIFECYCLE, body: CreateTransitionSchema, params: Params },
  async ({ db, tenantUser, body, params }) => {
    const { fromStateId, toStateId, name, requiresApproval } = body;
    const { id: lifecycleId } = await loadLifecycle(db, params.lifecycleId);

    // Both states must belong to this lifecycle, or a transition could point
    // at another lifecycle's (or another tenant's) state.
    // lint-conventions-allow: child-table-direct-query — filtered on a
    // lifecycle loaded through the scoped client.
    const { data: states, error: statesError } = await db
      .from("lifecycle_states")
      .select("id")
      .eq("lifecycleId", lifecycleId)
      .in("id", [fromStateId, toStateId])
      .limit(2);
    if (statesError) throw statesError;

    if (!states || states.length < 2) {
      throw badRequest("One or both states not found in this lifecycle");
    }

    // lint-conventions-allow: child-table-direct-query — the row is written
    // under a lifecycle loaded through the scoped client, between states
    // checked above to be its own.
    const { data: transition, error } = await db
      .from("lifecycle_transitions")
      .insert({
        id: newId(),
        lifecycleId,
        fromStateId,
        toStateId,
        name,
        requiresApproval: !!requiresApproval,
        approvalRoles: [],
      })
      .select()
      .single();

    if (error) throw error;

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "lifecycle_transition.create",
      entityType: "lifecycle_transition",
      entityId: transition.id,
      details: { name, lifecycleId },
    });

    return NextResponse.json(transition);
  }
);

/** DELETE /api/lifecycle/[lifecycleId]/transitions: remove one of its transitions. */
export const DELETE = withTenant(
  { permission: PERMISSIONS.ADMIN_LIFECYCLE, body: DeleteTransitionSchema, params: Params },
  async ({ db, tenantUser, body, params }) => {
    const { transitionId } = body;
    const { id: lifecycleId } = await loadLifecycle(db, params.lifecycleId);

    // lint-conventions-allow: child-table-direct-query — filtered on a
    // lifecycle loaded through the scoped client.
    const { data: existing } = await db
      .from("lifecycle_transitions")
      .select(
        "id, name, requiresApproval, fromState:lifecycle_states!lifecycle_transitions_fromStateId_fkey(name), toState:lifecycle_states!lifecycle_transitions_toStateId_fkey(name)"
      )
      .eq("id", transitionId)
      .eq("lifecycleId", lifecycleId)
      .maybeSingle();
    if (!existing) throw notFound("Transition not found");
    const transition = existing as unknown as {
      id: string;
      name: string;
      requiresApproval: boolean;
      fromState: { name: string } | null;
      toState: { name: string } | null;
    };

    // Deleting a transition took its workflow assignment with it (ON DELETE
    // CASCADE), and there is no way to edit a transition, only to delete and
    // add it again: the new one had no workflow, so an approval gate went
    // without anyone deciding it should (AUD-003 CHG-5). Removing the
    // workflow is now its own step, taken on purpose under Admin, Workflows.
    const { data: assignment, error: assignmentError } = await db
      .from("approval_workflow_assignments")
      .select("id, workflow:approval_workflows!approval_workflow_assignments_workflowId_fkey(name)")
      .eq("transitionId", transitionId)
      .limit(1);
    if (assignmentError) {
      throw serverError(
        "Could not check this transition's approval workflow. Nothing was deleted.",
        assignmentError
      );
    }
    const assigned = assignment?.[0] as unknown as
      { workflow: { name: string } | null } | undefined;
    if (assigned) {
      const workflowName = assigned.workflow?.name ?? "an approval workflow";
      throw conflict(
        `"${transition.name}" is approved through "${workflowName}". Remove that workflow from it ` +
          `under Admin, Workflows first: taking away a transition's approval is its own step.`
      );
    }

    // lint-conventions-allow: child-table-direct-query — filtered on a
    // lifecycle loaded through the scoped client.
    const { error: deleteError } = await db
      .from("lifecycle_transitions")
      .delete()
      .eq("id", transitionId)
      .eq("lifecycleId", lifecycleId);
    if (deleteError) {
      if (deleteError.code === "23503") {
        throw conflict("Cannot delete: something still refers to this transition.");
      }
      throw serverError("Could not delete the transition.", deleteError);
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "lifecycle_transition.delete",
      entityType: "lifecycle_transition",
      entityId: transitionId,
      // What it was, since the row is gone: whether a release path required
      // approval is the thing a reviewer of this log needs to see.
      details: {
        lifecycleId,
        name: transition.name,
        from: transition.fromState?.name ?? null,
        to: transition.toState?.name ?? null,
        requiresApproval: transition.requiresApproval,
      },
    });

    return NextResponse.json({ success: true });
  }
);
