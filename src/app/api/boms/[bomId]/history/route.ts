import { withTenant, notFound } from "@/lib/api-route";
import { loadRecordHistory } from "@/lib/record-history";
import { HistoryQuerySchema } from "@/lib/record-history-query";
import { z, uuid } from "@/lib/validation";

const ParamsSchema = z.object({ bomId: uuid });

/**
 * GET /api/boms/[bomId]/history: what happened to this BOM, newest first: its
 * status changes, its lines, its baselines and the ECO that released it.
 *
 * Needs a session and nothing more, like the BOM itself. The BOM is resolved
 * through the scoped client first, so another tenant's id is a 404.
 */
export const GET = withTenant(
  { params: ParamsSchema, query: HistoryQuerySchema },
  async ({ db, params, query }) => {
    const { data: bom } = await db
      .from("boms")
      .select("id")
      .eq("id", params.bomId)
      .is("deletedAt", null)
      .maybeSingle();
    if (!bom) throw notFound("BOM not found");

    return loadRecordHistory(db, { type: "bom", id: params.bomId }, query);
  }
);
