import { describe, it, expect } from "vitest";
import {
  fitDistance,
  formatLength,
  formatSize,
  partRows,
  sectionAt,
  viewDirection,
} from "./cad-view";

describe("viewDirection", () => {
  it("looks at the front along Z and from above along Y", () => {
    expect(viewDirection("front").direction).toEqual([0, 0, 1]);
    expect(viewDirection("top").direction).toEqual([0, 1, 0]);
    expect(viewDirection("right").direction).toEqual([1, 0, 0]);
  });

  it("gives the isometric view a unit direction", () => {
    const [x, y, z] = viewDirection("iso").direction;
    expect(Math.hypot(x, y, z)).toBeCloseTo(1);
  });
});

describe("fitDistance", () => {
  it("moves further back for a bigger model", () => {
    expect(fitDistance(200, 45)).toBeCloseTo(fitDistance(100, 45) * 2);
  });

  it("moves further back on a screen narrower than it is tall", () => {
    expect(fitDistance(100, 45, 0.5)).toBeGreaterThan(fitDistance(100, 45, 1));
    expect(fitDistance(100, 45, 2)).toBeCloseTo(fitDistance(100, 45, 1));
  });
});

describe("partRows", () => {
  it("lists an assembly's parts under a root that only wraps them", () => {
    const rows = partRows(
      {
        name: "ASM",
        meshes: [],
        children: [
          { name: "Base", meshes: [0] },
          { name: "Arm", meshes: [], children: [{ name: "", meshes: [1] }, { meshes: [2] }] },
        ],
      },
      ["base-body", "pin", ""]
    );
    expect(rows.map((r) => [r.name, r.depth, r.meshes])).toEqual([
      ["Base", 0, [0]],
      ["Arm", 0, [1, 2]],
      ["pin", 1, [1]],
      ["Part 1", 1, [2]],
    ]);
  });

  it("has nothing to list for a single body", () => {
    expect(
      partRows({ name: "", meshes: [], children: [{ name: "Body", meshes: [0] }] }, [""])
    ).toEqual([]);
  });

  it("has nothing to list without a hierarchy", () => {
    expect(partRows(undefined, [])).toEqual([]);
  });
});

describe("formatSize", () => {
  it("gives millimetres and inches", () => {
    expect(formatSize({ x: 254, y: 25.4, z: 12.7 }, true)).toBe(
      "254 × 25.4 × 12.7 mm · 10 × 1 × 0.5 in"
    );
  });

  it("says when the file carries no unit", () => {
    expect(formatSize({ x: 1.5, y: 2, z: 3 }, false)).toBe("1.5 × 2 × 3 (units unknown)");
  });
});

describe("formatLength", () => {
  it("is always approximate", () => {
    expect(formatLength(25.4, true)).toBe("≈ 25.4 mm · 1 in");
    expect(formatLength(3, false)).toBe("≈ 3 (units unknown)");
  });
});

describe("sectionAt", () => {
  it("runs across the model's extent and stays inside it", () => {
    expect(sectionAt(-10, 30, 0.5)).toBe(10);
    expect(sectionAt(-10, 30, 2)).toBe(30);
    expect(sectionAt(-10, 30, -1)).toBe(-10);
  });
});
