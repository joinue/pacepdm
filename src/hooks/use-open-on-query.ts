"use client";

import { useEffect, useRef } from "react";

/**
 * Open something once when the page is reached with `?<param>=1`, then take
 * the parameter out of the address.
 *
 * It is how a link elsewhere (the getting-started checklist) opens a page's
 * action instead of leaving the person on a list to find the button:
 * `/parts?new=1` opens the New Part dialog. The parameter is removed so a
 * reload or the back button does not open it again.
 *
 * Read from `window.location`, not `useSearchParams`, so a page does not have
 * to sit under a Suspense boundary for this.
 */
export function useOpenOnQuery(param: string, open: () => void): void {
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  }, [open]);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get(param) !== "1") return;
    url.searchParams.delete(param);
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    // After this effect, as elsewhere in the app, so the dialog's own state
    // is not set during the commit that mounted the page.
    queueMicrotask(() => openRef.current());
  }, [param]);
}
