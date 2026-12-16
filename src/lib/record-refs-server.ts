/**
 * The records a post or an issue names, on the database side: checking an id
 * before it is stored, and naming a record for one particular reader.
 *
 * Server only. The kinds, their columns and their addresses are in
 * `record-refs.ts`, which the browser reads too.
 *
 * Two rules, and both exist because a foreign key is not a permission check:
 *
 *   - **An id from a request is resolved through the scoped client before it
 *     is stored.** The columns reference `parts(id)`, `files(id)` and so on
 *     across every workspace, so the database alone would accept another
 *     tenant's id. A file is also checked against the caller's folder access:
 *     nobody points a post at a file they cannot open.
 *   - **A file's name is sent only to a reader whose folder access covers
 *     it.** Everyone can read Updates and Issues; not everyone can open every
 *     folder. A reader who cannot is told a file is named, and not which.
 */

import { badRequest } from "@/lib/api-route";
import { canViewFolder, getFolderAccessScope, type TenantUserForAccess } from "@/lib/folder-access";
import { selectAllIn } from "@/lib/paged-query";
import { recordHref, type RecordIdColumn, type RecordRef } from "@/lib/record-refs";
import type { ScopedDb } from "@/lib/tenant-db";

/** The id columns as a request or a row carries them. Undefined means "not mentioned". */
export type RecordIds = Partial<Record<RecordIdColumn, string | null | undefined>>;

/**
 * The ids a request wants stored, each one checked. Only the columns the
 * request mentioned come back, so the result can be spread into an update;
 * an empty string or null clears the column.
 *
 * 400, naming the field, for an id that is not a live record in this
 * workspace, and for a file the caller cannot open. The two are answered
 * alike so the route cannot be used to ask whether a file exists.
 */
export async function checkedRecordIds(
  db: ScopedDb,
  tenantUser: TenantUserForAccess,
  ids: RecordIds
): Promise<Partial<Record<RecordIdColumn, string | null>>> {
  const checked: Partial<Record<RecordIdColumn, string | null>> = {};

  const live = async (table: string, id: string, softDeleted: boolean) => {
    const query = db.from(table).select("id").eq("id", id);
    const { data } = await (softDeleted ? query.is("deletedAt", null) : query).maybeSingle();
    return !!data;
  };

  if (ids.partId !== undefined) {
    if (ids.partId && !(await live("parts", ids.partId, true))) {
      throw badRequest("That part does not exist.", { field: "partId" });
    }
    checked.partId = ids.partId || null;
  }
  if (ids.ecoId !== undefined) {
    if (ids.ecoId && !(await live("ecos", ids.ecoId, true))) {
      throw badRequest("That ECO does not exist.", { field: "ecoId" });
    }
    checked.ecoId = ids.ecoId || null;
  }
  if (ids.releaseId !== undefined) {
    if (ids.releaseId && !(await live("releases", ids.releaseId, false))) {
      throw badRequest("That release does not exist.", { field: "releaseId" });
    }
    checked.releaseId = ids.releaseId || null;
  }
  if (ids.fileId !== undefined) {
    if (ids.fileId) {
      const { data: file } = await db
        .from("files")
        .select("id, folderId")
        .eq("id", ids.fileId)
        .is("deletedAt", null)
        .maybeSingle();
      const scope = file ? await getFolderAccessScope(tenantUser) : null;
      if (!file || !scope || !file.folderId || !canViewFolder(scope, file.folderId)) {
        throw badRequest("That file does not exist.", { field: "fileId" });
      }
    }
    checked.fileId = ids.fileId || null;
  }

  return checked;
}

/** The names behind a page of rows' ids, for one reader. */
export interface RecordLookup {
  parts: Map<string, string>;
  /** Null for a file the reader may not see by name. */
  files: Map<string, string | null>;
  ecos: Map<string, string>;
  releases: Map<string, string>;
}

const idsOf = (rows: readonly RecordIds[], column: RecordIdColumn) => [
  ...new Set(rows.map((row) => row[column]).filter((id): id is string => !!id)),
];

/**
 * Everything the rows name, read once: a batch per kind, and the reader's
 * folder access only when a file is named. A record that has since been
 * deleted is left out, and the row then simply does not name it.
 */
export async function loadRecordLookup(
  db: ScopedDb,
  tenantUser: TenantUserForAccess,
  rows: readonly RecordIds[]
): Promise<RecordLookup> {
  const fileIds = idsOf(rows, "fileId");

  const [parts, files, ecos, releases, scope] = await Promise.all([
    selectAllIn<{ id: string; partNumber: string | null; name: string | null }>(
      idsOf(rows, "partId"),
      (chunk, from, to) =>
        db
          .from("parts")
          .select("id, partNumber, name")
          .in("id", chunk)
          .is("deletedAt", null)
          .order("id")
          .range(from, to)
    ),
    selectAllIn<{ id: string; name: string; folderId: string | null }>(fileIds, (chunk, from, to) =>
      db
        .from("files")
        .select("id, name, folderId")
        .in("id", chunk)
        .is("deletedAt", null)
        .order("id")
        .range(from, to)
    ),
    selectAllIn<{ id: string; ecoNumber: string | null; title: string | null }>(
      idsOf(rows, "ecoId"),
      (chunk, from, to) =>
        db
          .from("ecos")
          .select("id, ecoNumber, title")
          .in("id", chunk)
          .is("deletedAt", null)
          .order("id")
          .range(from, to)
    ),
    selectAllIn<{ id: string; name: string }>(idsOf(rows, "releaseId"), (chunk, from, to) =>
      db.from("releases").select("id, name").in("id", chunk).order("id").range(from, to)
    ),
    fileIds.length > 0 ? getFolderAccessScope(tenantUser) : null,
  ]);

  return {
    parts: new Map(
      parts.map((part) => [part.id, [part.partNumber, part.name].filter(Boolean).join(" ")])
    ),
    files: new Map(
      files.map((file) => [
        file.id,
        scope && file.folderId && canViewFolder(scope, file.folderId) ? file.name : null,
      ])
    ),
    ecos: new Map(
      ecos.map((eco) => [eco.id, [eco.ecoNumber, eco.title].filter(Boolean).join(": ")])
    ),
    releases: new Map(releases.map((release) => [release.id, release.name])),
  };
}

/** What one row names, for the reader the lookup was loaded for. */
export function recordRefsOf(row: RecordIds, lookup: RecordLookup): RecordRef[] {
  const refs: RecordRef[] = [];
  const named = (kind: "part" | "eco" | "release", id: string | null | undefined) => {
    const names = kind === "part" ? lookup.parts : kind === "eco" ? lookup.ecos : lookup.releases;
    if (!id || !names.has(id)) return;
    refs.push({ kind, id, label: names.get(id) || null, href: recordHref(kind, id) });
  };

  named("part", row.partId);
  if (row.fileId && lookup.files.has(row.fileId)) {
    const name = lookup.files.get(row.fileId) ?? null;
    refs.push({
      kind: "file",
      id: row.fileId,
      label: name,
      href: name === null ? null : recordHref("file", row.fileId),
    });
  }
  named("eco", row.ecoId);
  named("release", row.releaseId);
  return refs;
}
