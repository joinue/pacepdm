import { preloadFetches } from "@/lib/preload-fetches";
import { LeadTimesView } from "./lead-times-view";
import { LEAD_TIMES_URL } from "./initial-requests";

export const metadata = { title: "Equipment Lead Times" };

export default function LeadTimesPage() {
  preloadFetches([LEAD_TIMES_URL]);
  return <LeadTimesView />;
}
