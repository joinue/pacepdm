/**
 * The API requests the search page makes, built in one place.
 *
 * The server page preloads `initialSearchRequests()` and the client view
 * fetches through the same functions, so the two cannot drift. A preload whose
 * URL differs from the fetched one is not reused: the request is made twice.
 */

import { LIFECYCLES_URL } from "@/lib/lifecycle-states";

export const SAVED_SEARCHES_URL = "/api/saved-searches";

export interface SearchRequest {
  q: string;
  type?: string;
  category?: string;
  state?: string;
}

/** Whether there is anything to search for. An all-blank query is not a search. */
export function isSearchable({ q, category, state }: SearchRequest): boolean {
  return Boolean(q.trim() || category || state);
}

export function searchRequestUrl({ q, type = "all", category, state }: SearchRequest): string {
  const params = new URLSearchParams();
  if (q.trim()) params.set("q", q);
  if (type !== "all") params.set("type", type);
  if (category) params.set("category", category);
  if (state) params.set("state", state);
  return `/api/search?${params}`;
}

/**
 * What the view fetches the moment it mounts at `/search?q=…&type=…`: the
 * saved searches and the lifecycle states its State filter lists always, and
 * the search itself when the link carries a query.
 */
export function initialSearchRequests(q: string, type: string): string[] {
  const urls = [SAVED_SEARCHES_URL, LIFECYCLES_URL];
  if (q && isSearchable({ q })) urls.push(searchRequestUrl({ q, type }));
  return urls;
}
