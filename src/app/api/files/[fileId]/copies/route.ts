import { withTenant } from "@/lib/api-route";
import { loadFile } from "@/lib/folder-access-guards";
import { filterViewable, getFolderAccessScope } from "@/lib/folder-access";
import { extensionOf, neutralCopyExtensions, previewKindFor } from "@/lib/file-preview";
import { selectAllIn } from "@/lib/paged-query";
import {
  baseName,
  rankCopies,
  showsByDefault,
  type CopyCandidate,
  type CopyPlace,
} from "@/lib/neutral-copies";
import { ilikeExact, uuid, z } from "@/lib/validation";

const ParamsSchema = z.object({ fileId: uuid });

/** More than this many same-named files is not a copy, it is a naming habit. */
const MAX_CANDIDATES = 50;

interface FileRow {
  id: string;
  name: string;
  fileType: string | null;
  folderId: string;
  currentVersion: number;
  revision: string | null;
}

export interface FileCopy {
  id: string;
  name: string;
  previewType: string;
  revision: string | null;
  /** The copy's folder, for a copy found outside the file's own folder. */
  folderPath: string | null;
  place: CopyPlace;
  /** Checked in well before the SOLIDWORKS file's current version. */
  stale: boolean;
}

/**
 * GET /api/files/[fileId]/copies: the viewable copies of a SOLIDWORKS file
 * (a drawing's PDF, a model's STEP), nearest first, and whether the page
 * shows the first in place of the file's own picture. Empty for any other
 * file. See src/lib/neutral-copies.ts for the rules.
 *
 * Only copies the caller can open: each is its own file, behind its own
 * folder's access.
 */
export const GET = withTenant({ params: ParamsSchema }, async ({ db, tenantUser, params }) => {
  const source = (await loadFile(
    db,
    tenantUser,
    params.fileId,
    "view",
    "id, name, fileType, folderId, currentVersion, revision"
  )) as FileRow;

  const wanted = neutralCopyExtensions(source.fileType || extensionOf(source.name));
  if (wanted.length === 0) return { copies: [], showFirst: false };

  // Same name, any extension; the type is checked below.
  const { data: sameName, error: nameError } = await db
    .from("files")
    .select("id, name, fileType, folderId, currentVersion, revision")
    .ilike("name", `${ilikeExact(baseName(source.name))}.%`)
    .is("deletedAt", null)
    .neq("id", source.id)
    .limit(MAX_CANDIDATES);
  if (nameError) throw nameError;

  // The other documents of a part this file is a document of.
  // lint-conventions-allow: child-table-direct-query — keyed on the file
  // loadFile resolved through the scoped client.
  const { data: links, error: linkError } = await db
    .from("part_files")
    .select("partId")
    .eq("fileId", source.id)
    .limit(MAX_CANDIDATES);
  if (linkError) throw linkError;
  const partIds = [...new Set(((links ?? []) as { partId: string }[]).map((l) => l.partId))];
  let partDocuments: FileRow[] = [];
  if (partIds.length > 0) {
    // lint-conventions-allow: child-table-direct-query — keyed on parts
    // reached from the file loadFile resolved through the scoped client.
    const { data: siblings, error: siblingError } = await db
      .from("part_files")
      .select("fileId")
      .in("partId", partIds)
      .limit(MAX_CANDIDATES * 4);
    if (siblingError) throw siblingError;
    const ids = [
      ...new Set(((siblings ?? []) as { fileId: string }[]).map((s) => s.fileId)),
    ].filter((id) => id !== source.id);
    if (ids.length > 0) {
      const { data, error } = await db
        .from("files")
        .select("id, name, fileType, folderId, currentVersion, revision")
        .in("id", ids)
        .is("deletedAt", null)
        .limit(MAX_CANDIDATES * 4);
      if (error) throw error;
      partDocuments = (data ?? []) as FileRow[];
    }
  }

  const scope = await getFolderAccessScope(tenantUser);
  const rows = new Map<string, FileRow>();
  for (const f of filterViewable(
    scope,
    [...((sameName ?? []) as FileRow[]), ...partDocuments],
    (f) => f.folderId
  )) {
    if (wanted.includes((f.fileType || extensionOf(f.name)).toLowerCase())) rows.set(f.id, f);
  }
  if (rows.size === 0) return { copies: [], showFirst: false };

  // When each file's current version was checked in, to say which copy is
  // out of date. Paged: a file's versions are unbounded.
  const changed = new Map<string, string>();
  const current = new Map([source, ...rows.values()].map((f) => [f.id, f.currentVersion]));
  const versions = await selectAllIn<{ fileId: string; version: number; createdAt: string }>(
    [...current.keys()],
    (chunk, from, to) =>
      // lint-conventions-allow: child-table-direct-query — keyed on files
      // read through the scoped client above.
      db
        .from("file_versions")
        .select("fileId, version, createdAt")
        .in("fileId", chunk)
        .order("id")
        .range(from, to)
  );
  for (const v of versions) {
    if (current.get(v.fileId) === v.version) changed.set(v.fileId, v.createdAt);
  }

  const candidate = (f: FileRow): CopyCandidate => ({
    id: f.id,
    name: f.name,
    fileType: f.fileType,
    folderId: f.folderId,
    changedAt: changed.get(f.id) ?? null,
  });
  const ranked = rankCopies(
    candidate(source),
    [...rows.values()].map(candidate),
    new Set(partDocuments.map((f) => f.id))
  );

  // Folder paths, for copies found outside the file's own folder.
  const elsewhere = [
    ...new Set(ranked.map((c) => rows.get(c.id)!.folderId).filter((id) => id !== source.folderId)),
  ];
  const paths = new Map<string, string>();
  if (elsewhere.length > 0) {
    const { data, error } = await db
      .from("folders")
      .select("id, path")
      .in("id", elsewhere)
      .limit(elsewhere.length);
    if (error) throw error;
    for (const f of data ?? []) paths.set(f.id as string, f.path as string);
  }

  const copies: FileCopy[] = ranked.map((c) => {
    const row = rows.get(c.id)!;
    return {
      id: c.id,
      name: c.name,
      previewType: previewKindFor(row.fileType || extensionOf(row.name)) ?? "cad",
      revision: row.revision,
      folderPath: row.folderId === source.folderId ? null : (paths.get(row.folderId) ?? null),
      place: c.place,
      stale: c.stale,
    };
  });
  return { copies, showFirst: showsByDefault(source.name, ranked) };
});
