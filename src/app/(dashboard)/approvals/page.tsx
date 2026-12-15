import { preloadFetches } from "@/lib/preload-fetches";
import { ApprovalsView } from "./approvals-view";
import { initialApprovalsRequests } from "./initial-requests";

/**
 * /approvals — decisions waiting on you, and the requests you raised.
 *
 * A server component only so that it can start both lists' requests from the
 * document. The view fetches in a mount effect, which used to mean nothing was
 * asked for until its bundle had loaded and hydrated.
 */
export default function ApprovalsPage() {
  preloadFetches(initialApprovalsRequests());
  return <ApprovalsView />;
}
