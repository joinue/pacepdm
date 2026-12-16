/**
 * The URL `EcosView` fetches on mount. The ECO layout preloads it from the
 * document, and the preload only pairs with the view's request when the two
 * strings are identical — so both import it from here.
 */
export const ECOS_URL = "/api/ecos";

/** The selected ECO, read from an `/ecos/<id>` pathname; null on `/ecos`. */
export function selectedEcoIdFrom(pathname: string | null): string | null {
  const match = pathname?.match(/^\/ecos\/([^/]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}
