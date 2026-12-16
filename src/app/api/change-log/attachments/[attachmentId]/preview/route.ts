import { NextResponse } from "next/server";
import { withTenant, notFound } from "@/lib/api-route";
import { liveAttachment } from "@/lib/change-log-attachments";
import { hasPreview, previewKey, renderPreview } from "@/lib/change-log-preview";
import { log } from "@/lib/log";
import { z, uuid } from "@/lib/validation";

/**
 * An attached picture, at the size the feed shows it (`thumb`) or the size
 * it is opened at (`full`).
 *
 * What is served is a smaller WebP copy, not the upload. It is made the first
 * time anyone asks, which is the author's own feed a moment after posting,
 * and kept in storage beside the upload; everyone after that is handed the
 * copy. Two people asking at once both make it and the second write replaces
 * the first with the same thing.
 *
 * Why the bytes come through this route and not a signed storage URL: a
 * signed URL is a new string each time, so a feed refreshed by realtime would
 * download every picture again, and one further down would have expired by
 * the time it scrolled into view. This address never changes and neither does
 * what is behind it, so the browser is told to keep it. The avatars route
 * makes the same choice for the same reason.
 *
 * A GIF, and anything sharp cannot read, goes out as it was uploaded.
 */

const BUCKET = "vault";
const SIGNED_URL_TTL_SECONDS = 60;
const ParamsSchema = z.object({ attachmentId: uuid });
const QuerySchema = z.object({ size: z.enum(["thumb", "full"]).default("thumb") });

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

export const GET = withTenant(
  { params: ParamsSchema, query: QuerySchema },
  async ({ db, tenantUser, params, query }) => {
    const file = await liveAttachment(db, params.attachmentId);
    if (!file.contentType?.startsWith("image/")) {
      throw notFound("That attachment is not a picture");
    }
    const storage = db.storage.from(BUCKET);

    if (hasPreview(file.contentType)) {
      const key = previewKey(file.storageKey, query.size);
      const kept = await storage.download(key);
      if (kept.data) return picture(kept.data);

      const upload = await storage.download(file.storageKey);
      if (upload.error || !upload.data) {
        throw new Error(`Could not read ${file.fileName}: ${upload.error?.message ?? "no data"}`);
      }
      const context = {
        tenantId: tenantUser.tenantId,
        route: "GET /api/change-log/attachments/[attachmentId]/preview",
        attachmentId: file.id,
      };
      let copy: Buffer | null = null;
      try {
        copy = await renderPreview(await upload.data.arrayBuffer(), query.size);
      } catch {
        // Not an image sharp can decode. The browser may still manage it.
        log.warn("Could not make a preview of a change-log picture; serving the upload", context);
      }
      if (copy) {
        const bytes = new Uint8Array(copy);
        const { error } = await storage.upload(key, bytes, {
          contentType: "image/webp",
          upsert: true,
        });
        if (error) {
          log.warn("Could not keep a change-log preview; it will be made again", context);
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
);
