import { NextResponse } from "next/server";
import { conflict, notFound, serverError, withTenant } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { fieldChanges } from "@/lib/audit-changes";
import { z, uuid } from "@/lib/validation";

const Params = z.object({ lifecycleId: uuid });

const UpdateLifecycleSchema = z
  .object({
    name: z.string().trim().min(1).optional(),
    isDefault: z.boolean().optional(),
  })
  .refine((v) => v.name !== undefined || v.isDefault !== undefined, {
    message: "At least one field is required",
  });

/**
 * A step of the teardown that failed. Something still pointing at the row
 * (23503) is a conflict the person can resolve; anything else is ours, and
 * its cause goes to the log rather than into the sentence.
 */
function teardownFailure(sentence: string, cause: { code?: string }) {
  return cause.code === "23503" ? conflict(sentence) : serverError(sentence, cause);
}

/** PUT /api/lifecycle/[lifecycleId]: rename it, or make it (or stop it being) the default. */
export const PUT = withTenant(
  { permission: PERMISSIONS.ADMIN_LIFECYCLE, body: UpdateLifecycleSchema, params: Params },
  async ({ db, tenantUser, body, params }) => {
    const { name, isDefault } = body;
    const { lifecycleId } = params;
    const now = new Date().toISOString();

    const { data: existing } = await db
      .from("lifecycles")
      .select("id, name, isDefault")
      .eq("id", lifecycleId)
      .maybeSingle();
    if (!existing) throw notFound("Lifecycle not found");

    // If marking as default, unset other defaults first
    if (isDefault) {
      // See POST /api/lifecycle — one default per tenant is an app-level
      // invariant with no constraint behind it, so a silent failure here is
      // how a tenant ends up with two.
      const { error: clearError } = await db
        .from("lifecycles")
        .update({ isDefault: false, updatedAt: now })
        .eq("isDefault", true)
        .neq("id", lifecycleId);
      if (clearError) {
        throw serverError(
          "Could not clear the existing default lifecycle. Nothing was changed.",
          clearError
        );
      }
    }

    const updates: Record<string, unknown> = { updatedAt: now };
    if (name !== undefined) updates.name = name;
    if (isDefault !== undefined) updates.isDefault = isDefault;

    const { data: lifecycle, error } = await db
      .from("lifecycles")
      .update(updates)
      .eq("id", lifecycleId)
      .select()
      .single();

    if (error) {
      if (error.code === "23505") throw conflict("Lifecycle name already exists");
      throw error;
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "lifecycle.update",
      entityType: "lifecycle",
      entityId: lifecycleId,
      details: {
        name: lifecycle?.name,
        changes: fieldChanges(existing, updates, ["name", "isDefault"]),
      },
    });

    return NextResponse.json(lifecycle);
  }
);

/**
 * DELETE /api/lifecycle/[lifecycleId]: refused while any live file uses it.
 * Takes its transitions and states with it.
 */
export const DELETE = withTenant(
  { permission: PERMISSIONS.ADMIN_LIFECYCLE, params: Params },
  async ({ db, tenantUser, params }) => {
    const { lifecycleId } = params;

    const { data: existing } = await db
      .from("lifecycles")
      .select("id")
      .eq("id", lifecycleId)
      .maybeSingle();
    if (!existing) throw notFound("Lifecycle not found");

    const { count, error: countError } = await db
      .from("files")
      .select("id", { count: "exact", head: true })
      .eq("lifecycleId", lifecycleId)
      .is("deletedAt", null);
    if (countError) {
      throw serverError(
        "Could not check which files use this lifecycle. Nothing was deleted.",
        countError
      );
    }
    if (count && count > 0) {
      throw conflict(`Cannot delete: ${count} file(s) use this lifecycle`);
    }

    // Delete transitions, states, then lifecycle — children first, because
    // states are RESTRICT against the transitions that name them. Each step is
    // checked and bails on failure: a partial teardown that reported success
    // would leave a lifecycle with no states, which renders as an empty state
    // dropdown rather than as an error anyone could act on.
    // lint-conventions-allow: child-table-direct-query — keyed on a
    // lifecycle just loaded through the scoped client.
    const { error: transitionsError } = await db
      .from("lifecycle_transitions")
      .delete()
      .eq("lifecycleId", lifecycleId);
    if (transitionsError) {
      throw teardownFailure(
        "Could not delete this lifecycle's transitions. Nothing was deleted.",
        transitionsError
      );
    }

    // lint-conventions-allow: child-table-direct-query — keyed on a
    // lifecycle just loaded through the scoped client.
    const { error: statesError } = await db
      .from("lifecycle_states")
      .delete()
      .eq("lifecycleId", lifecycleId);
    if (statesError) {
      throw teardownFailure(
        "Could not delete this lifecycle's states. Its transitions were removed; the lifecycle and its states remain.",
        statesError
      );
    }

    const { error: lifecycleError } = await db.from("lifecycles").delete().eq("id", lifecycleId);
    if (lifecycleError) {
      throw teardownFailure(
        "Could not delete the lifecycle. Its states and transitions were removed; the lifecycle itself remains.",
        lifecycleError
      );
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "lifecycle.delete",
      entityType: "lifecycle",
      entityId: lifecycleId,
    });

    return NextResponse.json({ success: true });
  }
);
