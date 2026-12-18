/**
 * Which files the app can show, and how. The one place file extensions are
 * listed: the preview routes, the share route, the thumbnail extractor, the
 * upload dialog's "export a STEP too" notice and the 3D viewer all read from
 * here, so teaching the viewer a format is one line, not nine files
 * (docs/plans/file-viewing.md, Stage 0).
 *
 * "What a file is" (part, drawing, document) is a different question and
 * lives in `file-categories.ts`.
 */

/** How a file is drawn in the browser. */
export type PreviewKind = "pdf" | "image" | "text" | "cad";

const PREVIEW_KIND: Readonly<Record<string, PreviewKind>> = {
  pdf: "pdf",
  png: "image",
  jpg: "image",
  jpeg: "image",
  gif: "image",
  webp: "image",
  svg: "image",
  bmp: "image",
  txt: "text",
  csv: "text",
  md: "text",
  json: "text",
  xml: "text",
  // three.js reads STL and OBJ itself; STEP and IGES go through
  // occt-import-js, a WebAssembly build of OpenCascade, loaded on first use.
  stl: "cad",
  obj: "cad",
  step: "cad",
  stp: "cad",
  iges: "cad",
  igs: "cad",
};

/** STEP and IGES: the formats the 3D viewer parses with OpenCascade. */
const OCCT_FORMATS: Readonly<Record<string, "step" | "iges">> = {
  step: "step",
  stp: "step",
  iges: "iges",
  igs: "iges",
};

/**
 * Native SOLIDWORKS documents. Nothing free can draw them; what can be shown
 * is the preview picture saved inside the file, and only beside the version
 * it came from (docs/decisions/supplier-access.md).
 */
const SOLIDWORKS = new Set(["sldprt", "sldasm", "slddrw"]);

/**
 * The copies an engineer exports from a SOLIDWORKS document, which the
 * browser can draw: a drawing's PDF, a part's or an assembly's STEP, IGES or
 * STL (docs/plans/file-viewing.md, Stage 3).
 */
const NEUTRAL_COPIES: Readonly<Record<string, readonly string[]>> = {
  slddrw: ["pdf"],
  sldprt: ["step", "stp", "iges", "igs", "stl"],
  sldasm: ["step", "stp", "iges", "igs", "stl"],
};

/** 2D drawing formats with no viewer yet, named so the message can say so. */
const UNREADABLE_DRAWINGS = new Set(["dwg", "dxf"]);

/**
 * Images `sharp` can make a thumbnail from. SVG is left out: it is drawn as
 * it is, and rasterising someone's SVG on the server is not worth the risk.
 */
const THUMBNAIL_IMAGES = new Set(["png", "jpg", "jpeg", "webp", "gif", "bmp"]);

/** Where a thumbnail can come from, by extension. */
export type ThumbnailSource = "solidworks" | "image" | "pdf";

/** The lowercased extension of a file name. A bare extension is its own. */
export function extensionOf(name: string | null | undefined): string {
  return (name ?? "").trim().split(".").pop()?.toLowerCase() ?? "";
}

/**
 * A stored file's extension: its `fileType` column when set, else the end of
 * its name. Both preview routes decide on this.
 */
export function storedExtension(file: { fileType?: string | null; name?: string | null }): string {
  return (file.fileType || extensionOf(file.name)).toLowerCase();
}

/** How the browser can draw a file with this extension, or null when it cannot. */
export function previewKindFor(extension: string): PreviewKind | null {
  return PREVIEW_KIND[extension.toLowerCase()] ?? null;
}

/** True for a native SOLIDWORKS part, assembly or drawing. */
export function isSolidWorks(extension: string): boolean {
  return SOLIDWORKS.has(extension.toLowerCase());
}

/** True for DWG and DXF: drawings the browser cannot draw yet. */
export function isUnreadableDrawing(extension: string): boolean {
  return UNREADABLE_DRAWINGS.has(extension.toLowerCase());
}

/** True when the 3D viewer can open this file on its own. */
export function opensIn3d(extension: string): boolean {
  return previewKindFor(extension) === "cad";
}

/** Whether OpenCascade reads this as STEP or IGES; null for anything else. */
export function occtFormat(extension: string): "step" | "iges" | null {
  return OCCT_FORMATS[extension.toLowerCase()] ?? null;
}

/** True when an image can be drawn as a picture (it is shown, not parsed). */
export function isPicture(extension: string): boolean {
  return previewKindFor(extension) === "image";
}

/** Where the extractor gets a thumbnail for this extension, or null if it cannot. */
export function thumbnailSourceFor(extension: string): ThumbnailSource | null {
  const ext = extension.toLowerCase();
  if (SOLIDWORKS.has(ext)) return "solidworks";
  if (THUMBNAIL_IMAGES.has(ext)) return "image";
  if (ext === "pdf") return "pdf";
  return null;
}

/**
 * The extensions of the viewable copy a SOLIDWORKS document is exported to,
 * or an empty list for any other file.
 */
export function neutralCopyExtensions(extension: string): readonly string[] {
  return NEUTRAL_COPIES[extension.toLowerCase()] ?? [];
}
