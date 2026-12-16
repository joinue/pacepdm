"use client";

import { useSyncExternalStore } from "react";

const subscribeNever = () => () => {};

/**
 * Whether to name the ⌘ key or Ctrl in a shortcut hint. The server render
 * says ⌘, and a Windows or Linux browser corrects it right after hydration
 * without a mismatch (`useSyncExternalStore`'s server snapshot).
 */
export function useIsMac(): boolean {
  return useSyncExternalStore(
    subscribeNever,
    () => /Mac|iPhone|iPad/.test(navigator.userAgent),
    () => true
  );
}
