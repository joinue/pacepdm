import { withTenant, notFound } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { captureBomSnapshot } from "@/lib/bom-snapshot";
import { selectAll } from "@/lib/paged-query";
import { z, uuid, optionalString } from "@/lib/validation";

const ParamsSchema = z.object({ bomId: uuid });

/**
 * GET /api/boms/[bomId]/baselines
 *
 * Returns the list of saved baselines for a BOM, newest first. The
 * response intentionally omits the `items` payload so the list stays
 * cheap — fetch a specific baseline through the `[baselineId]` endpoint
 * to get its full contents.
 *
 * A BOM outside the caller's tenant is a 404, not an empty list, so a
 * request cannot be used to probe for BOM ids.
 */
export const GET = withTenant(
  { permission: PERMISSIONS.FILE_VIEW, params: ParamsSchema },
  async ({ db, params }) => {
    const { data: bom } = await db
      .from("boms")
      .select("id")
      .eq("id", params.bomId)
      .is("deletedAt", null)
      .maybeSingle();
    if (!bom) throw notFound("BOM not found");

    // Paged (src/lib/paged-query.ts): PostgREST stops at 1,000 rows with no error.
    return selectAll((from, to) =>
      db
        .from("bom_snapshots")
        .select(
          "id, bomName, bomRevision, bomStatus, trigger, ecoId, snapshotAt, createdById, note, metrics, " +
            "createdBy:tenant_users!bom_snapshots_createdById_fkey(fullName)"
        )
        .eq("bomId", params.bomId)
        .order("snapshotAt", { ascending: false })
        .order("id")
        .range(from, to)
    );
  }
);

const CreateBaselineSchema = z.object({
  note: optionalString,
});

/**
 * POST /api/boms/[bomId]/baselines
 *
 * Manually capture a baseline for a BOM in its current state. Accepts
 * an optional human-readable note ("pre-pilot freeze", "handed off to
 * CM"). Requires FILE_EDIT because capturing a baseline is a change to
 * the audit record even though it doesn't touch the BOM itself.
 */
export const POST = withTenant(
  { permission: PERMISSIONS.FILE_EDIT, params: ParamsSchema, body: CreateBaselineSchema },
  async ({ db, tenantUser, params, body }) => {
    const { data: bom } = await db
      .from("boms")
      .select("id, name")
      .eq("id", params.bomId)
      .is("deletedAt", null)
      .maybeSingle();
    if (!bom) throw notFound("BOM not found");

    const note = body.note ?? null;
    const result = await captureBomSnapshot({
      // Takes a raw SupabaseClient and scopes every query by the tenantId
      // it is handed, which is the caller's own — see lib/bom-snapshot.ts.
      db: db.unscoped("bom-snapshot takes a raw client and scopes by the tenantId passed in"),
      tenantId: tenantUser.tenantId,
      bomId: params.bomId,
      userId: tenantUser.id,
      trigger: "MANUAL",
      note,
    });

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "bom.baseline.create",
      entityType: "bom",
      entityId: params.bomId,
      details: {
        bomName: bom.name as string,
        snapshotId: result.snapshotId,
        itemCount: result.itemCount,
        flatTotalCost: result.flatTotalCost,
        note,
      },
    });

    return {
      snapshotId: result.snapshotId,
      itemCount: result.itemCount,
      flatTotalCost: result.flatTotalCost,
    };
  }
);
