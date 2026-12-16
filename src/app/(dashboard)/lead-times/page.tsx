import { requireWorkspaceSection } from "@/lib/workspace-sections-server";
import { preloadFetches } from "@/lib/preload-fetches";
import { LeadTimesView } from "./lead-times-view";
import { LEAD_TIMES_URL } from "./initial-requests";

export const metadata = { title: "Lead Times" };

export default async function LeadTimesPage() {
  await requireWorkspaceSection("leadTimes");
  preloadFetches([LEAD_TIMES_URL]);
  return <LeadTimesView />;
}
