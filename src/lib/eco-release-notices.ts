import type { ScopedDb } from "@/lib/tenant-db";
import { selectAllIn } from "@/lib/paged-query";

/**
 * Who is told what when an ECO releases its changes.
 *
 * Two things were missing. The workspace-wide notice said "3 files released"
 * and named none of them, so it could not be acted on without opening the
 * ECO. And the person who built a BOM heard nothing when a part on it was
 * released at a new revision, which is the event that makes their BOM out of
 * date.
 */

/** "A", "A and B", "A, B and C", "A, B, C, D and 3 more". */
export function listSome(names: string[], max = 4): string {
  const shown = names.slice(0, max);
  const more = names.length - shown.length;
  if (more > 0) return `${shown.join(", ")} and ${more} more`;
  if (shown.length <= 1) return shown[0] ?? "";
  return `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}`;
}

/**
 * What an ECO released, as the end of a sentence: "RVW-1001 at Rev C,
 * bracket-drawing.pdf and 1 file in a restricted folder". Empty when it
 * released nothing.
 *
 * `hiddenFiles` is the count of files in folders with their own access rules.
 * Everyone in the workspace reads this notice, so those are counted, never
 * named.
 */
export function describeReleased(released: {
  parts: { partNumber: string; toRevision: string }[];
  files: string[];
  hiddenFiles: number;
  boms: string[];
}): string {
  const things = [
    ...released.parts.map((p) => `${p.partNumber} at Rev ${p.toRevision}`),
    ...released.boms.map((name) => `BOM ${name}`),
    ...released.files,
  ];
  const hidden =
    released.hiddenFiles > 0
      ? `${released.hiddenFiles} file${released.hiddenFiles === 1 ? "" : "s"} in ${released.hiddenFiles === 1 ? "a restricted folder" : "restricted folders"}`
      : null;
  const named = listSome(things, 6);
  if (named && hidden) return `${named}, and ${hidden}`;
  return named || hidden || "";
}

export interface BomNotice {
  /** The person who created the BOMs: a BOM has no owner beyond that. */
  creatorId: string;
  boms: { id: string; name: string; revision: string | null }[];
  /** The parts on those BOMs that were released, as "RVW-1001 at Rev C". */
  parts: string[];
}

/**
 * For each person who created a current BOM that carries one of these parts:
 * which of their BOMs, and which parts. "Current" leaves out a BOM that is
 * obsolete, superseded by a later revision, or deleted: nobody builds from
 * those.
 */
export async function bomCreatorsToTell(
  db: ScopedDb,
  /** `toRevision` is left out for a part that was made obsolete: it has none. */
  parts: { id: string; partNumber: string; toRevision?: string }[]
): Promise<BomNotice[]> {
  if (parts.length === 0) return [];
  const partById = new Map(parts.map((p) => [p.id, p]));

  // lint-conventions-allow: child-table-direct-query — `bom_items` has no
  // tenantId; the BOMs these lines belong to are read through the scoped
  // client just below, which drops any outside the tenant.
  const lines = await selectAllIn<{ bomId: string; partId: string }>(
    [...partById.keys()],
    (chunk, from, to) =>
      db
        .from("bom_items")
        .select("id, bomId, partId")
        .in("partId", chunk)
        .order("id")
        .range(from, to)
  );
  const partsByBom = new Map<string, Set<string>>();
  for (const line of lines) {
    const set = partsByBom.get(line.bomId) ?? new Set<string>();
    set.add(line.partId);
    partsByBom.set(line.bomId, set);
  }

  const boms = await selectAllIn<{
    id: string;
    name: string;
    revision: string | null;
    status: string;
    createdById: string | null;
    supersededById: string | null;
  }>([...partsByBom.keys()], (chunk, from, to) =>
    db
      .from("boms")
      .select("id, name, revision, status, createdById, supersededById")
      .in("id", chunk)
      .is("deletedAt", null)
      .order("id")
      .range(from, to)
  );

  const byCreator = new Map<string, { boms: BomNotice["boms"]; partIds: Set<string> }>();
  for (const bom of boms) {
    if (!bom.createdById || bom.status === "OBSOLETE" || bom.supersededById) continue;
    const entry = byCreator.get(bom.createdById) ?? { boms: [], partIds: new Set<string>() };
    entry.boms.push({ id: bom.id, name: bom.name, revision: bom.revision });
    for (const partId of partsByBom.get(bom.id) ?? []) entry.partIds.add(partId);
    byCreator.set(bom.createdById, entry);
  }

  return [...byCreator.entries()].map(([creatorId, entry]) => ({
    creatorId,
    boms: entry.boms,
    parts: [...entry.partIds].map((id) => {
      const part = partById.get(id)!;
      return part.toRevision ? `${part.partNumber} at Rev ${part.toRevision}` : part.partNumber;
    }),
  }));
}

/** "RVW-1001 at Rev C was released by ECO-0011. It is on your BOM RVW-2000 Rev A." */
export function bomNoticeMessage(notice: BomNotice, ecoNumber: string): string {
  const bomNames = notice.boms.map((b) => (b.revision ? `${b.name} Rev ${b.revision}` : b.name));
  const one = notice.parts.length === 1;
  return (
    `${listSome(notice.parts)} ${one ? "was" : "were"} released by ${ecoNumber}. ` +
    `${one ? "It is" : "They are"} on your BOM${bomNames.length === 1 ? "" : "s"} ${listSome(bomNames)}.`
  );
}

/**
 * The same notice for a part an ECO made obsolete (an item added as Remove,
 * migration 083). A BOM that still carries it cannot be built as drawn, and
 * until this nothing told the person who made the BOM.
 */
export function bomObsoleteMessage(notice: BomNotice, ecoNumber: string): string {
  const bomNames = notice.boms.map((b) => (b.revision ? `${b.name} Rev ${b.revision}` : b.name));
  const one = notice.parts.length === 1;
  return (
    `${listSome(notice.parts)} ${one ? "was" : "were"} made obsolete by ${ecoNumber}. ` +
    `${one ? "It is" : "They are"} still on your BOM${bomNames.length === 1 ? "" : "s"} ${listSome(bomNames)}.`
  );
}

/** What an ECO made obsolete, as the end of a sentence. Empty when nothing. */
export function describeObsoleted(made: {
  parts: { partNumber: string }[];
  files: string[];
  boms: string[];
}): string {
  return listSome([
    ...made.parts.map((p) => p.partNumber),
    ...made.boms.map((name) => `BOM ${name}`),
    ...made.files,
  ]);
}
