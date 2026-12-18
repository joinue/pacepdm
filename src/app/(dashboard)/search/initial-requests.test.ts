import { describe, it, expect } from "vitest";
import { initialSearchRequests, isSearchable, searchRequestUrl } from "./initial-requests";

/** Pinned: a preload that differs from the fetch by one character is fetched twice. */
describe("search requests", () => {
  it("preloads the saved searches and the states when the link carries no query", () => {
    expect(initialSearchRequests("", "all")).toEqual([
      "/api/saved-searches",
      "/api/lifecycle",
      "/api/metadata-fields",
    ]);
  });

  it("preloads the search a link arrives with", () => {
    expect(initialSearchRequests("m6 bolt", "parts")).toEqual([
      "/api/saved-searches",
      "/api/lifecycle",
      "/api/metadata-fields",
      "/api/search?q=m6+bolt&type=parts",
    ]);
  });

  /** The view does not search for blanks, so preloading one would be wasted. */
  it("does not preload a search for an all-blank query", () => {
    expect(initialSearchRequests("   ", "all")).toEqual([
      "/api/saved-searches",
      "/api/lifecycle",
      "/api/metadata-fields",
    ]);
  });

  it("leaves the type out when it is 'all'", () => {
    expect(searchRequestUrl({ q: "bracket", type: "all" })).toBe("/api/search?q=bracket");
  });

  it("carries the filters", () => {
    expect(searchRequestUrl({ q: "bracket", category: "PART", state: "Released" })).toBe(
      "/api/search?q=bracket&category=PART&state=Released"
    );
  });

  it("sends only complete property filters, and counts them as a search", () => {
    const props = [
      { fieldId: "material", op: "contains" as const, value: "6061" },
      { fieldId: "weight", op: "range" as const, min: "", max: "" },
    ];
    expect(isSearchable({ q: "", props })).toBe(true);
    expect(isSearchable({ q: "", props: [props[1]] })).toBe(false);
    expect(searchRequestUrl({ q: "", props })).toBe(
      `/api/search?props=${encodeURIComponent(JSON.stringify([props[0]]))}`
    );
  });

  it("counts a filter without a query as something to search for", () => {
    expect(isSearchable({ q: "", category: "PART" })).toBe(true);
    expect(isSearchable({ q: "  " })).toBe(false);
  });
});
