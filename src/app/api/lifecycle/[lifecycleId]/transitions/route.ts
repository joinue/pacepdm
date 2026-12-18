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
      .select("id")
      .eq("id", transitionId)
      .eq("lifecycleId", lifecycleId)
      .maybeSingle();
    if (!existing) throw notFound("Transition not found");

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
      details: { lifecycleId },
    });

    return NextResponse.json({ success: true });
  }
);
