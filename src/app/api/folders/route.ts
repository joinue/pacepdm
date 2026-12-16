import { withTenant, conflict } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { v4 as uuid } from "uuid";
import { z, nonEmptyString } from "@/lib/validation";
import {
  getFolderAccessScope,
  filterViewable,
  isRestrictedFolder,
  isMissingFunctionError,
  type FolderAccessScope,
} from "@/lib/folder-access";
import { loadFolder } from "@/lib/folder-access-guards";
import type { ScopedDb } from "@/lib/tenant-db";
import { selectAll } from "@/lib/paged-query";

const ListQuerySchema = z.object({
  /** The folder to list. Omit for the top level. */
  parentId: z.string().optional(),
});

const CreateFolderSchema = z.object({
  name: nonEmptyString,
  parentId: z.string().nullable().optional(),
});

/**
 * What a listing says about each folder. `files` and `children` are what is
 * directly inside; `totalFiles` and `totalChildren` are everything beneath.
 * The UI leads with the total, because "0 files" beside "2 folders" was true
 * of the first level and false of the folder.
 */
export interface FolderCounts {
  files: number;
  children: number;
  totalFiles: number;
  totalChildren: number;
}

const NO_CONTENTS: FolderCounts = { files: 0, children: 0, totalFiles: 0, totalChildren: 0 };

type SummaryRow = {
  id: string;
  directFiles: number;
  totalFiles: number;
  directFolders: number;
  totalFolders: number;
};

/**
 * Counts for every folder in a listing in one round-trip, via
 * `folder_child_summaries` (migration 070). The walk is pruned to the folders
 * the caller may view, so a hidden subfolder's files do not surface as a
 * number on its visible parent.
 *
 * Until the migration is applied the function does not exist; the listing
 * then falls back to the direct-contents counts it used to show, and says so
 * in the server log, rather than taking the vault down.
 */
async function loadFolderCounts(
  db: ScopedDb,
  parentId: string | null,
  scope: FolderAccessScope,
  folderIds: string[]
): Promise<Map<string, FolderCounts>> {
  const visibleIds =
    scope.bypass || !scope.restrictedAny
      ? null
      : [...scope.allowed].filter((id) => !scope.denied.has(id));

  const { data, error } = await db.rpc("folder_child_summaries", {
    p_tenant_id: db.tenantId,
    p_parent_id: parentId,
    p_visible_ids: visibleIds,
  });

  if (error) {
    if (!isMissingFunctionError(error)) throw new Error(error.message);
    console.warn(
      "[folders] folder_child_summaries RPC missing — counting direct contents only. Apply migration 070."
    );
    return loadDirectCounts(db, folderIds);
  }

  const counts = new Map<string, FolderCounts>();
  for (const row of (data ?? []) as SummaryRow[]) {
    counts.set(row.id, {
      files: row.directFiles,
      children: row.directFolders,
      totalFiles: row.totalFiles,
      totalChildren: row.totalFolders,
    });
  }
  return counts;
}

/** Pre-migration fallback: direct contents only, two head-count queries per folder. */
async function loadDirectCounts(
  db: ScopedDb,
  folderIds: string[]
): Promise<Map<string, FolderCounts>> {
  const counts = new Map<string, FolderCounts>();
  await Promise.all(
    folderIds.map(async (id) => {
      const [{ count: children }, { count: files }] = await Promise.all([
        db.from("folders").select("*", { count: "exact", head: true }).eq("parentId", id),
        db
          .from("files")
          .select("*", { count: "exact", head: true })
          .eq("folderId", id)
          .is("deletedAt", null),
      ]);
      counts.set(id, {
        files: files ?? 0,
        children: children ?? 0,
        totalFiles: files ?? 0,
        totalChildren: children ?? 0,
      });
    })
  );
  return counts;
}

export const GET = withTenant({ query: ListQuerySchema }, async ({ db, tenantUser, query }) => {
  const parentId = query.parentId || null;

  // Paged (src/lib/paged-query.ts): a folder can hold more subfolders than
  // one PostgREST response carries (one per part, say).
  const folders = await selectAll<{ id: string } & Record<string, unknown>>((from, to) => {
    const listing = db.from("folders").select("*");
    return (parentId ? listing.eq("parentId", parentId) : listing.is("parentId", null))
      .order("name")
      .order("id")
      .range(from, to);
  });

  // Filter the raw list by the user's folder access scope. This is the
  // single place directory listings get gated — file-level and search
  // gating go through the same resolver elsewhere. Folders the user can't
  // view are silently omitted (no "locked" placeholder) so existence isn't
  // leaked via name.
  const scope = await getFolderAccessScope(tenantUser);
  const visible = filterViewable(scope, folders ?? [], (f: { id: string }) => f.id);
  if (visible.length === 0) return [];

  const counts = await loadFolderCounts(
    db,
    parentId,
    scope,
    visible.map((f: { id: string }) => f.id)
  );

  return visible.map((folder: { id: string; isRestricted?: boolean }) => ({
    ...folder,
    isRestricted: isRestrictedFolder(scope, folder.id) || folder.isRestricted === true,
    _count: counts.get(folder.id) ?? NO_CONTENTS,
  }));
});

export const POST = withTenant(
  { permission: PERMISSIONS.FOLDER_CREATE, body: CreateFolderSchema },
  async ({ db, tenantUser, body }) => {
    const { name } = body;
    const parentId = body.parentId || null;
    const now = new Date().toISOString();

    let parentPath = "/";
    if (parentId) {
      // Creating a subfolder counts as "edit" on the parent. A parent the
      // caller cannot see is a 404, not a 403, so its existence isn't leaked.
      const parent = await loadFolder(db, tenantUser, parentId, "edit", {
        select: "path",
        notFoundMessage: "Parent folder not found",
      });
      parentPath = parent.path === "/" ? "/" : parent.path + "/";
    }

    const { data: folder, error } = await db
      .from("folders")
      .insert({
        id: uuid(),
        name,
        parentId,
        path: parentPath + name,
        createdAt: now,
        updatedAt: now,
      })
      .select()
      .single();

    if (error) {
      if (error.code === "23505") throw conflict("A folder with this name already exists here");
      throw new Error(error.message);
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "folder.create",
      entityType: "folder",
      entityId: folder.id,
      details: { name: folder.name, path: folder.path },
    });

    return folder;
  }
);
