import { describe, expect, it } from "vitest";
import { nextSort, sortRows } from "./use-table-sort";

type Row = { name: string | null; count: number | null };
const by = { name: (r: Row) => r.name, count: (r: Row) => r.count };

describe("nextSort", () => {
  it("flips the column already sorted", () => {
    expect(nextSort({ key: "name", dir: "asc" }, "name")).toEqual({ key: "name", dir: "desc" });
    expect(nextSort({ key: "name", dir: "desc" }, "name")).toEqual({ key: "name", dir: "asc" });
  });

  it("starts another column at its own first direction", () => {
    expect(nextSort({ key: "name", dir: "asc" }, "count", "desc")).toEqual({
      key: "count",
      dir: "desc",
    });
  });
});

describe("sortRows", () => {
  const rows: Row[] = [
    { name: "P-10", count: 3 },
    { name: null, count: null },
    { name: "p-9", count: 12 },
    { name: "A", count: 3 },
  ];

  it("compares text as people read it: numbers in order, case ignored", () => {
    expect(sortRows(rows, { key: "name", dir: "asc" }, by).map((r) => r.name)).toEqual([
      "A",
      "p-9",
      "P-10",
      null,
    ]);
  });

  it("keeps blanks last in both directions", () => {
    expect(sortRows(rows, { key: "name", dir: "desc" }, by).map((r) => r.name)).toEqual([
      "P-10",
      "p-9",
      "A",
      null,
    ]);
    expect(sortRows(rows, { key: "count", dir: "desc" }, by).map((r) => r.count)).toEqual([
      12,
      3,
      3,
      null,
    ]);
  });

  it("is stable: equal values keep their order", () => {
    expect(sortRows(rows, { key: "count", dir: "asc" }, by).map((r) => r.name)).toEqual([
      "P-10",
      "A",
      "p-9",
      null,
    ]);
  });

  it("does not change the array it was given", () => {
    const copy = [...rows];
    sortRows(rows, { key: "name", dir: "asc" }, by);
    expect(rows).toEqual(copy);
  });
});
