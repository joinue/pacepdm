import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, renderHook } from "@testing-library/react";

const fetchJson = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api-client")>("@/lib/api-client");
  return { ...actual, fetchJson };
});

import {
  DEBOUNCE_MS,
  mayStandIn,
  clearPaletteSearchCache,
  paletteSearchUrl,
  usePaletteSearch,
} from "./use-palette-search";

/** A request the test answers by hand, so ordering is under its control. */
function deferred() {
  let resolve!: (v: unknown) => void;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
}

const answer = (name: string) => ({ files: [{ id: name, name }] });

beforeEach(() => {
  vi.useFakeTimers();
  clearPaletteSearchCache();
  fetchJson.mockReset();
});
afterEach(() => vi.useRealTimers());

async function settle(ms = DEBOUNCE_MS) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe("usePaletteSearch", () => {
  it("asks for one kind, with room for more, when narrowed", async () => {
    fetchJson.mockResolvedValue(answer("a"));
    renderHook(() => usePaletteSearch("bracket", "tu-1", true, "parts"));
    await settle();
    const url = fetchJson.mock.calls[0][0] as string;
    expect(url).toContain("type=parts");
    expect(url).toContain("limit=26");
  });

  it("does not answer a narrowed scope from All's cache", async () => {
    fetchJson.mockResolvedValue(answer("a"));
    const { rerender } = renderHook(
      ({ scope }) => usePaletteSearch("bracket", "tu-1", true, scope),
      {
        initialProps: { scope: "all" as "all" | "parts" },
      }
    );
    await settle();
    rerender({ scope: "parts" });
    await settle();
    expect(fetchJson).toHaveBeenCalledTimes(2);
  });

  it("asks the server for the palette's page size only", async () => {
    fetchJson.mockResolvedValue(answer("x"));
    renderHook(() => usePaletteSearch("bracket", "tu-1", true));
    await settle();
    expect(fetchJson).toHaveBeenCalledWith(paletteSearchUrl("bracket"), expect.anything());
    expect(paletteSearchUrl("bracket")).toContain("limit=6");
  });

  it("does not search under two letters or while closed", async () => {
    renderHook(({ term, open }) => usePaletteSearch(term, "tu-1", open), {
      initialProps: { term: "b", open: true },
    }).rerender({ term: "bracket", open: false });
    await settle();
    expect(fetchJson).not.toHaveBeenCalled();
  });

  it("keeps the last answer on screen while the next term loads", async () => {
    const first = deferred();
    const second = deferred();
    fetchJson.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

    const { result, rerender } = renderHook(({ term }) => usePaletteSearch(term, "tu-1", true), {
      initialProps: { term: "bra" },
    });
    await settle();
    await act(async () => first.resolve(answer("bra")));
    expect(result.current.data).toEqual(answer("bra"));
    expect(result.current.loading).toBe(false);

    rerender({ term: "brack" });
    // Loading the new term, but the old rows have not gone anywhere.
    expect(result.current.loading).toBe(true);
    expect(result.current.data).toEqual(answer("bra"));
    expect(result.current.dataTerm).toBe("bra");

    await settle();
    await act(async () => second.resolve(answer("brack")));
    expect(result.current.data).toEqual(answer("brack"));
    expect(result.current.loading).toBe(false);
  });

  it("aborts a superseded request so it cannot land over the newer one", async () => {
    const signals: AbortSignal[] = [];
    fetchJson.mockImplementation((_url: string, init: { signal: AbortSignal }) => {
      signals.push(init.signal);
      return new Promise(() => {});
    });
    const { rerender } = renderHook(({ term }) => usePaletteSearch(term, "tu-1", true), {
      initialProps: { term: "bra" },
    });
    await settle();
    rerender({ term: "bracket" });
    await settle();
    expect(signals).toHaveLength(2);
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);
  });

  it("answers a term already searched on the keystroke, without a request", async () => {
    fetchJson.mockResolvedValueOnce(answer("bra")).mockResolvedValueOnce(answer("brac"));
    const { result, rerender } = renderHook(({ term }) => usePaletteSearch(term, "tu-1", true), {
      initialProps: { term: "bra" },
    });
    await settle();
    rerender({ term: "brac" });
    await settle();
    expect(fetchJson).toHaveBeenCalledTimes(2);

    // Backspace: no debounce wait, no request.
    rerender({ term: "bra" });
    expect(result.current.loading).toBe(false);
    expect(result.current.data).toEqual(answer("bra"));
    await settle();
    expect(fetchJson).toHaveBeenCalledTimes(2);
  });

  it("does not share cached answers between users", async () => {
    fetchJson.mockResolvedValue(answer("x"));
    const { rerender } = renderHook(({ who }) => usePaletteSearch("bracket", who, true), {
      initialProps: { who: "tu-1" },
    });
    await settle();
    rerender({ who: "tu-2" });
    await settle();
    expect(fetchJson).toHaveBeenCalledTimes(2);
  });

  it("surfaces the server's message for the term that failed", async () => {
    fetchJson.mockRejectedValue(new Error("Search is down"));
    const { result } = renderHook(() => usePaletteSearch("bracket", "tu-1", true));
    await settle();
    expect(result.current.error).toBe("Search is down");
    expect(result.current.loading).toBe(false);
  });

  it("does not keep an unrelated term's rows up while the new one loads", async () => {
    fetchJson.mockResolvedValueOnce(answer("bracket")).mockReturnValueOnce(new Promise(() => {}));
    const { result, rerender } = renderHook(({ term }) => usePaletteSearch(term, "tu-1", true), {
      initialProps: { term: "bracket" },
    });
    await settle();
    expect(result.current.data).toEqual(answer("bracket"));
    rerender({ term: "mo" });
    expect(result.current.loading).toBe(true);
    expect(result.current.data).toBeNull();
  });

  it("asks again when the term is typed back to one that failed", async () => {
    fetchJson
      .mockRejectedValueOnce(new Error("Search is unavailable"))
      .mockResolvedValueOnce(answer("brk"));
    const { result, rerender } = renderHook(({ term }) => usePaletteSearch(term, "tu-1", true), {
      initialProps: { term: "" },
    });
    rerender({ term: "brk" });
    await settle();
    expect(result.current.error).toBe("Search is unavailable");
    // A quick fix-up inside the debounce: back to the same term.
    rerender({ term: "br" });
    rerender({ term: "brk" });
    await settle();
    expect(fetchJson).toHaveBeenCalledTimes(2);
    expect(result.current.error).toBeNull();
    expect(result.current.data).toEqual(answer("brk"));
  });

  it("retries the same term on request", async () => {
    fetchJson
      .mockRejectedValueOnce(new Error("Search is unavailable"))
      .mockResolvedValueOnce(answer("brk"));
    const { result } = renderHook(() => usePaletteSearch("brk", "tu-1", true));
    await settle();
    expect(result.current.error).toBe("Search is unavailable");
    act(() => result.current.retry());
    expect(result.current.loading).toBe(true);
    await settle(0);
    expect(fetchJson).toHaveBeenCalledTimes(2);
    expect(result.current.data).toEqual(answer("brk"));
  });

  it("forgets every answer when the palette opens again", async () => {
    fetchJson.mockResolvedValue(answer("brk"));
    const { rerender } = renderHook(({ open }) => usePaletteSearch("brk", "tu-1", open), {
      initialProps: { open: true },
    });
    await settle();
    rerender({ open: false });
    rerender({ open: true });
    await settle();
    expect(fetchJson).toHaveBeenCalledTimes(2);
  });
});

describe("mayStandIn", () => {
  it("lets a refined term or a changed kind keep the rows up, and nothing else", () => {
    expect(mayStandIn("bra", "all", "bracket", "all")).toBe(true);
    expect(mayStandIn("bracket", "all", "brac", "all")).toBe(true);
    expect(mayStandIn("bracket", "all", "bracket", "parts")).toBe(true);
    expect(mayStandIn("bracket", "all", "mo", "all")).toBe(false);
    expect(mayStandIn("bra", "all", "bracket", "parts")).toBe(false);
  });
});
