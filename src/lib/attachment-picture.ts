/**
 * Serving an attached picture at the size it is shown.
 *
 * Server only. Updates and Issues both attach photos and both show them as
 * tiles, so the two preview routes resolve their own attachment (each has its
 * own rule for what can still be opened) and hand it here.
 *
 * What is served is a smaller WebP copy, not the upload. It is made the first
 * time anyone asks and kept in storage beside the upload; everyone after that
 * is handed the copy. Two people asking at once both make it and the second
 * write replaces the first with the same thing.
 *
 * Why the bytes come through a route and not a signed storage URL: a signed
 * URL is a new string each time, so a page refreshed by realtime would
 * download every picture again, and one further down would have expired by
 * the time it scrolled into view. The route's address never changes and
 * neither does what is behind it, so the browser is told to keep it. The
 * avatars route makes the same choice for the same reason.
 *
 * A GIF, and anything sharp cannot read, goes out as it was uploaded.
 */

import { NextResponse } from "next/server";
import { notFound } from "@/lib/api-route";
import type { PreviewSize } from "@/lib/change-log";
import { hasPreview, previewKey, renderPreview } from "@/lib/change-log-preview";
import { log, type LogContext } from "@/lib/log";
import type { ScopedDb } from "@/lib/tenant-db";

const BUCKET = "vault";
const SIGNED_URL_TTL_SECONDS = 60;

export interface StoredPicture {
  id: string;
  storageKey: string;
  fileName: string;
  contentType: string | null;
}

function picture(body: Blob | Uint8Array<ArrayBuffer>) {
  return new Response(body, {
    headers: {
      "Content-Type": "image/webp",
      // `private`: one workspace's data, never for a shared cache.
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/**
 * The response for one attached picture. 404 when the attachment is not an
 * image. `context` names the route and the tenant for the log.
 */
export async function servePicture(
  db: ScopedDb,
  file: StoredPicture,
  size: PreviewSize,
  context: LogContext
): Promise<Response> {
  if (!file.contentType?.startsWith("image/")) {
    throw notFound("That attachment is not a picture");
  }
  const storage = db.storage.from(BUCKET);

  if (hasPreview(file.contentType)) {
    const key = previewKey(file.storageKey, size);
    const kept = await storage.download(key);
    if (kept.data) return picture(kept.data);

    const upload = await storage.download(file.storageKey);
    if (upload.error || !upload.data) {
      throw new Error(`Could not read ${file.fileName}: ${upload.error?.message ?? "no data"}`);
    }
    const where = { ...context, attachmentId: file.id };
    let copy: Buffer | null = null;
    try {
      copy = await renderPreview(await upload.data.arrayBuffer(), size);
    } catch {
      // Not an image sharp can decode. The browser may still manage it.
      log.warn("Could not make a preview of an attached picture; serving the upload", where);
    }
    if (copy) {
      const bytes = new Uint8Array(copy);
      const { error } = await storage.upload(key, bytes, {
        contentType: "image/webp",
        upsert: true,
      });
      if (error) {
        log.warn("Could not keep a picture preview; it will be made again", where);
      }
      return picture(bytes);
    }
  }

  const { data, error } = await storage.createSignedUrl(file.storageKey, SIGNED_URL_TTL_SECONDS);
  if (error || !data?.signedUrl) {
    throw new Error(`Could not open ${file.fileName}: ${error?.message ?? "no signed URL"}`);
  }
  return NextResponse.redirect(data.signedUrl);
}
