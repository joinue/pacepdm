import { describe, it, expect } from "vitest";
import {
  initialSharedRequests,
  readSharedLocation,
  sharedHref,
  sharedLinksUrl,
} from "./initial-requests";

/** The Shared page's address, and the request each view makes. */

const read = (qs: string) => readSharedLocation(new URLSearchParams(qs));

describe("the Shared page's address", () => {
  it("defaults to your own working links", () => {
    expect(read("")).toEqual({ who: "mine", view: "active", vendor: null, package: null });
    expect(read("who=nobody&view=everything&vendor=x")).toEqual({
      who: "mine",
      view: "active",
      vendor: null,
      package: null,
    });
  });

  it("reads and writes the same address", () => {
    const V = "44444444-4444-4444-8444-444444444444";
    for (const qs of [
      "",
      "view=attention",
      "who=everyone",
      "who=everyone&view=ended",
      `vendor=${V}`,
    ]) {
      const location = read(qs);
      expect(sharedHref(location)).toBe(`/shared${qs ? `?${qs}` : ""}`);
    }
  });

  /** The notice about a revised link opens on the links that need a look. */
  it("opens on Needs attention from the notification's address", () => {
    expect(read("view=attention")).toMatchObject({ who: "mine", view: "attention" });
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

describe("one supplier's links", () => {
  it("asks the server for only that supplier's links", () => {
    const V = "44444444-4444-4444-8444-444444444444";
    expect(sharedLinksUrl({ who: "mine", view: "active", vendor: V })).toBe(
      `/api/share-tokens/mine?vendorId=${V}`
    );
  });
});

describe("packages", () => {
  const P = "55555555-5555-4555-8555-555555555555";
  it("opens the Packages view on a package's address, and preloads both", () => {
    expect(read(`package=${P}`)).toMatchObject({ view: "packages", package: P });
    expect(sharedHref(read(`package=${P}`))).toBe(`/shared?package=${P}`);
    expect(initialSharedRequests(read(`package=${P}`))).toEqual([
      "/api/share-packages",
      `/api/share-packages/${P}`,
    ]);
    expect(initialSharedRequests(read("view=packages"))).toEqual(["/api/share-packages"]);
  });
});
