"use client";

import { useFetch } from "@/hooks/use-fetch";
import type { HelpSearchDoc } from "@/lib/help/types";
import { HELP_SEARCH_INDEX_URL } from "@/lib/help/urls";

/**
 * The help center's search index, fetched once `wanted` turns true (a field
 * took focus, the palette opened). A static file, so the browser's cache
 * answers every read after the first.
 */
export function useHelpIndex(wanted: boolean) {
  return useFetch<HelpSearchDoc[]>(HELP_SEARCH_INDEX_URL, { enabled: wanted });
}
