import { describe, it, expect } from "vitest";
import { initialBomListRequests, initialBomRequests, selectedBomIdFrom } from "./initial-requests";

/** Pinned: a preload that differs from the fetch by one character is fetched twice. */
describe("BOM requests", () => {
  it("preloads the list and its unread badges on every BOM page", () => {
    expect(initialBomListRequests()).toEqual([
      "/api/boms",
      "/api/notifications/counts-by-ref?prefix=/boms/",
    ]);
  });

  it("preloads an opened BOM's lines, baselines and revision history", () => {
    expect(initialBomRequests("bom-1")).toEqual([
      "/api/boms/bom-1/items",
      "/api/boms/bom-1/baselines",
      "/api/boms/bom-1/revisions",
    ]);
  });
});

describe("selectedBomIdFrom", () => {
  it("reads the BOM from /boms/<id>", () => {
    expect(selectedBomIdFrom("/boms/bom-1")).toBe("bom-1");
  });

  it("has no selection on the list itself", () => {
    expect(selectedBomIdFrom("/boms")).toBeNull();
    expect(selectedBomIdFrom(null)).toBeNull();
  });

  it("ignores other routes that merely start with the letters", () => {
    expect(selectedBomIdFrom("/bomsx/bom-1")).toBeNull();
  });
});
