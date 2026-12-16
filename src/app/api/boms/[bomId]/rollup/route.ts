import { withTenant, badRequest, notFound } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { z, uuid } from "@/lib/validation";
import {
  computeBomRollup,
  BomCycleError,
  BomNotFoundError,
  type RollupBom,
} from "@/lib/bom-rollup";
import { selectAllIn } from "@/lib/paged-query";
import { loadPartCostFacts, resolveLineCost } from "@/lib/bom-line-cost";

/**
 * GET /api/boms/[bomId]/rollup
 *
 * Computes the cost/quantity rollup for a BOM, walking through any
 * sub-assemblies linked via `bom_items.linkedBomId`. Returns a flattened
 * tree of lines plus aggregate totals — the UI uses this to render the
 * "Rollup" panel on the BOM detail page.
 *
 * Strategy: fetch the root BOM, then pull every linked sub-BOM a level at a
 * time until the whole tree is in hand, then hand the map to
 * `computeBomRollup`, which does the math. The walk is here because the lib
 * is intentionally I/O-free.
 *
 * Each line's cost comes from `resolveLineCost` (lib/bom-line-cost.ts), the
 * same answer the items table and the BOM's flat total give: the line's own
 * override, then the part's `unitCost`, then its `estimatedCost`. The basis
 * travels with the number so the panel can mark estimates.
 *
 * Cycles are caught defensively at compute time and surfaced as a 400
 * with the cycle path. Cycles are also rejected at write time in the
 * items route, so reaching this branch means somebody wrote a row directly
 * or a race slipped through.
 */

const ParamsSchema = z.object({ bomId: uuid });
const MAX_BOMS = 500;

export const GET = withTenant(
  { permission: PERMISSIONS.FILE_VIEW, params: ParamsSchema },
  async ({ db, tenantUser, params }) => {
    const { bomId } = params;

    const { data: rootBom } = await db
      .from("boms")
      .select("id, name, revision")
      .eq("id", bomId)
      .is("deletedAt", null)
      .maybeSingle();
    if (!rootBom) throw notFound("BOM not found");

    const bomsById = new Map<string, RollupBom>();
    const toFetch = new Set<string>([bomId]);
    let safety = 0;

    while (toFetch.size > 0) {
      if (++safety > MAX_BOMS) {
        throw badRequest(`BOM tree exceeds maximum size (${MAX_BOMS} BOMs)`);
      }
      const ids = Array.from(toFetch);
      toFetch.clear();

      // Sub-BOMs reached through `linkedBomId` come back through the scoped
      // client, so a link into another tenant (which the items route refuses
      // to write) would read as a missing sub-BOM, not as their data.
      const [bomRows, itemRows] = await Promise.all([
        selectAllIn(ids, (chunk, from, to) =>
          db
            .from("boms")
            .select("id, name, revision")
            .is("deletedAt", null)
            .in("id", chunk)
            .order("id")
            .range(from, to)
        ),
        // lint-conventions-allow: child-table-direct-query — `bom_items` has
        // no tenantId; read by BOM ids that are either the root resolved
        // above or links found on lines of BOMs already read through the
        // scoped client.
        selectAllIn(ids, (chunk, from, to) =>
          db
            .from("bom_items")
            .select(
              "id, bomId, linkedBomId, partId, itemNumber, partNumber, name, quantity, unit, unitCost, optionGroup, sortOrder"
            )
            .in("bomId", chunk)
            .order("sortOrder")
            .order("id")
            .range(from, to)
        ),
      ]);

      const lines = itemRows as Array<{
        id: string;
        bomId: string;
        linkedBomId: string | null;
        partId: string | null;
        itemNumber: string | null;
        partNumber: string | null;
        name: string | null;
        quantity: number | null;
        unit: string | null;
        unitCost: number | null;
        optionGroup: string | null;
      }>;
      const facts = await loadPartCostFacts(
        db,
        tenantUser.tenantId,
        lines.map((l) => l.partId)
      );

      const itemsByBom = new Map<string, RollupBom["items"]>();
      for (const item of lines) {
        const resolved = resolveLineCost(
          item.unitCost,
          item.partId ? facts.get(item.partId) : undefined
        );
        const list = itemsByBom.get(item.bomId) || [];
        list.push({
          id: item.id,
          bomId: item.bomId,
          linkedBomId: item.linkedBomId,
          itemNumber: item.itemNumber || "",
          partNumber: item.partNumber,
          name: item.name || "",
          quantity: item.quantity ?? 0,
          unit: item.unit || "EA",
          unitCost: resolved.unitCost,
          costBasis: resolved.costBasis,
          optionGroup: item.optionGroup ?? null,
        });
        itemsByBom.set(item.bomId, list);
        // Queue sub-BOMs for the next round, skipping ones already loaded so
        // a cycle in the data cannot loop the walk.
        if (
          item.linkedBomId &&
          !bomsById.has(item.linkedBomId) &&
          !ids.includes(item.linkedBomId)
        ) {
          toFetch.add(item.linkedBomId);
        }
      }

      for (const b of bomRows as Array<{ id: string; name: string; revision: string }>) {
        bomsById.set(b.id, { ...b, items: itemsByBom.get(b.id) || [] });
      }
    }

    try {
      const result = computeBomRollup(bomId, bomsById);
      return { bomId, bomName: rootBom.name, bomRevision: rootBom.revision, ...result };
    } catch (err) {
      if (err instanceof BomCycleError) {
        throw badRequest(err.message, { cyclePath: err.cyclePath });
      }
      if (err instanceof BomNotFoundError) throw notFound(err.message);
      throw err;
    }
  }
);
