import { withTenant, notFound } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { z, uuid } from "@/lib/validation";
import { selectAll } from "@/lib/paged-query";
import type { ScopedDb } from "@/lib/tenant-db";
import { loadPartCostFacts, resolveLineCost, resolveLineVendor } from "@/lib/bom-line-cost";
import { diffLines, matchLines, type CompareLine as Line } from "@/lib/bom-compare";

/**
 * GET /api/boms/compare?a=<bomId>&b=<bomId>: a line-by-line diff of two BOMs,
 * usually two revisions of one.
 *
 * Lines are matched by what they are before where they sit: the same part,
 * then the same sub-assembly, then the same item number, then the same name.
 * Matching by item number first reported a renumbered BOM as every line
 * removed and re-added, and two different parts that happened to share a
 * position as one line "changed".
 *
 * Every compared value is what the items table shows: the live part's
 * identity, and the resolved cost and vendor (lib/bom-line-cost.ts). The
 * totals are the same flat totals the BOM header shows.
 */

const QuerySchema = z.object({ a: uuid, b: uuid });

interface RawLine {
  id: string;
  itemNumber: string;
  partId: string | null;
  linkedBomId: string | null;
  partNumber: string | null;
  name: string;
  quantity: number;
  unit: string;
  unitCost: number | null;
  material: string | null;
  vendor: string | null;
  part: { partNumber: string; name: string; material: string | null; unit: string | null } | null;
  linkedBom: { name: string; revision: string } | null;
}

async function linesOf(db: ScopedDb, tenantId: string, bomId: string): Promise<Line[]> {
  // lint-conventions-allow: child-table-direct-query — read by a bomId the
  // scoped read in the handler resolved first.
  const rows = (await selectAll((from, to) =>
    db
      .from("bom_items")
      .select(
        "id, itemNumber, partId, linkedBomId, partNumber, name, quantity, unit, unitCost, material, vendor, " +
          "part:parts!bom_items_partId_fkey(partNumber, name, material, unit), " +
          "linkedBom:boms!bom_items_linkedBomId_fkey(name, revision)"
      )
      .eq("bomId", bomId)
      .order("sortOrder")
      .order("id")
      .range(from, to)
  )) as unknown as RawLine[];

  const facts = await loadPartCostFacts(
    db,
    tenantId,
    rows.map((r) => r.partId)
  );
  return rows.map((r) => {
    const fact = r.partId ? facts.get(r.partId) : undefined;
    return {
      id: r.id,
      itemNumber: r.itemNumber,
      partId: r.partId,
      linkedBomId: r.linkedBomId,
      partNumber: r.part?.partNumber ?? r.partNumber,
      name: r.part?.name ?? r.name,
      quantity: r.quantity,
      unit: r.part?.unit ?? r.unit,
      unitCost: r.linkedBomId ? null : resolveLineCost(r.unitCost, fact).unitCost,
      material: r.part?.material ?? r.material,
      vendor: resolveLineVendor(r.vendor, fact).vendor,
      subAssembly: r.linkedBom ? `${r.linkedBom.name} Rev ${r.linkedBom.revision}` : null,
    };
  });
}

const flatTotal = (lines: Line[]) =>
  lines.reduce((sum, l) => sum + (l.unitCost ?? 0) * (l.quantity || 0), 0);

export const GET = withTenant(
  { permission: PERMISSIONS.FILE_VIEW, query: QuerySchema },
  async ({ db, tenantUser, query }) => {
    const [{ data: bomA }, { data: bomB }] = await Promise.all(
      [query.a, query.b].map((id) =>
        db
          .from("boms")
          .select("id, name, revision, status")
          .eq("id", id)
          .is("deletedAt", null)
          .maybeSingle()
      )
    );
    if (!bomA || !bomB) throw notFound("One or both BOMs not found");

    const [a, b] = await Promise.all([
      linesOf(db, tenantUser.tenantId, query.a),
      linesOf(db, tenantUser.tenantId, query.b),
    ]);
    const pairs = matchLines(a, b);
    const matchedB = new Set([...pairs.values()].map((l) => l.id));

    type Change = {
      type: "added" | "removed" | "changed" | "unchanged";
      itemNumber: string;
      name: string;
      a: Line | null;
      b: Line | null;
      diffs: string[];
    };
    const changes: Change[] = [];
    for (const lineA of a) {
      const lineB = pairs.get(lineA.id);
      if (!lineB) {
        changes.push({
          type: "removed",
          itemNumber: lineA.itemNumber,
          name: lineA.name,
          a: lineA,
          b: null,
          diffs: [],
        });
        continue;
      }
      const diffs = diffLines(lineA, lineB);
      changes.push({
        type: diffs.length > 0 ? "changed" : "unchanged",
        itemNumber: lineB.itemNumber,
        name: lineB.name,
        a: lineA,
        b: lineB,
        diffs,
      });
    }
    for (const lineB of b) {
      if (!matchedB.has(lineB.id)) {
        changes.push({
          type: "added",
          itemNumber: lineB.itemNumber,
          name: lineB.name,
          a: null,
          b: lineB,
          diffs: [],
        });
      }
    }

    return {
      bomA: { ...bomA, itemCount: a.length, totalCost: flatTotal(a) },
      bomB: { ...bomB, itemCount: b.length, totalCost: flatTotal(b) },
      changes,
      summary: {
        added: changes.filter((c) => c.type === "added").length,
        removed: changes.filter((c) => c.type === "removed").length,
        changed: changes.filter((c) => c.type === "changed").length,
        unchanged: changes.filter((c) => c.type === "unchanged").length,
      },
    };
  }
);
