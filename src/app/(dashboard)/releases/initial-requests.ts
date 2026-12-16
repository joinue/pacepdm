/**
 * The URL `ReleasesView` fetches on mount, before anything is searched. The
 * page preloads it from the document, and the preload only pairs with the
 * hook's request when the two strings are identical.
 */
export const RELEASES_URL = "/api/releases";
