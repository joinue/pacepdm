/**
 * Share packages: one share link to a saved list of parts, files and BOMs
 * (migration 096, docs/plans/share-packages.md Step 3).
 *
 * A package is a live view, like a part share (docs/decisions/supplier-access.md):
 * every item is resolved on each request by the rule its own link would
 * follow. A part hands over its released documents (`buildPartPackage`), a
 * file its released version (`pickSharedFileVersion`), a BOM the released
 * revision in effect (`shared-bom.ts`), all under the link creator's folder
 * access. Nothing here is a third rule; a frozen set is a release.
 *
 * Takes a raw client and filters every read by the tenantId it is handed, in
 * the shape of `buildPartPackage`: the public share routes call it with the
 * service client, wrapped routes with `db.unscoped(reason)`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { FolderFilter } from "@/lib/folder-access";
import { isObsoleteState } from "@/lib/lifecycle-states";
import { selectAll, selectAllIn } from "@/lib/paged-query";
import { buildPartPackage, type PartPackage } from "@/lib/part-package";
import {
  buildStorageZipStream,
  MISSING_ENTRY_NAME,
  type StorageSource,
  type ZipEntry,
  type ZipTextEntry,
} from "@/lib/vault-zip";
import { pickSharedFileVersion } from "@/lib/released-version";
import {
  loadSharedBomLineage,
  loadSharedBomLines,
  pickSharedBom,
  type SharedBomLine,
  type SharedBomRevision,
} from "@/lib/shared-bom";

export const PACKAGE_ITEM_TYPES = ["part", "file", "bom"] as const;
export type PackageItemType = (typeof PACKAGE_ITEM_TYPES)[number];

/** More than a real request for quote, and few enough to check and zip. */
export const MAX_PACKAGE_ITEMS = 200;

export interface SharePackageRow {
  id: string;
  tenantId: string;
  name: string;
  note: string | null;
  createdById: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface SharePackageItemRow {
  id: string;
  packageId: string;
  itemType: PackageItemType;
  itemId: string;
  position: number;
}

/** A package that is not deleted, with its items in order; null otherwise. */
export async function loadSharePackage(
  db: SupabaseClient,
  tenantId: string,
  packageId: string
): Promise<{ pkg: SharePackageRow; items: SharePackageItemRow[] } | null> {
  const { data } = await db
    .from("share_packages")
    .select("id, tenantId, name, note, createdById, createdAt, updatedAt, deletedAt")
    .eq("id", packageId)
    .eq("tenantId", tenantId)
    .is("deletedAt", null)
    .maybeSingle();
  if (!data) return null;
  const items = await selectAll<SharePackageItemRow>((from, to) =>
    db
      .from("share_package_items")
      .select("id, packageId, itemType, itemId, position")
      .eq("packageId", packageId)
      .eq("tenantId", tenantId)
      .order("position")
      .order("id")
      .range(from, to)
  );
  // Sorted here too: the order is what the recipient reads, and it must not
  // rest on the database honouring two sort keys across pages.
  items.sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
  return { pkg: data as SharePackageRow, items };
}

// ─── What a recipient is shown ────────────────────────────────────────────

/** A file item, at the version the link may hand over. */
export interface PackageFile {
  fileId: string;
  fileName: string;
  fileType: string;
  /** Only when there is a version to hand over. */
  storageKey?: string;
  version?: number;
  revision?: string | null;
  isPreliminary: boolean;
  /** When the version shown was released. Null for a preliminary one. */
  releasedAt: string | null;
  /** Released-only link, nothing released. Nothing is handed over. */
  notReleased?: boolean;
  /** Obsolete. Nothing is handed over. */
  withdrawn?: boolean;
}

export interface PackageBom {
  bomId: string;
  name: string;
  /** The revision shown, or null when there is nothing to show. */
  revision: SharedBomRevision | null;
  isPreliminary: boolean;
  lines: SharedBomLine[];
  notReleased?: boolean;
  withdrawn?: boolean;
}

export type ResolvedPackageItem =
  | { itemType: "part"; itemId: string; part: PartPackage }
  | { itemType: "file"; itemId: string; file: PackageFile }
  | { itemType: "bom"; itemId: string; bom: PackageBom };

interface FileRow {
  id: string;
  name: string;
  fileType: string | null;
  folderId: string | null;
  currentVersion: number;
  releasedVersion?: number | null;
  releasedAt?: string | null;
  revision: string | null;
  lifecycleState: string | null;
  deletedAt: string | null;
}

const extension = (fileType: string | null, name: string) =>
  (fileType || name.split(".").pop() || "").toLowerCase();

/**
 * Every item of a package as a recipient of this link sees it, in order.
 *
 * An item that is gone (deleted, in another workspace) is left out, and so is
 * a file in a folder the link's creator cannot open: the recipient is not told
 * either exists. A file or BOM with nothing released, or made Obsolete, stays
 * in the list marked so, as it would on its own link.
 */
export async function resolveSharePackageItems(
  db: SupabaseClient,
  tenantId: string,
  items: readonly Pick<SharePackageItemRow, "itemType" | "itemId">[],
  options: { includeWip: boolean; canView: FolderFilter }
): Promise<ResolvedPackageItem[]> {
  const fileIds = items.filter((i) => i.itemType === "file").map((i) => i.itemId);
  const files = await selectAllIn<FileRow>(fileIds, (chunk, from, to) =>
    db
      .from("files")
      .select(
        "id, name, fileType, folderId, currentVersion, releasedVersion, releasedAt, revision, lifecycleState, deletedAt"
      )
      .eq("tenantId", tenantId)
      .in("id", chunk)
      .order("id")
      .range(from, to)
  );
  const fileById = new Map(files.filter((f) => !f.deletedAt).map((f) => [f.id, f]));

  // The version each file hands over, then those versions' rows.
  const picked = new Map<string, { version: number; isPreliminary: boolean }>();
  for (const file of fileById.values()) {
    if (isObsoleteState(file.lifecycleState)) continue;
    const pick = pickSharedFileVersion(file, options.includeWip);
    if (pick) picked.set(file.id, pick);
  }
  // `file_versions` has no tenantId; it is keyed on files read in the tenant.
  const versions = await selectAllIn<{
    fileId: string;
    version: number;
    storageKey: string;
    revision: string | null;
  }>([...picked.keys()], (chunk, from, to) =>
    db
      .from("file_versions")
      .select("id, fileId, version, storageKey, revision")
      .in("fileId", chunk)
      .order("id")
      .range(from, to)
  );
  const versionOf = new Map<string, { storageKey: string; revision: string | null }>();
  for (const v of versions) {
    if (picked.get(v.fileId)?.version === v.version) versionOf.set(v.fileId, v);
  }

  const resolved: ResolvedPackageItem[] = [];
  for (const item of items) {
    if (item.itemType === "file") {
      const file = fileById.get(item.itemId);
      if (!file || !options.canView(file.folderId)) continue;
      const base = {
        fileId: file.id,
        fileName: file.name,
        fileType: extension(file.fileType, file.name),
        isPreliminary: false,
        releasedAt: null,
      };
      if (isObsoleteState(file.lifecycleState)) {
        resolved.push({ ...item, itemType: "file", file: { ...base, withdrawn: true } });
        continue;
      }
      const pick = picked.get(file.id);
      const version = versionOf.get(file.id);
      if (!pick) {
        resolved.push({ ...item, itemType: "file", file: { ...base, notReleased: true } });
        continue;
      }
      // A version row missing is a broken record, not a withheld file.
      if (!version) continue;
      resolved.push({
        itemType: "file",
        itemId: item.itemId,
        file: {
          ...base,
          storageKey: version.storageKey,
          version: pick.version,
          revision: version.revision ?? file.revision ?? null,
          isPreliminary: pick.isPreliminary,
          releasedAt: pick.isPreliminary ? null : (file.releasedAt ?? null),
        },
      });
    } else if (item.itemType === "part") {
      const part = await buildPartPackage(db, tenantId, item.itemId, options);
      if (part) resolved.push({ itemType: "part", itemId: item.itemId, part });
    } else {
      const lineage = await loadSharedBomLineage(db, tenantId, item.itemId);
      const linked = lineage.find((r) => r.id === item.itemId) ?? lineage[0];
      if (!linked) continue;
      const pick = pickSharedBom(lineage, options.includeWip);
      if (pick.kind !== "show") {
        resolved.push({
          itemType: "bom",
          itemId: item.itemId,
          bom: {
            bomId: item.itemId,
            name: linked.name,
            revision: null,
            isPreliminary: false,
            lines: [],
            ...(pick.kind === "withdrawn" ? { withdrawn: true } : { notReleased: true }),
          },
        });
        continue;
      }
      resolved.push({
        itemType: "bom",
        itemId: item.itemId,
        bom: {
          bomId: item.itemId,
          name: pick.bom.name,
          revision: pick.bom,
          isPreliminary: pick.isPreliminary,
          lines: await loadSharedBomLines(db, tenantId, pick.bom),
        },
      });
    }
  }
  return resolved;
}

/** A document the link may hand over, wherever in the package it is. */
export interface PackageDocument {
  fileId: string;
  fileName: string;
  fileType: string;
  storageKey: string;
  version: number;
  revision: string | null;
  isPreliminary: boolean;
}

/**
 * Every document a package link hands over: each file item with a version to
 * show, and each part's documents. The file route serves these and nothing
 * else (lib/share-document.ts).
 */
export function packageDocuments(items: readonly ResolvedPackageItem[]): PackageDocument[] {
  const documents = new Map<string, PackageDocument>();
  for (const item of items) {
    if (item.itemType === "file") {
      const f = item.file;
      if (f.storageKey && f.version !== undefined) {
        documents.set(f.fileId, {
          fileId: f.fileId,
          fileName: f.fileName,
          fileType: f.fileType,
          storageKey: f.storageKey,
          version: f.version,
          revision: f.revision ?? null,
          isPreliminary: f.isPreliminary,
        });
      }
    } else if (item.itemType === "part") {
      for (const f of item.part.files) {
        if (documents.has(f.fileId)) continue;
        documents.set(f.fileId, {
          fileId: f.fileId,
          fileName: f.fileName,
          fileType: extension(f.fileType, f.fileName),
          storageKey: f.storageKey,
          version: f.version,
          revision: f.revision || null,
          isPreliminary: f.isPreliminary,
        });
      }
    }
  }
  return [...documents.values()];
}

/**
 * What each item showed, for the `share.create` audit row: the answer to
 * "what exactly did this supplier receive on that day".
 */
type SnapshotValue = string | number | boolean | null | Record<string, string | number | boolean>[];
type SnapshotEntry = Record<string, SnapshotValue>;

export function packageSnapshot(items: readonly ResolvedPackageItem[]): SnapshotEntry[] {
  return items.map((item): SnapshotEntry => {
    if (item.itemType === "part") {
      return {
        type: "part",
        partNumber: item.part.partNumber,
        revision: item.part.revision,
        documents: item.part.files.map((f) => ({
          name: f.fileName,
          revision: f.revision,
          version: f.version,
          preliminary: f.isPreliminary,
        })),
      };
    }
    if (item.itemType === "file") {
      return {
        type: "file",
        name: item.file.fileName,
        revision: item.file.revision ?? null,
        version: item.file.version ?? null,
        preliminary: item.file.isPreliminary,
        ...(item.file.notReleased ? { notReleased: true } : {}),
        ...(item.file.withdrawn ? { withdrawn: true } : {}),
      };
    }
    return {
      type: "bom",
      name: item.bom.name,
      revision: item.bom.revision?.revision ?? null,
      preliminary: item.bom.isPreliminary,
    };
  });
}

// ─── Download all ─────────────────────────────────────────────────────────

const safeSegment = (raw: string) => raw.replace(/[\\/:*?"<>|]+/g, "_").trim() || "item";

/** The archive's name: the package's, made safe for a file system. */
export function packageZipFilename(name: string): string {
  return `${name.replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "") || "package"}.zip`;
}

/**
 * What is in the archive, in words, for whoever opens it with no web page in
 * front of them: every item with its revision and each document's version.
 */
export function packageContentsText(
  name: string,
  items: readonly ResolvedPackageItem[],
  generatedAt: Date = new Date()
): string {
  const lines = [name, ""];
  for (const item of items) {
    if (item.itemType === "part") {
      const p = item.part;
      lines.push(`${p.partNumber} rev ${p.revision}: ${p.name}`);
      if (p.files.length === 0) lines.push("    (no documents)");
      for (const f of p.files) {
        lines.push(
          `    ${f.isPreliminary ? "PRELIMINARY " : ""}${f.fileName}, rev ${f.revision || "-"}, version ${f.version}`
        );
      }
    } else if (item.itemType === "file") {
      const f = item.file;
      lines.push(
        f.withdrawn
          ? `${f.fileName}: withdrawn, not included`
          : f.notReleased
            ? `${f.fileName}: not released yet, not included`
            : `${f.isPreliminary ? "PRELIMINARY " : ""}${f.fileName}, rev ${f.revision ?? "-"}, version ${f.version}`
      );
    } else {
      const b = item.bom;
      lines.push(
        b.revision
          ? `BOM ${b.name} rev ${b.revision.revision ?? "-"}${b.isPreliminary ? " (PRELIMINARY)" : ""}: ${b.lines.length} lines, on the web page`
          : `BOM ${b.name}: not available`
      );
    }
  }
  lines.push(
    "",
    "This link always shows the latest released revision. If you saved files",
    "from it, open the link again before ordering, tooling or inspecting.",
    "",
    `Generated ${generatedAt.toISOString()} by PACE PDM.`,
    ""
  );
  return lines.join("\r\n");
}

/**
 * Every document a package hands over, in one archive: a folder per part,
 * loose files at the top, and `PACKAGE-CONTENTS.txt`. A preliminary document's
 * name starts `PRELIMINARY-` and `READ-ME-FIRST.txt` says why, as in a part's
 * own zip (docs/decisions/supplier-access.md): once extracted, the filename is
 * the only label that travels with the file.
 */
export function buildPackageZipStream(
  name: string,
  items: readonly ResolvedPackageItem[],
  db: StorageSource
): ReadableStream<Uint8Array> {
  const used = new Set<string>(["PACKAGE-CONTENTS.txt", "READ-ME-FIRST.txt", MISSING_ENTRY_NAME]);
  const claim = (path: string, fileId: string) => {
    if (!used.has(path)) {
      used.add(path);
      return path;
    }
    const slash = path.lastIndexOf("/");
    const alt = `${path.slice(0, slash + 1)}${fileId}-${path.slice(slash + 1)}`;
    used.add(alt);
    return alt;
  };
  const entries: ZipEntry[] = [];
  let preliminary = 0;
  for (const item of items) {
    if (item.itemType === "part") {
      const folder = safeSegment(`${item.part.partNumber} rev ${item.part.revision}`);
      for (const f of item.part.files) {
        if (f.isPreliminary) preliminary++;
        const fileName = safeSegment(f.isPreliminary ? `PRELIMINARY-${f.fileName}` : f.fileName);
        entries.push({
          entryName: claim(`${folder}/${fileName}`, f.fileId),
          storageKey: f.storageKey,
        });
      }
    } else if (item.itemType === "file") {
      const f = item.file;
      if (!f.storageKey) continue;
      if (f.isPreliminary) preliminary++;
      const fileName = safeSegment(f.isPreliminary ? `PRELIMINARY-${f.fileName}` : f.fileName);
      entries.push({ entryName: claim(fileName, f.fileId), storageKey: f.storageKey });
    }
  }
  return buildStorageZipStream(db, {
    entries,
    logLabel: `package ${name}`,
    trailer: (): ZipTextEntry[] => [
      ...(preliminary > 0
        ? [
            {
              entryName: "READ-ME-FIRST.txt",
              text: [
                "THIS PACKAGE CONTAINS PRELIMINARY DOCUMENTS.",
                "",
                `${preliminary} document(s) in this archive have NOT been released. Their`,
                "filenames start PRELIMINARY-. They are for quotation and planning only,",
                "are subject to change, and MUST NOT be used for production, tooling or",
                "final inspection.",
                "",
              ].join("\r\n"),
            },
          ]
        : []),
      { entryName: "PACKAGE-CONTENTS.txt", text: packageContentsText(name, items) },
    ],
  });
}
