/**
 * What each share link carries, as it stands now: when it was last released,
 * and whether it has been made obsolete. The rules that turn this into
 * "needs attention" are in `share-link-attention.ts`.
 *
 * Takes a raw client and filters every read by the tenantId it is handed, in
 * the shape of `buildPartPackage`: the public share page calls it with the
 * service client, and wrapped routes pass `db.unscoped(reason)`.
 *
 * When something was released:
 *
 *   file  `files.releasedAt` (migration 077).
 *   part  the latest of: an implemented change order that carries the part
 *         (`ecos.implementedAt`; a part's revision moves only through one), and
 *         the release of any document of it that its creator can open.
 *   BOM   the release snapshot of the revision the link shows
 *         (`bom_snapshots`, RELEASE or ECO_IMPLEMENT).
 *
 * A release link is history and never moves.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { FolderFilter } from "@/lib/folder-access";
import { isObsoleteState } from "@/lib/lifecycle-states";
import { selectAllIn } from "@/lib/paged-query";
import { instantMs, type LinkStanding } from "@/lib/share-link-attention";
import { shareFolderFilter } from "@/lib/share-scope";
import type { ShareTokenRow } from "@/lib/share-tokens";
import { loadSharedBomLineage, pickSharedBom } from "@/lib/shared-bom";

type LinkRow = Pick<
  ShareTokenRow,
  "id" | "tenantId" | "resourceType" | "resourceId" | "createdById" | "includeWip"
>;

/** The later of two stored times, as stored. */
function later(a: string | null, b: string | null | undefined): string | null {
  if (!b) return a;
  if (!a) return b;
  return (instantMs(b) ?? 0) > (instantMs(a) ?? 0) ? b : a;
}

/**
 * When an implemented change order last carried each of these parts. A part's
 * revision only moves when one is implemented.
 */
export async function partsRevisedAt(
  db: SupabaseClient,
  tenantId: string,
  partIds: string[]
): Promise<Map<string, string>> {
  const revised = new Map<string, string>();
  if (partIds.length === 0) return revised;
  // `eco_items` has no tenantId; the ECOs these rows name are read inside the
  // tenant just below, which drops any that are not its own.
  const items = await selectAllIn<{ ecoId: string; partId: string }>(partIds, (chunk, from, to) =>
    db.from("eco_items").select("id, ecoId, partId").in("partId", chunk).order("id").range(from, to)
  );
  const ecos = await selectAllIn<{ id: string; implementedAt: string | null }>(
    items.map((i) => i.ecoId),
    (chunk, from, to) =>
      db
        .from("ecos")
        .select("id, implementedAt")
        .eq("tenantId", tenantId)
        .in("id", chunk)
        .not("implementedAt", "is", null)
        .order("id")
        .range(from, to)
  );
  const implementedAt = new Map(ecos.map((e) => [e.id, e.implementedAt]));
  for (const item of items) {
    const at = implementedAt.get(item.ecoId);
    if (at) revised.set(item.partId, later(revised.get(item.partId) ?? null, at)!);
  }
  return revised;
}

/**
 * When the revision of a BOM a link shows was released, by BOM id. A BOM
 * released by hand and one released by a change order both leave a snapshot.
 */
export async function bomsReleasedAt(
  db: SupabaseClient,
  tenantId: string,
  bomIds: string[]
): Promise<Map<string, string>> {
  const released = new Map<string, string>();
  const snapshots = await selectAllIn<{ bomId: string; snapshotAt: string }>(
    bomIds,
    (chunk, from, to) =>
      db
        .from("bom_snapshots")
        .select("id, bomId, snapshotAt")
        .eq("tenantId", tenantId)
        .in("bomId", chunk)
        .in("trigger", ["RELEASE", "ECO_IMPLEMENT"])
        .order("id")
        .range(from, to)
  );
  for (const s of snapshots)
    released.set(s.bomId, later(released.get(s.bomId) ?? null, s.snapshotAt)!);
  return released;
}

interface FileRow {
  id: string;
  folderId: string | null;
  lifecycleState: string | null;
  releasedAt: string | null;
  deletedAt: string | null;
}

/** Each link's standing, by link id. A link whose record is gone has none. */
export async function loadLinkStandings(
  db: SupabaseClient,
  tenantId: string,
  rows: readonly LinkRow[]
): Promise<Map<string, LinkStanding>> {
  const standings = new Map<string, LinkStanding>();
  const of = (type: string) => rows.filter((r) => r.resourceType === type);

  // ── Files ──
  const fileLinks = of("file");
  const files = await selectAllIn<FileRow>(
    fileLinks.map((r) => r.resourceId),
    (chunk, from, to) =>
      db
        .from("files")
        .select("id, folderId, lifecycleState, releasedAt, deletedAt")
        .eq("tenantId", tenantId)
        .in("id", chunk)
        .order("id")
        .range(from, to)
  );
  const fileById = new Map(files.filter((f) => !f.deletedAt).map((f) => [f.id, f]));
  for (const link of fileLinks) {
    const file = fileById.get(link.resourceId);
    if (!file) continue;
    standings.set(link.id, {
      revisedAt: file.releasedAt,
      obsolete: isObsoleteState(file.lifecycleState),
    });
  }

  // ── Parts ──
  const partLinks = of("part");
  if (partLinks.length > 0) {
    const partIds = [...new Set(partLinks.map((r) => r.resourceId))];
    const parts = await selectAllIn<{
      id: string;
      lifecycleState: string | null;
      deletedAt: string | null;
    }>(partIds, (chunk, from, to) =>
      db
        .from("parts")
        .select("id, lifecycleState, deletedAt")
        .eq("tenantId", tenantId)
        .in("id", chunk)
        .order("id")
        .range(from, to)
    );
    const partById = new Map(parts.filter((p) => !p.deletedAt).map((p) => [p.id, p]));
    const live = [...partById.keys()];

    // `part_files` has no tenantId; it is keyed on parts read inside the
    // tenant above, and its files are read inside the tenant below.
    const links = await selectAllIn<{ partId: string; fileId: string }>(live, (chunk, from, to) =>
      db
        .from("part_files")
        .select("id, partId, fileId")
        .in("partId", chunk)
        .order("id")
        .range(from, to)
    );
    const documents = await selectAllIn<FileRow>(
      links.map((l) => l.fileId),
      (chunk, from, to) =>
        db
          .from("files")
          .select("id, folderId, lifecycleState, releasedAt, deletedAt")
          .eq("tenantId", tenantId)
          .in("id", chunk)
          .order("id")
          .range(from, to)
    );
    const documentById = new Map(documents.map((f) => [f.id, f]));
    const documentsOf = new Map<string, FileRow[]>();
    for (const l of links) {
      const file = documentById.get(l.fileId);
      if (!file || file.deletedAt || isObsoleteState(file.lifecycleState)) continue;
      documentsOf.set(l.partId, [...(documentsOf.get(l.partId) ?? []), file]);
    }
    const revisedByChange = await partsRevisedAt(db, tenantId, live);

    // A document counts only where the link's creator can open its folder:
    // the link does not show the others (lib/share-scope.ts), so their
    // release changes nothing the recipient sees.
    const filters = new Map<string, Promise<FolderFilter>>();
    const filterFor = (link: LinkRow) => {
      const key = link.createdById ?? "";
      if (!filters.has(key)) filters.set(key, shareFolderFilter(db, link));
      return filters.get(key)!;
    };

    for (const link of partLinks) {
      const part = partById.get(link.resourceId);
      if (!part) continue;
      const canView = await filterFor(link);
      let revisedAt = revisedByChange.get(part.id) ?? null;
      for (const file of documentsOf.get(part.id) ?? []) {
        if (canView(file.folderId)) revisedAt = later(revisedAt, file.releasedAt);
      }
      standings.set(link.id, { revisedAt, obsolete: isObsoleteState(part.lifecycleState) });
    }
  }

  // ── BOMs ──
  // Each link follows its BOM's revisions (lib/shared-bom.ts), so the revision
  // it shows is worked out link by link.
  const bomLinks = of("bom");
  const shown = new Map<string, { bomId: string | null; obsolete: boolean }>();
  for (const link of bomLinks) {
    const lineage = await loadSharedBomLineage(db, tenantId, link.resourceId);
    if (lineage.length === 0) continue;
    const pick = pickSharedBom(lineage, link.includeWip);
    shown.set(link.id, {
      bomId: pick.kind === "show" ? pick.bom.id : null,
      obsolete: pick.kind === "withdrawn",
    });
  }
  const bomReleased = await bomsReleasedAt(
    db,
    tenantId,
    [...shown.values()].map((s) => s.bomId).filter((id): id is string => !!id)
  );
  for (const [linkId, s] of shown) {
    standings.set(linkId, {
      revisedAt: s.bomId ? (bomReleased.get(s.bomId) ?? null) : null,
      obsolete: s.obsolete,
    });
  }

  // ── Releases ── never move.
  for (const link of of("release")) standings.set(link.id, { revisedAt: null, obsolete: false });

  // ── Packages ── each item stands as it would on a link of its own, made by
  // the same person with the same options; the package is as revised as its
  // latest item and obsolete if any item is.
  const packageLinks = of("package");
  if (packageLinks.length > 0) {
    const packages = await selectAllIn<{ id: string; deletedAt: string | null }>(
      packageLinks.map((l) => l.resourceId),
      (chunk, from, to) =>
        db
          .from("share_packages")
          .select("id, deletedAt")
          .eq("tenantId", tenantId)
          .in("id", chunk)
          .order("id")
          .range(from, to)
    );
    const live = packages.filter((p) => !p.deletedAt).map((p) => p.id);
    const items = await selectAllIn<{ packageId: string; itemType: string; itemId: string }>(
      live,
      (chunk, from, to) =>
        db
          .from("share_package_items")
          .select("id, packageId, itemType, itemId")
          .eq("tenantId", tenantId)
          .in("packageId", chunk)
          .order("id")
          .range(from, to)
    );
    const pseudo: LinkRow[] = [];
    const owner = new Map<string, string>();
    for (const link of packageLinks) {
      if (!live.includes(link.resourceId)) continue;
      standings.set(link.id, { revisedAt: null, obsolete: false });
      for (const item of items.filter((i) => i.packageId === link.resourceId)) {
        const id = `${link.id}:${item.itemType}:${item.itemId}`;
        owner.set(id, link.id);
        pseudo.push({
          ...link,
          id,
          resourceType: item.itemType as LinkRow["resourceType"],
          resourceId: item.itemId,
        });
      }
    }
    for (const [id, standing] of await loadLinkStandings(db, tenantId, pseudo)) {
      const linkId = owner.get(id)!;
      const current = standings.get(linkId)!;
      standings.set(linkId, {
        revisedAt: later(current.revisedAt, standing.revisedAt),
        obsolete: current.obsolete || standing.obsolete,
      });
    }
  }

  return standings;
}
