/**
 * The facts a share link's pre-send check runs on, read for one sender.
 *
 * Server only. The rules are in `share-check.ts`; this reads what they need,
 * and nothing the sender could not open themselves: a link carries what its
 * creator can see (lib/share-scope.ts), and so does what they are told about
 * it.
 *
 * Both the dialog (`GET /api/share-tokens/check`) and the route that makes
 * the link (`POST /api/share-tokens`) call `loadShareFindings`, so the list a
 * person ticks is the list the server holds them to.
 */
import { ApiFailure, notFound } from "@/lib/api-route";
import { extensionOf, neutralCopyExtensions } from "@/lib/file-preview";
import {
  folderFilter,
  getFolderAccessScope,
  type FolderFilter,
  type TenantUserForAccess,
} from "@/lib/folder-access";
import { loadFile } from "@/lib/folder-access-guards";
import { isObsoleteState } from "@/lib/lifecycle-states";
import { baseName } from "@/lib/neutral-copies";
import { selectAll, selectAllIn } from "@/lib/paged-query";
import { buildPartPackage } from "@/lib/part-package";
import { pickSharedFileVersion, releasedVersionOf } from "@/lib/released-version";
import {
  shareFindings,
  type CopySource,
  type HandedDocument,
  type OpenChange,
  type ShareCheckFacts,
  type ShareFinding,
} from "@/lib/share-check";
import type { ShareResourceType } from "@/lib/share-tokens";
import { loadSharedBomLineage, pickSharedBom } from "@/lib/shared-bom";
import { loadSharePackage, type SharePackageItemRow } from "@/lib/share-package";
import { ECO_STATUSES_NOT_YET_RELEASED } from "@/lib/status-flows";
import type { ScopedDb } from "@/lib/tenant-db";
import { ilikeExact } from "@/lib/validation";

export interface ShareCheckTarget {
  resourceType: ShareResourceType;
  resourceId: string;
  includeWip: boolean;
}

/** A file as the copy check reads it. */
interface FileRow {
  id: string;
  name: string;
  fileType: string | null;
  folderId: string;
  currentVersion: number;
  releasedVersion?: number | null;
  lifecycleState: string | null;
}

const FILE_COLUMNS =
  "id, name, fileType, folderId, currentVersion, releasedVersion, lifecycleState";

/** A handed-over document, with what is needed to look for its source. */
interface Handed extends HandedDocument {
  folderId: string;
  version: number;
}

/** No package is checked past this many exported copies: one query each. */
const MAX_COPIES_CHECKED = 25;
/** More same-named files in one folder than this is a naming habit, not a source. */
const MAX_SAME_NAME = 20;

const extOf = (f: { name: string; fileType: string | null }) =>
  (f.fileType || extensionOf(f.name)).toLowerCase();

/** Every extension a SOLIDWORKS document is exported to. */
const COPY_EXTENSIONS = new Set(["slddrw", "sldprt", "sldasm"].flatMap(neutralCopyExtensions));

/**
 * The change orders, not yet released, that carry any of these records. An
 * ECO that lists a part releases every file linked to it as well
 * (lib/eco-content-lock.ts), which is why a file is asked about with its
 * parts and a part with its files.
 */
async function openChanges(
  db: ScopedDb,
  carried: { partIds?: string[]; fileIds?: string[]; bomIds?: string[] }
): Promise<OpenChange[]> {
  const ecoIds = new Set<string>();
  const columns = [
    ["partId", carried.partIds ?? []],
    ["fileId", carried.fileIds ?? []],
    ["bomId", carried.bomIds ?? []],
  ] as const;
  for (const [column, ids] of columns) {
    const items = await selectAllIn<{ ecoId: string }>(ids, (chunk, from, to) =>
      // lint-conventions-allow: child-table-direct-query — `eco_items` has no
      // tenantId. The ids come from records read inside the tenant, and the
      // ECOs these rows name are read through the scoped client just below,
      // which drops any that are not this tenant's.
      db.from("eco_items").select("id, ecoId").in(column, chunk).order("id").range(from, to)
    );
    for (const item of items) ecoIds.add(item.ecoId);
  }

  const ecos = await selectAllIn<{ id: string; ecoNumber: string; status: string }>(
    [...ecoIds],
    (chunk, from, to) =>
      db
        .from("ecos")
        .select("id, ecoNumber, status")
        .in("id", chunk)
        .in("status", [...ECO_STATUSES_NOT_YET_RELEASED])
        .is("deletedAt", null)
        .order("id")
        .range(from, to)
  );
  return ecos.map((e) => ({ ecoId: e.id, ecoNumber: e.ecoNumber, status: e.status }));
}

/**
 * For each exported copy going out (a PDF, a STEP), the SOLIDWORKS documents
 * of the same name it could have been exported from, with when the version it
 * should match was checked in. Fills in `checkedInAt` on the handed documents
 * as it goes.
 *
 * A source is looked for among the other documents of the same part, then in
 * the copy's own folder. Matching is by name only: a copy under another name
 * cannot be tied to its source, so it is never called out of date.
 *
 * "The version it should match" is the source's released version on a
 * released-only link, and its newest on a link that includes work in
 * progress: a drawing reopened for its next revision does not make the PDF of
 * the released one stale.
 */
async function copySources(
  db: ScopedDb,
  canView: FolderFilter,
  handed: Handed[],
  siblings: FileRow[],
  includeWip: boolean
): Promise<CopySource[]> {
  const sourcesByCopy = new Map<string, FileRow[]>();
  const copies = handed.filter((d) =>
    COPY_EXTENSIONS.has(extOf({ name: d.fileName, fileType: d.fileType }))
  );

  for (const copy of copies.slice(0, MAX_COPIES_CHECKED)) {
    const copyExt = extOf({ name: copy.fileName, fileType: copy.fileType });
    const base = baseName(copy.fileName);
    const { data: sameFolder, error } = await db
      .from("files")
      .select(FILE_COLUMNS)
      .eq("folderId", copy.folderId)
      .ilike("name", `${ilikeExact(base)}.%`)
      .is("deletedAt", null)
      .neq("id", copy.fileId)
      .limit(MAX_SAME_NAME);
    if (error) throw error;

    const found = new Map<string, FileRow>();
    for (const f of [...siblings, ...((sameFolder ?? []) as unknown as FileRow[])]) {
      if (f.id === copy.fileId || baseName(f.name) !== base) continue;
      if (!neutralCopyExtensions(extOf(f)).includes(copyExt)) continue;
      if (isObsoleteState(f.lifecycleState) || !canView(f.folderId)) continue;
      found.set(f.id, f);
    }
    if (found.size > 0) sourcesByCopy.set(copy.fileId, [...found.values()]);
  }

  // When each version in question was checked in. Paged: a file's versions
  // are unbounded.
  const wanted = new Map<string, number>();
  for (const d of handed) wanted.set(d.fileId, d.version);
  for (const sources of sourcesByCopy.values()) {
    for (const s of sources) {
      const version = includeWip ? s.currentVersion : releasedVersionOf(s);
      if (version !== null) wanted.set(s.id, version);
    }
  }
  const checkedIn = new Map<string, string>();
  if (sourcesByCopy.size > 0) {
    const versions = await selectAllIn<{ fileId: string; version: number; createdAt: string }>(
      [...wanted.keys()],
      (chunk, from, to) =>
        // lint-conventions-allow: child-table-direct-query — `file_versions`
        // has no tenantId; keyed on files read through the scoped client.
        db
          .from("file_versions")
          .select("id, fileId, version, createdAt")
          .in("fileId", chunk)
          .order("id")
          .range(from, to)
    );
    for (const v of versions) {
      if (wanted.get(v.fileId) === v.version) checkedIn.set(v.fileId, v.createdAt);
    }
  }

  for (const d of handed) d.checkedInAt = checkedIn.get(d.fileId) ?? null;
  const sources: CopySource[] = [];
  for (const [copyFileId, files] of sourcesByCopy) {
    for (const f of files) {
      // A source with nothing released has no version the copy should match.
      if (!checkedIn.has(f.id)) continue;
      sources.push({
        copyFileId,
        sourceName: f.name,
        sourceCheckedInAt: checkedIn.get(f.id) ?? null,
      });
    }
  }
  return sources;
}

const document = (d: Handed): HandedDocument => ({
  fileId: d.fileId,
  fileName: d.fileName,
  fileType: d.fileType,
  checkedInAt: d.checkedInAt,
});

async function fileFacts(
  db: ScopedDb,
  tenantUser: TenantUserForAccess,
  target: ShareCheckTarget
): Promise<ShareCheckFacts> {
  const file = (await loadFile(
    db,
    tenantUser,
    target.resourceId,
    "view",
    FILE_COLUMNS
  )) as unknown as FileRow;
  const canView = folderFilter(await getFolderAccessScope(tenantUser));

  // The parts this file is a document of: an ECO on one of them carries it.
  const links = await selectAll<{ partId: string }>((from, to) =>
    // lint-conventions-allow: child-table-direct-query — `part_files` has no
    // tenantId; keyed on the file loadFile resolved through the scoped client.
    db.from("part_files").select("id, partId").eq("fileId", file.id).order("id").range(from, to)
  );
  const partIds = [...new Set(links.map((l) => l.partId))];
  const changes = await openChanges(db, { fileIds: [file.id], partIds });

  const obsolete = isObsoleteState(file.lifecycleState);
  const picked = obsolete ? null : pickSharedFileVersion(file, target.includeWip);
  const handed: Handed[] = picked
    ? [
        {
          fileId: file.id,
          fileName: file.name,
          fileType: file.fileType,
          checkedInAt: null,
          folderId: file.folderId,
          version: picked.version,
        },
      ]
    : [];
  const siblings = handed.length > 0 ? await partDocuments(db, partIds) : [];
  const sources = await copySources(db, canView, handed, siblings, target.includeWip);

  return {
    resourceType: "file",
    includeWip: target.includeWip,
    standing: obsolete ? "obsolete" : picked ? "shown" : "nothing-released",
    changes,
    documents: handed.map(document),
    sources,
  };
}

/** Every live file linked to these parts. */
async function partDocuments(db: ScopedDb, partIds: string[]): Promise<FileRow[]> {
  const links = await selectAllIn<{ fileId: string }>(partIds, (chunk, from, to) =>
    // lint-conventions-allow: child-table-direct-query — `part_files` has no
    // tenantId; keyed on parts read inside the tenant, and the files these
    // rows name are read through the scoped client just below.
    db.from("part_files").select("id, fileId").in("partId", chunk).order("id").range(from, to)
  );
  return selectAllIn<FileRow>(
    links.map((l) => l.fileId),
    (chunk, from, to) =>
      db
        .from("files")
        .select(FILE_COLUMNS)
        .in("id", chunk)
        .is("deletedAt", null)
        .order("id")
        .range(from, to)
  );
}

async function partFacts(
  db: ScopedDb,
  tenantUser: TenantUserForAccess,
  target: ShareCheckTarget
): Promise<ShareCheckFacts> {
  const canView = folderFilter(await getFolderAccessScope(tenantUser));
  // What the link would hand over, by the rule the link itself uses.
  const pkg = await buildPartPackage(
    db.unscoped("buildPartPackage takes a raw client and scopes by the tenantId passed in"),
    tenantUser.tenantId,
    target.resourceId,
    { includeWip: target.includeWip, canView }
  );
  if (!pkg) throw notFound("Part not found");

  const linked = await partDocuments(db, [pkg.partId]);
  const changes = await openChanges(db, {
    partIds: [pkg.partId],
    fileIds: linked.map((f) => f.id),
  });

  const folderOf = new Map(linked.map((f) => [f.id, f.folderId]));
  const handed: Handed[] = pkg.files.map((f) => ({
    fileId: f.fileId,
    fileName: f.fileName,
    fileType: f.fileType || null,
    checkedInAt: null,
    folderId: folderOf.get(f.fileId) ?? "",
    version: f.version,
  }));
  const sources = await copySources(db, canView, handed, linked, target.includeWip);

  return {
    resourceType: "part",
    includeWip: target.includeWip,
    standing: isObsoleteState(pkg.lifecycleState)
      ? "obsolete"
      : pkg.files.length === 0
        ? "empty"
        : "shown",
    changes,
    documents: handed.map(document),
    sources,
  };
}

async function bomFacts(
  db: ScopedDb,
  tenantUser: TenantUserForAccess,
  target: ShareCheckTarget
): Promise<ShareCheckFacts> {
  const lineage = await loadSharedBomLineage(
    db.unscoped("loadSharedBomLineage takes a raw client and filters by the tenantId passed in"),
    tenantUser.tenantId,
    target.resourceId
  );
  if (lineage.length === 0) throw notFound("BOM not found");
  const pick = pickSharedBom(lineage, target.includeWip);
  // An ECO carries one revision of a BOM; the link follows all of them.
  const changes = await openChanges(db, { bomIds: lineage.map((b) => b.id) });
  return {
    resourceType: "bom",
    includeWip: target.includeWip,
    standing:
      pick.kind === "show" ? "shown" : pick.kind === "withdrawn" ? "obsolete" : "nothing-released",
    changes,
    documents: [],
    sources: [],
  };
}

/**
 * What the sender is told before a link to this record is made. Throws
 * `notFound` for a record that is gone, in another workspace, or in a folder
 * the sender cannot open: the three read the same, so an id learns nothing.
 */
export async function loadShareFindings(
  db: ScopedDb,
  tenantUser: TenantUserForAccess,
  target: ShareCheckTarget
): Promise<ShareFinding[]> {
  // A release is history, and nothing about it can be out of date.
  if (target.resourceType === "release") return [];
  if (target.resourceType === "package") return packageFindings(db, tenantUser, target);
  const facts =
    target.resourceType === "file"
      ? await fileFacts(db, tenantUser, target)
      : target.resourceType === "part"
        ? await partFacts(db, tenantUser, target)
        : await bomFacts(db, tenantUser, target);
  return shareFindings(facts);
}

/** What each item of a package is called, for the sentence that names it. */
async function itemNames(
  db: ScopedDb,
  items: readonly Pick<SharePackageItemRow, "itemType" | "itemId">[]
): Promise<Map<string, string>> {
  const ids = (type: string) => items.filter((i) => i.itemType === type).map((i) => i.itemId);
  const [parts, files, boms] = await Promise.all([
    selectAllIn<{ id: string; partNumber: string }>(ids("part"), (chunk, from, to) =>
      db.from("parts").select("id, partNumber").in("id", chunk).order("id").range(from, to)
    ),
    selectAllIn<{ id: string; name: string }>(ids("file"), (chunk, from, to) =>
      db.from("files").select("id, name").in("id", chunk).order("id").range(from, to)
    ),
    selectAllIn<{ id: string; name: string }>(ids("bom"), (chunk, from, to) =>
      db.from("boms").select("id, name").in("id", chunk).order("id").range(from, to)
    ),
  ]);
  return new Map([
    ...parts.map((p) => [`part:${p.id}`, p.partNumber] as const),
    ...files.map((f) => [`file:${f.id}`, f.name] as const),
    ...boms.map((b) => [`bom:${b.id}`, `BOM ${b.name}`] as const),
  ]);
}

/**
 * The findings for some items of a package: each item's own, named, with keys
 * of their own so one tick covers exactly the warnings the sender read. An
 * item the sender cannot see (gone, or in a folder they cannot open) is left
 * out, as the link leaves it out, and not counted in `shown`.
 *
 * One check per item: fine for a request for quote, and the reason packages
 * are capped (`MAX_PACKAGE_ITEMS`).
 */
export async function packageItemFindings(
  db: ScopedDb,
  tenantUser: TenantUserForAccess,
  items: readonly Pick<SharePackageItemRow, "itemType" | "itemId">[],
  includeWip: boolean
): Promise<{ findings: ShareFinding[]; shown: number }> {
  const names = await itemNames(db, items);
  const findings: ShareFinding[] = [];
  let shown = 0;
  for (const item of items) {
    let own: ShareFinding[];
    try {
      own = await loadShareFindings(db, tenantUser, {
        resourceType: item.itemType,
        resourceId: item.itemId,
        includeWip,
      });
    } catch (err) {
      if (err instanceof ApiFailure && err.status === 404) continue;
      throw err;
    }
    shown++;
    const name = names.get(`${item.itemType}:${item.itemId}`) ?? "An item";
    for (const f of own) {
      findings.push({
        ...f,
        key: `${item.itemType}:${item.itemId}:${f.key}`,
        message: `${name}: ${f.message}`,
      });
    }
  }
  return {
    findings: [
      ...findings.filter((f) => f.level === "confirm"),
      ...findings.filter((f) => f.level === "note"),
    ],
    shown,
  };
}

/** A package's findings; one that would open on nothing says so. */
async function packageFindings(
  db: ScopedDb,
  tenantUser: TenantUserForAccess,
  target: ShareCheckTarget
): Promise<ShareFinding[]> {
  const loaded = await loadSharePackage(
    db.unscoped("loadSharePackage takes a raw client and filters by the tenantId passed in"),
    tenantUser.tenantId,
    target.resourceId
  );
  if (!loaded) throw notFound("Package not found");
  const { findings, shown } = await packageItemFindings(
    db,
    tenantUser,
    loaded.items,
    target.includeWip
  );
  if (shown === 0) {
    findings.unshift({
      key: "nothing-to-show",
      code: "nothing-to-show",
      level: "confirm",
      message:
        loaded.items.length === 0
          ? "This package is empty. The recipient would see nothing."
          : "Nothing in this package can be shared by you. The recipient would see nothing.",
    });
  }
  return findings;
}
