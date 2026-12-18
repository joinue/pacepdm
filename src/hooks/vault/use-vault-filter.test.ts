import { describe, it, expect } from "vitest";
import type { FileItem } from "@/components/vault/vault-types";
import { nextSort, sortFiles } from "./use-vault-filter";

function file(name: string, partNumber: string | null, updatedAt: string): FileItem {
  return { name, partNumber, updatedAt } as FileItem;
}

const files = [
  file("Bracket 10.sldprt", "100-10", "2026-03-01T00:00:00Z"),
  file("Bracket 2.sldprt", null, "2026-01-01T00:00:00Z"),
  file("arm.sldprt", "100-2", "2026-02-01T00:00:00Z"),
];
const names = (list: FileItem[]) => list.map((f) => f.name);

describe("sortFiles", () => {
  it("keeps the server's order when nothing is sorted", () => {
    expect(sortFiles(files, null)).toBe(files);
  });

  it("sorts names naturally and without regard to case", () => {
    expect(names(sortFiles(files, { key: "name", dir: "asc" }))).toEqual([
      "arm.sldprt",
      "Bracket 2.sldprt",
      "Bracket 10.sldprt",
    ]);
  });

  it("keeps files without a part number last in either direction", () => {
    expect(names(sortFiles(files, { key: "partNumber", dir: "asc" })).at(-1)).toBe(
      "Bracket 2.sldprt"
    );
    expect(names(sortFiles(files, { key: "partNumber", dir: "desc" })).at(-1)).toBe(
      "Bracket 2.sldprt"
    );
  });

  it("sorts by modified date", () => {
    expect(names(sortFiles(files, { key: "updatedAt", dir: "desc" }))[0]).toBe("Bracket 10.sldprt");
  });
});

describe("nextSort", () => {
  it("cycles ascending, descending, then off", () => {
    const a = nextSort(null, "name");
    expect(a).toEqual({ key: "name", dir: "asc" });
    const b = nextSort(a, "name");
    expect(b).toEqual({ key: "name", dir: "desc" });
    expect(nextSort(b, "name")).toBeNull();
  });

  it("starts dates newest first", () => {
    expect(nextSort(null, "updatedAt")).toEqual({ key: "updatedAt", dir: "desc" });
  });

  it("starts over when another column is chosen", () => {
    expect(nextSort({ key: "name", dir: "desc" }, "partNumber")).toEqual({
      key: "partNumber",
      dir: "asc",
    });
  });
});

describe("sortFiles by a property", () => {
  const weighed = (name: string, weight?: string) =>
    ({ name, properties: weight === undefined ? {} : { w: weight } }) as unknown as FileItem;
  const list = [weighed("a", "10"), weighed("b"), weighed("c", "9"), weighed("d", "1.25")];

  it("compares numbers as numbers, with files lacking the property last", () => {
    expect(names(sortFiles(list, { key: "prop:w", dir: "asc" }))).toEqual(["d", "c", "a", "b"]);
    expect(names(sortFiles(list, { key: "prop:w", dir: "desc" }))).toEqual(["a", "c", "d", "b"]);
  });
});
