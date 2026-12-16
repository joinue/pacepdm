import { preloadFetches } from "@/lib/preload-fetches";
import { EcosView } from "./ecos-view";
import { ECOS_URL } from "./initial-requests";

/**
 * The ECO view lives in the layout, not in the two pages, so it stays mounted
 * across every move between `/ecos` and `/ecos/<id>`. With it in the pages,
 * opening an ECO was a router navigation to a different component tree: the
 * list on screen went back to the route skeleton, was fetched again from
 * scratch, and only then did the detail pane appear. Picking an ECO now writes
 * the URL with `history.pushState` (see `EcosView`), the same way the BOM page
 * does; a link from elsewhere still lands here without remounting.
 */
export default function EcosLayout({ children }: { children: React.ReactNode }) {
  preloadFetches([ECOS_URL]);
  return (
    <>
      <EcosView />
      {children}
    </>
  );
}
