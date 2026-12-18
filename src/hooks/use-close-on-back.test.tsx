import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useEffect, useRef, useState } from "react";
import { useCloseOnBack } from "./use-close-on-back";

/** Counts the panel's closes across renders. */
const closed = vi.fn();

/** A panel as a feature holds it: open state, closed through its own setter. */
function usePanel(initiallyOpen = false) {
  const [open, setOpen] = useState(initiallyOpen);
  const onClose = () => {
    closed();
    setOpen(false);
  };
  // As the sheet does: back's close comes round through interceptClose,
  // reached through a ref (the sheet's is Base UI's actionsRef).
  const intercept = useRef<(finish: () => void) => boolean>(() => false);
  const back = useCloseOnBack(open, () => {
    if (!intercept.current(onClose)) onClose();
  });
  useEffect(() => {
    intercept.current = back.interceptClose;
  });
  return { open, setOpen, back };
}

let startLength: number;

beforeEach(() => {
  closed.mockClear();
  window.history.replaceState(null, "", "/parts");
  startLength = window.history.length;
});

afterEach(() => vi.restoreAllMocks());

describe("useCloseOnBack", () => {
  it("adds an entry at the same address when the panel opens", () => {
    const { result } = renderHook(() => usePanel());
    act(() => result.current.setOpen(true));
    expect(window.history.length).toBe(startLength + 1);
    expect(window.location.pathname).toBe("/parts");
  });

  it("closes the panel when back pops that entry", async () => {
    const { result } = renderHook(() => usePanel());
    act(() => result.current.setOpen(true));

    act(() => window.history.back());

    await waitFor(() => expect(result.current.open).toBe(false));
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it("a close from the panel steps back first, then hands the close on", async () => {
    const { result } = renderHook(() => usePanel());
    act(() => result.current.setOpen(true));
    const back = vi.spyOn(window.history, "back");
    const finish = vi.fn(() => result.current.setOpen(false));

    let taken = false;
    act(() => {
      taken = result.current.back.interceptClose(finish);
    });

    expect(taken).toBe(true);
    expect(back).toHaveBeenCalledTimes(1);
    // Held shut while the browser steps back, so it animates out at once.
    expect(result.current.back.closing).toBe(true);
    await waitFor(() => expect(finish).toHaveBeenCalledTimes(1));
    expect(result.current.open).toBe(false);
    expect(result.current.back.closing).toBe(false);
  });

  it("closes anyway if the browser never reports the step back", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => usePanel());
    act(() => result.current.setOpen(true));
    vi.spyOn(window.history, "back").mockImplementation(() => {});
    const finish = vi.fn();

    act(() => {
      result.current.back.interceptClose(finish);
    });
    act(() => vi.advanceTimersByTime(500));

    expect(finish).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("lets a close pass when its entry is already gone (the page moved on)", () => {
    const { result } = renderHook(() => usePanel());
    act(() => result.current.setOpen(true));
    // Something else wrote the current entry: it is no longer the panel's.
    window.history.replaceState(null, "", "/boms/b1");
    const back = vi.spyOn(window.history, "back");

    let taken = true;
    act(() => {
      taken = result.current.back.interceptClose(vi.fn());
    });

    expect(taken).toBe(false);
    expect(back).not.toHaveBeenCalled();
  });

  it("takes its entry away when the feature closes the panel itself", () => {
    const { result } = renderHook(() => usePanel());
    act(() => result.current.setOpen(true));
    const back = vi.spyOn(window.history, "back");

    act(() => result.current.setOpen(false));

    expect(back).toHaveBeenCalledTimes(1);
  });

  it("adds only one entry when mounted open twice, as Strict Mode does", () => {
    const { rerender } = renderHook(({ open }) => useCloseOnBack(open, vi.fn()), {
      initialProps: { open: true },
    });
    rerender({ open: true });
    expect(window.history.length).toBe(startLength + 1);
  });

  it("does nothing while the panel stays closed", () => {
    const back = vi.spyOn(window.history, "back");
    renderHook(() => usePanel());
    expect(window.history.length).toBe(startLength);
    expect(back).not.toHaveBeenCalled();
  });
});
