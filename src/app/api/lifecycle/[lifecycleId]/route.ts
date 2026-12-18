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

    // Transitions, states and the lifecycle go in one database call
    // (migration 092), so a failure partway leaves everything in place. It
    // was three statements from here, and a failure between them left a
    // lifecycle with no transitions, or no states, that nothing could repair.
    // The function re-checks the workspace and the files under a row lock:
    // a file created into the lifecycle since the count above refuses it.
    const { error: deleteError } = await db.rpc("delete_lifecycle", {
      p_tenant_id: tenantUser.tenantId,
      p_lifecycle_id: lifecycleId,
    });
    if (deleteError) {
      if (deleteError.code === "P0002") throw notFound("Lifecycle not found");
      if (deleteError.code === "55006") {
        throw conflict(
          "Files were added to this lifecycle while it was being deleted, so nothing was deleted."
        );
      }
      if (deleteError.code === "23503") {
        throw conflict("Something still refers to this lifecycle, so nothing was deleted.");
      }
      throw serverError("Could not delete the lifecycle. Nothing was deleted.", deleteError);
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
