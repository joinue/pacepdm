"use client";

import { useEffect, useRef, type RefObject } from "react";
import { usePathname } from "next/navigation";

/**
 * The page-arrival motion of the iOS layer (see src/app/ios.css):
 *
 *   - `data-page-enter` on the page wrapper: it fades up on each navigation.
 *   - `data-routing` on the panel while the page first arrives: its cards
 *     rise in one after another. The window closes once the page has settled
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

    // Restart the entrance: remove, force a style flush, add back.
    page.removeAttribute("data-page-enter");
    void page.offsetWidth;
    page.setAttribute("data-page-enter", "");
    const onEnd = (e: AnimationEvent) => {
      if (e.target === page) page.removeAttribute("data-page-enter");
    };
    page.addEventListener("animationend", onEnd);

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
      page.removeEventListener("animationend", onEnd);
      end();
    };
  }, [pathname, panelRef, pageRef]);
}
