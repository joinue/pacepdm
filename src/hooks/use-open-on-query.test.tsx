import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { useOpenOnQuery } from "./use-open-on-query";

/** `/parts?new=1` opens the New Part dialog: a link can lead to an action. */
describe("useOpenOnQuery", () => {
  beforeEach(() => window.history.replaceState(null, "", "/parts"));

  it("opens once when the address asks for it, and takes the request out of the address", async () => {
    window.history.replaceState(null, "", "/parts?new=1&category=PART");
    const open = vi.fn();

    renderHook(() => useOpenOnQuery("new", open));

    await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    // A reload, or the back button, does not open it again.
    expect(window.location.search).toBe("?category=PART");
  });

  it("does nothing on an ordinary visit", async () => {
    const open = vi.fn();
    renderHook(() => useOpenOnQuery("new", open));
    await Promise.resolve();
    expect(open).not.toHaveBeenCalled();
  });

  it("ignores another page's parameter", async () => {
    window.history.replaceState(null, "", "/parts?invite=1");
    const open = vi.fn();
    renderHook(() => useOpenOnQuery("new", open));
    await Promise.resolve();
    expect(open).not.toHaveBeenCalled();
    expect(window.location.search).toBe("?invite=1");
  });
});
