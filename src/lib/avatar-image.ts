/**
 * Turning whatever someone uploads into the picture that is stored.
 *
 * Server only (it loads sharp). The rules about where a picture lives and how
 * it is addressed are in `avatars.ts`.
 */

import sharp from "sharp";
import { AVATAR_PIXELS } from "@/lib/avatars";

/**
 * A square WebP, `AVATAR_PIXELS` on a side, from any image sharp can read.
 *
 * Re-encoding, rather than storing the upload, is what makes the rest simple
 * and safe:
 *
 *   - **Small.** A 6 MB phone photo comes out at a few kilobytes, so a page
 *     with twenty faces on it costs less than one of the originals.
 *   - **One type.** Every stored picture is WebP, so the route that serves
 *     them never has to trust a content type somebody chose.
 *   - **Nothing rides along.** A phone photo carries where it was taken. The
 *     output keeps the pixels, turned the right way up, and no metadata.
 *   - **Opaque.** A transparent logo is put on white, so it reads the same
 *     in the light and the dark theme.
 *
 * The crop keeps the part of the frame a viewer would look at (skin tones,
 * detail), which is a face far more often than the dead centre of a portrait
 * is. An animated GIF gives its first frame.
 *
 * Throws when the bytes are not an image sharp can decode: a renamed PDF, a
 * download cut short.
 */
export async function renderAvatar(bytes: ArrayBuffer): Promise<Buffer> {
  return sharp(Buffer.from(bytes))
    .autoOrient()
    .resize(AVATAR_PIXELS, AVATAR_PIXELS, { fit: "cover", position: "attention" })
    .flatten({ background: "#ffffff" })
    .webp({ quality: 82 })
    .toBuffer();
}
