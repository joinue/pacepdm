"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Marks the history entry a panel added for itself. */
const MARK = "pacePanel";

let nextId = 0;

function currentMark(): string | undefined {
  const state: unknown = window.history.state;
  if (state && typeof state === "object" && MARK in state) {
    const id = (state as Record<string, unknown>)[MARK];
    return typeof id === "string" ? id : undefined;
  }
  return undefined;
}

/** How long to wait for the browser to step back before closing anyway. */
const BACK_TIMEOUT_MS = 400;

/**
 * Back closes the panel instead of leaving the page: the back button, Android's
 * back gesture, Safari's edge swipe. On a phone a panel covers the page, so it
 * reads as a screen of its own, and back is how a person leaves a screen.
 *
 * Opening adds a history entry at the same address. Back pops it, and the panel
 * closes. Closing the panel any other way (a swipe, the X, Esc, the scrim) has
 * to take that entry away again, or the next back would land on it and seem
 * to do nothing. So such a close steps back first, and is handed on to the
 * feature only once the browser is back on the entry beneath. The feature's
 * own address writes (dropping `?partId=`, say) then land on that entry, the
 * one that stays, and not on the one about to go.
 *
 * Returns:
 *   - `closing`: true from a close until the feature's `open` turns false.
 *     Hold the panel shut with it, so it animates out at once.
 *   - `interceptClose(finish)`: call on a close. True means it took the close
 *     and will call `finish` once the entry is gone; false means there is no
 *     entry to remove, so close as usual.
 *
 * `close` is called when back pops the entry; it should close the panel the
 * usual way (it comes back through `interceptClose`, which then lets it pass).
 *
 * The entry stays if the page itself navigates away (a link in the panel):
 * stepping back then would undo that navigation.
 */
export function useCloseOnBack(open: boolean, close: () => void) {
  const entry = useRef<string | null>(null);
  const pending = useRef<(() => void) | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const [closing, setClosing] = useState(false);
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  }, [close]);

  const finishPending = useCallback(() => {
    window.clearTimeout(timer.current);
    const finish = pending.current;
    pending.current = null;
    finish?.();
    // Batched with whatever `finish` set: a feature that closed renders shut,
    // and one that refused (unsaved edits) shows its panel again.
    setClosing(false);
  }, []);

  useEffect(() => {
    if (!open) {
      // Closed by the feature itself (a record deleted under the panel): take
      // the entry away if it is still the current one.
      if (entry.current !== null && currentMark() === entry.current) window.history.back();
      entry.current = null;
      queueMicrotask(() => setClosing(false));
      return;
    }
    // Idempotent: Strict Mode runs this twice on mount, and a second entry
    // would take two backs to leave.
    if (entry.current === null || currentMark() !== entry.current) {
      const id = `panel-${++nextId}`;
      window.history.pushState({ [MARK]: id }, "", window.location.href);
      entry.current = id;
    }
    const onPop = () => {
      if (entry.current === null || currentMark() === entry.current) return;
      entry.current = null;
      if (pending.current) finishPending();
      else closeRef.current();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [open, finishPending]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const interceptClose = useCallback(
    (finish: () => void) => {
      if (entry.current === null || currentMark() !== entry.current) {
        entry.current = null;
        return false;
      }
      pending.current = finish;
      setClosing(true);
      window.history.back();
      // If the browser never reports the step back, the panel still closes.
      timer.current = window.setTimeout(() => {
        entry.current = null;
        finishPending();
      }, BACK_TIMEOUT_MS);
      return true;
    },
    [finishPending]
  );

  return { closing, interceptClose };
}
