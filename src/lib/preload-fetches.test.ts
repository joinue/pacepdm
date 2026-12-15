import { describe, it, expect, vi, beforeEach } from "vitest";

const preload = vi.hoisted(() => vi.fn());
vi.mock("react-dom", () => ({ preload }));

import { preloadFetches } from "./preload-fetches";

beforeEach(() => preload.mockClear());

describe("preloadFetches", () => {
  /**
   * Without `crossOrigin` the browser treats the preload and the later
   * `fetch()` as different requests and makes both.
   */
  it("preloads each URL as a CORS-mode fetch, so the page's own fetch reuses it", () => {
    preloadFetches(["/api/parts", "/api/settings"]);

    expect(preload.mock.calls).toEqual([
      ["/api/parts", { as: "fetch", crossOrigin: "anonymous" }],
      ["/api/settings", { as: "fetch", crossOrigin: "anonymous" }],
    ]);
  });

  it("does nothing for an empty list", () => {
    preloadFetches([]);
    expect(preload).not.toHaveBeenCalled();
  });
});
