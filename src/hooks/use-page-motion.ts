"use client";

import { useEffect, useRef, type RefObject } from "react";
import { usePathname } from "next/navigation";

/**
 * The page-arrival motion of the iOS layer (see src/app/ios.css):
 * `data-routing` on the panel while the page first arrives, so its real cards
 * rise in one after another. The page wrapper itself does not animate: it
 * used to fade up with the loading skeleton inside it, and then the cards
 * rose again when the data landed, so every page arrived twice. A skeleton
 * now appears at once and only the content moves.
 *
 * The window closes once the page has settled
 *     (no DOM changes for 900ms, at most 6s), so a filter change or a refetch
 *     later on never replays it.
 *
 * Keyed on the pathname, so a query-string change (a vault folder, a filter
 * written with replaceState) is not a new page. Does nothing under
 * prefers-reduced-motion.
 */
export function usePageMotion(
  panelRef: RefObject<HTMLElement | null>,
  pageRef: RefObject<HTMLElement | null>
) {
  const pathname = usePathname();
  const timers = useRef<{ settle?: number; cap?: number }>({});

  useEffect(() => {
    const panel = panelRef.current;
    const page = pageRef.current;
    if (!panel || !page) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    panel.setAttribute("data-routing", "");
    const t = timers.current;
    const end = () => {
      panel.removeAttribute("data-routing");
      observer.disconnect();
      window.clearTimeout(t.settle);
      window.clearTimeout(t.cap);
    };
    const scheduleEnd = () => {
      window.clearTimeout(t.settle);
      t.settle = window.setTimeout(end, 900);
    };
    const observer = new MutationObserver(scheduleEnd);
    observer.observe(page, { childList: true, subtree: true });
    t.cap = window.setTimeout(end, 6000);
    scheduleEnd();

    return () => {
      end();
    };
  }, [pathname, panelRef, pageRef]);
}
