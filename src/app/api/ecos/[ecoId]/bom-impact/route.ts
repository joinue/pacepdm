import { withTenant, notFound } from "@/lib/api-route";
import { z, uuid } from "@/lib/validation";
import { selectAll, selectAllIn } from "@/lib/paged-query";
import { loadPartCostFacts, resolveLineCost } from "@/lib/bom-line-cost";

/**
 * GET /api/ecos/[ecoId]/bom-impact
 *
 * Returns every BOM that contains parts affected by this ECO, along with
 * the specific line items that will see a revision bump on implementation.
 * Designed for the ECO review flow: an approver opens the ECO and sees
 * the downstream BOM impact without leaving the page.
 *
 * The query walks: eco_items (partId) → bom_items (partId) → boms,
 * then enriches each hit with the ECO item's fromRevision/toRevision so
 * the UI can show "PN-100: A → B" per line.
 *
 * Only BOMs in effect count. A superseded revision is retired: it stays as
 * the record of what was built, but no change lands on it, and listing it
 * beside its successor counted the same assembly twice.
 *
 * Every read is paged (src/lib/paged-query.ts): impact is reviewed before
 * approval, and a list cut off at PostgREST's row cap would understate it
 * with nothing to say so.
 */

const ParamsSchema = z.object({ ecoId: uuid });

interface AffectedBomItem {
  itemNumber: string;
  partNumber: string;
  partName: string;
  currentRevision: string;
  toRevision: string;
  quantity: number;
  /** The line's resolved unit cost (lib/bom-line-cost.ts), as the BOM shows it. */
  unitCost: number | null;
}

interface AffectedBom {
  bomId: string;
  bomName: string;
  bomRevision: string | null;
  bomStatus: string;
  affectedItems: AffectedBomItem[];
  totalItems: number;
}

interface BomImpactResponse {
  affectedBoms: AffectedBom[];
  summary: {
    totalBoms: number;
    totalItemsAffected: number;
  };
}

export const GET = withTenant({ params: ParamsSchema }, async ({ db, tenantUser, params }) => {
  const { ecoId } = params;

  const { data: eco } = await db
    .from("ecos")
    .select("id")
    .eq("id", ecoId)
    .is("deletedAt", null)
    .maybeSingle();
  if (!eco) throw notFound("ECO not found");

  // Step 1: every part this ECO affects, with the planned revision change.
  // lint-conventions-allow: child-table-direct-query — `eco_items` has no
  // tenantId; read by the ECO id the scoped read above just resolved.
  const ecoItems = (await selectAll((from, to) =>
    db
      .from("eco_items")
      .select("id, partId, fromRevision, toRevision")
      .eq("ecoId", ecoId)
      .not("partId", "is", null)
      .order("id")
      .range(from, to)
  )) as Array<{ partId: string; fromRevision: string | null; toRevision: string | null }>;

  const empty: BomImpactResponse = {
    affectedBoms: [],
    summary: { totalBoms: 0, totalItemsAffected: 0 },
  };
  if (ecoItems.length === 0) return empty;

  const partRevMap = new Map<string, { from: string | null; to: string | null }>();
  for (const item of ecoItems) {
    partRevMap.set(item.partId, { from: item.fromRevision ?? null, to: item.toRevision ?? null });
  }
  const affectedPartIds = Array.from(partRevMap.keys());

  // Step 2: every BOM line that references one of these parts, joined to its
  // BOM and part. `bom_items` has no tenantId, so the BOM's tenant is checked
  // on each row below; the part ids came from this tenant's ECO.
  // lint-conventions-allow: child-table-direct-query — scoped per row by the
  // joined BOM's tenantId, which is compared to the caller's below.
  const bomItemRows = (await selectAllIn(affectedPartIds, (chunk, from, to) =>
    db
      .from("bom_items")
      .select(
        "id, itemNumber, quantity, unitCost, partId, " +
          "part:parts!bom_items_partId_fkey(id, partNumber, name, revision, deletedAt), " +
          "bom:boms!bom_items_bomId_fkey(id, name, revision, status, tenantId, deletedAt, supersededById)"
      )
      .in("partId", chunk)
      .order("id")
      .range(from, to)
  )) as unknown as Array<Record<string, unknown>>;

  type JoinedBom = {
    id: string;
    name: string;
    revision: string | null;
    status: string;
    tenantId: string;
    deletedAt: string | null;
    supersededById: string | null;
  };
  type JoinedPart = {
    id: string;
    partNumber: string;
    name: string;
    revision: string;
    deletedAt: string | null;
  };
  const one = <T>(v: unknown): T | null =>
    (Array.isArray(v) ? (v[0] ?? null) : (v ?? null)) as T | null;

  const costFacts = await loadPartCostFacts(db, tenantUser.tenantId, affectedPartIds);

  // Step 3: group by BOM, keeping this tenant's BOMs in effect only.
  const bomMap = new Map<string, AffectedBom>();
  for (const row of bomItemRows) {
    const bom = one<JoinedBom>(row.bom);
    const part = one<JoinedPart>(row.part);
    if (!bom || !part) continue;
    if (bom.tenantId !== tenantUser.tenantId || bom.deletedAt || bom.supersededById) continue;
    if (part.deletedAt) continue;

    const revInfo = partRevMap.get(part.id);
    if (!revInfo) continue;

    let entry = bomMap.get(bom.id);
    if (!entry) {
      entry = {
        bomId: bom.id,
        bomName: bom.name,
        bomRevision: bom.revision,
        bomStatus: bom.status,
        affectedItems: [],
        totalItems: 0,
      };
      bomMap.set(bom.id, entry);
    }

    entry.affectedItems.push({
      itemNumber: (row.itemNumber as string) ?? "",
      partNumber: part.partNumber,
      partName: part.name,
      currentRevision: revInfo.from ?? part.revision,
      toRevision: revInfo.to ?? part.revision,
      quantity: (row.quantity as number) ?? 0,
      unitCost: resolveLineCost(row.unitCost as number | null, costFacts.get(part.id)).unitCost,
    });
  }

  // Step 4: total line counts per BOM, so the UI can say "3 of 15 items".
  if (bomMap.size > 0) {
    const countRows = (await selectAllIn(Array.from(bomMap.keys()), (chunk, from, to) =>
      // lint-conventions-allow: child-table-direct-query — read by BOM ids
      // that passed the tenant check above.
      db.from("bom_items").select("id, bomId").in("bomId", chunk).order("id").range(from, to)
    )) as Array<{ bomId: string }>;
    const totals = new Map<string, number>();
    for (const r of countRows) totals.set(r.bomId, (totals.get(r.bomId) ?? 0) + 1);
    for (const [bomId, entry] of bomMap) entry.totalItems = totals.get(bomId) ?? 0;
  }

  const affectedBoms = Array.from(bomMap.values());
  const response: BomImpactResponse = {
    affectedBoms,
    summary: {
      totalBoms: affectedBoms.length,
      totalItemsAffected: affectedBoms.reduce((n, b) => n + b.affectedItems.length, 0),
    },
  };
  return response;
});
