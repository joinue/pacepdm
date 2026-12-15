import { preloadFetches } from "@/lib/preload-fetches";
import { SearchView } from "./search-view";
import { initialSearchRequests } from "./initial-requests";

type PageSearchParams = Record<string, string | string[] | undefined>;

/** A repeated parameter counts once, as `URLSearchParams.get` reads it in the view. */
function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

/**
 * /search — search across files, parts, BOMs, ECOs and folders.
 *
 * A server component only so that it can start the first requests from the
 * document: the saved searches, and the search itself when the link carries
 * `?q=`. The view fetches in a mount effect, which used to mean nothing was
 * asked for until its bundle had loaded and hydrated.
 *
 * Typing in the view rewrites `?q=` with `history.replaceState`, which does
 * not come back here, so these run once per arrival and not per keystroke.
 */
export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<PageSearchParams>;
}) {
  const params = await searchParams;
  preloadFetches(initialSearchRequests(first(params.q), first(params.type) || "all"));
  return <SearchView />;
}
