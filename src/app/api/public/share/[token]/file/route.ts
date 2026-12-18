import { NextResponse } from "next/server";
import { withPublicRoute } from "@/lib/api-route";
import {
  resolveToken,
  unlockCookieName,
  verifyUnlockCookie,
  logShareAccess,
} from "@/lib/share-tokens";
import {
  resolveSharedDocument,
  solidWorksPictures,
  type SharedDocumentFailure,
} from "@/lib/share-document";
import { enforceRateLimit, getClientIp } from "@/lib/rate-limit";
import { downloadName } from "@/lib/download-name";
import { isSolidWorks, previewKindFor } from "@/lib/file-preview";
import { z } from "@/lib/validation";

/**
 * GET /api/public/share/[token]/file
 *
 * One document of a share link, signed at the moment it is asked for.
 *
 *   ?download=1   saved under the file's name. Needs a link that allows
 *                 downloads, and is what "Downloaded" in the link's activity
 *                 means.
 *   (neither)     served inline, for the viewer. Only for a type the browser
 *                 can draw, so a view-only link cannot be used to fetch a
 *                 native CAD file.
 *   ?picture=1    the preview picture saved inside a SOLIDWORKS document,
 *                 for the viewer. Only while the version on the link is the
 *                 file's current one: the picture is of the current version.
 *   ?id=<fileId>  which document, on a part or release link. A file link has
 *                 one, and needs none.
 *
 * Answers with a redirect to a storage link that lasts a minute. The page
 * used to be handed five-minute links when it loaded: Download after reading
 * a drawing failed, and the download was logged for a page view.
 *
 * Same gates as the content route: the token must resolve, and a
 * password-protected link needs its unlock cookie. What may be fetched is
 * decided by `resolveSharedDocument`, from the rules the page is built with.
 */

const NO_INDEX = { "X-Robots-Tag": "noindex, nofollow" };

/** Long enough to follow a redirect; short enough to be useless if copied. */
const SIGNED_SECONDS = 60;

const QuerySchema = z.object({
  id: z.string().min(1).max(100).optional(),
  download: z.enum(["1"]).optional(),
  picture: z.enum(["1"]).optional(),
});

const FAILURE_STATUS: Record<SharedDocumentFailure, number> = {
  not_found: 404,
  not_released: 404,
  withdrawn: 410,
  no_documents: 400,
};

export const GET = withPublicRoute({ query: QuerySchema }, async ({ request, params, query, db }) => {
  const limited = enforceRateLimit(request, "share-file");
  if (limited) return limited;

  const { token } = params;
  const result = await resolveToken(token);
  if (!result.ok) {
    return NextResponse.json({ error: result.reason }, { status: 404, headers: NO_INDEX });
  }
  const row = result.token;

  if (row.passwordHash) {
    const cookie = request.cookies.get(unlockCookieName(token))?.value;
    if (!verifyUnlockCookie(token, cookie)) {
      return NextResponse.json({ error: "password_required" }, { status: 401, headers: NO_INDEX });
    }
  }

  const wantsDownload = query.download === "1";
  const wantsPicture = query.picture === "1";
  if (wantsDownload && wantsPicture) {
    return NextResponse.json(
      { error: "Ask for the file or its picture, not both" },
      { status: 400, headers: NO_INDEX }
    );
  }
  const access = {
    tenantId: row.tenantId,
    tokenId: row.id,
    resourceType: row.resourceType,
    resourceId: row.resourceId,
    ipAddress: getClientIp(request),
    userAgent: request.headers.get("user-agent"),
  };

  if (wantsDownload && !row.allowDownload) {
    logShareAccess({
      ...access,
      action: "download",
      success: false,
      failureReason: "not_allowed",
      fileId: query.id ?? null,
    });
    return NextResponse.json(
      { error: "Download not allowed for this share link" },
      { status: 403, headers: NO_INDEX }
    );
  }

  const resolved = await resolveSharedDocument(db, row, query.id ?? null);
  if (!resolved.ok) {
    return NextResponse.json(
      { error: resolved.reason },
      { status: FAILURE_STATUS[resolved.reason], headers: NO_INDEX }
    );
  }
  const doc = resolved.document;

  if (wantsPicture) {
    const pictures = await solidWorksPictures(db, row.tenantId, [doc]);
    const key = pictures.get(doc.fileId);
    if (!key) {
      return NextResponse.json({ error: "no_picture" }, { status: 404, headers: NO_INDEX });
    }
    const { data: signedPicture, error: pictureError } = await db.storage
      .from("vault")
      .createSignedUrl(key, SIGNED_SECONDS);
    if (pictureError || !signedPicture) {
      return NextResponse.json({ error: "signing_failed" }, { status: 500, headers: NO_INDEX });
    }
    if (row.resourceType !== "file") {
      logShareAccess({ ...access, action: "view-content", fileId: doc.fileId });
    }
    return redirectTo(signedPicture.signedUrl);
  }

  // Inline is for drawing the file in the page. A type the browser cannot
  // draw would simply be handed over, which is a download by another name.
  if (!wantsDownload && (!previewKindFor(doc.fileType) || isSolidWorks(doc.fileType))) {
    return NextResponse.json(
      { error: "This file cannot be shown in the browser" },
      { status: 400, headers: NO_INDEX }
    );
  }

  // A preliminary copy says so in its name: once it is on a supplier's
  // desktop the name is all that is left. A released one carries its
  // revision (lib/download-name.ts).
  const savedAs = `${doc.isPreliminary ? "PRELIMINARY-" : ""}${downloadName(doc.fileName, doc.revision)}`;
  const { data: signed, error: signError } = await db.storage
    .from("vault")
    .createSignedUrl(doc.storageKey, SIGNED_SECONDS, wantsDownload ? { download: savedAs } : undefined);
  if (signError || !signed) {
    return NextResponse.json({ error: "signing_failed" }, { status: 500, headers: NO_INDEX });
  }

  // A file link's page load already recorded the view. On a part or release
  // link this is the only record of which document was opened.
  if (wantsDownload) {
    logShareAccess({ ...access, action: "download", fileId: doc.fileId });
  } else if (row.resourceType !== "file") {
    logShareAccess({ ...access, action: "view-content", fileId: doc.fileId });
  }

  return redirectTo(signed.signedUrl);
});

function redirectTo(url: string): NextResponse {
  const response = NextResponse.redirect(url, 302);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set("X-Robots-Tag", NO_INDEX["X-Robots-Tag"]);
  return response;
}
