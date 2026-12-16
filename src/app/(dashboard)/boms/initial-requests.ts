/**
 * The API requests the BOM view makes on mount, in one place.
 *
 * The layout and `[bomId]/page.tsx` preload these, and the client view and
 * its panels fetch the same strings, so the two cannot drift. A preload whose
 * URL differs from the fetched one is not reused: the request is made twice.
 */

/** Every current BOM, with the structure that builds the tree. */
export const BOMS_LIST_URL = "/api/boms";
/** Unread notifications per BOM, for the row badges. */
export const BOM_UNREAD_URL = "/api/notifications/counts-by-ref?prefix=/boms/";
export const bomItemsUrl = (bomId: string) => `/api/boms/${bomId}/items`;
export const bomBaselinesUrl = (bomId: string) => `/api/boms/${bomId}/baselines`;
export const bomRevisionsUrl = (bomId: string) => `/api/boms/${bomId}/revisions`;

/** What the view fetches on any BOM page: the list and its badges. */
export function initialBomListRequests(): string[] {
  return [BOMS_LIST_URL, BOM_UNREAD_URL];
}

/** What opening one BOM fetches at once, beside the list. */
export function initialBomRequests(bomId: string): string[] {
  return [bomItemsUrl(bomId), bomBaselinesUrl(bomId), bomRevisionsUrl(bomId)];
}

/** The selected BOM, read from a `/boms/<id>` pathname; null on `/boms`. */
export function selectedBomIdFrom(pathname: string | null): string | null {
  const match = pathname?.match(/^\/boms\/([^/]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}
