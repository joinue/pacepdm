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

/**
 * ECOs waiting for a decision the signed-in user makes on the ECO itself: a
 * workspace with no ECO approval workflow has no approval request for them.
 */
export const ECOS_AWAITING_DECISION_URL = "/api/ecos/awaiting-decision";

/** What the view fetches the moment it mounts: both tabs' lists. */
export function initialApprovalsRequests(): string[] {
  return [PENDING_APPROVALS_URL, MY_REQUESTS_URL, ECOS_AWAITING_DECISION_URL];
}
