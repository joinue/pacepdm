// Release packages.
//
// A release is the immutable record of what an ECO shipped. It's built
// by reading — *after* `implement_eco` has committed — the post-state of
// the parts, files, and BOMs the ECO touched, then freezing that state
// into a single jsonb manifest. The release page and the public share
// viewer read the manifest and never reach into live tables for display,
// so a later rename or delete of a part/file/BOM doesn't change what a
// historical release shows.
//
// Why build the manifest in TypeScript instead of extending the SQL
// function: the release is a read-after-write that's logically separate
// from the ECO implementation (a failure to snapshot should not roll
// back the implementation itself, same philosophy as BOM auto-baselines
// on release). Keeping it in JS also makes the manifest shape easy to
// evolve without schema migrations.

import { v4 as uuid } from "uuid";
import type { SupabaseClient } from "@supabase/supabase-js";
import { captureBomSnapshot, type BomSnapshotItem } from "@/lib/bom-snapshot";
import { toCsv } from "@/lib/csv";
import { selectAll, selectAllIn } from "@/lib/paged-query";
import { releaseChangeFromEco, releaseNote, type ReleaseChange } from "@/lib/release-change";
import { isReleasedState } from "@/lib/lifecycle-states";
import type { FolderFilter } from "@/lib/folder-access";

// ─── Manifest shapes ──────────────────────────────────────────────────────

export interface ReleasePart {
  partId: string;
  partNumber: string;
  name: string;
  fromRevision: string | null;
  toRevision: string;
  lifecycleState: string;
  category: string | null;
}

export interface ReleaseFile {
  fileId: string;
  fileName: string;
  fileType: string;
  versionId: string;
  version: number;
  revision: string;
  storageKey: string;
  lifecycleState: string;
}

/**
 * A BOM snapshot inlined into the release manifest. We store the full
 * snapshot payload — not just the ID — so the release is self-contained
 * and survives later deletion of the BOM. `snapshotId` is kept as a
 * cross-reference for admins who want to correlate with bom_snapshots
 * rows, but the UI renders from `bomName`/`items` directly.
 */
export interface ReleaseBomSnapshot {
  snapshotId: string;
  bomId: string;
  bomName: string;
  bomRevision: string | null;
  bomStatus: string | null;
  itemCount: number;
  flatTotalCost: number;
}

export interface ReleaseManifest {
  parts: ReleasePart[];
  files: ReleaseFile[];
  boms: ReleaseBomSnapshot[];
  /**
   * Why: the ECO's title, reason category and description, captured with the
   * release (lib/release-change.ts). Absent on a release captured before
   * 2026-12-16; the read helpers below fill it from the ECO for those.
   */
  change?: ReleaseChange;
  /**
   * Files linked to a released part that were left out because they are not
   * Released (a WIP rework, an obsolete drawing). Recorded so the release says
   * what it did not ship, rather than silently being smaller.
   */
  excludedFiles?: { fileName: string; lifecycleState: string }[];
  /** Set when the release was built after implement, because capture failed then. */
  rebuiltAt?: string;
}

export interface ReleaseRow {
  id: string;
  tenantId: string;
  ecoId: string;
  ecoNumber: string;
  name: string;
  releasedAt: string;
  releasedById: string | null;
  note: string | null;
  manifest: ReleaseManifest;
}

// ─── What a recipient is shown ────────────────────────────────────────────

/** One line of a BOM as it was released. No cost, by design: see below. */
export interface ReleaseBomLine {
  itemNumber: string;
  partNumber: string | null;
  name: string;
  /** The part's revision when the release was captured. */
  revision: string | null;
  quantity: number;
  unit: string;
}

/**
 * A release as someone outside the workspace sees it, on a share link and in
 * the ZIP.
 *
 * The stored manifest was sent to the share page whole. That put each BOM's
 * cost total in front of a supplier, and every file's storage key in the
 * page's data. It also showed a BOM as one header row: how many lines, and
 * not one of them.
 *
 * So: no cost and no storage keys, and each BOM carries its lines, read from
 * the baseline frozen with the release.
 */
export interface PublicReleaseManifest {
  parts: ReleasePart[];
  files: Array<Pick<ReleaseFile, "fileId" | "fileName" | "fileType" | "version" | "revision">>;
  boms: Array<{
    snapshotId: string;
    bomName: string;
    bomRevision: string | null;
    itemCount: number;
    lines: ReleaseBomLine[];
  }>;
  change?: ReleaseChange;
}

/** snapshotId → the lines of that BOM as released. */
export type ReleaseBomLines = Map<string, ReleaseBomLine[]>;

/**
 * The lines of every BOM in a release, from the baselines its manifest
 * names. A baseline that has since been deleted simply has no lines here;
 * the manifest still names the BOM.
 */
export async function loadReleaseBomLines(
  db: SupabaseClient,
  tenantId: string,
  release: ReleaseRow
): Promise<ReleaseBomLines> {
  const ids = release.manifest.boms.map((b) => b.snapshotId).filter(Boolean);
  const lines: ReleaseBomLines = new Map();
  if (ids.length === 0) return lines;
  const rows = await selectAllIn<{ id: string; items: BomSnapshotItem[] | null }>(
    ids,
    (chunk, from, to) =>
      db
        .from("bom_snapshots")
        .select("id, items")
        .eq("tenantId", tenantId)
        .in("id", chunk)
        .order("id")
        .range(from, to)
  );
  for (const row of rows) {
    const items = [...(row.items ?? [])].sort((a, b) => a.sortOrder - b.sortOrder);
    lines.set(
      row.id,
      items.map((item) => ({
        itemNumber: item.itemNumber,
        partNumber: item.part?.partNumber ?? item.partNumber,
        name: item.part?.name ?? item.name,
        revision: item.part?.revision ?? null,
        quantity: item.quantity,
        unit: item.unit,
      }))
    );
  }
  return lines;
}

export function publicReleaseManifest(
  release: ReleaseRow,
  bomLines: ReleaseBomLines
): PublicReleaseManifest {
  const { manifest } = release;
  return {
    parts: manifest.parts,
    files: manifest.files.map((f) => ({
      fileId: f.fileId,
      fileName: f.fileName,
      fileType: f.fileType,
      version: f.version,
      revision: f.revision,
    })),
    boms: manifest.boms.map((b) => ({
      snapshotId: b.snapshotId,
      bomName: b.bomName,
      bomRevision: b.bomRevision,
      itemCount: b.itemCount,
      lines: bomLines.get(b.snapshotId) ?? [],
    })),
    ...(manifest.change ? { change: manifest.change } : {}),
  };
}

/** A BOM's lines as a CSV entry for the ZIP. */
function bomLinesCsv(lines: ReleaseBomLine[]): string {
  return toCsv(
    ["Item", "Part number", "Name", "Revision", "Quantity", "Unit"],
    lines.map((l) => [
      l.itemNumber,
      l.partNumber ?? "",
      l.name,
      l.revision ?? "",
      l.quantity,
      l.unit,
    ])
  );
}

// ─── Core builder ─────────────────────────────────────────────────────────

export interface CreateReleaseArgs {
  db: SupabaseClient;
  tenantId: string;
  ecoId: string;
  userId: string;
  /**
   * Built after the fact, because capture failed at implement time. The
   * manifest says so: it holds the versions current when it was rebuilt.
   */
  rebuilt?: boolean;
}

/**
 * Build and persist a release row from a just-implemented ECO. Call this
 * from the implement_eco handler right after the RPC returns successfully.
 *
 * Failure is non-fatal to the caller — the ECO implementation is already
 * committed by the time we get here. Log and continue. A missing release
 * row is a documentation gap, not a correctness problem, and the caller
 * can choose to expose a "retry release capture" admin action later.
 */
export async function createReleaseFromEco(args: CreateReleaseArgs): Promise<ReleaseRow | null> {
  const { db, tenantId, ecoId, userId } = args;

  // ── Step 1: pull the ECO header for the denormalized fields on the
  //           release row (ecoNumber, name default). Also gives us a
  //           defensive tenant check.
  const { data: eco } = await db
    .from("ecos")
    .select("id, tenantId, ecoNumber, title, reason, description, deletedAt")
    .eq("id", ecoId)
    .single();
  if (!eco || eco.tenantId !== tenantId || eco.deletedAt) {
    throw new Error(`createReleaseFromEco: ECO ${ecoId} not found in tenant`);
  }

  // ── Step 2: read eco_items to find every part and file the ECO touched.
  //           At this point implement_eco has already committed, so
  //           parts.revision is the post-state and eco_items.toRevision is
  //           set. files are covered via direct eco_items.fileId AND via
  //           part_files linkage from any part items.
  //
  //           Every read in this builder is paged (src/lib/paged-query.ts):
  //           a release is the permanent record of what shipped, and one cut
  //           off at PostgREST's row cap would be wrong forever, silently.
  const items = await selectAll((from, to) =>
    db
      .from("eco_items")
      .select("id, partId, fileId, bomId, fromRevision, toRevision")
      .eq("ecoId", ecoId)
      .order("id")
      .range(from, to)
  );

  const partItemById = new Map<
    string,
    { fromRevision: string | null; toRevision: string | null }
  >();
  const directFileIds = new Set<string>();
  // BOMs the ECO carries directly. Before migration 049 the manifest found
  // BOMs only by walking `boms.fileId` into the affected file set, so a BOM
  // attached to the ECO as its own item — the whole point of eco_items.bomId
  // — was absent from the release it shipped in.
  const directBomIds = new Set<string>();
  for (const item of items ?? []) {
    if (item.partId) {
      partItemById.set(item.partId as string, {
        fromRevision: (item.fromRevision as string | null) ?? null,
        toRevision: (item.toRevision as string | null) ?? null,
      });
    }
    if (item.fileId) directFileIds.add(item.fileId as string);
    if (item.bomId) directBomIds.add(item.bomId as string);
  }

  // ── Step 3: parts — read post-implement state for every partId touched.
  //
  // Soft-deleted parts, files, and BOMs are excluded from the manifest
  // throughout this builder. A release is minted at implement time and is
  // meant to describe what actually shipped; carrying a deleted row into
  // it would also give the release zip a storage key nothing can stream.
  const parts: ReleasePart[] = [];
  if (partItemById.size > 0) {
    const partRows = await selectAllIn(Array.from(partItemById.keys()), (chunk, from, to) =>
      db
        .from("parts")
        .select("id, partNumber, name, revision, lifecycleState, category")
        .in("id", chunk)
        .is("deletedAt", null)
        .order("id")
        .range(from, to)
    );
    for (const p of partRows) {
      const item = partItemById.get(p.id as string);
      parts.push({
        partId: p.id as string,
        partNumber: (p.partNumber as string) ?? "",
        name: (p.name as string) ?? "",
        fromRevision: item?.fromRevision ?? null,
        toRevision: item?.toRevision ?? (p.revision as string) ?? "",
        lifecycleState: (p.lifecycleState as string) ?? "",
        category: (p.category as string | null) ?? null,
      });
    }
  }

  // ── Step 4: files — gather the full affected set. Direct eco_items plus
  //           indirect via part_files for each affected part. Then resolve
  //           each to its current version row to get a frozen version ID
  //           and storage key the manifest can later stream from.
  const allFileIds = new Set<string>(directFileIds);
  if (partItemById.size > 0) {
    const partFileRows = await selectAllIn(Array.from(partItemById.keys()), (chunk, from, to) =>
      db.from("part_files").select("id, fileId").in("partId", chunk).order("id").range(from, to)
    );
    for (const row of partFileRows) {
      if (row.fileId) allFileIds.add(row.fileId as string);
    }
  }

  const files: ReleaseFile[] = [];
  const excludedFiles: { fileName: string; lifecycleState: string }[] = [];
  if (allFileIds.size > 0) {
    const fileRows = await selectAllIn(Array.from(allFileIds), (chunk, from, to) =>
      db
        .from("files")
        .select("id, name, fileType, currentVersion, revision, lifecycleState, tenantId")
        .in("id", chunk)
        .is("deletedAt", null)
        .order("id")
        .range(from, to)
    );
    for (const f of fileRows) {
      if (f.tenantId !== tenantId) continue;
      // Only what is released goes in the package (AUD-003 AUD-4). A part can
      // still be linked to its WIP rework or an obsolete drawing, and both
      // went to the supplier looking like released files. For a file the ECO
      // lists, the release check already guarantees it is Released by now.
      if (!isReleasedState(f.lifecycleState as string | null)) {
        excludedFiles.push({
          fileName: (f.name as string) ?? "",
          lifecycleState: (f.lifecycleState as string) ?? "",
        });
        continue;
      }
      // Pull the current version row for the frozen storageKey + versionId.
      // We intentionally capture the version that's current *right now*,
      // immediately after implement_eco committed the transition.
      const { data: version } = await db
        .from("file_versions")
        .select("id, version, storageKey")
        .eq("fileId", f.id as string)
        .eq("version", f.currentVersion as number)
        .maybeSingle();
      if (!version) continue;
      files.push({
        fileId: f.id as string,
        fileName: (f.name as string) ?? "",
        fileType: (f.fileType as string) ?? "",
        versionId: version.id as string,
        version: version.version as number,
        revision: (f.revision as string) ?? "",
        storageKey: version.storageKey as string,
        lifecycleState: (f.lifecycleState as string) ?? "",
      });
    }
  }

  // ── Step 5: BOMs — two sources, unioned. A BOM carried on the ECO as
  //           its own item (eco_items.bomId), plus any BOM whose parent
  //           file is in the affected set. Each gets a snapshot via
  //           captureBomSnapshot, and we inline the lightweight header
  //           (name, itemCount, total cost) into the manifest. The heavy
  //           items[] payload lives in bom_snapshots.items and the release
  //           page loads it lazily, so manifest size stays bounded.
  //
  //           The direct source was missing until migration 049: the
  //           manifest walked `boms.fileId` only, so the BOM revision a
  //           change order existed to ship was absent from its own release.
  const boms: ReleaseBomSnapshot[] = [];
  const bomRowsById = new Map<string, Record<string, unknown>>();

  if (directBomIds.size > 0) {
    const rows = await selectAllIn(Array.from(directBomIds), (chunk, from, to) =>
      db
        .from("boms")
        .select("id, name, revision, status")
        .in("id", chunk)
        .eq("tenantId", tenantId)
        .is("deletedAt", null)
        .order("id")
        .range(from, to)
    );
    for (const b of rows) bomRowsById.set(b.id as string, b);
  }

  if (allFileIds.size > 0) {
    const rows = await selectAllIn(Array.from(allFileIds), (chunk, from, to) =>
      db
        .from("boms")
        .select("id, name, revision, status")
        .in("fileId", chunk)
        .eq("tenantId", tenantId)
        .is("deletedAt", null)
        .order("id")
        .range(from, to)
    );
    // Map keyed by id, so a BOM reachable both ways is snapshotted once.
    for (const b of rows ?? []) bomRowsById.set(b.id as string, b);
  }

  for (const b of bomRowsById.values()) {
    try {
      const snap = await captureBomSnapshot({
        db,
        tenantId,
        bomId: b.id as string,
        userId,
        trigger: "ECO_IMPLEMENT",
        ecoId,
      });
      boms.push({
        snapshotId: snap.snapshotId,
        bomId: b.id as string,
        bomName: (b.name as string) ?? "",
        bomRevision: (b.revision as string | null) ?? null,
        bomStatus: (b.status as string | null) ?? null,
        itemCount: snap.itemCount,
        flatTotalCost: snap.flatTotalCost,
      });
    } catch (err) {
      // Snapshot of one BOM failed — log and continue. A missing BOM
      // snapshot is less serious than a missing release row.
      console.error(`[releases] BOM snapshot failed for bom ${b.id} in ECO ${ecoId}:`, err);
    }
  }

  // ── Step 6: write the release row. Unique index on ecoId enforces
  //           at-most-one-release-per-ECO; a retry returns null gracefully.
  const id = uuid();
  // Why the change was made leaves the ECO with the release: in the manifest
  // for the page, the shared page and the ZIP, and as the release's note.
  const change = releaseChangeFromEco(eco);
  const manifest: ReleaseManifest = {
    parts,
    files,
    boms,
    change,
    ...(excludedFiles.length > 0 ? { excludedFiles } : {}),
    ...(args.rebuilt ? { rebuiltAt: new Date().toISOString() } : {}),
  };
  const name = `${eco.ecoNumber as string} release`;

  const { data: inserted, error: insertErr } = await db
    .from("releases")
    .insert({
      id,
      tenantId,
      ecoId,
      ecoNumber: eco.ecoNumber as string,
      name,
      releasedAt: new Date().toISOString(),
      releasedById: userId,
      note: releaseNote(change),
      manifest,
    })
    .select()
    .single();

  if (insertErr) {
    // 23505 = unique_violation. A retry of implement_eco (which itself
    // can't actually happen because the ECO is already IMPLEMENTED) would
    // hit this; treat as a no-op success.
    if ((insertErr as { code?: string }).code === "23505") {
      const { data: existing } = await db.from("releases").select("*").eq("ecoId", ecoId).single();
      return (existing as ReleaseRow | null) ?? null;
    }
    throw insertErr;
  }

  return inserted as ReleaseRow;
}

// ─── Read helpers ─────────────────────────────────────────────────────────

export async function getReleaseById(
  db: SupabaseClient,
  tenantId: string,
  releaseId: string
): Promise<ReleaseRow | null> {
  const { data } = await db
    .from("releases")
    .select("*")
    .eq("id", releaseId)
    .eq("tenantId", tenantId)
    .maybeSingle();
  return withChange(db, (data as ReleaseRow | null) ?? null);
}

/**
 * The release as a reader may see it: files in folders they cannot open are
 * taken out, and counted.
 *
 * A release is frozen, but who may see its files is not: each file is
 * checked against its folder now, the same rule the vault applies. Every
 * reader of a release (its page, its zip, the ECO's release tab, a share
 * link) used to get every file it shipped, whatever folder it was in (AUD-003
 * ACL-1, ACL-2). A file whose row is gone cannot be checked and is left out.
 *
 * The record itself is not changed: capture and rebuild do not call this.
 */
export async function hideReleaseFiles(
  db: SupabaseClient,
  tenantId: string,
  release: ReleaseRow,
  canView: FolderFilter
): Promise<{ release: ReleaseRow; filesHidden: number }> {
  const listed = release.manifest?.files ?? [];
  if (listed.length === 0) return { release, filesHidden: 0 };

  const rows = await selectAllIn(
    listed.map((f) => f.fileId),
    (chunk, from, to) =>
      db
        .from("files")
        .select("id, folderId")
        .eq("tenantId", tenantId)
        .in("id", chunk)
        .order("id")
        .range(from, to)
  );
  const folderOf = new Map(
    (rows as { id: string; folderId: string | null }[]).map((r) => [r.id, r.folderId])
  );
  const files = listed.filter((f) => folderOf.has(f.fileId) && canView(folderOf.get(f.fileId)));
  if (files.length === listed.length) return { release, filesHidden: 0 };
  return {
    release: { ...release, manifest: { ...release.manifest, files } },
    filesHidden: listed.length - files.length,
  };
}

/**
 * A release captured before the reason travelled with it has no `change` in
 * its manifest and an empty note. Both are filled here from its ECO, so an
 * older release reads like a new one on the page, the shared page and in the
 * ZIP. A release that carries its own is returned untouched: what was
 * captured is the record, and the ECO is not consulted again.
 */
async function withChange(
  db: SupabaseClient,
  release: ReleaseRow | null
): Promise<ReleaseRow | null> {
  if (!release || release.manifest?.change) return release;
  const { data: eco } = await db
    .from("ecos")
    .select("title, reason, description")
    .eq("id", release.ecoId)
    .eq("tenantId", release.tenantId)
    .maybeSingle();
  if (!eco) return release;
  const change = releaseChangeFromEco(eco);
  return {
    ...release,
    note: release.note ?? releaseNote(change),
    manifest: { ...release.manifest, change },
  };
}

export async function getReleaseForEco(
  db: SupabaseClient,
  tenantId: string,
  ecoId: string
): Promise<ReleaseRow | null> {
  const { data } = await db
    .from("releases")
    .select("*")
    .eq("ecoId", ecoId)
    .eq("tenantId", tenantId)
    .maybeSingle();
  return withChange(db, (data as ReleaseRow | null) ?? null);
}

// ─── Zip streaming ────────────────────────────────────────────────────────
//
// Building a zip of a whole release is the single biggest differentiator
// of this feature — a CM gets one file instead of emailing back and forth
// asking which rev goes with which drawing. The archive is streamed by
// buildStorageZipStream (src/lib/vault-zip.ts): pull-based, one storage
// read per consumer read, so memory stays bounded however many or however
// large the files are, with the same limits and MISSING.txt report as
// every other zip in the app. Client-side assembly isn't viable because
// large selections OOM the browser.
//
// A final manifest.json entry records what the bundle is — part
// revisions, BOM headers, release metadata — and which files, if any,
// could not be included, so the CM has that record even after extraction.

import {
  buildStorageZipStream,
  MISSING_ENTRY_NAME,
  type StorageSource,
  type ZipEntry,
} from "@/lib/vault-zip";

/**
 * Build a ReadableStream that emits a zip of the release's files plus a
 * manifest.json. Intended to be returned directly as a Next.js Response
 * body with Content-Type: application/zip.
 *
 * Filenames in the zip are kept as-is from the manifest with only the
 * path separators stripped (so "/" in a filename can't escape into a
 * directory). Collisions on identical filenames in the same release
 * are disambiguated by prepending the file ID — a rare case, but zips
 * with duplicate entry names confuse some extraction tools.
 */
export function buildReleaseZipStream(
  release: ReleaseRow,
  db: StorageSource,
  options: {
    /** From `loadReleaseBomLines`. Each BOM with lines gets a CSV of them. */
    bomLines?: ReleaseBomLines;
  } = {}
): ReadableStream<Uint8Array> {
  const manifest = release.manifest;
  const bomLines = options.bomLines ?? new Map<string, ReleaseBomLine[]>();

  // The archive's own entries are reserved, so a release file that happens
  // to be called manifest.json is the one that gets renamed.
  const usedNames = new Set<string>(["manifest.json", MISSING_ENTRY_NAME]);
  const claimName = (fileId: string, raw: string): string => {
    const cleaned = raw.replace(/[\\/]/g, "_").trim() || fileId;
    if (!usedNames.has(cleaned)) {
      usedNames.add(cleaned);
      return cleaned;
    }
    const alt = `${fileId}-${cleaned}`;
    usedNames.add(alt);
    return alt;
  };

  const fileByEntry = new Map<ZipEntry, ReleaseFile>();
  const entries = manifest.files.map((file) => {
    const entry: ZipEntry = {
      entryName: claimName(file.fileId, file.fileName),
      storageKey: file.storageKey,
    };
    fileByEntry.set(entry, file);
    return entry;
  });

  return buildStorageZipStream(db, {
    entries,
    logLabel: `release ${release.id}`,
    // Written last, once it is known which files made it in.
    trailer: ({ missing }) => [
      {
        entryName: "manifest.json",
        text: JSON.stringify(
          {
            releaseId: release.id,
            releaseName: release.name,
            ecoNumber: release.ecoNumber,
            releasedAt: release.releasedAt,
            // Why the change was made, so the package explains itself to
            // someone who cannot open the ECO.
            ...(manifest.change
              ? {
                  change: {
                    title: manifest.change.title,
                    reason: manifest.change.reasonLabel,
                    description: manifest.change.description,
                  },
                }
              : {}),
            ...(manifest.rebuiltAt ? { rebuiltAt: manifest.rebuiltAt } : {}),
            parts: manifest.parts,
            files: manifest.files.map((f) => ({
              fileName: f.fileName,
              fileType: f.fileType,
              version: f.version,
              revision: f.revision,
              lifecycleState: f.lifecycleState,
            })),
            // No cost: a ZIP is made to be sent on. The lines are in the
            // CSV beside this file.
            boms: manifest.boms.map((b) => ({
              bomName: b.bomName,
              bomRevision: b.bomRevision,
              itemCount: b.itemCount,
            })),
            ...(missing.length > 0
              ? { unavailable: missing.map((m) => fileByEntry.get(m.entry)?.fileName) }
              : {}),
          },
          null,
          2
        ),
      },
      // A release used to carry a BOM as a name and a count. The structure
      // that was released goes with it now, one CSV per BOM.
      ...manifest.boms
        .filter((b) => (bomLines.get(b.snapshotId)?.length ?? 0) > 0)
        .map((b) => ({
          entryName: `BOM ${safeEntryName(b.bomName)}${b.bomRevision ? ` Rev ${safeEntryName(b.bomRevision)}` : ""}.csv`,
          text: bomLinesCsv(bomLines.get(b.snapshotId) ?? []),
        })),
    ],
  });
}

function safeEntryName(raw: string): string {
  return raw.replace(/[\\/:*?"<>|]/g, "_").trim() || "BOM";
}

/**
 * Suggest a filename for the downloaded zip. Stable and derived from the
 * release name so CM bookmarks don't break, and filesystem-safe so it
 * works on Windows, macOS, and Linux without escape gymnastics.
 */
export function releaseZipFilename(release: ReleaseRow): string {
  const safe = release.name.replace(/[^a-zA-Z0-9._-]+/g, "_");
  return `${safe}.zip`;
}
