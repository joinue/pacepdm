import { describe, it, expect } from "vitest";
import { compareChoices } from "./compare-bom-dialog";

const A = { id: "a", name: "Gearbox", revision: "A" };
const B = { id: "b", name: "Gearbox", revision: "B" };
const OTHER = { id: "x", name: "Frame", revision: "A" };

describe("compareChoices", () => {
  it("offers a superseded revision the BOM list leaves out", () => {
    // The list holds only Rev B; Rev A reaches the picker through the lineage.
    const c = compareChoices([B, OTHER], [A, B], "b");
    expect(c.revisions.map((r) => r.id)).toEqual(["a", "b"]);
    expect(c.others.map((r) => r.id)).toEqual(["x"]);
  });

  it("starts on the previous revision against the open one", () => {
    const c = compareChoices([B, OTHER], [A, B], "b");
    expect([c.a, c.b]).toEqual(["a", "b"]);
  });

  it("starts on the next revision when the open one is the first", () => {
    const c = compareChoices([B], [A, B], "a");
    expect([c.a, c.b]).toEqual(["a", "b"]);
  });

  it("falls back to the first two BOMs when the open one was never revised", () => {
    const c = compareChoices([A, OTHER], [A], "a");
    expect(c.revisions).toEqual([]);
    expect([c.a, c.b]).toEqual(["a", "x"]);
  });

  it("has nothing to start on with one BOM and no earlier revision", () => {
    const c = compareChoices([A], [A], "a");
    expect(c.b).toBe("");
  });
});
