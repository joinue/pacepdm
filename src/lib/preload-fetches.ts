import { preload } from "react-dom";

/**
 * Start a page's first API requests from the document itself.
 *
 * A client component fetches in a mount effect, which runs only after its
 * bundle has loaded and hydrated. Called from the server `page.tsx`, this
 * emits a preload hint per URL, so the browser has each request on its way
 * while that happens, and the effect's identical `fetch` is paired with the
 * response already arriving.
 *
 * Two details decide whether the pairing happens at all:
 *
 *   - **The URL must match the fetched one character for character.** Build
 *     both from the same function: each page keeps its list in an
 *     `initial-requests.ts` that the page and its client view both import.
 *   - **`crossOrigin` must be set.** `fetch()` runs in CORS mode, and a preload
 *     without it is a different request that the browser will not reuse. It
 *     would then be fetched twice.
 *
 * See docs/decisions/perceived-performance.md, §7.
 */
export function preloadFetches(urls: readonly string[]): void {
  for (const url of urls) {
    preload(url, { as: "fetch", crossOrigin: "anonymous" });
  }
}
