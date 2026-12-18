"use client";

import { useEffect, useSyncExternalStore } from "react";

/**
 * The record a page has open in a panel, for the header's trail. A part opened
 * on /parts keeps the address at /parts, so the header cannot read it from
 * the path: the page says it here instead, and the trail reads
 * "Parts > PRT-0042". `close` is what the crumb above it does when clicked,
 * so "Parts" leads back to the list rather than to the page already showing.
 */
export type RecordCrumb = { label: string; close: () => void };

let current: RecordCrumb | null = null;
const listeners = new Set<() => void>();

function set(next: RecordCrumb | null) {
  current = next;
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The header's side: the record crumb, or null when none is open. */
export function useRecordCrumbValue(): RecordCrumb | null {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => null
  );
}

/**
 * The page's side: name the open record, or pass a null label when none is.
 * Cleared when the page unmounts, so it never follows the person elsewhere.
 */
export function useRecordCrumb(label: string | null | undefined, close: () => void) {
  useEffect(() => {
    if (!label) return;
    const crumb = { label, close };
    set(crumb);
    return () => {
      if (current === crumb) set(null);
    };
  }, [label, close]);
}
