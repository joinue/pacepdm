/**
 * The name a file is downloaded under.
 *
 * A downloaded drawing carried no revision: "bracket-drawing.pdf" on
 * someone's desktop is Rev B or Rev C and nothing says which. Documents and
 * neutral exchange formats get the revision in the name,
 * "bracket-drawing_RevB.pdf".
 *
 * Native CAD files keep their names exactly. An assembly finds its parts, and
 * a drawing its model, by file name, so "Bracket_RevB.SLDPRT" would open as
 * a missing reference. That is the reason the download route sends the
 * file's real name at all.
 *
 * No imports: safe in client components.
 */

/** Formats that other files reference by name. */
const KEEP_NAME = new Set([
  // SOLIDWORKS
  "sldprt",
  "sldasm",
  "slddrw",
  // Inventor
  "ipt",
  "iam",
  "idw",
  "ipn",
  // Creo / NX / Solid Edge / CATIA
  "prt",
  "asm",
  "drw",
  "par",
  "psm",
  "catpart",
  "catproduct",
  "catdrawing",
  // Fusion, Rhino, AutoCAD (xrefs)
  "f3d",
  "f3z",
  "3dm",
  "dwg",
]);

export function downloadName(name: string, revision: string | null | undefined): string {
  const rev = (revision ?? "").trim();
  const dot = name.lastIndexOf(".");
  if (!rev || dot <= 0) return name;
  const extension = name.slice(dot + 1).toLowerCase();
  if (KEEP_NAME.has(extension)) return name;
  // Only what is safe in a file name on every system.
  const safe = rev.replace(/[^A-Za-z0-9-]/g, "");
  if (!safe) return name;
  const stem = name.slice(0, dot);
  // Already carries it: do not write "_RevB_RevB".
  if (new RegExp(`[_ -]Rev[_ -]?${safe}$`, "i").test(stem)) return name;
  return `${stem}_Rev${safe}${name.slice(dot)}`;
}
