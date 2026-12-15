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

export function partsListUrl({
  q = "",
  category = "all",
  state = "all",
}: { q?: string; category?: string; state?: string } = {}): string {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (category !== "all") params.set("category", category);
  if (state !== "all") params.set("state", state);
  const qs = params.toString();
  return `/api/parts${qs ? `?${qs}` : ""}`;
}

/** What the view fetches the moment it mounts: the unfiltered list, and settings. */
export function initialPartsRequests(): string[] {
  return [partsListUrl(), PARTS_SETTINGS_URL];
}
