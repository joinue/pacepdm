/**
 * Turning candidate bytes into a thumbnail: recognising the image format,
 * repairing headerless bitmaps, and keeping only what actually decodes.
 *
 * Part of thumbnail extraction. Import from "@/lib/thumbnail", which is the
 * public surface and holds the dispatcher; this file is one of its internals.
 */

import sharp from "sharp";
import type { CfbStreamInfo } from "./solidworks";

/**
 * Prepend a 14-byte BMP file header to a raw DIB (device-independent bitmap).
 * SolidWorks sometimes stores previews as headerless DIBs.
 */
function dibToBmp(dib: Uint8Array): Uint8Array {
  const fileSize = 14 + dib.length;
  // The pixel data offset = 14 (file header) + BITMAPINFOHEADER size (first 4 bytes of DIB as little-endian uint32)
  const headerSize = dib[0] | (dib[1] << 8) | (dib[2] << 16) | (dib[3] << 24);
  // Determine if there's a color table — for now just use header + 14
  const pixelOffset = 14 + headerSize;

  const bmp = new Uint8Array(fileSize);
  const view = new DataView(bmp.buffer);

  // BMP file header (14 bytes)
  bmp[0] = 0x42; // 'B'
  bmp[1] = 0x4d; // 'M'
  view.setUint32(2, fileSize, true);
  view.setUint16(6, 0, true); // reserved
  view.setUint16(8, 0, true); // reserved
  view.setUint32(10, pixelOffset, true);

  // Copy DIB data after the file header
  bmp.set(dib, 14);
  return bmp;
}

/**
 * Check if data is a raw DIB (starts with BITMAPINFOHEADER: size = 40, 108, or 124).
 */
function isRawDib(data: Uint8Array): boolean {
  if (data.length < 40) return false;
  const headerSize = data[0] | (data[1] << 8) | (data[2] << 16) | (data[3] << 24);
  return headerSize === 40 || headerSize === 108 || headerSize === 124;
}

/**
 * Check if data is an EMF (Enhanced Metafile).
 * EMF starts with a header record whose type is 0x00000001.
 */
function isEmf(data: Uint8Array): boolean {
  if (data.length < 44) return false;
  // EMF signature " EMF" at offset 40
  return data[40] === 0x20 && data[41] === 0x45 && data[42] === 0x4d && data[43] === 0x46;
}

// (toPng helper removed — convertCandidate now validates via sharp inline
// and returns null on any decode failure, rather than silently returning
// the unconverted bytes as a thumbnail.)

/** Identify content by its magic-byte signature. Cheap and reliable. */
export function detectImageType(content: Uint8Array): CfbStreamInfo["detected"] {
  if (content.length < 8) return "unknown";
  // PNG: 89 50 4E 47
  if (content[0] === 0x89 && content[1] === 0x50 && content[2] === 0x4e && content[3] === 0x47) {
    return "png";
  }
  // JPEG: FF D8
  if (content[0] === 0xff && content[1] === 0xd8) {
    return "jpeg";
  }
  // BMP: 42 4D ("BM")
  if (content[0] === 0x42 && content[1] === 0x4d) {
    return "bmp";
  }
  // Raw DIB (headerless bitmap, common in SLDDRW files)
  if (isRawDib(content)) {
    return "dib";
  }
  // EMF (Enhanced Metafile) — we record it for diagnostics but can't
  // rasterize it without a metafile renderer.
  if (isEmf(content)) {
    return "emf";
  }
  return "unknown";
}

/** Format the first N bytes of `content` as hex (e.g., "89 50 4e 47"). */
export function hexBytes(content: Uint8Array, n: number): string {
  const out: string[] = [];
  for (let i = 0; i < Math.min(n, content.length); i++) {
    out.push(content[i].toString(16).padStart(2, "0"));
  }
  return out.join(" ");
}

/**
 * Convert a recognized image candidate to a thumbnail-ready blob, or
 * return null if the bytes don't actually decode as a real image.
 *
 * Magic-byte detection is enough to identify a CANDIDATE, but the
 * modern-SolidWorks path inflates zlib at every plausible offset and
 * scans raw bytes — both routinely produce blobs that *start* with
 * PNG/JPEG signatures but aren't valid streams (truncated, corrupt,
 * or coincidental matches inside compressed/encrypted regions). The
 * old code returned those bytes unverified, which is how broken
 * thumbnails got persisted: the file row had a thumbnailKey, the UI
 * trusted it, and the user saw a broken-img icon they couldn't replace.
 *
 * sharp.metadata() decodes the header and throws on invalid input —
 * cheap enough to run on every candidate. sharp.png().toBuffer() does
 * a full decode-and-re-encode for BMP/DIB, where we need the output
 * to be PNG anyway.
 */
async function convertCandidate(
  content: Uint8Array,
  detected: CfbStreamInfo["detected"]
): Promise<{ data: Uint8Array; mimeType: string } | null> {
  // A view, not a copy: raw-scan candidates are slices of the whole upload,
  // and Buffer.from(Uint8Array) would duplicate each one per attempt.
  const input = Buffer.from(content.buffer, content.byteOffset, content.byteLength);
  try {
    if (detected === "png" || detected === "jpeg") {
      await sharp(input).metadata();
      return {
        data: content,
        mimeType: detected === "png" ? "image/png" : "image/jpeg",
      };
    }
    if (detected === "bmp") {
      const pngBuffer = await sharp(input).png().toBuffer();
      return { data: new Uint8Array(pngBuffer), mimeType: "image/png" };
    }
    if (detected === "dib") {
      const bmp = dibToBmp(content);
      const pngBuffer = await sharp(Buffer.from(bmp)).png().toBuffer();
      return { data: new Uint8Array(pngBuffer), mimeType: "image/png" };
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Walk candidates from largest to smallest, returning the first one that
 * actually decodes. The previous behavior — try only the largest and give
 * up if it fails — let a single false-positive blob (a zlib inflate that
 * happened to start with `89 50 4e 47` but wasn't a real PNG) shadow a
 * smaller-but-valid embedded preview lower in the same file.
 */
export async function pickFirstDecodableCandidate<
  C extends {
    name: string;
    size: number;
    detected: CfbStreamInfo["detected"];
    content: Uint8Array;
  },
>(
  candidates: C[]
): Promise<{
  winner: C | null;
  converted: { data: Uint8Array; mimeType: string } | null;
  rejected: { name: string; size: number; detected: string }[];
}> {
  const rejected: { name: string; size: number; detected: string }[] = [];
  for (const c of candidates) {
    const converted = await convertCandidate(c.content, c.detected);
    if (converted) return { winner: c, converted, rejected };
    rejected.push({ name: c.name, size: c.size, detected: c.detected });
  }
  return { winner: null, converted: null, rejected };
}

export function formatRejected(
  rejected: { name: string; size: number; detected: string }[]
): string {
  const shown = rejected
    .slice(0, 5)
    .map((r) => `${r.name} (${r.size}b ${r.detected})`)
    .join(", ");
  return rejected.length > 5 ? `${shown}, +${rejected.length - 5} more` : shown;
}
