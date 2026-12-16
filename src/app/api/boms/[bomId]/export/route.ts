import { NextResponse } from "next/server";
import { withTenant, notFound } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { z, uuid } from "@/lib/validation";
import { selectAll } from "@/lib/paged-query";
import { toCsv } from "@/lib/csv";
import type { ScopedDb } from "@/lib/tenant-db";
import {
  loadPartCostFacts,
  resolveLineCost,
  resolveLineVendor,
  type PartCostFacts,
} from "@/lib/bom-line-cost";
import { COST_BASIS_LABELS } from "@/lib/bom-cost-basis";

/**
 * GET /api/boms/[bomId]/export: the BOM as a CSV, sub-assemblies flattened
 * into indented item paths (1, 2, 2.1, 2.2…), up to five levels.
 *
 * Every column shows what the items table shows: the live part's number and
 * name over the line's copy, and the resolved cost and vendor
 * (lib/bom-line-cost.ts) with the basis beside the cost. "Cost Basis" is
 * also what lets the sheet be read back in: the BOM line import takes a
 * Unit Cost as an override only where the basis says it was one, so an
 * export → edit → re-import round trip does not freeze every live price.
 */

const ParamsSchema = z.object({ bomId: uuid });
const MAX_DEPTH = 5;

interface BomItemRow {
  itemNumber: string;
  partId: string | null;
  partNumber: string | null;
  name: string;
  description: string | null;
  quantity: number;
  unit: string;
  material: string | null;
  vendor: string | null;
  unitCost: number | null;
  linkedBomId: string | null;
  file: {
    name: string;
    partNumber: string | null;
    revision: string;
    lifecycleState: string;
  } | null;
  part: {
    partNumber: string;
    name: string;
    category: string;
    revision: string;
    material: string | null;
    unit: string | null;
  } | null;
}

async function itemsOf(db: ScopedDb, bomId: string): Promise<BomItemRow[]> {
  // lint-conventions-allow: child-table-direct-query — every bomId passed in
  // was first resolved through the scoped client (the root below, and each
  // linked BOM before it is descended into).
  const rows = await selectAll((from, to) =>
    db
      .from("bom_items")
      .select(
        "itemNumber, partId, partNumber, name, description, quantity, unit, material, vendor, unitCost, linkedBomId, " +
          "file:files!bom_items_fileId_fkey(name, partNumber, revision, lifecycleState), " +
          "part:parts!bom_items_partId_fkey(partNumber, name, category, revision, material, unit)"
      )
      .eq("bomId", bomId)
      .order("sortOrder")
      .order("id")
      .range(from, to)
  );
  return rows as unknown as BomItemRow[];
}

/** A filename the header can carry: no quotes, slashes or control characters. */
function safeFilename(name: string): string {
  return name.replace(/["\\/\r\n\t]/g, "_").trim() || "bom";
}

export const GET = withTenant(
  { permission: PERMISSIONS.FILE_VIEW, params: ParamsSchema },
  async ({ db, tenantUser, params }) => {
    const { data: bom } = await db
      .from("boms")
      .select("name, revision")
      .eq("id", params.bomId)
      .is("deletedAt", null)
      .maybeSingle();
    if (!bom) throw notFound("BOM not found");

    // Flatten sub-assemblies. Each linked BOM is re-read through the scoped
    // client before its lines are, so a line pointing outside the tenant
    // exports as a leaf rather than leaking another tenant's structure.
    const flat: { path: string; item: BomItemRow; depth: number }[] = [];
    const flatten = async (bomItems: BomItemRow[], prefix: string, depth: number) => {
      for (const item of bomItems) {
        flat.push({ path: `${prefix}${item.itemNumber}`, item, depth });
        if (!item.linkedBomId || depth >= MAX_DEPTH - 1) continue;
        const { data: linked } = await db
          .from("boms")
          .select("id")
          .eq("id", item.linkedBomId)
          .is("deletedAt", null)
          .maybeSingle();
        if (!linked) continue;
        await flatten(
          await itemsOf(db, item.linkedBomId),
          `${prefix}${item.itemNumber}.`,
          depth + 1
        );
      }
    };
    await flatten(await itemsOf(db, params.bomId), "", 0);

    const facts = await loadPartCostFacts(
      db,
      tenantUser.tenantId,
      flat.map((r) => r.item.partId)
    );

    const headers = [
      "Item #",
      "Part Number",
      "Name",
      "Description",
      "Qty",
      "Unit",
      "Level",
      "Material",
      "Vendor",
      "Unit Cost",
      "Cost Basis",
      "Ext. Cost",
      "Part Rev",
      "Part Category",
      "File",
      "File Rev",
      "File State",
    ];
    const rows = flat.map(({ path, item, depth }) => {
      const part = item.part;
      const fact: PartCostFacts | undefined = item.partId ? facts.get(item.partId) : undefined;
      const cost = resolveLineCost(item.unitCost, fact);
      const vendor = resolveLineVendor(item.vendor, fact);
      // A sub-assembly line costs what its children cost; those are the rows
      // under it, so it carries no figure of its own here.
      const isSub = !!item.linkedBomId;
      return [
        path,
        part?.partNumber ?? item.partNumber ?? item.file?.partNumber ?? "",
        part?.name ?? item.name,
        item.description ?? "",
        item.quantity,
        part?.unit ?? item.unit,
        depth + 1,
        part?.material ?? item.material ?? "",
        vendor.vendor ?? "",
        !isSub && cost.unitCost !== null ? cost.unitCost.toFixed(2) : "",
        !isSub && cost.costBasis ? COST_BASIS_LABELS[cost.costBasis] : "",
        !isSub && cost.unitCost !== null ? (cost.unitCost * item.quantity).toFixed(2) : "",
        part?.revision ?? "",
        part?.category ?? "",
        item.file?.name ?? "",
        item.file?.revision ?? "",
        item.file?.lifecycleState ?? "",
      ];
    });

    const filename = safeFilename(`${bom.name} Rev ${bom.revision}`);
    return new NextResponse(toCsv(headers, rows), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}.csv"; filename*=UTF-8''${encodeURIComponent(`${bom.name} Rev ${bom.revision}`)}.csv`,
      },
    });
  }
);
