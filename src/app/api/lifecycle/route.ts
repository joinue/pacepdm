import { NextResponse } from "next/server";
import { v4 as uuid } from "uuid";
import { conflict, serverError, withTenant } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { selectAll, selectAllIn } from "@/lib/paged-query";
import { z, nonEmptyString } from "@/lib/validation";

const CreateLifecycleSchema = z.object({
  name: nonEmptyString,
  isDefault: z.boolean().optional(),
});

type Lifecycle = { id: string } & Record<string, unknown>;
type ChildRow = { lifecycleId: string } & Record<string, unknown>;

/**
 * GET /api/lifecycle: every lifecycle in the tenant, by name, each with its
 * states (by sort order) and its transitions (with from/to state names).
 * Any signed-in user may read it: the vault, upload dialog and search all
 * need the state names.
 */
export const GET = withTenant({}, async ({ db }) => {
  const lifecycles = (await selectAll((from, to) =>
    db.from("lifecycles").select("*").order("name").order("id").range(from, to)
  )) as Lifecycle[];
  if (lifecycles.length === 0) return [];

  const ids = lifecycles.map((lc) => lc.id);
  const [states, transitions] = await Promise.all([
    selectAllIn(ids, (chunk, from, to) =>
      // lint-conventions-allow: child-table-direct-query — keyed on lifecycle
      // ids just read through the scoped client.
      db
        .from("lifecycle_states")
        .select("*")
        .in("lifecycleId", chunk)
        .order("sortOrder")
        .order("id")
        .range(from, to)
    ) as Promise<ChildRow[]>,
    selectAllIn(ids, (chunk, from, to) =>
      // lint-conventions-allow: child-table-direct-query — keyed on lifecycle
      // ids just read through the scoped client.
      db
        .from("lifecycle_transitions")
        .select(
          "*, fromState:lifecycle_states!lifecycle_transitions_fromStateId_fkey(id, name), toState:lifecycle_states!lifecycle_transitions_toStateId_fkey(id, name)"
        )
        .in("lifecycleId", chunk)
        .order("id")
        .range(from, to)
    ) as Promise<ChildRow[]>,
  ]);

  const byLifecycle = (rows: ChildRow[]) => {
    const map = new Map<string, ChildRow[]>();
    for (const row of rows) {
      const list = map.get(row.lifecycleId);
      if (list) list.push(row);
      else map.set(row.lifecycleId, [row]);
    }
    return map;
  };
  const statesBy = byLifecycle(states);
  const transitionsBy = byLifecycle(transitions);

  // Chunked reads arrive grouped by chunk, but each chunk holds whole
  // lifecycles, so a lifecycle's states keep their sort order.
  return lifecycles.map((lc) => ({
    ...lc,
    states: statesBy.get(lc.id) ?? [],
    transitions: transitionsBy.get(lc.id) ?? [],
  }));
});

/** POST /api/lifecycle: create a lifecycle, optionally as the tenant's default. */
export const POST = withTenant(
  { permission: PERMISSIONS.ADMIN_LIFECYCLE, body: CreateLifecycleSchema },
  async ({ db, tenantUser, body }) => {
    const { name, isDefault } = body;
    const now = new Date().toISOString();

    // If marking as default, unset other defaults first — only one default
    // lifecycle per tenant.
    if (isDefault) {
      // Refuse rather than create a second default. Nothing in the schema
      // enforces one-per-tenant, so a discarded failure here leaves two, and
      // which one a new file gets depends on row order.
      const { error: clearError } = await db
        .from("lifecycles")
        .update({ isDefault: false, updatedAt: now })
        .eq("isDefault", true);
      if (clearError) {
        throw serverError(
          "Could not clear the existing default lifecycle. Nothing was created.",
          clearError
        );
      }
    }

    const { data: lifecycle, error } = await db
      .from("lifecycles")
      .insert({
        id: uuid(),
        name,
        isDefault: !!isDefault,
        createdAt: now,
        updatedAt: now,
      })
      .select()
      .single();

    if (error) {
      if (error.code === "23505") throw conflict("Lifecycle name already exists");
      throw error;
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "lifecycle.create",
      entityType: "lifecycle",
      entityId: lifecycle.id,
      details: { name, isDefault: !!isDefault },
    });

    return NextResponse.json(lifecycle);
  }
);
