import { describe, it, expect } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useLoadedPages } from "./use-loaded-pages";

describe("useLoadedPages", () => {
  it("starts at one page and adds one per load", () => {
    const { result } = renderHook(() => useLoadedPages("/api/parts"));
    expect(result.current.pages).toBe(1);
    act(() => result.current.loadMore());
    act(() => result.current.loadMore());
    expect(result.current.pages).toBe(3);
  });

  it("starts again at one page when the search or filters change", () => {
    const { result, rerender } = renderHook(({ key }) => useLoadedPages(key), {
      initialProps: { key: "/api/parts" },
    });
    act(() => result.current.loadMore());
    rerender({ key: "/api/parts?q=bolt" });
    expect(result.current.pages).toBe(1);
    act(() => result.current.loadMore());
    expect(result.current.pages).toBe(2);
  });

  it("does not bring back the old count when a filter is cleared", () => {
    const { result, rerender } = renderHook(({ key }) => useLoadedPages(key), {
      initialProps: { key: "/api/parts" },
    });
    act(() => result.current.loadMore());
    rerender({ key: "/api/parts?q=bolt" });
    rerender({ key: "/api/parts" });
    expect(result.current.pages).toBe(1);
  });
});
