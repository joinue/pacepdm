/**
 * Share packages as the people who build them see them: what is in each, by
 * name, and the checks a route runs before storing an item.
 *
 * Server only, on the scoped client. What a recipient sees is
 * `share-package.ts`.
 */
import { notFound } from "@/lib/api-route";
import { canViewFolder, getFolderAccessScope, type TenantUserForAccess } from "@/lib/folder-access";
import { loadFile } from "@/lib/folder-access-guards";
import { selectAll, selectAllIn } from "@/lib/paged-query";
import type { PackageItemType, SharePackageItemRow } from "@/lib/share-package";
import type { ScopedDb } from "@/lib/tenant-db";

export interface PackageItemInput {
  itemType: PackageItemType;
  itemId: string;
}

/**
 * Throws `notFound` for an item the caller cannot add: gone, another
 * workspace's, or a file in a folder they cannot open. The item columns have
 * no foreign key (migration 096), so this is the only thing standing between
 * a request and a stored id.
 */
export async function checkPackageItems(
  db: ScopedDb,
  tenantUser: TenantUserForAccess,
  items: readonly PackageItemInput[]
): Promise<void> {
  for (const item of items) {
    if (item.itemType === "file") {
      await loadFile(db, tenantUser, item.itemId, "view");
      continue;
    }
    const table = item.itemType === "part" ? "parts" : "boms";
    const { data } = await db
      .from(table)
      .select("id")
      .eq("id", item.itemId)
      .is("deletedAt", null)
      .maybeSingle();
    if (!data) throw notFound(item.itemType === "part" ? "Part not found" : "BOM not found");
  }
}

/** One item as a package's page lists it. */
export interface ListedPackageItem {
  /** The item row, for removing it. */
  id: string;
  itemType: PackageItemType;
  itemId: string;
  name: string;
  /** A part's revision, a BOM's revision, a file's; null when it has none. */
  revision: string | null;
  /** Where it opens in the app; null when it is gone. */
  href: string | null;
}

/**
 * A package's items as this reader may see them, in order. A file in a folder
 * the reader cannot open is counted in `hidden`, never named.
 */
export async function listPackageItems(
  db: ScopedDb,
  tenantUser: TenantUserForAccess,
  packageId: string
): Promise<{ items: ListedPackageItem[]; hidden: number }> {
  const rows = await selectAll<SharePackageItemRow>((from, to) =>
    db
      .from("share_package_items")
      .select("id, packageId, itemType, itemId, position")
      .eq("packageId", packageId)
      .order("position")
      .order("id")
      .range(from, to)
  );
  rows.sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
  const ids = (type: PackageItemType) =>
    rows.filter((r) => r.itemType === type).map((r) => r.itemId);
  const [parts, files, boms] = await Promise.all([
    selectAllIn<{
      id: string;
      partNumber: string;
      name: string;
      revision: string | null;
      deletedAt: string | null;
    }>(ids("part"), (chunk, from, to) =>
      db
        .from("parts")
        .select("id, partNumber, name, revision, deletedAt")
        .in("id", chunk)
        .order("id")
        .range(from, to)
    ),
    selectAllIn<{
      id: string;
      name: string;
      revision: string | null;
      folderId: string;
      deletedAt: string | null;
    }>(ids("file"), (chunk, from, to) =>
      db
        .from("files")
        .select("id, name, revision, folderId, deletedAt")
        .in("id", chunk)
        .order("id")
        .range(from, to)
    ),
    selectAllIn<{ id: string; name: string; revision: string | null; deletedAt: string | null }>(
      ids("bom"),
      (chunk, from, to) =>
        db
          .from("boms")
          .select("id, name, revision, deletedAt")
          .in("id", chunk)
          .order("id")
          .range(from, to)
    ),
  ]);
  const scope = files.length > 0 ? await getFolderAccessScope(tenantUser) : null;
  const partById = new Map(parts.map((p) => [p.id, p]));
  const fileById = new Map(files.map((f) => [f.id, f]));
  const bomById = new Map(boms.map((b) => [b.id, b]));

  const items: ListedPackageItem[] = [];
  let hidden = 0;
  for (const row of rows) {
    const base = { id: row.id, itemType: row.itemType, itemId: row.itemId };
    if (row.itemType === "part") {
      const p = partById.get(row.itemId);
      items.push({
        ...base,
        name: p ? `${p.partNumber} ${p.name}`.trim() : "Part no longer in the workspace",
        revision: p?.revision ?? null,
        href: p && !p.deletedAt ? `/parts?partId=${p.id}` : null,
      });
    } else if (row.itemType === "file") {
      const f = fileById.get(row.itemId);
      if (f && scope && !canViewFolder(scope, f.folderId)) {
        hidden++;
        continue;
      }
      items.push({
        ...base,
        name: f?.name ?? "File no longer in the workspace",
        revision: f?.revision ?? null,
        href: f && !f.deletedAt ? `/vault?fileId=${f.id}` : null,
      });
    } else {
      const b = bomById.get(row.itemId);
      items.push({
        ...base,
        name: b?.name ?? "BOM no longer in the workspace",
        revision: b?.revision ?? null,
        href: b && !b.deletedAt ? `/boms/${b.id}` : null,
      });
    }
  }
  return { items, hidden };
}
