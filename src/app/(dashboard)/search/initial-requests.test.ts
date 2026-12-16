import { describe, it, expect } from "vitest";
import { initialSearchRequests, isSearchable, searchRequestUrl } from "./initial-requests";

/** Pinned: a preload that differs from the fetch by one character is fetched twice. */
describe("search requests", () => {
  it("preloads the saved searches and the states when the link carries no query", () => {
    expect(initialSearchRequests("", "all")).toEqual(["/api/saved-searches", "/api/lifecycle"]);
  });

  it("preloads the search a link arrives with", () => {
    expect(initialSearchRequests("m6 bolt", "parts")).toEqual([
      "/api/saved-searches",
      "/api/lifecycle",
      "/api/search?q=m6+bolt&type=parts",
    ]);
  });

  /** The view does not search for blanks, so preloading one would be wasted. */
  it("does not preload a search for an all-blank query", () => {
    expect(initialSearchRequests("   ", "all")).toEqual(["/api/saved-searches", "/api/lifecycle"]);
  });

  it("leaves the type out when it is 'all'", () => {
    expect(searchRequestUrl({ q: "bracket", type: "all" })).toBe("/api/search?q=bracket");
  });

  it("carries the filters", () => {
    expect(searchRequestUrl({ q: "bracket", category: "PART", state: "Released" })).toBe(
      "/api/search?q=bracket&category=PART&state=Released"
    );
  });

  it("counts a filter without a query as something to search for", () => {
    expect(isSearchable({ q: "", category: "PART" })).toBe(true);
    expect(isSearchable({ q: "  " })).toBe(false);
  });
});
