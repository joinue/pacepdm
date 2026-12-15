import type { ThumbnailResult } from "./thumbnail-extract/shared";
import { generatePdfThumbnail } from "./thumbnail-extract/pdf";
import { generateImageThumbnail } from "./thumbnail-extract/image";
import { extractSolidWorksThumbnailWithReport } from "./thumbnail-extract/solidworks";
import { log } from "@/lib/log";

// ─── Public dispatcher ────────────────────────────────────────────────────
//
// `extractThumbnail` is the single entry point that file-upload paths should
// call. It dispatches by file extension:
//
//   SOLIDWORKS files (sldprt/sldasm/slddrw)
//     → CFB-based extraction of the embedded preview (legacy path,
//       unchanged from when this lib was SolidWorks-only)
//
//   Image files (png/jpg/jpeg/webp/gif/bmp)
//     → sharp resize to a 400px-bounded PNG. The original file is the
//       source of truth; this is just a thumbnail-sized representation
//       so the file list can show a preview without downloading the
//       full image. Falls back to null if sharp can't decode the input.
//
//   Anything else (PDF, STEP, STL, DXF, DWG, IGES, ...)
//     → returns null. These need a CAD kernel or PDF rasterizer that
//       isn't installed in this environment. The dispatcher returning
//       null is the documented extension point: when one of those
//       formats becomes a priority, add a branch here.

const SW_EXTENSIONS = ["sldprt", "sldasm", "slddrw"];
const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "gif", "bmp"];
const PDF_EXTENSIONS = ["pdf"];

export function isSolidWorksFile(filename: string): boolean {
  return SW_EXTENSIONS.includes(extOf(filename));
}

function extOf(filename: string): string {
  return filename.split(".").pop()?.toLowerCase() || "";
}

/**
 * Generate a thumbnail for `filename` from its raw bytes. Returns null when
 * the file type is unsupported or extraction fails — callers should treat
 * a null result as "no thumbnail" and continue, since thumbnails are a
 * UI nicety, not a correctness requirement.
 *
 * Synchronous-but-async: this runs inline in upload routes today. Large
 * files (multi-hundred MB SolidWorks assemblies) can stretch upload latency
 * by a few seconds. If that becomes a problem, move the call into a
 * background queue — the dispatcher itself doesn't need to change.
 */
export async function extractThumbnail(
  buffer: ArrayBuffer,
  filename: string
): Promise<ThumbnailResult | null> {
  const ext = extOf(filename);

  if (SW_EXTENSIONS.includes(ext)) {
    // Use the reporting variant so failures in the upload / backfill path
    // surface a specific reason in the server logs instead of a silent
    // null. Lets us distinguish "native binding missing" from "file has
    // no embedded raster preview" without attaching a debugger.
    const { thumbnail, report } = await extractSolidWorksThumbnailWithReport(buffer);
    if (!thumbnail) {
      log.warn("[thumbnail] SolidWorks extraction found no preview", {
        filename,
        reason: report.reason || "(no reason)",
        streamsInspected: report.streams.length,
      });
      return null;
    }
    return {
      data: thumbnail.data,
      mimeType: thumbnail.mimeType,
      ext: thumbnail.mimeType === "image/jpeg" ? "jpg" : "png",
    };
  }

  if (IMAGE_EXTENSIONS.includes(ext)) {
    return generateImageThumbnail(buffer);
  }

  if (PDF_EXTENSIONS.includes(ext)) {
    return generatePdfThumbnail(buffer);
  }

  // Unsupported format. Extension point: add new branches here for
  // STL (offscreen 3D render), STEP (OpenCASCADE), DXF (line-art raster), etc.
  return null;
}

export type { ThumbnailResult } from "./thumbnail-extract/shared";
export {
  extractSolidWorksThumbnail,
  extractSolidWorksThumbnailWithReport,
} from "./thumbnail-extract/solidworks";
export type { CfbStreamInfo, ExtractionReport } from "./thumbnail-extract/solidworks";
