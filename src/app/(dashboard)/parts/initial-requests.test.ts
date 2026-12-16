import { describe, it, expect } from "vitest";
import { initialPartsRequests, partsListUrl } from "./initial-requests";

/**
 * These strings are preloaded by the server page and fetched by the view. They
 * are pinned because a preload that differs from the fetch by one character is
 * not reused; the request is made twice, and nothing fails.
 */
describe("parts requests", () => {
  it("preloads the unfiltered list and the settings the view reads on mount", () => {
    expect(initialPartsRequests()).toEqual(["/api/parts", "/api/settings"]);
  });

  it("leaves out filters that are not set", () => {
    expect(partsListUrl()).toBe("/api/parts");
    expect(partsListUrl({ q: "", category: "all", state: "all" })).toBe("/api/parts");
  });

  it("asks for more than one page only when the view has loaded more", () => {
    expect(partsListUrl({ limit: 200 })).toBe("/api/parts");
    expect(partsListUrl({ q: "bolt", limit: 600 })).toBe("/api/parts?q=bolt&limit=600");
  });

  it("adds each filter that is set", () => {
    expect(partsListUrl({ q: "m6 bolt", category: "PURCHASED", state: "Released" })).toBe(
      "/api/parts?q=m6+bolt&category=PURCHASED&state=Released"
    );
  });
});
