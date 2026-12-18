/**
 * Responses started on hover intent, waiting for the click.
 *
 * Resting the pointer on a row starts the requests that opening it makes
 * (`prefetchJson` in `api-client.ts`), so the click renders from a response
 * already on its way. `useFetch` takes a prefetched response the first time
 * it fetches a URL; a view that loads by hand calls `fetchAhead` where it
 * opens a record.
 *
 * Entries are taken once and expire quickly, so nothing is shown long after
 * it was fetched. Every write made through `fetchJson` or `uploadFile`, and
 * every realtime change (`useRealtimeTable`), drops them all: a change to one
 * record can change what another one shows.
 *
 * No imports, so that tests which mock `api-client` do not take this with it.
 * The vault keeps its own cache of the same shape for folder listings, which
 * are assembled from more than one request.
 */

/** How long a prefetched response may wait for its click. */
export const PREFETCH_TTL_MS = 15_000;
const PREFETCH_LIMIT = 32;
const prefetched = new Map<string, { at: number; response: Promise<unknown> }>();

/** Start `load` for `url` unless a fresh response for it is already held. */
export function rememberPrefetch(url: string, load: () => Promise<unknown>): void {
  const existing = prefetched.get(url);
  if (existing && Date.now() - existing.at < PREFETCH_TTL_MS) return;
  if (prefetched.size >= PREFETCH_LIMIT) {
    const oldest = prefetched.keys().next().value;
    if (oldest !== undefined) prefetched.delete(oldest);
  }
  const entry = { at: Date.now(), response: load() };
  prefetched.set(url, entry);
  // A failed prefetch is not something the person did, so nothing is shown
  // for it here. Whoever takes it reports the failure as their own. A 4xx is
  // kept, because asking again gets the same answer (an ECO with no release
  // is a 404); anything else is dropped so the click asks again.
  entry.response.catch((err: unknown) => {
    const status = (err as { status?: unknown } | null)?.status;
    const settled = typeof status === "number" && status >= 400 && status < 500;
    if (!settled && prefetched.get(url) === entry) prefetched.delete(url);
  });
}

/** A fresh prefetched response for `url`, if there is one. One use per entry. */
export function takePrefetched<T>(url: string): Promise<T> | null {
  const entry = prefetched.get(url);
  if (!entry) return null;
  prefetched.delete(url);
  return Date.now() - entry.at < PREFETCH_TTL_MS ? (entry.response as Promise<T>) : null;
}

export function clearPrefetched(): void {
  prefetched.clear();
}
