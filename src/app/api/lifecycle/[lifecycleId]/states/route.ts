import { NextResponse } from "next/server";
import { v4 as newId } from "uuid";
import { conflict, notFound, serverError, withTenant } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { fieldChanges } from "@/lib/audit-changes";
import { isSystemStateName } from "@/lib/lifecycle-states";
import type { ScopedDb } from "@/lib/tenant-db";
import { z, nonEmptyString, uuid } from "@/lib/validation";

const Params = z.object({ lifecycleId: uuid });

const CreateStateSchema = z.object({
  name: nonEmptyString,
  color: z.string().optional(),
  isInitial: z.boolean().optional(),
  isFinal: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
});

const UpdateStateSchema = z.object({
  stateId: uuid,
  name: z.string().trim().min(1).optional(),
  color: z.string().optional(),
  isInitial: z.boolean().optional(),
  isFinal: z.boolean().optional(),
});

const DeleteStateSchema = z.object({ stateId: uuid });

const DUPLICATE_STATE = "A state with that name already exists in this lifecycle";

/**
 * The lifecycle, through the scoped client: the tenant check every handler
 * here makes before it touches `lifecycle_states`, which has no tenantId.
 */
async function loadLifecycle(db: ScopedDb, lifecycleId: string) {
  const { data } = await db.from("lifecycles").select("id").eq("id", lifecycleId).maybeSingle();
  if (!data) throw notFound("Lifecycle not found");
  return data as { id: string };
}

/** One state of a lifecycle already loaded through the scoped client. */
async function loadState(db: ScopedDb, lifecycleId: string, stateId: string) {
  // lint-conventions-allow: child-table-direct-query — filtered on a lifecycle
  // loaded through the scoped client, so a state of another tenant's
  // lifecycle is not found.
  const { data } = await db
    .from("lifecycle_states")
    .select("id, name, color, isInitial, isFinal")
    .eq("id", stateId)
    .eq("lifecycleId", lifecycleId)
    .maybeSingle();
  if (!data) throw notFound("State not found");
  return data as {
    id: string;
    name: string;
    color: string;
    isInitial: boolean;
    isFinal: boolean;
  };
}

/**
 * Refuse to rename a state the app or the data depends on by name.
 *
 * Files and parts record their state as its name, not its id, and code and
 * database functions match on "WIP", "Released" and "Obsolete". A rename
 * changed only the state row, so everything in that state matched no
 * transition afterwards, and renaming "Released" switched off the release
 * freeze and supplier links. A state nothing is in can still be renamed.
 *
 * Counts include the trash, since a restored file comes back in the state it
 * left in. Parts have no lifecycle of their own, so any part of the workspace
 * carrying the name counts.
 */
async function refuseRenameInUse(db: ScopedDb, lifecycleId: string, stateName: string) {
  if (isSystemStateName(stateName)) {
    throw conflict(
      `"${stateName}" cannot be renamed: PACE PDM relies on that name for releasing, reopening and obsoleting. Add a new state instead.`
    );
  }

  const [files, parts] = await Promise.all([
    db
      .from("files")
      .select("id", { count: "exact", head: true })
      .eq("lifecycleId", lifecycleId)
      .eq("lifecycleState", stateName),
    db.from("parts").select("id", { count: "exact", head: true }).eq("lifecycleState", stateName),
  ]);
  const failed = files.error ?? parts.error;
  if (failed) {
    throw serverError("Could not check what is in this state. Nothing was changed.", failed);
  }

  const inUse = [
    files.count ? `${files.count} file${files.count === 1 ? "" : "s"}` : null,
    parts.count ? `${parts.count} part${parts.count === 1 ? "" : "s"}` : null,
  ].filter(Boolean);
  const total = (files.count ?? 0) + (parts.count ?? 0);
  if (total > 0) {
    throw conflict(
      `"${stateName}" cannot be renamed while ${inUse.join(" and ")} ${total === 1 ? "is" : "are"} in it. Move them to another state first, or add a new state instead.`
    );
  }
}

/** POST /api/lifecycle/[lifecycleId]/states: add a state to the lifecycle. */
export const POST = withTenant(
  { permission: PERMISSIONS.ADMIN_LIFECYCLE, body: CreateStateSchema, params: Params },
  async ({ db, tenantUser, body, params }) => {
    const { name, color, isInitial, isFinal, sortOrder } = body;
    const { id: lifecycleId } = await loadLifecycle(db, params.lifecycleId);

    // If marking as initial, unset other initial states
    if (isInitial) {
      // Two initial states means a new file's starting state depends on row
      // order. Refuse rather than leave that to chance.
      // lint-conventions-allow: child-table-direct-query — keyed on a
      // lifecycle loaded through the scoped client.
      const { error: clearError } = await db
        .from("lifecycle_states")
        .update({ isInitial: false })
        .eq("lifecycleId", lifecycleId)
        .eq("isInitial", true);
      if (clearError) {
        throw serverError(
          "Could not clear the existing initial state. Nothing was created.",
          clearError
        );
      }
    }

    // Get next sort order if not provided
    let order = sortOrder;
    if (order === undefined || order === null) {
      // lint-conventions-allow: child-table-direct-query — keyed on a
      // lifecycle loaded through the scoped client.
      const { data: maxState } = await db
        .from("lifecycle_states")
        .select("sortOrder")
        .eq("lifecycleId", lifecycleId)
        .order("sortOrder", { ascending: false })
        .limit(1)
        .maybeSingle();
      order = ((maxState as { sortOrder?: number } | null)?.sortOrder ?? 0) + 1;
    }

    // lint-conventions-allow: child-table-direct-query — the row is written
    // under a lifecycle loaded through the scoped client.
    const { data: state, error } = await db
      .from("lifecycle_states")
      .insert({
        id: newId(),
        lifecycleId,
        name,
        color: color || "#6b7280",
        isInitial: !!isInitial,
        isFinal: !!isFinal,
        sortOrder: order,
      })
      .select()
      .single();

    if (error) {
      if (error.code === "23505") throw conflict(DUPLICATE_STATE);
      throw error;
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "lifecycle_state.create",
      entityType: "lifecycle_state",
      entityId: state.id,
      details: { name, lifecycleId },
    });

    return NextResponse.json(state);
  }
);

/** PUT /api/lifecycle/[lifecycleId]/states: change one state. */
export const PUT = withTenant(
  { permission: PERMISSIONS.ADMIN_LIFECYCLE, body: UpdateStateSchema, params: Params },
  async ({ db, tenantUser, body, params }) => {
    const { stateId, name, color, isInitial, isFinal } = body;
    const { id: lifecycleId } = await loadLifecycle(db, params.lifecycleId);
    // What it was, for the audit row's before and after; and a state of some
    // other lifecycle is not found here before anything is written.
    const before = await loadState(db, lifecycleId, stateId);

    if (name !== undefined && name !== before.name) {
      await refuseRenameInUse(db, lifecycleId, before.name);
    }

    // If marking as initial, unset other initial states
    if (isInitial) {
      // Same invariant as the POST above.
      // lint-conventions-allow: child-table-direct-query — keyed on a
      // lifecycle loaded through the scoped client.
      const { error: clearError } = await db
        .from("lifecycle_states")
        .update({ isInitial: false })
        .eq("lifecycleId", lifecycleId)
        .eq("isInitial", true)
        .neq("id", stateId);
      if (clearError) {
        throw serverError(
          "Could not clear the existing initial state. Nothing was changed.",
          clearError
        );
      }
    }

    const updates: Record<string, unknown> = {};
    if (name !== undefined) updates.name = name;
    if (color !== undefined) updates.color = color;
    if (isInitial !== undefined) updates.isInitial = isInitial;
    if (isFinal !== undefined) updates.isFinal = isFinal;

    // lint-conventions-allow: child-table-direct-query — filtered on a
    // lifecycle loaded through the scoped client.
    const { data: state, error } = await db
      .from("lifecycle_states")
      .update(updates)
      .eq("id", stateId)
      .eq("lifecycleId", lifecycleId)
      .select()
      .single();

    if (error) {
      if (error.code === "23505") throw conflict(DUPLICATE_STATE);
      throw error;
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "lifecycle_state.update",
      entityType: "lifecycle_state",
      entityId: stateId,
      details: {
        name: state?.name,
        lifecycleId,
        changes: fieldChanges(before, updates, ["name", "color", "isInitial", "isFinal"]),
      },
    });

    return NextResponse.json(state);
  }
);

/**
 * DELETE /api/lifecycle/[lifecycleId]/states: remove one state. Refused while
 * a transition names it or a live file of this lifecycle is in it.
 */
export const DELETE = withTenant(
  { permission: PERMISSIONS.ADMIN_LIFECYCLE, body: DeleteStateSchema, params: Params },
  async ({ db, tenantUser, body, params }) => {
    const { stateId } = body;
    const { id: lifecycleId } = await loadLifecycle(db, params.lifecycleId);
    const target = await loadState(db, lifecycleId, stateId);

    // Check if any transitions reference this state
    // lint-conventions-allow: child-table-direct-query — keyed on a lifecycle
    // loaded through the scoped client.
    const { count: transitionCount, error: transitionCountError } = await db
      .from("lifecycle_transitions")
      .select("id", { count: "exact", head: true })
      .eq("lifecycleId", lifecycleId)
      .or(`fromStateId.eq.${stateId},toStateId.eq.${stateId}`);
    if (transitionCountError) {
      throw serverError(
        "Could not check which transitions use this state. Nothing was deleted.",
        transitionCountError
      );
    }
    if (transitionCount && transitionCount > 0) {
      throw conflict(
        "Cannot delete: state is referenced by transitions. Remove those transitions first."
      );
    }

    // A file records its state by name, not id (lib/file-transition.ts writes
    // the target state's name), so that is what to count on.
    const { count: fileCount, error: fileCountError } = await db
      .from("files")
      .select("id", { count: "exact", head: true })
      .eq("lifecycleId", lifecycleId)
      .eq("lifecycleState", target.name)
      .is("deletedAt", null);
    if (fileCountError) {
      throw serverError(
        "Could not check which files are in this state. Nothing was deleted.",
        fileCountError
      );
    }
    if (fileCount && fileCount > 0) {
      throw conflict(`Cannot delete: ${fileCount} file(s) are in this state`);
    }

    // A transition referencing this state pins it. The checks above cover
    // that, so the error is the backstop for one added in between.
    // lint-conventions-allow: child-table-direct-query — filtered on a
    // lifecycle loaded through the scoped client.
    const { error: deleteError } = await db
      .from("lifecycle_states")
      .delete()
      .eq("id", stateId)
      .eq("lifecycleId", lifecycleId);
    if (deleteError) {
      if (deleteError.code === "23503") {
        throw conflict(
          "Cannot delete: state is referenced by transitions. Remove those transitions first."
        );
      }
      throw serverError("Could not delete the state.", deleteError);
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "lifecycle_state.delete",
      entityType: "lifecycle_state",
      entityId: stateId,
      details: { lifecycleId },
    });

    return NextResponse.json({ success: true });
  }
);
