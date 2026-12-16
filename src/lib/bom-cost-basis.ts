/**
 * Where a BOM line's unit cost came from, in words. Shared by the items
 * table, the rollup panel, the CSV export and the CSV line import, which
 * reads "Cost Basis" back to tell an override from a live price.
 *
 * Pure and client-safe: no database, no server imports.
 */

export type LineCostBasis = "line" | "part" | "estimate";

export const COST_BASIS_LABELS: Record<LineCostBasis, string> = {
  line: "Override",
  part: "Part cost",
  estimate: "Estimate",
};

/** What each basis means, for a tooltip beside the figure. */
export const COST_BASIS_DESCRIPTIONS: Record<LineCostBasis, string> = {
  line: "Typed on this line. Clear it to use the part's cost.",
  part: "The part's unit cost, live from the parts library.",
  estimate: "The part's estimated cost. The part has no unit cost yet.",
};

/** Read an exported "Cost Basis" cell back. Unknown text is null. */
export function parseCostBasisLabel(label: string | null | undefined): LineCostBasis | null {
  const wanted = (label ?? "").trim().toLowerCase();
  for (const [basis, text] of Object.entries(COST_BASIS_LABELS) as [LineCostBasis, string][]) {
    if (text.toLowerCase() === wanted) return basis;
  }
  return null;
}
