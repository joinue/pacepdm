/**
 * The API requests the search page makes, built in one place.
 *
 * The server page preloads `initialSearchRequests()` and the client view
 * fetches through the same functions, so the two cannot drift. A preload whose
 * URL differs from the fetched one is not reused: the request is made twice.
 */

import { LIFECYCLES_URL } from "@/lib/lifecycle-states";
import { isComplete, type PropertyCondition } from "@/lib/metadata-filters";

export const SAVED_SEARCHES_URL = "/api/saved-searches";
/** The workspace's custom fields, which the property filters offer. */
export const METADATA_FIELDS_URL = "/api/metadata-fields";

export interface SearchRequest {
  q: string;
  type?: string;
  category?: string;
  state?: string;
  /** Custom-property conditions; incomplete ones (no value yet) are left out. */
  props?: PropertyCondition[];
}

const completeProps = (props?: PropertyCondition[]) => (props ?? []).filter(isComplete);

/** Whether there is anything to search for. An all-blank query is not a search. */
export function isSearchable({ q, category, state, props }: SearchRequest): boolean {
  return Boolean(q.trim() || category || state || completeProps(props).length > 0);
}

export function searchRequestUrl({
  q,
  type = "all",
  category,
  state,
  props,
}: SearchRequest): string {
  const params = new URLSearchParams();
  if (q.trim()) params.set("q", q);
  if (type !== "all") params.set("type", type);
  if (category) params.set("category", category);
  if (state) params.set("state", state);
  const complete = completeProps(props);
  if (complete.length > 0) params.set("props", JSON.stringify(complete));
  return `/api/search?${params}`;
}

/**
 * What the view fetches the moment it mounts at `/search?q=…&type=…`: the
 * saved searches, the lifecycle states its State filter lists and the fields
 * its property filters offer always, and
 * the search itself when the link carries a query.
 */
export function initialSearchRequests(q: string, type: string): string[] {
  const urls = [SAVED_SEARCHES_URL, LIFECYCLES_URL, METADATA_FIELDS_URL];
  if (q && isSearchable({ q })) urls.push(searchRequestUrl({ q, type }));
  return urls;
}
