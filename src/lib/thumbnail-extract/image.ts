/**
 * Image files: resize to a thumbnail.
 *
 * Part of thumbnail extraction. Import from "@/lib/thumbnail", which is the
 * public surface and holds the dispatcher; this file is one of its internals.
 */

import sharp from "sharp";
import { THUMBNAIL_MAX_DIMENSION } from "./shared";
import type { ThumbnailResult } from "./shared";
import { log } from "@/lib/log";

/**
 * Resize an arbitrary raster image to a 400px-bounded PNG. Used for the
 * file-list thumbnail of uploaded image files — much smaller to serve than
 * the full original (a 5 MB drawing JPEG becomes a ~30 KB PNG).
 */
export async function generateImageThumbnail(buffer: ArrayBuffer): Promise<ThumbnailResult | null> {
  try {
    const png = await sharp(Buffer.from(buffer))
      .resize(THUMBNAIL_MAX_DIMENSION, THUMBNAIL_MAX_DIMENSION, {
        fit: "inside",
        withoutEnlargement: true,
      })
      .png()
      .toBuffer();
    return { data: new Uint8Array(png), mimeType: "image/png", ext: "png" };
  } catch (err) {
    log.error("[thumbnail] image thumbnail generation failed", err);
    return null;
  }
}
