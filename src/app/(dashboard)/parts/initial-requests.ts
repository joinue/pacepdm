/**
 * The API requests the parts page makes, built in one place.
 *
 * The server page preloads `initialPartsRequests()` and the client view fetches
 * through the same functions, so the two cannot drift. A preload whose URL
 * differs from the fetched one by a single character is not reused: the
 * request is simply made twice.
 */

/** Tenant settings the page reads on mount: part-number mode, cost source. */
export const PARTS_SETTINGS_URL = "/api/settings";

/** Parts per page of the library: the API's default, and each "Load more". */
export const PARTS_PAGE_SIZE = 200;

/**
 * `limit` is how many parts the view wants: a page more with each "Load
 * more". Left off at one page, so the first request is the plain URL the
 * server page preloads.
 */
export function partsListUrl({
  q = "",
  category = "all",
  state = "all",
  limit = PARTS_PAGE_SIZE,
}: { q?: string; category?: string; state?: string; limit?: number } = {}): string {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (category !== "all") params.set("category", category);
  if (state !== "all") params.set("state", state);
  if (limit !== PARTS_PAGE_SIZE) params.set("limit", String(limit));
  const qs = params.toString();
  return `/api/parts${qs ? `?${qs}` : ""}`;
}

/** What the view fetches the moment it mounts: the unfiltered list, and settings. */
export function initialPartsRequests(): string[] {
  return [partsListUrl(), PARTS_SETTINGS_URL];
}
