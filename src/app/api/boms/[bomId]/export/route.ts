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
import { BOM_STATUS_LABELS } from "@/lib/status-flows";
import { loadReleaseBaseline, showsAsReleased, type ReleaseBaseline } from "@/lib/bom-as-released";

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
 *
 * A released or obsolete BOM is the exception to "what the table shows
 * today": its "Part Rev" is the revision it was released with, from the
 * baseline captured then (lib/bom-as-released.ts), with "Current Rev" beside
 * it, and the file says the BOM's status and release date.
 */

const ParamsSchema = z.object({ bomId: uuid });
const MAX_DEPTH = 5;

interface BomItemRow {
  id: string;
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
        "id, itemNumber, partId, partNumber, name, description, quantity, unit, material, vendor, unitCost, linkedBomId, " +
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
      .select("name, revision, status")
      .eq("id", params.bomId)
      .is("deletedAt", null)
      .maybeSingle();
    if (!bom) throw notFound("BOM not found");

    // A released or obsolete BOM exports what it was released with. Each
    // released sub-assembly answers from its own baseline, read once.
    const asReleased = showsAsReleased(bom.status as string);
    const baselines = new Map<string, ReleaseBaseline | null>();
    const baselineOf = async (bomId: string, status: string | null) => {
      if (!showsAsReleased(status)) return null;
      if (!baselines.has(bomId)) baselines.set(bomId, await loadReleaseBaseline(db, bomId));
      return baselines.get(bomId) ?? null;
    };
    const rootBaseline = await baselineOf(params.bomId, bom.status as string);

    // Flatten sub-assemblies. Each linked BOM is re-read through the scoped
    // client before its lines are, so a line pointing outside the tenant
    // exports as a leaf rather than leaking another tenant's structure.
    const flat: {
      path: string;
      item: BomItemRow;
      depth: number;
      baseline: ReleaseBaseline | null;
    }[] = [];
    const flatten = async (
      bomItems: BomItemRow[],
      prefix: string,
      depth: number,
      baseline: ReleaseBaseline | null
    ) => {
      for (const item of bomItems) {
        flat.push({ path: `${prefix}${item.itemNumber}`, item, depth, baseline });
        if (!item.linkedBomId || depth >= MAX_DEPTH - 1) continue;
        const { data: linked } = await db
          .from("boms")
          .select("id, status")
          .eq("id", item.linkedBomId)
          .is("deletedAt", null)
          .maybeSingle();
        if (!linked) continue;
        await flatten(
          await itemsOf(db, item.linkedBomId),
          `${prefix}${item.itemNumber}.`,
          depth + 1,
          asReleased ? await baselineOf(item.linkedBomId, linked.status as string) : null
        );
      }
    };
    await flatten(await itemsOf(db, params.bomId), "", 0, rootBaseline);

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
      // On a released BOM "Part Rev" is the revision it was released with;
      // these say what the part is at today, and what kind of export this is.
      ...(asReleased ? ["Current Rev", "BOM Status", "BOM Released"] : []),
    ];
    const releasedOn = rootBaseline ? rootBaseline.snapshotAt.slice(0, 10) : "";
    const statusLabel = BOM_STATUS_LABELS[bom.status as string] ?? (bom.status as string);
    const rows = flat.map(({ path, item, depth, baseline }) => {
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
        (baseline?.partRevisionByItem.get(item.id) ?? part?.revision) || "",
        part?.category ?? "",
        item.file?.name ?? "",
        item.file?.revision ?? "",
        item.file?.lifecycleState ?? "",
        ...(asReleased ? [part?.revision ?? "", statusLabel, releasedOn] : []),
      ];
    });

    // The file says what it is: "… Rev A (Released 2026-12-16)".
    const title =
      `${bom.name} Rev ${bom.revision}` +
      (asReleased ? ` (${statusLabel}${releasedOn ? ` ${releasedOn}` : ""})` : "");
    return new NextResponse(toCsv(headers, rows), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${safeFilename(title)}.csv"; filename*=UTF-8''${encodeURIComponent(title)}.csv`,
      },
    });
  }
);
