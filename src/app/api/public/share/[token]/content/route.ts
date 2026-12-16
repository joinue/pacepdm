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
import { getReleaseById, type ReleaseManifest } from "@/lib/releases";
import { buildPartPackage, type PartPackageBom } from "@/lib/part-package";
import { selectAll } from "@/lib/paged-query";

// Type dispatch for the preview path — mirrors the authenticated
// /api/files/[fileId]/preview route. Kept in sync manually; if the
// authenticated list ever drifts, update both.
const PREVIEWABLE_IMAGES = ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp"];
const PREVIEWABLE_TEXT = ["txt", "csv", "md", "json", "xml"];
const PREVIEWABLE_CAD = ["stl", "obj", "step", "stp", "iges", "igs"];
const SW_EXTENSIONS = ["sldprt", "sldasm", "slddrw"];

interface FileContent {
  kind: "file";
  fileName: string;
  canPreview: boolean;
  previewType?: "pdf" | "image" | "text" | "cad";
  fileType?: string;
  url?: string; // Signed storage URL for the preview, ~5 min expiry
  /**
   * Signed with the file's name as an attachment, so it saves as `Bracket.pdf`
   * rather than as its storage key. Kept apart from `url` because an
   * attachment disposition would stop the preview rendering inline. Only
   * issued when the link allows downloads.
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
   * only when it is recorded (migration 076): never the upload date.
   */
  releasedAt?: string | null;
  /** The parts this file is a document of, so the guest can tell what it is for. */
  partNumbers?: string[];
}

interface BomContent {
  kind: "bom";
  bomName: string;
  revision: string | null;
  status: string | null;
  items: Array<{
    itemNumber: string | null;
    partNumber: string | null;
    name: string | null;
    quantity: number | null;
    unit: string | null;
    material: string | null;
    vendor: string | null;
  }>;
  allowDownload: boolean;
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
    fileName: string;
    fileType: string;
    role: string;
    isPrimary: boolean;
    revision: string;
    version: number;
    /** Not released. Only present when the link opted into WIP. */
    isPreliminary: boolean;
    /** Signed storage URL, ~5 min expiry. Absent if signing failed. */
    url?: string;
    /** As `url`, but saves under the file's name. Only when downloads are allowed. */
    downloadUrl?: string;
  }>;
  boms: PartPackageBom[];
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
  manifest: ReleaseManifest;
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

  const ext = (file.fileType || file.name?.split(".").pop() || "").toLowerCase();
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
    // will start working once the file is released.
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

  if (SW_EXTENSIONS.includes(ext)) {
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
  } else if (PREVIEWABLE.includes(ext)) {
    const { data: signed, error: signErr } = await db.storage
      .from("vault")
      .createSignedUrl(version.storageKey, 300);
    if (signErr || !signed) {
      return NextResponse.json({ error: "signing_failed" }, { status: 500, headers: NO_INDEX });
    }
    payload.canPreview = true;
    payload.previewType = previewTypeFor(ext);
    payload.url = signed.signedUrl;
  }

  if (row.allowDownload) {
    // Saved under the file's name; a preliminary copy says so in the name,
    // because once it is on a vendor's desktop the name is all that is left.
    const name = picked.isPreliminary ? `PRELIMINARY-${file.name}` : file.name;
    const { data: download } = await db.storage
      .from("vault")
      .createSignedUrl(version.storageKey, 300, { download: name });
    if (download) payload.downloadUrl = download.signedUrl;
  }

  void bumpAccessCount(row.id);
  logAccess("view-content");
  // When downloads are off the guest still receives a preview URL, and for a
  // PDF, image or STEP file that is the file itself. "View only" hides the
  // button; it cannot stop a determined guest saving what their browser was
  // sent, and the share dialog says as much. `download` is logged only when
  // a download URL was actually issued.
  if (payload.downloadUrl) logAccess("download");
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

function previewTypeFor(ext: string): FileContent["previewType"] {
  if (ext === "pdf") return "pdf";
  if (PREVIEWABLE_IMAGES.includes(ext)) return "image";
  if (PREVIEWABLE_TEXT.includes(ext)) return "text";
  return "cad";
}

const PREVIEWABLE = ["pdf", ...PREVIEWABLE_IMAGES, ...PREVIEWABLE_TEXT, ...PREVIEWABLE_CAD];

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
    const release = await getReleaseById(db, row.tenantId, row.resourceId);
    if (!release) {
      return NextResponse.json({ error: "not_found" }, { status: 404, headers: NO_INDEX });
    }
    const payload: ReleaseContent = {
      kind: "release",
      releaseName: release.name,
      ecoNumber: release.ecoNumber,
      releasedAt: release.releasedAt,
      note: release.note,
      manifest: release.manifest,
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

  if (row.resourceType === "part") {
    // Part branch: the package is resolved now, not when the link was
    // minted, so a supplier returning after an ECO ships sees the
    // current revision. See src/lib/part-package.ts.
    const pkg = await buildPartPackage(db, row.tenantId, row.resourceId, {
      includeWip: row.includeWip,
    });
    if (!pkg) {
      return NextResponse.json({ error: "not_found" }, { status: 404, headers: NO_INDEX });
    }

    // Each released file gets its own short-lived signed URL so the
    // viewer can preview and (when permitted) save individual documents
    // without pulling the whole zip.
    const files = await Promise.all(
      pkg.files.map(async (f) => {
        const { data: signed } = await db.storage
          .from("vault")
          .createSignedUrl(f.storageKey, 300);
        const { data: download } = row.allowDownload
          ? await db.storage
              .from("vault")
              .createSignedUrl(f.storageKey, 300, { download: f.fileName })
          : { data: null };
        return {
          fileName: f.fileName,
          fileType: f.fileType,
          role: f.role,
          isPrimary: f.isPrimary,
          revision: f.revision,
          version: f.version,
          // The guest is told a document is preliminary. They are not told
          // which internal lifecycle state it sits in.
          isPreliminary: f.isPreliminary,
          url: signed?.signedUrl,
          downloadUrl: download?.signedUrl,
        };
      })
    );

    // `filesWithheld` is deliberately not forwarded — a supplier has no
    // business learning that unreleased drawings exist. It is reported
    // to the internal user in the share dialog instead.
    const payload: PartContent = {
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

  // BOM branch: return a flat list of items for the public table.
  const { data: bom } = await db
    .from("boms")
    .select("id, name, revision, status")
    .eq("id", row.resourceId)
    .eq("tenantId", row.tenantId)
    .is("deletedAt", null)
    .single();
  if (!bom) {
    return NextResponse.json({ error: "not_found" }, { status: 404, headers: NO_INDEX });
  }

  // Paged (src/lib/paged-query.ts): PostgREST stops at 1,000 rows with no error.
  const items = await selectAll((from, to) =>
    db
      .from("bom_items")
      .select("id, itemNumber, partNumber, name, quantity, unit, material, vendor, sortOrder")
      .eq("bomId", bom.id)
      .order("sortOrder")
      .order("id")
      .range(from, to)
  );

  const payload: BomContent = {
    kind: "bom",
    bomName: bom.name as string,
    revision: (bom.revision as string | null) ?? null,
    status: (bom.status as string | null) ?? null,
    items: items.map((i) => ({
      itemNumber: (i.itemNumber as string | null) ?? null,
      partNumber: (i.partNumber as string | null) ?? null,
      name: (i.name as string | null) ?? null,
      quantity: (i.quantity as number | null) ?? null,
      unit: (i.unit as string | null) ?? null,
      material: (i.material as string | null) ?? null,
      vendor: (i.vendor as string | null) ?? null,
    })),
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
});
