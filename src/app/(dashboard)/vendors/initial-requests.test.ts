import { describe, it, expect } from "vitest";
import { initialVendorsRequests, vendorsListUrl } from "./initial-requests";

/** Pinned: a preload that differs from the fetch by one character is fetched twice. */
describe("vendors requests", () => {
  it("preloads every vendor, with part counts", () => {
    expect(initialVendorsRequests()).toEqual(["/api/vendors?withCounts=1"]);
  });

  it("adds the search text, encoded", () => {
    expect(vendorsListUrl("smith & sons")).toBe("/api/vendors?withCounts=1&q=smith%20%26%20sons");
  });
});
