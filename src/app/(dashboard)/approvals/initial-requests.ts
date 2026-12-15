/**
 * The API requests the approvals page makes on mount, in one place.
 *
 * The server page preloads `initialApprovalsRequests()` and the client view
 * fetches the same constants, so the two cannot drift. A preload whose URL
 * differs from the fetched one is not reused: the request is made twice.
 */

/** Decisions waiting on the signed-in user. */
export const PENDING_APPROVALS_URL = "/api/approvals";
/** Requests the signed-in user raised. */
export const MY_REQUESTS_URL = "/api/approvals/requests";

/** What the view fetches the moment it mounts: both tabs' lists. */
export function initialApprovalsRequests(): string[] {
  return [PENDING_APPROVALS_URL, MY_REQUESTS_URL];
}
