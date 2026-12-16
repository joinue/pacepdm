import type { ScopedDb } from "@/lib/tenant-db";
import { selectAll, selectAllIn } from "@/lib/paged-query";
import { isReleasedState } from "@/lib/lifecycle-states";
import { BOM_STATUS_LABELS } from "@/lib/status-flows";

/**
 * The lines of a BOM that are not released, for the moment the BOM is.
 *
 * A BOM with a work-in-progress part on it went Draft → In Review → Approved
 * → Released in six clicks with nothing said. Releasing it tells the shop the
 * structure is final, and one of its parts was not. The person releasing is
 * shown these lines first and may go back or release anyway (owner decision
 * D6); the list goes on the audit row either way, so the record says the BOM
 * was released knowing it.
 *
 * A line is not released when the part it names is not in the released state,
 * when the sub-assembly it points to is not a released BOM, or when it is
 * linked to neither.
 */
export interface UnreleasedLine {
  itemNumber: string | null;
  /** The part number, the sub-assembly's name, or the line's own name. */
  label: string;
  /** "WIP", "sub-assembly is Draft", "not linked to a part". */
  why: string;
}

interface ItemRow {
  id: string;
  itemNumber: string | null;
  partNumber: string | null;
  name: string | null;
  partId: string | null;
  linkedBomId: string | null;
}

export interface UnreleasedOptions {
  /**
   * Parts and BOMs about to be released by the same act, an ECO releasing its
   * changes: a line that names one of them is not a surprise.
   */
  releasing?: { partIds?: string[]; bomIds?: string[] };
}

/**
 * @param bomId a BOM the caller has already resolved through the scoped
 *   client, which is what makes reading its lines safe.
 */
export async function unreleasedBomLines(
  db: ScopedDb,
  bomId: string,
  options: UnreleasedOptions = {}
): Promise<UnreleasedLine[]> {
  // lint-conventions-allow: child-table-direct-query — `bom_items` has no
  // tenantId; the caller resolved the parent BOM through the scoped client.
  const items = await selectAll<ItemRow>((from, to) =>
    db
      .from("bom_items")
      .select("id, itemNumber, partNumber, name, partId, linkedBomId")
      .eq("bomId", bomId)
      .order("sortOrder")
      .order("id")
      .range(from, to)
  );

  const ids = (key: "partId" | "linkedBomId") => [
    ...new Set(items.map((i) => i[key]).filter((id): id is string => !!id)),
  ];
  const [parts, subAssemblies] = await Promise.all([
    selectAllIn<{ id: string; partNumber: string; lifecycleState: string }>(
      ids("partId"),
      (chunk, from, to) =>
        db
          .from("parts")
          .select("id, partNumber, lifecycleState")
          .in("id", chunk)
          .order("id")
          .range(from, to)
    ),
    selectAllIn<{ id: string; name: string; revision: string | null; status: string }>(
      ids("linkedBomId"),
      (chunk, from, to) =>
        db
          .from("boms")
          .select("id, name, revision, status")
          .in("id", chunk)
          .order("id")
          .range(from, to)
    ),
  ]);
  const partById = new Map(parts.map((p) => [p.id, p]));
  const bomById = new Map(subAssemblies.map((b) => [b.id, b]));
  const releasingParts = new Set(options.releasing?.partIds ?? []);
  const releasingBoms = new Set(options.releasing?.bomIds ?? []);

  const lines: UnreleasedLine[] = [];
  for (const item of items) {
    const fallback = item.partNumber ?? item.name ?? "Unnamed line";
    if (item.linkedBomId) {
      // A sub-assembly line answers for the BOM it points to.
      const sub = bomById.get(item.linkedBomId);
      if (sub?.status === "RELEASED" || releasingBoms.has(item.linkedBomId)) continue;
      lines.push({
        itemNumber: item.itemNumber,
        label: sub ? (sub.revision ? `${sub.name} Rev ${sub.revision}` : sub.name) : fallback,
        why: sub
          ? `sub-assembly is ${BOM_STATUS_LABELS[sub.status] ?? sub.status}`
          : "sub-assembly not found",
      });
    } else if (item.partId) {
      const part = partById.get(item.partId);
      if ((part && isReleasedState(part.lifecycleState)) || releasingParts.has(item.partId)) {
        continue;
      }
      lines.push({
        itemNumber: item.itemNumber,
        label: part?.partNumber ?? fallback,
        why: part?.lifecycleState ?? "part not found",
      });
    } else {
      lines.push({ itemNumber: item.itemNumber, label: fallback, why: "not linked to a part" });
    }
  }
  return lines;
}

/** "002 PRT-00001 (WIP)". */
export function describeLine(line: UnreleasedLine): string {
  return `${line.itemNumber ? `${line.itemNumber} ` : ""}${line.label} (${line.why})`;
}

/** "1 line is not released: 002 PRT-00001 (WIP)". Empty when every line is. */
export function describeUnreleasedLines(lines: UnreleasedLine[], show = 5): string {
  if (lines.length === 0) return "";
  const shown = lines.slice(0, show).map(describeLine).join(", ");
  const more = lines.length - show;
  return (
    `${lines.length} line${lines.length === 1 ? " is" : "s are"} not released: ${shown}` +
    (more > 0 ? `, and ${more} more` : "")
  );
}
