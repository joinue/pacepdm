import { findBomContentLocks } from "@/lib/bom-lock";
import { selectAll, selectAllIn } from "@/lib/paged-query";
import type { ScopedDb } from "@/lib/tenant-db";

/**
 * How a BOM line's sub-assembly link relates to the sub-assembly's revisions,
 * and which BOM builds a part.
 *
 * A line links to one revision of a sub-assembly, by id. When the
 * sub-assembly is revised and the new revision released, the old one is
 * superseded (`supersededById`), but the line still names it. That is right
 * for a released parent: it was released with that revision and stays pinned
 * to it, as-built, until the parent itself is revised. It is wrong for a
 * parent still being drafted, which `repointDraftParents` moves forward on
 * release. Either way the UI needs to know when a link is behind, so it can
 * say "Rev B released" and, on an editable parent, offer to take it.
 */

type Reader = Pick<ScopedDb, "from">;

export interface CurrentRevision {
  id: string;
  revision: string;
  status: string;
}

const MAX_CHAIN = 50;

/**
 * For each superseded BOM in `bomIds`, the revision that is current now:
 * the end of its `supersededById` chain. BOMs that are not superseded are
 * absent from the map. Tenant scoping comes from the client passed in.
 */
export async function currentRevisionsOf(
  db: Reader,
  bomIds: readonly (string | null | undefined)[]
): Promise<Map<string, CurrentRevision>> {
  type Row = { id: string; revision: string; status: string; supersededById: string | null };
  const byId = new Map<string, Row>();
  let frontier = [...new Set(bomIds.filter((id): id is string => !!id))];

  for (let hop = 0; frontier.length > 0 && hop < MAX_CHAIN; hop++) {
    const rows = (await selectAllIn(frontier, (chunk, from, to) =>
      db
        .from("boms")
        .select("id, revision, status, supersededById")
        .is("deletedAt", null)
        .in("id", chunk)
        .order("id")
        .range(from, to)
    )) as unknown as Row[];
    for (const row of rows) byId.set(row.id, row);
    frontier = rows
      .map((r) => r.supersededById)
      .filter((id): id is string => !!id && !byId.has(id));
  }

  const result = new Map<string, CurrentRevision>();
  for (const id of new Set(bomIds.filter((v): v is string => !!v))) {
    let row = byId.get(id);
    if (!row?.supersededById) continue;
    const seen = new Set<string>([id]);
    while (row?.supersededById && !seen.has(row.supersededById)) {
      seen.add(row.supersededById);
      const next = byId.get(row.supersededById);
      if (!next) break;
      row = next;
    }
    if (row && row.id !== id) {
      result.set(id, { id: row.id, revision: row.revision, status: row.status });
    }
  }
  return result;
}

/**
 * The BOM that builds each part in `partIds`: the one current revision whose
 * `partId` is that part. A part with no BOM is a purchased or made leaf; a
 * part with one is an assembly, and a line adding it should link to its BOM
 * rather than sit in the parent as a leaf. That is the rule that keeps the
 * structure whole however a line is entered (picked from the library,
 * imported by part number, or typed).
 *
 * "Current" excludes superseded revisions and a draft revision whose
 * predecessor is still in effect: until B is released, A is what the part is
 * built from. A part with two BOMs that are both in effect is ambiguous and
 * left unlinked rather than guessed. `excludeBomId` keeps a BOM from being
 * offered as its own child.
 */
export async function assemblyBomsForParts(
  db: Reader,
  partIds: readonly (string | null | undefined)[],
  excludeBomId?: string
): Promise<Map<string, string>> {
  const ids = [...new Set(partIds.filter((id): id is string => !!id))];
  const result = new Map<string, string>();
  if (ids.length === 0) return result;

  type Row = { id: string; partId: string; previousRevisionId: string | null };
  const rows = (await selectAllIn(ids, (chunk, from, to) =>
    db
      .from("boms")
      .select("id, partId, previousRevisionId")
      .is("deletedAt", null)
      .is("supersededById", null)
      .in("partId", chunk)
      .order("id")
      .range(from, to)
  )) as unknown as Row[];

  const live = rows.filter((r) => r.id !== excludeBomId);
  const liveIds = new Set(live.map((r) => r.id));
  const byPart = new Map<string, string[]>();
  for (const row of live) {
    // A pending revision: its predecessor is still current, so it is not in
    // effect yet.
    if (row.previousRevisionId && liveIds.has(row.previousRevisionId)) continue;
    byPart.set(row.partId, [...(byPart.get(row.partId) ?? []), row.id]);
  }
  for (const [partId, boms] of byPart) {
    if (boms.length === 1) result.set(partId, boms[0]);
  }
  return result;
}

/**
 * Move draft parents onto a newly released revision.
 *
 * Called when `toBomId` is released and retires `fromBomId`. A parent still
 * in DRAFT, and free to edit (not carried by an in-flight ECO), is being
 * worked on: the sub-assembly it means is the current one, so its lines move
 * forward. Any other parent keeps its link. A released parent was released
 * with `fromBomId` and stays as-built until it is itself revised; one under
 * review or on an ECO stays exactly as its reviewers are seeing it. The items
 * table shows those lines as "Rev B released" either way.
 *
 * Returns the parents that moved, for the audit entry and the toast.
 */
export async function repointDraftParents(
  db: ScopedDb,
  tenantId: string,
  fromBomId: string,
  toBomId: string
): Promise<{ id: string; name: string; revision: string }[]> {
  // lint-conventions-allow: child-table-direct-query — `bom_items` has no
  // tenantId. Read by a BOM id the caller resolved through the scoped
  // client; the parents found are then read through it, so another tenant's
  // BOM can never be among those updated.
  //
  // Paged (src/lib/paged-query.ts): a common sub-assembly can be on more
  // lines than one response carries, and a parent missed here keeps pointing
  // at the retired revision.
  const links = await selectAll<{ bomId: string }>((from, to) =>
    db
      .from("bom_items")
      .select("id, bomId")
      .eq("linkedBomId", fromBomId)
      .order("id")
      .range(from, to)
  );
  const parentIds = [...new Set(links.map((l) => l.bomId))];
  if (parentIds.length === 0) return [];

  const parents = (await selectAllIn(parentIds, (chunk, from, to) =>
    db
      .from("boms")
      .select("id, name, revision, status")
      .eq("status", "DRAFT")
      .is("deletedAt", null)
      .in("id", chunk)
      .order("id")
      .range(from, to)
  )) as unknown as Array<{ id: string; name: string; revision: string; status: string }>;

  const locks = await findBomContentLocks(db, tenantId, parents);
  const movable = parents.filter((p) => !locks.has(p.id) && p.id !== toBomId);
  if (movable.length === 0) return [];

  // lint-conventions-allow: child-table-direct-query — limited to the parents
  // just read through the scoped client.
  const { error: updateError } = await db
    .from("bom_items")
    .update({ linkedBomId: toBomId, updatedAt: new Date().toISOString() })
    .eq("linkedBomId", fromBomId)
    .in(
      "bomId",
      movable.map((p) => p.id)
    );
  if (updateError) throw new Error(updateError.message);
  return movable.map(({ id, name, revision }) => ({ id, name, revision }));
}
