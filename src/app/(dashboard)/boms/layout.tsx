import { preloadFetches } from "@/lib/preload-fetches";
import { BomsView } from "./boms-view";
import { initialBomListRequests } from "./initial-requests";

/**
 * The BOM view lives in the layout, not in the two pages, so it stays mounted
 * across every move between `/boms` and `/boms/<id>`. With it in the pages,
 * each was a different component tree: opening a BOM threw away the list on
 * screen, refetched it, and collapsed the tree. Picking a BOM in the view now
 * writes the URL with `history.pushState` and costs one items request; a
 * router navigation from elsewhere (global search, a part's where-used, a
 * revision link) still lands here without remounting.
 *
 * The list is wanted on every visit, so it is preloaded here; what a given
 * BOM needs is preloaded by `[bomId]/page.tsx`.
 */
export default function BomsLayout({ children }: { children: React.ReactNode }) {
  preloadFetches(initialBomListRequests());
  return (
    <>
      <BomsView />
      {children}
    </>
  );
}
