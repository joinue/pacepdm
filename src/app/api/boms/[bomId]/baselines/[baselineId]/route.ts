import { withTenant, notFound } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { z, uuid } from "@/lib/validation";

const ParamsSchema = z.object({ bomId: uuid, baselineId: uuid });

/**
 * GET /api/boms/[bomId]/baselines/[baselineId]
 *
 * Returns a single baseline with its full items + metrics payload. The
 * list endpoint deliberately omits the items to keep the list cheap, so
 * the UI only fetches them when opening a specific baseline for viewing.
 *
 * Matched on both ids, and the scoped client adds the tenant: a baseline
 * id from another BOM, or another tenant, is a 404.
 */
export const GET = withTenant(
  { permission: PERMISSIONS.FILE_VIEW, params: ParamsSchema },
  async ({ db, params }) => {
    const { data: snapshot, error } = await db
      .from("bom_snapshots")
      .select(
        "id, bomId, bomName, bomRevision, bomStatus, trigger, ecoId, snapshotAt, note, items, metrics, " +
          "createdBy:tenant_users!bom_snapshots_createdById_fkey(fullName)"
      )
      .eq("id", params.baselineId)
      .eq("bomId", params.bomId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!snapshot) throw notFound("Baseline not found");
    return snapshot;
  }
);
