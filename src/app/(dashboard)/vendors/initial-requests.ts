/**
 * The API requests the vendors page makes, built in one place.
 *
 * The server page preloads `initialVendorsRequests()` and the client view
 * fetches through the same function, so the two cannot drift. A preload whose
 * URL differs from the fetched one is not reused: the request is made twice.
 */

export function vendorsListUrl(q: string = ""): string {
  return `/api/vendors?withCounts=1${q ? `&q=${encodeURIComponent(q)}` : ""}`;
}

/** What the view fetches the moment it mounts: every vendor, with part counts. */
export function initialVendorsRequests(): string[] {
  return [vendorsListUrl()];
}
