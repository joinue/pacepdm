"use client";

import { useCallback, useEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";

/**
 * `/parts?partId=<id>` opens that part's detail. Search results, where-used
 * links and notifications all arrive this way.
 *
 * - **It opens whatever the list holds.** The detail is fetched by id, so the
 *   link does not wait for the part to be in the loaded list. It used to, and
 *   the list loads 200 at a time by part number, so a search result for a
 *   part past the first page landed on the list with nothing open.
 *
 * - **A link is followed even with another part open.** A link only arrives
 *   because someone clicked it (a search result, a notification), so it
 *   switches to the part it names. The detail panel holds no unsaved edits:
 *   editing happens in a dialog of its own.
 *
 * - **A link opens its part once.** The address bar is cleared when the
 *   detail closes, but the URL update lands a render after the selection is
 *   dropped. In that render the old `?partId=` is still there, and the part
 *   the user had just closed opened again. Remembering which link has been
 *   acted on closes that window; the memory is dropped once the param is
 *   gone, so the same link arriving again later still works.
 *
 * - **A part that cannot be opened clears the link.** `onOpen` resolves
 *   `false` when the read failed (it shows the server's message); the param
 *   goes, so a reload does not repeat the error.
 *
 * - **Clearing the param is not a navigation.** It is written with
 *   `window.history.replaceState`, which Next's router follows
 *   (`useSearchParams` updates), and not `router.replace`. This page is
 *   dynamic, so a router navigation to itself re-renders it on the server for
 *   props that did not change.
 */
export function usePartDeepLink({
  selectedPartId,
  onOpen,
}: {
  selectedPartId: string | null;
  /** Open the part. Resolves `false` when it could not be read. */
  onOpen: (partId: string) => Promise<boolean | void> | void;
}) {
  const linkedPartId = useSearchParams().get("partId");
  const acted = useRef<string | null>(null);

  // A spent link stays in the address bar while the user moves to another
  // part from the list. Clear it then, or the same link clicked again (the
  // URL would not change) could not bring them back. Declared before the
  // effect that opens a link, so a link arriving does not look spent.
  useEffect(() => {
    if (
      linkedPartId &&
      acted.current === linkedPartId &&
      selectedPartId &&
      selectedPartId !== linkedPartId
    ) {
      window.history.replaceState(null, "", "/parts");
    }
  }, [linkedPartId, selectedPartId]);

  useEffect(() => {
    if (!linkedPartId) {
      acted.current = null;
      return;
    }
    if (acted.current === linkedPartId) return;
    acted.current = linkedPartId;
    if (selectedPartId === linkedPartId) return;
    void Promise.resolve(onOpen(linkedPartId)).then((ok) => {
      if (ok === false) window.history.replaceState(null, "", "/parts");
    });
  }, [linkedPartId, selectedPartId, onOpen]);

  /**
   * Drop `?partId=`, so closing the detail and reloading does not reopen it.
   * Whatever link is in the address bar at that moment is spent.
   */
  const clearDeepLink = useCallback(() => {
    acted.current = linkedPartId;
    window.history.replaceState(null, "", "/parts");
  }, [linkedPartId]);

  return { clearDeepLink };
}
