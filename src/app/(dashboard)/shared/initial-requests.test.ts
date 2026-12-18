import { describe, it, expect } from "vitest";
import { readSharedLocation, sharedHref, sharedLinksUrl } from "./initial-requests";

/** The Shared page's address, and the request each view makes. */

const read = (qs: string) => readSharedLocation(new URLSearchParams(qs));

describe("the Shared page's address", () => {
  it("defaults to your own working links", () => {
    expect(read("")).toEqual({ who: "mine", view: "active" });
    expect(read("who=nobody&view=everything")).toEqual({ who: "mine", view: "active" });
  });

  it("reads and writes the same address", () => {
    for (const qs of ["", "view=attention", "who=everyone", "who=everyone&view=ended"]) {
      const location = read(qs);
      expect(sharedHref(location)).toBe(`/shared${qs ? `?${qs}` : ""}`);
    }
  });

  /** The notice about a revised link opens on the links that need a look. */
  it("opens on Needs attention from the notification's address", () => {
    expect(read("view=attention")).toEqual({ who: "mine", view: "attention" });
  });
});

describe("sharedLinksUrl", () => {
  it("asks for your own links, or the workspace's", () => {
    expect(sharedLinksUrl({ who: "mine", view: "active" })).toBe("/api/share-tokens/mine");
    expect(sharedLinksUrl({ who: "everyone", view: "active" })).toBe("/api/share-tokens/all");
  });

  it("filters Needs attention from the working links, so asks for the same thing", () => {
    expect(sharedLinksUrl({ who: "mine", view: "attention" })).toBe(
      sharedLinksUrl({ who: "mine", view: "active" })
    );
  });

  it("asks for ended links, a page at a time", () => {
    expect(sharedLinksUrl({ who: "mine", view: "ended" }, "2026-12-01T00:00:00.000Z")).toBe(
      "/api/share-tokens/mine?state=ended&before=2026-12-01T00%3A00%3A00.000Z"
    );
  });
});
