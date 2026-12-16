import type { CostBasis } from "@/lib/bom-rollup";
import { selectAllIn } from "@/lib/paged-query";
import type { ScopedDb } from "@/lib/tenant-db";

/**
 * What one BOM line costs, and who says so. The single answer to that
 * question, used by every place that shows or sums a line's cost: the items
 * table, the BOM's flat total, the rollup, the export, baselines and compare.
 *
 * Each line resolves in descending order of authority
 * (docs/decisions/erp-ownership.md):
 *
 *   1. `bom_items.unitCost`: an override someone typed on this line
 *   2. the part's `unitCost`: the real figure, owned by the ERP once locked
 *   3. the part's `estimatedCost`: an engineer's figure
 *
 * Before this there were three answers. Adding a line copied a price onto it,
 * which every later reader took for a deliberate override, so a part's price
 * change never reached a rollup. The table preferred the live part and hid a
 * real override. The flat total read the copy. Migration 071 clears the
 * copies, and nothing writes one any more: `bom_items.unitCost` is non-null
 * only when a person put a number there.
 *
 * The vendor column follows the same rule. A typed `bom_items.vendor` is an
 * override; otherwise the line shows the part's primary vendor, live.
 */

export interface PartCostFacts {
  unitCost: number | null;
  estimatedCost: number | null;
  /** The primary vendor's name, or null when the part has none. */
  primaryVendor: string | null;
}

export interface ResolvedLineCost {
  unitCost: number | null;
  costBasis: CostBasis;
}

/** Resolve one line. `part` is undefined for a free-text or sub-assembly line. */
export function resolveLineCost(
  lineOverride: number | null | undefined,
  part: PartCostFacts | undefined
): ResolvedLineCost {
  if (lineOverride !== null && lineOverride !== undefined) {
    return { unitCost: Number(lineOverride), costBasis: "line" };
  }
  if (part?.unitCost !== null && part?.unitCost !== undefined) {
    return { unitCost: Number(part.unitCost), costBasis: "part" };
  }
  if (part?.estimatedCost !== null && part?.estimatedCost !== undefined) {
    return { unitCost: Number(part.estimatedCost), costBasis: "estimate" };
  }
  return { unitCost: null, costBasis: null };
}

/** The vendor a line shows: its own override, else the part's primary vendor. */
export function resolveLineVendor(
  lineVendor: string | null | undefined,
  part: PartCostFacts | undefined
): { vendor: string | null; vendorIsOverride: boolean } {
  if (lineVendor) return { vendor: lineVendor, vendorIsOverride: true };
  return { vendor: part?.primaryVendor ?? null, vendorIsOverride: false };
}

/**
 * The cost facts for every part in `partIds`, tenant-filtered. Chunked: a BOM
 * of a few hundred lines names a few hundred parts, and one `.in()` over all of
 * them is a URL the gateway refuses.
 *
 * Takes anything with `from`, so both the scoped client and the raw service
 * client of a route not yet converted fit. With the raw client `tenantId` is
 * what scopes the read; with the scoped client it is a second filter on top.
 */
export async function loadPartCostFacts(
  db: Pick<ScopedDb, "from">,
  tenantId: string,
  partIds: readonly (string | null | undefined)[]
): Promise<Map<string, PartCostFacts>> {
  const ids = [...new Set(partIds.filter((id): id is string => !!id))];
  const facts = new Map<string, PartCostFacts>();
  if (ids.length === 0) return facts;

  const [parts, primaryLinks] = await Promise.all([
    selectAllIn(ids, (chunk, from, to) =>
      db
        .from("parts")
        .select("id, unitCost, estimatedCost")
        .eq("tenantId", tenantId)
        .in("id", chunk)
        .order("id")
        .range(from, to)
    ),
    // `part_vendors` has no tenantId; it is read by part ids that the query
    // above scopes, and only a part found there is ever given a vendor.
    selectAllIn(ids, (chunk, from, to) =>
      db
        .from("part_vendors")
        .select("partId, vendor:vendors!part_vendors_vendorId_fkey(name)")
        .eq("isPrimary", true)
        .in("partId", chunk)
        .order("partId")
        .range(from, to)
    ),
  ]);

  const vendorByPart = new Map<string, string | null>();
  for (const row of primaryLinks as unknown as Array<{
    partId: string;
    vendor: { name: string } | { name: string }[] | null;
  }>) {
    const vendor = Array.isArray(row.vendor) ? row.vendor[0] : row.vendor;
    vendorByPart.set(row.partId, vendor?.name ?? null);
  }

  for (const row of parts as unknown as Array<{
    id: string;
    unitCost: number | null;
    estimatedCost: number | null;
  }>) {
    facts.set(row.id, {
      unitCost: row.unitCost ?? null,
      estimatedCost: row.estimatedCost ?? null,
      primaryVendor: vendorByPart.get(row.id) ?? null,
    });
  }
  return facts;
}
