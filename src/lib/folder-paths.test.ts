import { describe, it, expect } from "vitest";
import { childPath, descendantPathChanges, type FolderPathRow } from "./folder-paths";

const f = (id: string, parentId: string | null, name: string, path: string): FolderPathRow => ({
  id,
  parentId,
  name,
  path,
});

describe("childPath", () => {
  it("joins under the root without a double slash", () => {
    expect(childPath("/", "Projects")).toBe("/Projects");
  });

  it("joins under any other folder with one slash", () => {
    expect(childPath("/Projects", "Gearbox")).toBe("/Projects/Gearbox");
  });
});

describe("descendantPathChanges", () => {
  const tree = [
    f("root", null, "Vault", "/"),
    f("a", "root", "Gearbox", "/Gearbox"),
    f("a1", "a", "CAD", "/Gearbox/CAD"),
    f("a11", "a1", "Old", "/Gearbox/CAD/Old"),
    f("a2", "a", "Drawings", "/Gearbox/Drawings"),
    f("b", "root", "Other", "/Other"),
    f("b1", "b", "CAD", "/Other/CAD"),
  ];

  it("rewrites every descendant of a renamed folder, parents first", () => {
    expect(descendantPathChanges("a", "/Drivetrain", tree)).toEqual([
      { id: "a1", path: "/Drivetrain/CAD" },
      { id: "a2", path: "/Drivetrain/Drawings" },
      { id: "a11", path: "/Drivetrain/CAD/Old" },
    ]);
  });

  it("leaves folders outside the renamed subtree alone", () => {
    const ids = descendantPathChanges("a", "/Drivetrain", tree).map((c) => c.id);
    expect(ids).not.toContain("b");
    expect(ids).not.toContain("b1");
  });

  it("returns nothing when the paths already match", () => {
    expect(descendantPathChanges("a", "/Gearbox", tree)).toEqual([]);
  });

  it("repairs a path left stale by an earlier rename, from names not prefixes", () => {
    // "a" was renamed Gearbox -> Drivetrain before renames rewrote children,
    // so a1 still says /Gearbox/CAD while a2 was somehow already right.
    const stale = [
      f("a", "root", "Drivetrain", "/Drivetrain"),
      f("a1", "a", "CAD", "/Gearbox/CAD"),
      f("a2", "a", "Drawings", "/Drivetrain/Drawings"),
    ];
    expect(descendantPathChanges("a", "/Drivetrain", stale)).toEqual([
      { id: "a1", path: "/Drivetrain/CAD" },
    ]);
  });

  it("stops on a parentId cycle instead of looping", () => {
    const cyclic = [f("x", "y", "X", "/X"), f("y", "x", "Y", "/X/Y")];
    expect(descendantPathChanges("x", "/Z", cyclic)).toEqual([{ id: "y", path: "/Z/Y" }]);
  });
});
