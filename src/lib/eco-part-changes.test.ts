import { describe, it, expect } from "vitest";
import { describePartChanges, partChangesFrom, readPartChanges } from "./eco-part-changes";

describe("readPartChanges", () => {
  it("keeps the seven design fields and drops everything else", () => {
    expect(
      readPartChanges({
        name: " Spacer, long ",
        material: "AL7075",
        weight: 0.75,
        partNumber: "HACK",
        lifecycleState: "WIP",
        revision: "Z",
      })
    ).toEqual({ name: "Spacer, long", material: "AL7075", weight: 0.75 });
  });

  it("lets a field that may be empty be cleared, and not one a part must have", () => {
    expect(readPartChanges({ description: null, material: "  ", name: "", unit: null })).toEqual({
      description: null,
      material: null,
    });
  });

  it("drops a weight that is not a number", () => {
    expect(readPartChanges({ weight: "heavy" })).toEqual({});
    expect(readPartChanges({ weight: null })).toEqual({ weight: null });
  });

  it("reads nothing from a value that is not an object", () => {
    for (const stored of [null, undefined, "x", 3, ["name"]]) {
      expect(readPartChanges(stored)).toEqual({});
    }
  });
});

describe("partChangesFrom", () => {
  const part = { name: "Spacer", description: null, material: "AL6061", weight: 0.5, unit: "EA" };

  it("stores only what differs from the part as it is", () => {
    expect(
      partChangesFrom(part, { name: "Spacer", material: "AL7075", weight: 0.5, description: "" })
    ).toEqual({ material: "AL7075" });
  });

  it("stores nothing for an item that changes nothing", () => {
    expect(partChangesFrom(part, { name: "Spacer", unit: "EA" })).toEqual({});
  });
});

describe("describePartChanges", () => {
  it("writes each change as old to new, in a fixed order", () => {
    expect(
      describePartChanges(
        { weight: 0.75, name: "Spacer, long", description: null },
        { name: "Spacer", weight: 0.5, description: "old text" }
      )
    ).toEqual([
      "Name: Spacer → Spacer, long",
      "Description: old text → none",
      "Weight: 0.5 → 0.75",
    ]);
  });
});

describe("describePartChanges, without the old values", () => {
  it("gives the new values alone", () => {
    expect(describePartChanges({ material: "AL7075", description: null })).toEqual([
      "Description: none",
      "Material: AL7075",
    ]);
  });
});
