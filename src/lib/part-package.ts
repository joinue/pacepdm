// Part packages — the unit sourcing actually sends a supplier.
//
// A release is scoped to an ECO ("what change 014 shipped"). A supplier
// does not think in ECOs; they ask for a part number and expect the
// drawing, the model and the spec that go with it. This module resolves
// that set.
//
// Two decisions worth knowing before you change anything here:
//
//   1. **The package is resolved at view time, not at mint time.** A
//      share link points at a part id, and the files are gathered on each
//      request. A supplier who bookmarks the link and returns after an
//      ECO ships sees the new revision. Freezing the set when the link is
//      created would reintroduce exactly the staleness this replaces —
//      which is also why this is not modelled as a release.
//
//   2. **Released versions only, unless the link says otherwise.**
//      `part_files` links whatever is attached, including work in progress.
//      Sending a supplier a WIP drawing is the specific accident the
//      vault's lifecycle exists to prevent, so the package hands over each
//      file's *released version* (lib/released-version.ts) and reports how
//      many files had none. A drawing reopened for its next revision stays
//      in the package at the version that was released; it used to drop out,
//      and the supplier's page read "rev B · Released" above "No documents
//      are available for this part yet." An Obsolete file is never included. The count is surfaced to the
//      *internal* user in the share dialog and never to the guest — a
//      supplier has no business knowing that three other drawings exist.
//
//      `includeWip` opts a single link out. It exists because quoting
//      often has to happen before a formal release, and the honest answer
//      to that is a labelled preliminary package rather than a quietly
//      relaxed filter. Every file it lets through carries
//      `isPreliminary: true`, and every renderer is expected to say so —
//      the viewer stamps the row, the zip prefixes the filename. If you
//      add a third renderer, stamp it there too.
//
// Contrast with releases.ts, which reads a frozen jsonb manifest and
// never touches live tables. Opposite choice, opposite reason: a release
// is history and must not move; a part package is "what is current" and
// must.

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  buildStorageZipStream,
  MISSING_ENTRY_NAME,
  type StorageSource,
  type ZipEntry,
  type ZipOutcome,
  type ZipTextEntry,
} from "@/lib/vault-zip";
import { selectAll } from "@/lib/paged-query";
import type { FolderFilter } from "@/lib/folder-access";
// Which version of each file a supplier may be handed. Shared with file
// links and with the part's own sheet, which apply the same rule.
import { pickPartDocumentVersion } from "@/lib/released-version";
import { RELEASED_STATE } from "@/lib/lifecycle-states";

export interface PartPackageFile {
  fileId: string;
  fileName: string;
  fileType: string;
  role: string;
  isPrimary: boolean;
  /** The version handed over: the released one, unless the link includes WIP. */
  version: number;
  /**
   * The letter that version was checked in under (`file_versions.revision`).
   * Not `files.revision`, which has already moved on once the file is
   * reopened.
   */
  revision: string;
  storageKey: string;
  /** Not the released version. Only ever true when the link set `includeWip`. */
  isPreliminary: boolean;
  /** "Released" for a released version, whatever state the file is in now. */
  lifecycleState: string;
  /**
   * When the version handed over was released (`files.releasedAt`, migration
   * 077). Null for a preliminary one, and when it is not recorded.
   */
  releasedAt: string | null;
}

export interface PartPackageBom {
  bomId: string;
  name: string;
  revision: string | null;
  status: string | null;
}

export interface PartPackage {
  partId: string;
  partNumber: string;
  name: string;
  description: string | null;
  revision: string;
  lifecycleState: string;
  category: string | null;
  material: string | null;
  unit: string | null;
  weight: number | null;
  weightUnit: string | null;
  files: PartPackageFile[];
  boms: PartPackageBom[];
  /**
   * How many linked files were left out: never released (released-only
   * packages), or Obsolete (every package). For the internal share dialog
   * only — never send this to a guest.
   */
  filesWithheld: number;
  /**
   * How many linked files were left out because they are in a folder the
   * reader cannot open (`canView`). For the internal share dialog and the
   * part page only: a guest is not told that restricted files exist.
   */
  filesHidden: number;
  /** True when this package was built with the WIP opt-in. */
  includesWip: boolean;
  /** How many of `files` are preliminary. 0 unless `includeWip`. */
  preliminaryCount: number;
}

export interface BuildPartPackageOptions {
  /**
   * Which folders the reader can open. Required, so every caller decides
   * whose access applies: the signed-in user's for the app's own zip and
   * package, the link creator's for a share link (`shareFolderFilter`). A
   * package used to include every linked file whatever its folder's rules
   * (AUD-003 ACL-1, ACL-2).
   */
  canView: FolderFilter;
  /**
   * Include files that are not in a released state, flagged
   * `isPreliminary`. Off by default, and it must stay that way: this is
   * the difference between a supplier quoting from an approved drawing and
   * quoting from someone's work in progress.
   */
  includeWip?: boolean;
}

/**
 * Resolve a part into the package a supplier should receive.
 *
 * Takes a raw client and scopes every query by the `tenantId` it is
 * handed, in the same shape as `captureBomSnapshot` and `getFileWhereUsed`.
 * Callers inside a wrapped route pass `db.unscoped(reason)`.
 *
 * Returns null when the part does not exist, is deleted, or belongs to
 * another tenant — callers map that to a 404 without distinguishing,
 * so a guessed id cannot confirm a part's existence.
 */
export async function buildPartPackage(
  db: SupabaseClient,
  tenantId: string,
  partId: string,
  options: BuildPartPackageOptions
): Promise<PartPackage | null> {
  const includeWip = options.includeWip === true;
  const { data: part } = await db
    .from("parts")
    .select(
      "id, partNumber, name, description, revision, lifecycleState, category, material, unit, weight, weightUnit"
    )
    .eq("id", partId)
    .eq("tenantId", tenantId)
    .is("deletedAt", null)
    .maybeSingle();
  if (!part) return null;

  // Linked files. `part_files` has no tenantId of its own — it is reached
  // through the part, which was just resolved under the tenant filter.
  // Paged (src/lib/paged-query.ts), like every read here: a package is the
  // part's whole record, and PostgREST stops at 1,000 rows with no error.
  const linkRows = await selectAll((from, to) =>
    db
      .from("part_files")
      .select(
        `id, role, isPrimary,
       file:files!part_files_fileId_fkey(id, name, fileType, folderId, currentVersion, releasedVersion, releasedAt, revision, lifecycleState, tenantId, deletedAt)`
      )
      .eq("partId", partId)
      .order("id")
      .range(from, to)
  );

  type LinkedFile = {
    id: string;
    name: string;
    fileType: string | null;
    currentVersion: number;
    releasedVersion?: number | null;
    releasedAt?: string | null;
    revision: string | null;
    lifecycleState: string | null;
    tenantId: string;
    folderId: string | null;
    deletedAt: string | null;
  };

  const files: PartPackageFile[] = [];
  let filesWithheld = 0;
  let filesHidden = 0;

  for (const row of linkRows ?? []) {
    const file = row.file as unknown as LinkedFile | null;
    if (!file || file.deletedAt) continue;
    // Defence in depth: part_files is joined, not tenant-filtered, so a
    // corrupted link row must not become a cross-tenant read.
    if (file.tenantId !== tenantId) continue;
    if (!options.canView(file.folderId)) {
      filesHidden++;
      continue;
    }

    // The rule file links use. A file under revision keeps its place in the
    // package at the version that was released.
    const picked = pickPartDocumentVersion(file, includeWip);
    if (!picked) {
      filesWithheld++;
      continue;
    }

    const { data: version } = await db
      .from("file_versions")
      .select("version, storageKey, revision")
      .eq("fileId", file.id)
      .eq("version", picked.version)
      .maybeSingle();
    // A file whose version row is missing is a broken record, not a withheld
    // one. Skip it rather than reporting it as suppressed.
    if (!version) continue;

    files.push({
      fileId: file.id,
      fileName: file.name,
      fileType: file.fileType ?? "",
      role: (row.role as string) ?? "OTHER",
      isPrimary: !!row.isPrimary,
      version: version.version as number,
      revision: (version.revision as string | null) ?? file.revision ?? "",
      storageKey: version.storageKey as string,
      isPreliminary: picked.isPreliminary,
      lifecycleState: picked.isPreliminary ? (file.lifecycleState ?? "") : RELEASED_STATE,
      releasedAt: picked.isPreliminary ? null : (file.releasedAt ?? null),
    });
  }

  // Released before preliminary, then primary, then role, then name. The
  // released ordering comes first deliberately: if a supplier reads only
  // the top of the list, it should be the approved work.
  files.sort((a, b) => {
    if (a.isPreliminary !== b.isPreliminary) return a.isPreliminary ? 1 : -1;
    if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
    if (a.role !== b.role) return a.role.localeCompare(b.role);
    return a.fileName.localeCompare(b.fileName);
  });

  // BOMs this part heads. Released revisions only, and superseded ones
  // excluded — the same "is this current" predicate the BOM list uses.
  const bomRows = await selectAll((from, to) =>
    db
      .from("boms")
      .select("id, name, revision, status")
      .eq("partId", partId)
      .eq("tenantId", tenantId)
      .eq("status", "RELEASED")
      .is("supersededById", null)
      .is("deletedAt", null)
      .order("id")
      .range(from, to)
  );

  const boms: PartPackageBom[] = bomRows.map((b) => ({
    bomId: b.id as string,
    name: (b.name as string) ?? "",
    revision: (b.revision as string | null) ?? null,
    status: (b.status as string | null) ?? null,
  }));

  return {
    partId: part.id as string,
    partNumber: (part.partNumber as string) ?? "",
    name: (part.name as string) ?? "",
    description: (part.description as string | null) ?? null,
    revision: (part.revision as string) ?? "",
    lifecycleState: (part.lifecycleState as string) ?? "",
    category: (part.category as string | null) ?? null,
    material: (part.material as string | null) ?? null,
    unit: (part.unit as string | null) ?? null,
    weight: (part.weight as number | null) ?? null,
    weightUnit: (part.weightUnit as string | null) ?? null,
    files,
    boms,
    filesWithheld,
    filesHidden,
    includesWip: includeWip,
    preliminaryCount: files.filter((f) => f.isPreliminary).length,
  };
}

/**
 * Stream the package as a zip: every released file plus a manifest.json.
 *
 * Streamed by `buildStorageZipStream` (src/lib/vault-zip.ts), like every
 * other zip: pull-based, so memory stays bounded no matter how large the
 * models are. A file that cannot be fetched is left out rather than failing
 * the whole download, and named in MISSING.txt and in the manifest's
 * `unavailable`, so the recipient can tell something is missing and ask.
 */
export function buildPartZipStream(
  pkg: PartPackage,
  db: StorageSource
): ReadableStream<Uint8Array> {
  // The archive's own entries are reserved, so a linked file with one of
  // these names is the one that gets renamed.
  const usedNames = new Set<string>(["manifest.json", "READ-ME-FIRST.txt", MISSING_ENTRY_NAME]);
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

  const fileByEntry = new Map<ZipEntry, PartPackageFile>();
  const entries = pkg.files.map((file) => {
    // A preliminary file gets the warning in its *filename*. Once the zip is
    // extracted onto someone else's desktop the filename is the only context
    // that survives — the manifest gets ignored, the web page is long closed,
    // and the drawing gets emailed onward on its own. This is the one label
    // that travels with the file.
    const entryName = file.isPreliminary ? `PRELIMINARY-${file.fileName}` : file.fileName;
    const entry: ZipEntry = {
      entryName: claimName(file.fileId, entryName),
      storageKey: file.storageKey,
    };
    fileByEntry.set(entry, file);
    return entry;
  });

  return buildStorageZipStream(db, {
    entries,
    logLabel: `part ${pkg.partId}`,
    trailer: (outcome) => partTrailer(pkg, outcome, fileByEntry),
  });
}

/** READ-ME-FIRST.txt when it applies, then manifest.json. */
function partTrailer(
  pkg: PartPackage,
  outcome: ZipOutcome,
  fileByEntry: Map<ZipEntry, PartPackageFile>
): ZipTextEntry[] {
  const extras: ZipTextEntry[] = [];
  const included = new Set(outcome.included.map((e) => fileByEntry.get(e)));

  // A plain-text warning for anyone who will never open manifest.json,
  // which is most people. Only written when it applies.
  if (pkg.preliminaryCount > 0) {
    const lines = [
      `${pkg.partNumber} rev ${pkg.revision} — ${pkg.name}`,
      "",
      "THIS PACKAGE CONTAINS PRELIMINARY DOCUMENTS.",
      "",
      `${pkg.preliminaryCount} of ${pkg.files.length} document(s) in this archive have NOT been`,
      "released. Their filenames are prefixed PRELIMINARY-.",
      "",
      "Preliminary documents are provided for quotation and planning only.",
      "They are subject to change and MUST NOT be used for production,",
      "tooling, or final inspection. Request a released package before",
      "committing to manufacture.",
      "",
      "Released documents in this archive carry no prefix and may be used",
      "normally.",
      "",
      `Generated ${new Date().toISOString()} by PACE PDM.`,
      "",
    ];
    extras.push({ entryName: "READ-ME-FIRST.txt", text: lines.join("\r\n") });
  }

  // The manifest is what makes the zip self-describing once it has been
  // extracted onto someone else's desktop and renamed. `filesWithheld` is
  // deliberately absent — see the module header.
  extras.push({
    entryName: "manifest.json",
    text: JSON.stringify(
      {
        partNumber: pkg.partNumber,
        name: pkg.name,
        revision: pkg.revision,
        description: pkg.description,
        lifecycleState: pkg.lifecycleState,
        category: pkg.category,
        material: pkg.material,
        unit: pkg.unit,
        weight: pkg.weight,
        weightUnit: pkg.weightUnit,
        generatedAt: new Date().toISOString(),
        containsPreliminary: pkg.preliminaryCount > 0,
        files: pkg.files.map((f) => ({
          fileName: f.isPreliminary ? `PRELIMINARY-${f.fileName}` : f.fileName,
          fileType: f.fileType,
          role: f.role,
          isPrimary: f.isPrimary,
          revision: f.revision,
          version: f.version,
          preliminary: f.isPreliminary,
          included: included.has(f),
        })),
        boms: pkg.boms,
        ...(outcome.missing.length > 0
          ? { unavailable: outcome.missing.map((m) => fileByEntry.get(m.entry)?.fileName) }
          : {}),
      },
      null,
      2
    ),
  });

  return extras;
}

/**
 * Filename for the downloaded zip: part number and revision, which is how
 * the recipient will file it. Filesystem-safe on Windows, macOS and Linux.
 */
export function partZipFilename(pkg: PartPackage): string {
  const safe = `${pkg.partNumber}-${pkg.revision}`.replace(/[^a-zA-Z0-9._-]+/g, "_");
  return `${safe}.zip`;
}
