import { preloadFetches } from "@/lib/preload-fetches";
import { PartsView } from "./parts-view";
import { initialPartsRequests } from "./initial-requests";

/**
 * /parts — the parts library.
 *
 * A server component only so that it can start the list's first requests from
 * the document. The view fetches in a mount effect, which used to mean
 * nothing was asked for until its bundle had loaded and hydrated.
 */
export default function PartsPage() {
  preloadFetches(initialPartsRequests());
  return <PartsView />;
}
