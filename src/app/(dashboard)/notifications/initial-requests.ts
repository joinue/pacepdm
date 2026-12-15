/**
 * The API requests the notifications page makes, built in one place.
 *
 * The server page preloads `initialNotificationsRequests()` and the client view
 * fetches through the same function, so the two cannot drift. A preload whose
 * URL differs from the fetched one is not reused: the request is made twice.
 */

export const NOTIFICATIONS_PAGE_SIZE = 50;

/** One page of notifications, older than `before` when a cursor is given. */
export function notificationsPageUrl(before: string | null = null): string {
  const qs = new URLSearchParams({ limit: String(NOTIFICATIONS_PAGE_SIZE) });
  if (before) qs.set("before", before);
  return `/api/notifications?${qs}`;
}

/** What the view fetches the moment it mounts: the newest page. */
export function initialNotificationsRequests(): string[] {
  return [notificationsPageUrl()];
}
