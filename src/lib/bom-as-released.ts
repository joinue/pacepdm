import type { ScopedDb } from "@/lib/tenant-db";
import type { BomSnapshotItem } from "@/lib/bom-snapshot";

/**
 * What a BOM was released with: the revision each of its parts was at, read
 * from the baseline captured the moment it was released.
 *
 * A part line stores no revision, so the items table and the export showed
 * each part's revision as it is today, on released and superseded BOMs too.
 * Release a child part at Rev C and its parent, released months ago with
 * Rev B, said "Rev C": the released record changed under the reader.
 *
 * Nothing is stored or repointed for this (docs/decisions/bom-structure.md).
 * The baseline already holds the answer; this reads it.
 */
export interface ReleaseBaseline {
  /** When the baseline was captured, which is when the BOM was released. */
  snapshotAt: string;
  /** bom_items id → the part revision on that line at release. */
  partRevisionByItem: Map<string, string | null>;
}

/** A BOM in one of these statuses shows what it was released with. */
export function showsAsReleased(status: string | null | undefined): boolean {
  return status === "RELEASED" || status === "OBSOLETE";
}

/**
 * The baseline captured when this BOM was released, by hand or by an ECO.
 * Null when there is none (a BOM released before baselines were captured):
 * the caller then shows live values, as it always did.
 */
export async function loadReleaseBaseline(
  db: ScopedDb,
  bomId: string
): Promise<ReleaseBaseline | null> {
  const { data } = await db
    .from("bom_snapshots")
    .select("snapshotAt, items")
    .eq("bomId", bomId)
    .in("trigger", ["RELEASE", "ECO_IMPLEMENT"])
    .order("snapshotAt", { ascending: false })
    .limit(1);
  const snapshot = (
    (data ?? []) as Array<{ snapshotAt: string; items: BomSnapshotItem[] | null }>
  )[0];
  if (!snapshot) return null;

  const partRevisionByItem = new Map<string, string | null>();
  for (const item of snapshot.items ?? []) {
    if (item.part) partRevisionByItem.set(item.id, item.part.revision ?? null);
  }
  return { snapshotAt: snapshot.snapshotAt, partRevisionByItem };
}
