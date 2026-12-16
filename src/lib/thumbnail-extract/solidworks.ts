/**
 * SolidWorks files: walk the compound file for its embedded preview, and fall
 * back to scanning the raw bytes when it is not a compound file at all.
 *
 * Part of thumbnail extraction. Import from "@/lib/thumbnail", which is the
 * public surface and holds the dispatcher; this file is one of its internals.
 */

import CFB from "cfb";
import { detectImageType, hexBytes, pickFirstDecodableCandidate, formatRejected } from "./decode";
import { scanRawBytesForImage } from "./raw-scan";
import { readPreviewChunks } from "./sw-chunks";
import { log } from "@/lib/log";

// ─── SOLIDWORKS extraction (existing path, unchanged behavior) ────────────

/**
 * Diagnostic information about a single CFB stream that the extractor
 * looked at. Surfaced via `extractSolidWorksThumbnailWithReport` so the
 * debug CLI / endpoint can show exactly what's inside a problem file
 * without you having to ship me the SLDPRT.
 */
export interface CfbStreamInfo {
  name: string;
  size: number;
  /** First 8 bytes as hex (helps spot magic numbers like PNG/JPEG/BMP). */
  magicHex: string;
  /** What the extractor identified the content as, if anything. */
  detected: "png" | "jpeg" | "bmp" | "dib" | "emf" | "unknown";
}

export interface ExtractionReport {
  streams: CfbStreamInfo[];
  /** The stream we picked, if any. */
  picked: { name: string; size: number; detected: string } | null;
  /** Why nothing was picked, when picked is null. */
  reason: string | null;
}

/**
 * Extract the embedded preview image from a SOLIDWORKS file.
 *
 * SOLIDWORKS (and other CAD apps that use OLE Compound Documents) embed
 * a raster preview inside the file at one of several stream paths. The
 * paths vary across SolidWorks versions, file types (sldprt vs slddrw vs
 * sldasm), and even the user's "Save tessellation data" setting. Rather
 * than maintain a hardcoded list of paths and hope it's complete, we
 * scan EVERY stream in the compound document and recognize image content
 * by its magic bytes (PNG/JPEG/BMP/DIB). This catches files where the
 * preview lives at a non-standard path — including the SLDDRW case where
 * the preview entry name varies between SolidWorks releases.
 *
 * Strategy: walk every stream → identify image content by magic bytes
 * → convert to PNG → among all candidates, pick the largest. The largest
 * one is overwhelmingly the actual preview rather than an icon or
 * stamp image.
 *
 * Exported for backwards compatibility — `extractThumbnail` is the
 * preferred entry point for new callers.
 */
export async function extractSolidWorksThumbnail(
  buffer: ArrayBuffer
): Promise<{ data: Uint8Array; mimeType: string } | null> {
  const result = await extractSolidWorksThumbnailWithReport(buffer);
  return result.thumbnail;
}

/**
 * Like `extractSolidWorksThumbnail` but also returns a structured report
 * of every stream the extractor inspected. Used by the debug CLI to
 * diagnose files where extraction returns null.
 */
export async function extractSolidWorksThumbnailWithReport(buffer: ArrayBuffer): Promise<{
  thumbnail: { data: Uint8Array; mimeType: string } | null;
  report: ExtractionReport;
}> {
  const report: ExtractionReport = { streams: [], picked: null, reason: null };
  const bytes = new Uint8Array(buffer);

  // Detect format by file magic. Older SolidWorks files (pre-2015ish)
  // are OLE Compound Documents starting with `d0 cf 11 e0 a1 b1 1a e1`.
  // Newer files use a proprietary binary container starting with
  // `c5 5c ef 65` — these are NOT OLE, and CFB.read will throw on them.
  // When we see the new format we skip straight to raw+zlib scanning
  // instead of trying CFB first and catching the confusing error.
  const isLegacyCfb =
    bytes.length >= 8 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0;

  if (!isLegacyCfb) {
    // Current SOLIDWORKS files keep the preview in a named, raw-DEFLATE
    // chunk (sw-chunks.ts). Read that first; scan the raw bytes only when
    // the file is not laid out that way.
    const fromChunks = await pickPreviewChunk(bytes, report);
    if (fromChunks) return { thumbnail: fromChunks, report };
    return scanRawBytesForImage(bytes, report);
  }

  let cfb;
  try {
    cfb = CFB.read(bytes, { type: "array" });
  } catch (error) {
    report.reason = `CFB.read failed: ${error instanceof Error ? error.message : String(error)}`;
    // A warning, not an error: this is a damaged or mislabelled file, which is
    // the uploader's input and not something the app got wrong.
    log.warn("[thumbnail] could not parse SolidWorks file as a compound document", {
      reason: report.reason,
    });
    return { thumbnail: null, report };
  }

  // Walk every stream entry in the compound document. We scan by content,
  // not by name — SolidWorks embeds the preview at different paths across
  // versions and file types, so a name-based whitelist is fragile.
  // Candidates we find get scored and the largest valid raster image wins.
  interface Candidate {
    name: string;
    size: number;
    detected: CfbStreamInfo["detected"];
    content: Uint8Array;
  }
  const candidates: Candidate[] = [];

  for (const entry of cfb.FileIndex) {
    // Skip storages (folders), only look at streams (files)
    if (entry.type !== 2) continue;
    if (!entry.content || entry.content.length < 100) continue;

    // cfb's typings declare `content` as Uint8Array but at runtime older
    // releases hand back a plain number[] for some streams. Normalize.
    const raw = entry.content as unknown;
    const content = raw instanceof Uint8Array ? raw : new Uint8Array(raw as ArrayLike<number>);
    const detected = detectImageType(content);
    const info: CfbStreamInfo = {
      name: entry.name || "(unnamed)",
      size: content.length,
      magicHex: hexBytes(content, 8),
      detected,
    };
    report.streams.push(info);

    if (detected !== "unknown" && detected !== "emf") {
      candidates.push({
        name: info.name,
        size: content.length,
        detected,
        content,
      });
    }
  }

  if (candidates.length === 0) {
    // Nothing recognizable. Note whether we at least found an EMF — that
    // tells the user the file does have a preview, just one we can't
    // rasterize without a metafile renderer.
    const hasEmf = report.streams.some((s) => s.detected === "emf");
    report.reason = hasEmf
      ? "Only EMF (vector metafile) previews found — pure-JS rasterization isn't supported. The file has a preview but it's a metafile we can't render."
      : `No raster image found in ${report.streams.length} streams. The file may not have an embedded preview at all (SolidWorks "Save tessellation data" option may have been off when the file was saved).`;
    return { thumbnail: null, report };
  }

  // Sort candidates by size descending — the actual preview is almost
  // always the largest image in the file. Walk from biggest down,
  // taking the first one that decodes as a real image (see
  // pickFirstDecodableCandidate for why we don't just trust magic bytes).
  candidates.sort((a, b) => b.size - a.size);
  const { winner, converted, rejected } = await pickFirstDecodableCandidate(candidates);
  if (!converted || !winner) {
    report.reason =
      `All ${candidates.length} image candidates failed to decode through sharp. ` +
      `Rejected: ${formatRejected(rejected)}.`;
    return { thumbnail: null, report };
  }

  report.picked = {
    name: winner.name,
    size: winner.size,
    detected: winner.detected,
  };
  return { thumbnail: converted, report };
}

/**
 * The best preview picture among the file's named chunks, decoded and checked
 * by sharp, or null. Every chunk looked at goes into the report.
 */
async function pickPreviewChunk(
  bytes: Uint8Array,
  report: ExtractionReport
): Promise<{ data: Uint8Array; mimeType: string } | null> {
  const { chunks } = readPreviewChunks(bytes);
  const candidates = chunks.flatMap((chunk) => {
    // The `Preview` chunk's bitmap sits behind a 4-byte length.
    for (const skip of [0, 4]) {
      const content = chunk.content.subarray(skip);
      const detected = detectImageType(content);
      if (detected !== "unknown" && detected !== "emf") {
        report.streams.push({
          name: chunk.name,
          size: content.length,
          magicHex: hexBytes(content, 8),
          detected,
        });
        return [{ name: chunk.name, size: content.length, detected, content }];
      }
    }
    return [];
  });
  if (candidates.length === 0) return null;

  // Already in preference order (PreviewPNG, Preview, sheet pictures).
  const { winner, converted } = await pickFirstDecodableCandidate(candidates);
  if (!winner || !converted) return null;
  report.picked = { name: winner.name, size: winner.size, detected: winner.detected };
  return converted;
}
