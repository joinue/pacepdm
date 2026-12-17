/**
 * The order of the kinds when their best matches tie: what people look for
 * most, with folders last (rarely what someone is after).
 */
export const KIND_ORDER = [
  "files",
  "parts",
  "ecos",
  "issues",
  "projects",
  "boms",
  "vendors",
  "folders",
] as const;
export type SearchKind = (typeof KIND_ORDER)[number];

/**
 * The kinds that have rows, best match first, as the ⌘K palette orders its
 * groups: a part number puts Parts first, a serial number Issues. Rows carry
 * the score the server gave them (0–100); a kind's best is its top row's.
 */
export function orderKinds(
  groups: Partial<Record<SearchKind, readonly { searchScore?: number }[]>>
): SearchKind[] {
  const best = (kind: SearchKind) =>
    Math.max(0, ...(groups[kind] ?? []).map((row) => row.searchScore ?? 0));
  return KIND_ORDER.filter((kind) => (groups[kind]?.length ?? 0) > 0).sort(
    (a, b) => best(b) - best(a) || KIND_ORDER.indexOf(a) - KIND_ORDER.indexOf(b)
  );
}
