"use client";

import { useCallback, useEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";

/**
 * `/parts?partId=<id>` opens that part's detail. Search results, where-used
 * links and notifications all arrive this way.
 *
 * Two things this gets right that the inline version did not:
 *
 * - **A deep link opens its part once.** The address bar is cleared when the
 *   detail closes, but the URL update lands a render after the selection is
 *   dropped. In that render the old `?partId=` is still there and nothing is
 *   selected, which is exactly the condition for opening it, so the part the
 *   user had just closed opened again. Remembering which link has been acted
 *   on closes that window. The memory is dropped as soon as the param is gone,
 *   so the same link arriving again later still works.
 *
 * - **Clearing the param is not a navigation.** It is written with
 *   `window.history.replaceState`, which Next's router follows
 *   (`useSearchParams` updates), and not `router.replace`. This page is
 *   dynamic, so a router navigation to itself re-renders it on the server for
 *   props that did not change.
 */
export function usePartDeepLink({
  partIds,
  selectedPartId,
  onOpen,
}: {
  /** Ids in the loaded list. A link to a part that is not there is ignored. */
  partIds: readonly string[];
  selectedPartId: string | null;
  onOpen: (partId: string) => void;
}) {
  const linkedPartId = useSearchParams().get("partId");
  const acted = useRef<string | null>(null);

  useEffect(() => {
    if (!linkedPartId) {
      acted.current = null;
      return;
    }
    if (selectedPartId || acted.current === linkedPartId) return;
    if (!partIds.includes(linkedPartId)) return;
    acted.current = linkedPartId;
    onOpen(linkedPartId);
  }, [linkedPartId, partIds, selectedPartId, onOpen]);

  /**
   * Drop `?partId=`, so closing the detail and reloading does not reopen it.
   *
   * Whatever link is in the address bar at that moment is spent, including one
   * that arrived while a different part was open: closing a part must never
   * open another.
   */
  const clearDeepLink = useCallback(() => {
    acted.current = linkedPartId;
    window.history.replaceState(null, "", "/parts");
  }, [linkedPartId]);

  return { clearDeepLink };
}
