/**
 * The viewable copy of a SOLIDWORKS document: the PDF exported from a
 * drawing, the STEP, IGES or STL exported from a part or assembly.
 *
 * Nothing free draws a SOLIDWORKS file, so the vault shows what the engineer
 * exported beside it (docs/plans/file-viewing.md, Stage 3). The rules, which
 * keep this inside "prompted, never required"
 * (docs/decisions/retention-and-formats.md):
 *
 *   - Never a silent swap: the page says which file it is showing.
 *   - Staleness is stated: a copy last changed well before the SOLIDWORKS
 *     file's current version is marked stale, because an outdated PDF of a drawing
 *     looks current and is a real way to make the wrong part.
 *   - Nothing is required and nothing is blocked.
 *   - A copy is its own file: offered only if the caller can open it.
 *
 * Matching is by name, without a schema change: the same name without the
 * extension, case ignored, in this order: the same folder, a document of the
 * same part, then anywhere in the workspace. A document of the same part is
 * offered even under another name, since the part says it belongs.
 */
import { extensionOf, neutralCopyExtensions } from "@/lib/file-preview";

/** Where the copy was found, nearest first. */
export type CopyPlace = "folder" | "part" | "workspace";

export interface CopyCandidate {
  id: string;
  name: string;
  fileType: string | null;
  folderId: string;
  /** When the copy's current version was checked in. */
  changedAt: string | null;
}

export interface NeutralCopy {
  id: string;
  name: string;
  place: CopyPlace;
  /** Last changed before the SOLIDWORKS file's current version. */
  stale: boolean;
}

/** A file name without its last extension, lowercased: "Bracket.SLDDRW" → "bracket". */
export function baseName(name: string): string {
  const dot = name.lastIndexOf(".");
  return (dot > 0 ? name.slice(0, dot) : name).trim().toLowerCase();
}

/**
 * The copies of `source` among `candidates`, nearest first, then by name.
 * `partDocumentIds` are the files listed as documents of a part `source`
 * is a document of. Candidates of the wrong type, and the source itself,
 * are dropped.
 */
export function rankCopies(
  source: {
    id: string;
    name: string;
    fileType: string | null;
    folderId: string;
    changedAt: string | null;
  },
  candidates: readonly CopyCandidate[],
  partDocumentIds: ReadonlySet<string>
): NeutralCopy[] {
  const wanted = new Set(neutralCopyExtensions(source.fileType || extensionOf(source.name)));
  if (wanted.size === 0) return [];
  const base = baseName(source.name);
  const order: Record<CopyPlace, number> = { folder: 0, part: 1, workspace: 2 };

  const seen = new Set<string>();
  const copies: NeutralCopy[] = [];
  for (const c of candidates) {
    if (c.id === source.id || seen.has(c.id)) continue;
    if (!wanted.has((c.fileType || extensionOf(c.name)).toLowerCase())) continue;
    const sameName = baseName(c.name) === base;
    const onPart = partDocumentIds.has(c.id);
    if (!sameName && !onPart) continue;
    seen.add(c.id);
    const place: CopyPlace =
      sameName && c.folderId === source.folderId ? "folder" : onPart ? "part" : "workspace";
    copies.push({
      id: c.id,
      name: c.name,
      place,
      stale: isStale(c.changedAt, source.changedAt),
    });
  }
  return copies.sort((a, b) => order[a.place] - order[b.place] || a.name.localeCompare(b.name));
}

/**
 * How much earlier than the document a copy may have been checked in and
 * still count as current. A drawing and its PDF are usually checked in
 * together, in either order; without this, every PDF uploaded a few seconds
 * before its drawing would be called out of date.
 */
export const STALE_GRACE_MS = 30 * 60 * 1000;

/**
 * A copy is stale when it last changed well before the document it was
 * exported from. Also what a share link's pre-send check asks
 * (lib/share-check.ts): one rule for "out of date", not two.
 */
export function isStale(copyChangedAt: string | null, sourceChangedAt: string | null): boolean {
  if (!copyChangedAt || !sourceChangedAt) return false;
  return Date.parse(copyChangedAt) < Date.parse(sourceChangedAt) - STALE_GRACE_MS;
}

/**
 * Whether the page shows the copy in place of the SOLIDWORKS picture without
 * being asked: a drawing with exactly one PDF beside it under its own name.
 * Anything less certain is offered, not shown.
 */
export function showsByDefault(sourceName: string, copies: readonly NeutralCopy[]): boolean {
  if (extensionOf(sourceName) !== "slddrw") return false;
  return copies.filter((c) => c.place === "folder").length === 1;
}
