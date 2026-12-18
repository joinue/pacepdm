/**
 * The URL `EcosView` fetches on mount. The ECO layout preloads it from the
 * document, and the preload only pairs with the view's request when the two
 * strings are identical — so both import it from here.
 */
export const ECOS_URL = "/api/ecos";

export const ecoItemsUrl = (ecoId: string) => `/api/ecos/${ecoId}/items`;
export const ecoApprovalUrl = (ecoId: string) => `/api/ecos/${ecoId}/approval`;
export const ecoReleaseUrl = (ecoId: string) => `/api/ecos/${ecoId}/release`;

/**
 * What opening one ECO fetches at once, beside the list. `[ecoId]/page.tsx`
 * preloads these, and the list prefetches them when the pointer rests on a row.
 */
export function initialEcoRequests(ecoId: string): string[] {
  return [ecoItemsUrl(ecoId), ecoApprovalUrl(ecoId), ecoReleaseUrl(ecoId)];
}

/** The selected ECO, read from an `/ecos/<id>` pathname; null on `/ecos`. */
export function selectedEcoIdFrom(pathname: string | null): string | null {
  const match = pathname?.match(/^\/ecos\/([^/]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}
