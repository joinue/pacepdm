import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fetchAhead, fetchJson, prefetchJson } from "./api-client";
import { PREFETCH_TTL_MS, clearPrefetched, takePrefetched } from "./prefetch-store";

/**
 * The hover prefetch cache: a response started on hover intent is taken once
 * by the click that follows, never served stale, and never served after a
 * write that may have changed it.
 */

const fetchMock = vi.fn();

beforeEach(() => {
  clearPrefetched();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => new Response(JSON.stringify({ n: 1 }), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("prefetch cache", () => {
  it("hands a prefetched response to the click, once", async () => {
    prefetchJson(["/api/ecos/e1/items"]);
    await expect(fetchAhead("/api/ecos/e1/items")).resolves.toEqual({ n: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(takePrefetched("/api/ecos/e1/items")).toBeNull();
  });

  it("does not start a second request while one is fresh", () => {
    prefetchJson(["/api/parts/p1"]);
    prefetchJson(["/api/parts/p1"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not serve a response past its time", () => {
    vi.useFakeTimers();
    prefetchJson(["/api/parts/p1"]);
    vi.advanceTimersByTime(PREFETCH_TTL_MS + 1);
    expect(takePrefetched("/api/parts/p1")).toBeNull();
  });

  it("drops everything on a write", async () => {
    prefetchJson(["/api/parts/p1"]);
    await fetchJson("/api/parts/p2", { method: "PATCH", body: {} });
    expect(takePrefetched("/api/parts/p1")).toBeNull();
  });

  it("keeps entries across a read", async () => {
    prefetchJson(["/api/parts/p1"]);
    await fetchJson("/api/parts");
    expect(takePrefetched("/api/parts/p1")).not.toBeNull();
  });

  it("lets the click report a failed prefetch as its own", async () => {
    fetchMock.mockImplementationOnce(
      async () => new Response(JSON.stringify({ error: "Part not found" }), { status: 404 })
    );
    prefetchJson(["/api/parts/gone"]);
    const taken = takePrefetched("/api/parts/gone");
    await expect(taken).rejects.toMatchObject({ status: 404, message: "Part not found" });
  });
});
