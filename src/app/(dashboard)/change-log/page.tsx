import { preloadFetches } from "@/lib/preload-fetches";
import { ChangeLogView } from "./change-log-view";
import { CHANGE_LOG_URL } from "./initial-requests";

export const metadata = { title: "Change Log" };

export default function ChangeLogPage() {
  preloadFetches([CHANGE_LOG_URL]);
  return <ChangeLogView />;
}
