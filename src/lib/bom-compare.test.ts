import { describe, it, expect } from "vitest";
import { diffLines, matchLines, type CompareLine } from "./bom-compare";

const line = (over: Partial<CompareLine>): CompareLine => ({
  id: "x",
  itemNumber: "1",
  partId: null,
  linkedBomId: null,
  partNumber: null,
  name: "",
  quantity: 1,
  unit: "EA",
  unitCost: null,
  material: null,
  vendor: null,
  subAssembly: null,
  ...over,
});

describe("matchLines", () => {
  it("pairs a renumbered line with itself by part, not by position", () => {
    const a = [
      line({ id: "a1", itemNumber: "1", partId: "screw" }),
      line({ id: "a2", itemNumber: "2", partId: "nut" }),
    ];
    const b = [
      line({ id: "b1", itemNumber: "1", partId: "nut" }),
      line({ id: "b2", itemNumber: "2", partId: "screw" }),
    ];
    const pairs = matchLines(a, b);
    expect(pairs.get("a1")?.id).toBe("b2");
    expect(pairs.get("a2")?.id).toBe("b1");
  });

  it("falls back to item number for free-text lines", () => {
    const pairs = matchLines(
      [line({ id: "a", itemNumber: "7", name: "Glue" })],
      [line({ id: "b", itemNumber: "7", name: "Epoxy" })]
    );
    expect(pairs.get("a")?.id).toBe("b");
  });

  it("never pairs one line of B with two of A", () => {
    const a = [line({ id: "a1", partId: "p" }), line({ id: "a2", partId: "p" })];
    const b = [line({ id: "b1", partId: "p" })];
    const pairs = matchLines(a, b);
    expect([...pairs.values()]).toHaveLength(1);
  });
});

describe("diffLines", () => {
  it("names a quantity and a resolved cost change", () => {
    const diffs = diffLines(
      line({ quantity: 1, unitCost: 2 }),
      line({ quantity: 3, unitCost: 2.5 })
    );
    expect(diffs).toEqual(["qty: 1 → 3", "cost: $2.00 → $2.50"]);
  });

  it("names a sub-assembly moving to a new revision", () => {
    const diffs = diffLines(
      line({ subAssembly: "Frame Rev A" }),
      line({ subAssembly: "Frame Rev B" })
    );
    expect(diffs).toEqual(["sub-assembly: Frame Rev A → Frame Rev B"]);
  });
});
