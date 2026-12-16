import { preloadFetches } from "@/lib/preload-fetches";
import { ShareLinksView } from "./share-links-view";
import { initialShareLinkRequests } from "./initial-requests";

/**
 * /admin/share-links — every share link in the workspace.
 *
 * The layout gates it on "Manage settings". The first page of links is
 * requested from the document, before the view's bundle has loaded.
 */
export default function ShareLinksPage() {
  preloadFetches(initialShareLinkRequests());
  return <ShareLinksView />;
}
