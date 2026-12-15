import { preloadFetches } from "@/lib/preload-fetches";
import { NotificationsView } from "./notifications-view";
import { initialNotificationsRequests } from "./initial-requests";

/**
 * /notifications — everything the signed-in user has been told.
 *
 * A server component only so that it can start the first page's request from
 * the document. The view fetches in a mount effect, which used to mean
 * nothing was asked for until its bundle had loaded and hydrated.
 */
export default function NotificationsPage() {
  preloadFetches(initialNotificationsRequests());
  return <NotificationsView />;
}
