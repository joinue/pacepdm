/**
 * What every format's extractor returns, and the size they all aim for.
 *
 * Part of thumbnail extraction. Import from "@/lib/thumbnail", which is the
 * public surface and holds the dispatcher; this file is one of its internals.
 */

export const THUMBNAIL_MAX_DIMENSION = 400;

export interface ThumbnailResult {
  data: Uint8Array;
  mimeType: string;
  /** File extension to use when uploading to storage (jpg/png). */
  ext: string;
}
