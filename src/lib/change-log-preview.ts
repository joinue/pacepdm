/**
 * The pictures the Updates feed shows: a smaller copy of an attached image,
 * made the first time someone looks at it and kept beside the upload.
 *
 * Server only (it loads sharp). The addresses the browser asks for are in
 * `change-log.ts`.
 *
 * Why a copy at all: what people attach is a phone photo or a screenshot of a
 * drawing, several megabytes each, and a feed that showed the uploads
 * themselves would download all of them to draw tiles a few hundred pixels
 * wide. The copy is kept in storage under a key worked out from the upload's
 * own, so there is no column to say whether it exists: the route asks storage,
 * and makes it when the answer is no.
 */

import sharp from "sharp";
import { PREVIEW_PIXELS, type PreviewSize } from "@/lib/change-log";

/**
 * The types a copy is made from. A GIF is shown as it was uploaded, because
 * it may move and a copy would be its first frame.
 */
const COPIED = new Set(["image/png", "image/jpeg", "image/webp"]);

export function hasPreview(contentType: string | null | undefined): boolean {
  return COPIED.has(contentType ?? "");
}

/**
 * Where a copy is kept: beside the upload, under the same id.
 *
 *   change-log/{tenantId}/{postId}/{id}.png  →  …/{id}.thumb.webp
 */
export function previewKey(storageKey: string, size: PreviewSize): string {
  return `${storageKey.replace(/\.[a-z0-9]+$/i, "")}.${size}.webp`;
}

/**
 * A WebP no longer than `PREVIEW_PIXELS[size]` on its longest side, from any
 * image sharp can read. Never enlarged.
 *
 *   - **Turned the right way up**, and nothing else from the file's metadata
 *     rides along: a phone photo carries where it was taken.
 *   - **On white.** A drawing exported with a transparent background is black
 *     lines on nothing, which is invisible in the dark theme.
 *
 * Throws when the bytes are not an image sharp can decode: a file renamed to
 * `.png`, an upload cut short.
 */
export async function renderPreview(bytes: ArrayBuffer, size: PreviewSize): Promise<Buffer> {
  const longest = PREVIEW_PIXELS[size];
  return sharp(Buffer.from(bytes))
    .autoOrient()
    .resize(longest, longest, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .webp({ quality: 80 })
    .toBuffer();
}
