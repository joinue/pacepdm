import { useCallback, useState } from "react";

/**
 * How many pages of a list the view has loaded, keyed to what the list is
 * of. "Load more" adds a page; any change of key (a new search or filter,
 * including clearing one) starts again at one page.
 *
 * The reset happens during render, React's pattern for adjusting state when
 * an input changes: an effect would render the stale count first and fetch
 * the wrong page size once.
 */
export function useLoadedPages(key: string): { pages: number; loadMore: () => void } {
  const [loaded, setLoaded] = useState({ key, pages: 1 });
  if (loaded.key !== key) setLoaded({ key, pages: 1 });
  const pages = loaded.key === key ? loaded.pages : 1;
  const loadMore = useCallback(() => setLoaded({ key, pages: pages + 1 }), [key, pages]);
  return { pages, loadMore };
}
