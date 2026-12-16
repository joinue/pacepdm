import { describe, it, expect } from "vitest";
import { resolveLineCost, resolveLineVendor } from "./bom-line-cost";

/**
 * One answer to "what does this line cost", used by the table, the BOM total,
 * the rollup, the export, baselines and compare. The order is the decision in
 * docs/decisions/erp-ownership.md: override, part cost, estimate.
 */
const part = (
  unitCost: number | null,
  estimatedCost: number | null,
  primaryVendor: string | null = null
) => ({
  unitCost,
  estimatedCost,
  primaryVendor,
});

describe("resolveLineCost", () => {
  it("takes an override typed on the line over everything", () => {
    expect(resolveLineCost(3, part(2, 1))).toEqual({ unitCost: 3, costBasis: "line" });
  });

  it("treats an override of zero as a real override", () => {
    expect(resolveLineCost(0, part(2, 1))).toEqual({ unitCost: 0, costBasis: "line" });
  });

  it("uses the part's cost when the line has none", () => {
    expect(resolveLineCost(null, part(2, 1))).toEqual({ unitCost: 2, costBasis: "part" });
  });

  it("falls back to the estimate, and says so", () => {
    expect(resolveLineCost(null, part(null, 1))).toEqual({ unitCost: 1, costBasis: "estimate" });
  });

  it("has no cost for a free-text line with no override", () => {
    expect(resolveLineCost(null, undefined)).toEqual({ unitCost: null, costBasis: null });
  });
});

describe("resolveLineVendor", () => {
  it("shows the part's primary vendor, live", () => {
    expect(resolveLineVendor(null, part(1, null, "Acme"))).toEqual({
      vendor: "Acme",
      vendorIsOverride: false,
    });
  });

  it("lets a vendor typed on the line override it", () => {
    expect(resolveLineVendor("Bolt Co", part(1, null, "Acme"))).toEqual({
      vendor: "Bolt Co",
      vendorIsOverride: true,
    });
  });
});
