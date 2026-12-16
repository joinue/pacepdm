/**
 * The API requests the share links page makes, built in one place: the
 * server page preloads `initialShareLinkRequests()` and the client view
 * fetches through the same function, so the two cannot drift.
 */

export type ShareLinkState = "active" | "ended";

/** A page of the workspace's links. `before` is the previous page's cursor. */
export function shareLinksUrl(state: ShareLinkState = "active", before?: string | null): string {
  const params = new URLSearchParams();
  if (state !== "active") params.set("state", state);
  if (before) params.set("before", before);
  const qs = params.toString();
  return `/api/share-tokens/all${qs ? `?${qs}` : ""}`;
}

/** What the view fetches the moment it mounts: the links that still work. */
export function initialShareLinkRequests(): string[] {
  return [shareLinksUrl()];
}
