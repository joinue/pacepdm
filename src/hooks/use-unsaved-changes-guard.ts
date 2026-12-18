"use client";

import { useEffect } from "react";
import { useWarnBeforeUnload } from "@/hooks/use-warn-before-unload";

export const UNSAVED_CHANGES_PROMPT = "You have unsaved changes. Leave this page and lose them?";

/**
 * While `active`, leaving the page asks first: closing or reloading the tab
 * (the browser's own prompt), and following a link to another page of the
 * app (ours). Answering no keeps the person where they are, edits intact.
 *
 * The link check listens on the document in the capture phase, so it runs
 * before Next's `<Link>` handler and can stop the navigation outright. A link
 * that opens a new tab, downloads, or only moves within the page is let
 * through: none of them lose what is typed here.
 *
 * The browser's back button is not caught: the App Router gives no way to
 * refuse it. The vault's file panel, which must, uses its own leave guard.
 */
export function useUnsavedChangesGuard(active: boolean, message = UNSAVED_CHANGES_PROMPT) {
  useWarnBeforeUnload(active);

  useEffect(() => {
    if (!active) return;
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement)) return;
      if (link.target && link.target !== "_self") return;
      if (link.hasAttribute("download")) return;
      const to = new URL(link.href, window.location.href);
      const here = window.location;
      if (to.origin === here.origin && to.pathname === here.pathname && to.search === here.search) {
        return;
      }
      if (window.confirm(message)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [active, message]);
}
