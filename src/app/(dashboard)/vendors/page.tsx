import { preloadFetches } from "@/lib/preload-fetches";
import { VendorsView } from "./vendors-view";
import { initialVendorsRequests } from "./initial-requests";

/**
 * /vendors — the vendor list.
 *
 * A server component only so that it can start the list's first request from
 * the document. The view fetches in a mount effect, which used to mean
 * nothing was asked for until its bundle had loaded and hydrated.
 */
export default function VendorsPage() {
  preloadFetches(initialVendorsRequests());
  return <VendorsView />;
}
