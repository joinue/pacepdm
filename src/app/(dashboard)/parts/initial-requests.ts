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

/** The library's default order: by part number, A to Z. */
export const PARTS_DEFAULT_SORT = { key: "partNumber", dir: "asc" } as const;

/**
 * `limit` is how many parts the view wants: a page more with each "Load
 * more". Left off at one page, and the sort left off at the default, so the
 * first request is the plain URL the server page preloads.
 */
export function partsListUrl({
  q = "",
  category = "all",
  state = "all",
  limit = PARTS_PAGE_SIZE,
  sort = PARTS_DEFAULT_SORT.key,
  dir = PARTS_DEFAULT_SORT.dir,
}: {
  q?: string;
  category?: string;
  state?: string;
  limit?: number;
  sort?: string;
  dir?: "asc" | "desc";
} = {}): string {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (category !== "all") params.set("category", category);
  if (state !== "all") params.set("state", state);
  if (sort !== PARTS_DEFAULT_SORT.key || dir !== PARTS_DEFAULT_SORT.dir) {
    params.set("sort", sort);
    params.set("dir", dir);
  }
  if (limit !== PARTS_PAGE_SIZE) params.set("limit", String(limit));
  const qs = params.toString();
  return `/api/parts${qs ? `?${qs}` : ""}`;
}

/**
 * How many parts each state filter holds, under the same search and
 * category as the list. The state filter is left out on purpose: the counts
 * are what each choice of it would show.
 */
export function partsCountsUrl({
  q = "",
  category = "all",
}: { q?: string; category?: string } = {}) {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (category !== "all") params.set("category", category);
  const qs = params.toString();
  return `/api/parts/counts${qs ? `?${qs}` : ""}`;
}

/** What the view fetches the moment it mounts: the unfiltered list, its counts, and settings. */
export function initialPartsRequests(): string[] {
  return [partsListUrl(), partsCountsUrl(), PARTS_SETTINGS_URL];
}

export const partUrl = (partId: string) => `/api/parts/${partId}`;
export const partWhereUsedUrl = (partId: string) => `/api/parts/${partId}/where-used`;

/** What opening one part fetches: the part, and where it is used. Prefetched on hover. */
export function partDetailRequests(partId: string): string[] {
  return [partUrl(partId), partWhereUsedUrl(partId)];
}
