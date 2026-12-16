import type { SupabaseClient } from "@supabase/supabase-js";
import { walkBomLineage } from "@/lib/bom-lineage";
import { selectAll } from "@/lib/paged-query";
import type { BomSnapshotItem } from "@/lib/bom-snapshot";

/**
 * What a BOM share link shows.
 *
 * A BOM link is live, like a file link: it shows the released revision in
 * effect, and follows the BOM when a newer revision is released. It used to
 * show the one row it was made for, in whatever state that row was in: a
 * Draft was readable by a supplier with nothing to mark it, and a link to
 * Rev A went on showing Rev A after Rev B replaced it.
 *
 * A frozen record of what shipped is a release link. See
 * docs/decisions/supplier-access.md.
 */

export interface SharedBomRevision {
  id: string;
  name: string;
  revision: string | null;
  status: string;
  previousRevisionId: string | null;
  supersededById: string | null;
}

export type SharedBomPick =
  | { kind: "show"; bom: SharedBomRevision; isPreliminary: boolean }
  /** Released-only link, and no revision of this BOM is released. */
  | { kind: "not_released" }
  /** The BOM was made Obsolete and nothing replaced it. */
  | { kind: "withdrawn" };

/**
 * Which revision a link shows, from the BOM's lineage oldest first.
 *
 * Released-only: the released revision that has not been superseded. A link
 * that opted into work in progress: the newest revision, marked preliminary
 * unless it is that released one.
 */
export function pickSharedBom(lineage: SharedBomRevision[], includeWip: boolean): SharedBomPick {
  const newest = lineage[lineage.length - 1];
  if (!newest) return { kind: "not_released" };
  const inEffect = [...lineage]
    .reverse()
    .find((r) => r.status === "RELEASED" && r.supersededById === null);

  if (includeWip) {
    // Obsolete with nothing after it: withdrawn, and "preliminary" would be
    // the wrong word for it.
    if (newest.status === "OBSOLETE") {
      return inEffect
        ? { kind: "show", bom: inEffect, isPreliminary: false }
        : { kind: "withdrawn" };
    }
    return { kind: "show", bom: newest, isPreliminary: newest.status !== "RELEASED" };
  }

  if (inEffect) return { kind: "show", bom: inEffect, isPreliminary: false };
  return newest.status === "OBSOLETE" ? { kind: "withdrawn" } : { kind: "not_released" };
}

const SELECT = "id, name, revision, status, previousRevisionId, supersededById";

/**
 * The lineage of the BOM a link was made for, oldest first; empty when that
 * BOM is gone. Every read is filtered to the token's tenant: this runs on the
 * service client, where nothing applies the filter for us.
 */
export async function loadSharedBomLineage(
  db: SupabaseClient,
  tenantId: string,
  bomId: string
): Promise<SharedBomRevision[]> {
  const byId = async (id: string) => {
    const { data } = await db
      .from("boms")
      .select(SELECT)
      .eq("id", id)
      .eq("tenantId", tenantId)
      .is("deletedAt", null)
      .maybeSingle();
    return (data as SharedBomRevision | null) ?? null;
  };
  const start = await byId(bomId);
  if (!start) return [];
  return walkBomLineage(
    {
      byId,
      successorOf: async (id) => {
        const { data } = await db
          .from("boms")
          .select(SELECT)
          .eq("previousRevisionId", id)
          .eq("tenantId", tenantId)
          .is("deletedAt", null)
          .order("createdAt", { ascending: true })
          .limit(1);
        return ((data ?? [])[0] as SharedBomRevision | undefined) ?? null;
      },
    },
    start
  );
}

export interface SharedBomLine {
  itemNumber: string | null;
  partNumber: string | null;
  name: string | null;
  /** The part's revision: as released for a released BOM, as it is now otherwise. */
  revision: string | null;
  quantity: number | null;
  unit: string | null;
  material: string | null;
  vendor: string | null;
}

interface RawLine {
  id: string;
  itemNumber: string | null;
  partNumber: string | null;
  name: string | null;
  quantity: number | null;
  unit: string | null;
  material: string | null;
  vendor: string | null;
  part: { partNumber: string | null; name: string | null; revision: string | null } | null;
}

/**
 * The lines of one revision, as a recipient sees them. No cost: a supplier
 * is not shown what the sender pays.
 *
 * A released BOM names each part at the revision it was released with, read
 * from the baseline taken at release (lib/bom-as-released.ts says why). A
 * preliminary one shows the part as it is today.
 */
export async function loadSharedBomLines(
  db: SupabaseClient,
  tenantId: string,
  bom: SharedBomRevision
): Promise<SharedBomLine[]> {
  // bom_items has no tenantId. The BOM was resolved inside the token's
  // tenant by loadSharedBomLineage, and the part join is to that BOM's lines.
  const rows = (await selectAll((from, to) =>
    db
      .from("bom_items")
      .select(
        "id, itemNumber, partNumber, name, quantity, unit, material, vendor, sortOrder, " +
          "part:parts!bom_items_partId_fkey(partNumber, name, revision)"
      )
      .eq("bomId", bom.id)
      .order("sortOrder")
      .order("id")
      .range(from, to)
  )) as unknown as RawLine[];

  const releasedRevision = new Map<string, string | null>();
  if (bom.status === "RELEASED") {
    const { data } = await db
      .from("bom_snapshots")
      .select("items")
      .eq("bomId", bom.id)
      .eq("tenantId", tenantId)
      .in("trigger", ["RELEASE", "ECO_IMPLEMENT"])
      .order("snapshotAt", { ascending: false })
      .limit(1);
    const items = ((data ?? [])[0] as { items: BomSnapshotItem[] | null } | undefined)?.items;
    for (const item of items ?? []) {
      if (item.part) releasedRevision.set(item.id, item.part.revision ?? null);
    }
  }

  return rows.map((r) => ({
    itemNumber: r.itemNumber ?? null,
    partNumber: r.part?.partNumber ?? r.partNumber ?? null,
    name: r.part?.name ?? r.name ?? null,
    revision: releasedRevision.has(r.id)
      ? (releasedRevision.get(r.id) ?? null)
      : (r.part?.revision ?? null),
    quantity: r.quantity ?? null,
    unit: r.unit ?? null,
    material: r.material ?? null,
    vendor: r.vendor ?? null,
  }));
}
