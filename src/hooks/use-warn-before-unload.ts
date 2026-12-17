"use client";

import { useEffect } from "react";

/**
 * While `active`, closing the tab or reloading the page asks first. Browsers
 * show their own wording; a page can only ask, not refuse.
 *
 * Moving to another page inside the app needs no guard: the browser keeps a
 * request running across a client-side navigation, and its toast still shows
 * (the Toaster is in the root layout). Only an unload cancels it.
 */
export function useWarnBeforeUnload(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [active]);
}
