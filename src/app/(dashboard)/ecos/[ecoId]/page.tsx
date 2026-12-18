import { preloadFetches } from "@/lib/preload-fetches";
import { initialEcoRequests } from "../initial-requests";

/**
 * /ecos/[ecoId] — the view is in `../layout.tsx`, which reads the selected ECO
 * from the pathname. This page only starts the selected ECO's requests from
 * the document, so they are on the way while the client bundle loads instead
 * of after it mounts.
 */
export default async function EcoDetailPage({ params }: { params: Promise<{ ecoId: string }> }) {
  const { ecoId } = await params;
  preloadFetches(initialEcoRequests(ecoId));
  return null;
}
