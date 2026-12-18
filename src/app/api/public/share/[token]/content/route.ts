import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { withPublicRoute } from "@/lib/api-route";
import {
  resolveToken,
  bumpAccessCount,
  unlockCookieName,
  verifyUnlockCookie,
  logShareAccess,
  pickSharedFileVersion,
  type ShareTokenRow,
} from "@/lib/share-tokens";
import { isObsoleteState } from "@/lib/lifecycle-states";
import { enforceRateLimit, getClientIp } from "@/lib/rate-limit";
import {
  getReleaseById,
  hideReleaseFiles,
  loadReleaseBomLines,
  publicReleaseManifest,
  type PublicReleaseManifest,
} from "@/lib/releases";
import { shareFolderFilter } from "@/lib/share-scope";
import { buildPartPackage, type PartPackage, type PartPackageBom } from "@/lib/part-package";
import { loadSharePackage, resolveSharePackageItems } from "@/lib/share-package";
import { revisedSinceOpened } from "@/lib/share-link-attention";
import { bomsReleasedAt, partsRevisedAt } from "@/lib/share-link-standing";
import {
  sharedDocumentPath,
  sharedDocumentView,
  solidWorksPictures,
} from "@/lib/share-document";
import {
  loadSharedBomLineage,
  loadSharedBomLines,
  pickSharedBom,
  type SharedBomLine,
} from "@/lib/shared-bom";
// The same table the signed-in preview route reads, so the two cannot drift.
import {
  isSolidWorks,
  previewKindFor,
  storedExtension,
  type PreviewKind,
} from "@/lib/file-preview";

interface FileContent {
  kind: "file";
  fileName: string;
  canPreview: boolean;
  previewType?: PreviewKind;
  fileType?: string;
  url?: string; // Signed storage URL for the preview, ~5 min expiry
  /** A 3D model's saved picture, shown on a phone until the model is opened. */
  posterUrl?: string;
  /**
   * The file route's path (`/api/public/share/<token>/file?download=1`),
   * which signs the file when it is clicked and records the download then.
   * Only present when the link allows downloads.
   */
  downloadUrl?: string;
  allowDownload: boolean;
  /** Revision and version of what is shown — not always the file's latest. */
  revision?: string;
  version?: number;
  /** Not the released version. Only ever true when the link opted into WIP. */
  isPreliminary?: boolean;
  /**
   * A released-only link to a file that has no released version. Nothing is
   * shown; the viewer explains why. Never says what state the file is in.
   */
  notReleased?: boolean;
  /**
   * The file has been made Obsolete. Nothing is shown, whichever kind of link
   * this is, and the viewer tells the guest to ask for the current document.
   */
  withdrawn?: boolean;
  /**
   * When the version shown was released. Only for a released version, and
   * only when it is recorded (migration 077): never the upload date.
   */
  releasedAt?: string | null;
  /** The parts this file is a document of, so the guest can tell what it is for. */
  partNumbers?: string[];
  /**
   * When this link was last opened, set only when what it shows has been
   * released since then: whoever saved a copy that time has an older one.
   */
  revisedSince?: string;
}

interface BomContent {
  kind: "bom";
  bomName: string;
  /** The revision shown: the released one in effect, unless the link opted into WIP. */
  revision: string | null;
  items: SharedBomLine[];
  allowDownload: boolean;
  /** Not a released revision. Only ever true when the link opted into WIP. */
  isPreliminary?: boolean;
  /** Released-only link, and no revision of this BOM is released. Nothing is shown. */
  notReleased?: boolean;
  /** The BOM was made Obsolete and nothing replaced it. Nothing is shown. */
  withdrawn?: boolean;
  /** When the link was last opened, if the revision shown was released since. */
  revisedSince?: string;
}

interface PartContent {
  kind: "part";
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
  files: Array<{
    /** Names the document to the file route. Valid only on this link. */
    fileId: string;
    fileName: string;
    fileType: string;
    role: string;
    isPrimary: boolean;
    revision: string;
    version: number;
    /** Not released. Only present when the link opted into WIP. */
    isPreliminary: boolean;
    /** How the browser can draw it, when it can. */
    previewType?: PreviewKind;
    /** The file route's path for drawing it in the page. Only with `previewType`. */
    viewUrl?: string;
    /** The file route's path for saving it. Only when downloads are allowed. */
    downloadUrl?: string;
    /** Released since this link was last opened. */
    revisedSinceLastOpen?: boolean;
  }>;
  boms: PartPackageBom[];
  /**
   * When the link was last opened, if the part or any document shown has been
   * released since.
   */
  revisedSince?: string;
  /** Drives the viewer's package-level warning banner. */
  containsPreliminary: boolean;
  allowDownload: boolean;
}

interface ReleaseContent {
  kind: "release";
  releaseName: string;
  ecoNumber: string;
  releasedAt: string;
  note: string | null;
  /** Never the stored manifest: that holds storage keys and BOM cost. */
  manifest: Omit<PublicReleaseManifest, "files"> & {
    files: Array<
      PublicReleaseManifest["files"][number] & {
        /** How the browser can draw it, when it can. */
        previewType?: PreviewKind;
        /** The file route's path for drawing it in the page. Only with `previewType`. */
        viewUrl?: string;
        downloadUrl?: string;
      }
    >;
  };
  allowDownload: boolean;
}

const NO_INDEX = { "X-Robots-Tag": "noindex, nofollow" };

interface AccessContext {
  ipAddress: string;
  userAgent: string | null;
}

/**
 * A file share. Shows the file's released version — not whatever was checked
 * in last — unless the link opted into work in progress, in which case it
 * shows the current version and says when that is not the released one.
 * See pickSharedFileVersion and docs/decisions/supplier-access.md.
 */
async function fileContent(
  db: SupabaseClient,
  row: ShareTokenRow,
  access: AccessContext
): Promise<Response> {
  const { data: file } = await db
    .from("files")
    .select("*")
    .eq("id", row.resourceId)
    .eq("tenantId", row.tenantId)
    .is("deletedAt", null)
    .single();
  if (!file) {
    return NextResponse.json({ error: "not_found" }, { status: 404, headers: NO_INDEX });
  }

  const ext = storedExtension(file);
  const logAccess = (
    action: "view-content" | "download",
    extra: { success?: boolean; failureReason?: "not_released" | "withdrawn" } = {}
  ) =>
    logShareAccess({
      tenantId: row.tenantId,
      tokenId: row.id,
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      action,
      fileId: file.id,
      ...access,
      ...extra,
    });

  // An Obsolete file is not handed over, on either kind of link. It kept being
  // served, with nothing to tell the supplier it had been withdrawn: its
  // `releasedVersion` still names the version that was once released.
  if (isObsoleteState(file.lifecycleState)) {
    // The guest did open the link, so it counts as a view. It used to count
    // as none, and a sender watching for "has the supplier looked yet" was
    // told nobody had.
    void bumpAccessCount(row.id);
    logAccess("view-content", { success: false, failureReason: "withdrawn" });
    const payload: FileContent = {
      kind: "file",
      fileName: file.name,
      canPreview: false,
      fileType: ext,
      allowDownload: row.allowDownload,
      withdrawn: true,
    };
    return NextResponse.json(payload, { headers: NO_INDEX });
  }

  const picked = pickSharedFileVersion(file, row.includeWip);
  if (!picked) {
    // Released-only link, nothing released. Not a 404: the link is fine and
    // will start working once the file is released. Counted as a view, for
    // the reason above.
    void bumpAccessCount(row.id);
    logAccess("view-content", { success: false, failureReason: "not_released" });
    const payload: FileContent = {
      kind: "file",
      fileName: file.name,
      canPreview: false,
      fileType: ext,
      allowDownload: row.allowDownload,
      notReleased: true,
    };
    return NextResponse.json(payload, { headers: NO_INDEX });
  }

  // file_versions has no tenantId; it is keyed on the file resolved above,
  // which was looked up inside the token's tenant.
  const { data: version } = await db
    .from("file_versions")
    .select("storageKey, revision")
    .eq("fileId", file.id)
    .eq("version", picked.version)
    .single();
  if (!version) {
    return NextResponse.json({ error: "version_missing" }, { status: 404, headers: NO_INDEX });
  }

  const payload: FileContent = {
    kind: "file",
    fileName: file.name,
    canPreview: false,
    fileType: ext,
    allowDownload: row.allowDownload,
    revision: (version.revision as string | null) ?? (file.revision as string | null) ?? undefined,
    version: picked.version,
    isPreliminary: picked.isPreliminary,
    // A date only for a released version, and only the recorded one.
    releasedAt: picked.isPreliminary ? null : ((file.releasedAt as string | null) ?? null),
    partNumbers: await linkedPartNumbers(db, row.tenantId, file.id as string),
  };
  // `row` was read before this request counted as an open, so its
  // `lastAccessedAt` is the open before this one.
  if (
    !picked.isPreliminary &&
    row.lastAccessedAt &&
    revisedSinceOpened(file.releasedAt as string | null, row.lastAccessedAt)
  ) {
    payload.revisedSince = row.lastAccessedAt;
  }

  const previewType = previewKindFor(ext);
  if (isSolidWorks(ext)) {
    // The CAD viewer can't render native SolidWorks files, so "preview"
    // means the extracted bitmap. That bitmap is of the *current* version
    // only, so it is not shown for an older released one — it would put the
    // newer, unreleased geometry in front of the guest.
    if (file.thumbnailKey && picked.version === file.currentVersion) {
      const { data: thumb } = await db.storage
        .from("vault")
        .createSignedUrl(file.thumbnailKey, 300);
      if (thumb) {
        payload.canPreview = true;
        payload.previewType = "image";
        payload.url = thumb.signedUrl;
      }
    }
  } else if (previewType) {
    const { data: signed, error: signErr } = await db.storage
      .from("vault")
      .createSignedUrl(version.storageKey, 300);
    if (signErr || !signed) {
      return NextResponse.json({ error: "signing_failed" }, { status: 500, headers: NO_INDEX });
    }
    payload.canPreview = true;
    payload.previewType = previewType;
    payload.url = signed.signedUrl;
    // A 3D model's saved picture, shown on a phone in place of the model.
    // Of the current version only, like a SOLIDWORKS picture above.
    if (previewType === "cad" && file.thumbnailKey && picked.version === file.currentVersion) {
      const { data: poster } = await db.storage
        .from("vault")
        .createSignedUrl(file.thumbnailKey as string, 300);
      if (poster) payload.posterUrl = poster.signedUrl;
    }
  }

  // Not a signed link: the file route signs when Download is clicked, and
  // that is when "Downloaded" is recorded. A link signed here was dead five
  // minutes into reading the drawing, and was logged as a download by every
  // page view.
  if (row.allowDownload) {
    payload.downloadUrl = sharedDocumentPath(row.token, { download: true });
  }

  void bumpAccessCount(row.id);
  logAccess("view-content");
  // When downloads are off the guest still receives a preview URL, and for a
  // PDF, image or STEP file that is the file itself. "View only" hides the
  // button; it cannot stop a determined guest saving what their browser was
  // sent, and the share dialog says as much.
  return NextResponse.json(payload, { headers: NO_INDEX });
}

/** How many part numbers a file page lists. A drawing belongs to one or two. */
const MAX_PART_NUMBERS = 10;

/**
 * The numbers of the parts a file is linked to, so a supplier can tell what
 * the drawing is for. `part_files` has no tenantId: it is reached through the
 * file, resolved inside the token's tenant, and each part is checked against
 * that tenant again.
 */
async function linkedPartNumbers(
  db: SupabaseClient,
  tenantId: string,
  fileId: string
): Promise<string[]> {
  const { data } = await db
    .from("part_files")
    .select("part:parts!part_files_partId_fkey(partNumber, tenantId, deletedAt)")
    .eq("fileId", fileId)
    .order("id")
    .limit(MAX_PART_NUMBERS);
  type Linked = { partNumber: string | null; tenantId: string; deletedAt: string | null };
  const numbers = ((data ?? []) as unknown as { part: Linked | null }[])
    .map((link) => link.part)
    .filter((part): part is Linked => !!part && part.tenantId === tenantId && !part.deletedAt)
    .map((part) => part.partNumber)
    .filter((n): n is string => !!n);
  return [...new Set(numbers)];
}

/**
 * A part as a recipient sees it, on a part link or inside a package. No
 * signed links: each document is signed by the file route when it is opened
 * or saved, so a page read for an hour still works and the activity log says
 * which document was taken.
 *
 * `filesWithheld` is deliberately not forwarded: a supplier has no business
 * learning that unreleased drawings exist. The share dialog tells the sender.
 */
async function partContent(
  db: SupabaseClient,
  row: ShareTokenRow,
  pkg: PartPackage
): Promise<PartContent> {
  const pictures = await solidWorksPictures(db, row.tenantId, pkg.files);
  // Released since the open before this one (`row` was read before this
  // request counted): the part through a change order, or a document.
  const lastOpened = row.lastAccessedAt;
  const partRevisedAt = lastOpened
    ? ((await partsRevisedAt(db, row.tenantId, [pkg.partId])).get(pkg.partId) ?? null)
    : null;
  const files = pkg.files.map((f) => ({
    fileId: f.fileId,
    fileName: f.fileName,
    fileType: f.fileType,
    role: f.role,
    isPrimary: f.isPrimary,
    revision: f.revision,
    version: f.version,
    // The guest is told a document is preliminary. They are not told which
    // internal lifecycle state it sits in.
    isPreliminary: f.isPreliminary,
    ...sharedDocumentView(row.token, f, pictures),
    ...(row.allowDownload
      ? { downloadUrl: sharedDocumentPath(row.token, { fileId: f.fileId, download: true }) }
      : {}),
    ...(revisedSinceOpened(f.releasedAt, lastOpened) ? { revisedSinceLastOpen: true } : {}),
  }));
  const partRevised =
    revisedSinceOpened(partRevisedAt, lastOpened) || files.some((f) => f.revisedSinceLastOpen);
  return {
    kind: "part",
    partNumber: pkg.partNumber,
    name: pkg.name,
    description: pkg.description,
    revision: pkg.revision,
    lifecycleState: pkg.lifecycleState,
    category: pkg.category,
    material: pkg.material,
    unit: pkg.unit,
    weight: pkg.weight,
    weightUnit: pkg.weightUnit,
    files,
    boms: pkg.boms,
    containsPreliminary: pkg.preliminaryCount > 0,
    allowDownload: row.allowDownload,
    ...(partRevised && lastOpened ? { revisedSince: lastOpened } : {}),
  };
}

/** A file inside a package: one document row, signed when it is clicked. */
interface PackageFileContent {
  kind: "file";
  fileId: string;
  fileName: string;
  fileType: string;
  revision: string | null;
  version: number | null;
  isPreliminary: boolean;
  releasedAt: string | null;
  previewType?: PreviewKind;
  viewUrl?: string;
  downloadUrl?: string;
  notReleased?: boolean;
  withdrawn?: boolean;
  revisedSinceLastOpen?: boolean;
}

interface PackageContent {
  kind: "package";
  name: string;
  note: string | null;
  items: Array<PartContent | PackageFileContent | BomContent>;
  /** Anything in it preliminary: the page says so above everything. */
  containsPreliminary: boolean;
  allowDownload: boolean;
  /** When the link was last opened, if anything in it was released since. */
  revisedSince?: string;
}

/**
 * A package link: every item resolved now, by the rule its own link would
 * follow (lib/share-package.ts), under the link creator's folder access.
 */
async function packageContent(db: SupabaseClient, row: ShareTokenRow): Promise<PackageContent | null> {
  const loaded = await loadSharePackage(db, row.tenantId, row.resourceId);
  if (!loaded) return null;
  const resolved = await resolveSharePackageItems(db, row.tenantId, loaded.items, {
    includeWip: row.includeWip,
    canView: await shareFolderFilter(db, row),
  });
  const lastOpened = row.lastAccessedAt;
  const bomIds = resolved.flatMap((i) =>
    i.itemType === "bom" && i.bom.revision && !i.bom.isPreliminary ? [i.bom.revision.id] : []
  );
  const bomReleased = lastOpened && bomIds.length > 0 ? await bomsReleasedAt(db, row.tenantId, bomIds) : new Map<string, string>();
  const filePictures = await solidWorksPictures(
    db,
    row.tenantId,
    resolved.flatMap((i) =>
      i.itemType === "file" && i.file.version !== undefined
        ? [{ fileId: i.file.fileId, fileType: i.file.fileType, fileName: i.file.fileName, version: i.file.version }]
        : []
    )
  );

  const items: PackageContent["items"] = [];
  for (const item of resolved) {
    if (item.itemType === "part") {
      items.push(await partContent(db, row, item.part));
    } else if (item.itemType === "file") {
      const f = item.file;
      const shown = f.version !== undefined;
      items.push({
        kind: "file",
        fileId: f.fileId,
        fileName: f.fileName,
        fileType: f.fileType,
        revision: f.revision ?? null,
        version: f.version ?? null,
        isPreliminary: f.isPreliminary,
        releasedAt: f.releasedAt,
        ...(f.notReleased ? { notReleased: true } : {}),
        ...(f.withdrawn ? { withdrawn: true } : {}),
        ...(shown ? sharedDocumentView(row.token, f, filePictures) : {}),
        ...(shown && row.allowDownload
          ? { downloadUrl: sharedDocumentPath(row.token, { fileId: f.fileId, download: true }) }
          : {}),
        ...(!f.isPreliminary && revisedSinceOpened(f.releasedAt, lastOpened)
          ? { revisedSinceLastOpen: true }
          : {}),
      });
    } else {
      const b = item.bom;
      const releasedAt = b.revision ? bomReleased.get(b.revision.id) : undefined;
      items.push({
        kind: "bom",
        bomName: b.name,
        revision: b.revision?.revision ?? null,
        items: b.lines,
        allowDownload: row.allowDownload,
        isPreliminary: b.isPreliminary,
        ...(b.notReleased ? { notReleased: true } : {}),
        ...(b.withdrawn ? { withdrawn: true } : {}),
        ...(lastOpened && revisedSinceOpened(releasedAt, lastOpened) ? { revisedSince: lastOpened } : {}),
      });
    }
  }

  const revised = items.some((i) =>
    i.kind === "file" ? i.revisedSinceLastOpen : !!i.revisedSince
  );
  return {
    kind: "package",
    name: loaded.pkg.name,
    note: loaded.pkg.note,
    items,
    containsPreliminary: items.some((i) =>
      i.kind === "part" ? i.containsPreliminary : !!i.isPreliminary
    ),
    allowDownload: row.allowDownload,
    ...(revised && lastOpened ? { revisedSince: lastOpened } : {}),
  };
}

export const GET = withPublicRoute({}, async ({ request, params, db }) => {
  const limited = enforceRateLimit(request, "share-content");
  if (limited) return limited;

  const { token } = params;
  const result = await resolveToken(token);
  if (!result.ok) {
    return NextResponse.json({ error: result.reason }, { status: 404, headers: NO_INDEX });
  }

  const row = result.token;
  const ipAddress = getClientIp(request);
  const userAgent = request.headers.get("user-agent");

  // Password gate: if the token has a password, require the unlock
  // cookie set by /api/public/share/:token/unlock. Note that the cookie
  // is path-scoped to /api/public/share/:token so it only rides on
  // requests to this specific share.
  if (row.passwordHash) {
    const cookie = request.cookies.get(unlockCookieName(token))?.value;
    if (!verifyUnlockCookie(token, cookie)) {
      return NextResponse.json({ error: "password_required" }, { status: 401, headers: NO_INDEX });
    }
  }

  if (row.resourceType === "file") {
    return fileContent(db, row, { ipAddress, userAgent });
  }

  if (row.resourceType === "release") {
    const loaded = await getReleaseById(db, row.tenantId, row.resourceId);
    if (!loaded) {
      return NextResponse.json({ error: "not_found" }, { status: 404, headers: NO_INDEX });
    }
    // Only files the link's creator can open now (AUD-003 ACL-2). The guest
    // is not told how many were left out.
    const { release } = await hideReleaseFiles(
      db,
      row.tenantId,
      loaded,
      await shareFolderFilter(db, row)
    );
    const releasePictures = await solidWorksPictures(db, row.tenantId, release.manifest.files);
    const manifest = publicReleaseManifest(
      release,
      await loadReleaseBomLines(db, row.tenantId, release)
    );
    const payload: ReleaseContent = {
      kind: "release",
      releaseName: release.name,
      ecoNumber: release.ecoNumber,
      releasedAt: release.releasedAt,
      note: release.note,
      manifest: {
        ...manifest,
        // Each file can be viewed and saved on its own, signed when it is
        // clicked.
        files: manifest.files.map((f) => ({
          ...f,
          ...sharedDocumentView(row.token, f, releasePictures),
          ...(row.allowDownload
            ? { downloadUrl: sharedDocumentPath(row.token, { fileId: f.fileId, download: true }) }
            : {}),
        })),
      },
      allowDownload: row.allowDownload,
    };
    void bumpAccessCount(row.id);
    logShareAccess({
      tenantId: row.tenantId,
      tokenId: row.id,
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      action: "view-content",
      ipAddress,
      userAgent,
    });
    return NextResponse.json(payload, { headers: NO_INDEX });
  }

  if (row.resourceType === "package") {
    const payload = await packageContent(db, row);
    if (!payload) {
      return NextResponse.json({ error: "not_found" }, { status: 404, headers: NO_INDEX });
    }
    void bumpAccessCount(row.id);
    logShareAccess({
      tenantId: row.tenantId,
      tokenId: row.id,
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      action: "view-content",
      ipAddress,
      userAgent,
    });
    return NextResponse.json(payload, { headers: NO_INDEX });
  }

  if (row.resourceType === "part") {
    // Part branch: the package is resolved now, not when the link was
    // minted, so a supplier returning after an ECO ships sees the
    // current revision. See src/lib/part-package.ts.
    const pkg = await buildPartPackage(db, row.tenantId, row.resourceId, {
      includeWip: row.includeWip,
      canView: await shareFolderFilter(db, row),
    });
    if (!pkg) {
      return NextResponse.json({ error: "not_found" }, { status: 404, headers: NO_INDEX });
    }

    const payload = await partContent(db, row, pkg);
    void bumpAccessCount(row.id);
    logShareAccess({
      tenantId: row.tenantId,
      tokenId: row.id,
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      action: "view-content",
      ipAddress,
      userAgent,
    });
    return NextResponse.json(payload, { headers: NO_INDEX });
  }

  // BOM branch. A BOM link is live, like a file link: it shows the released
  // revision in effect and follows the BOM when a newer one is released
  // (lib/shared-bom.ts, docs/decisions/supplier-access.md).
  const lineage = await loadSharedBomLineage(db, row.tenantId, row.resourceId);
  const linked = lineage.find((r) => r.id === row.resourceId);
  if (!linked) {
    return NextResponse.json({ error: "not_found" }, { status: 404, headers: NO_INDEX });
  }
  const logBom = (extra: { success?: boolean; failureReason?: "not_released" | "withdrawn" } = {}) =>
    logShareAccess({
      tenantId: row.tenantId,
      tokenId: row.id,
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      action: "view-content",
      ipAddress,
      userAgent,
      ...extra,
    });

  const pick = pickSharedBom(lineage, row.includeWip);
  if (pick.kind !== "show") {
    // Not a 404: the link is fine. It never says what state the BOM is in.
    void bumpAccessCount(row.id);
    logBom({ success: false, failureReason: pick.kind });
    const payload: BomContent = {
      kind: "bom",
      bomName: linked.name,
      revision: null,
      items: [],
      allowDownload: row.allowDownload,
      ...(pick.kind === "withdrawn" ? { withdrawn: true } : { notReleased: true }),
    };
    return NextResponse.json(payload, { headers: NO_INDEX });
  }

  const payload: BomContent = {
    kind: "bom",
    bomName: pick.bom.name,
    revision: pick.bom.revision ?? null,
    items: await loadSharedBomLines(db, row.tenantId, pick.bom),
    allowDownload: row.allowDownload,
    isPreliminary: pick.isPreliminary,
  };
  // Released since the open before this one. A preliminary revision is never
  // "released since"; it carries its own label.
  if (!pick.isPreliminary && row.lastAccessedAt) {
    const releasedAt = (await bomsReleasedAt(db, row.tenantId, [pick.bom.id])).get(pick.bom.id);
    if (revisedSinceOpened(releasedAt, row.lastAccessedAt)) payload.revisedSince = row.lastAccessedAt;
  }
  void bumpAccessCount(row.id);
  logBom();
  return NextResponse.json(payload, { headers: NO_INDEX });
});
