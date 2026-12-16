import { preloadFetches } from "@/lib/preload-fetches";
import { initialBomRequests } from "../initial-requests";

/**
 * /boms/[bomId] — the view itself is in `../layout.tsx`, which reads the
 * selected BOM from the pathname. This page only starts the selected BOM's
 * requests from the document, so they are on the way while the client
 * bundle loads instead of after it mounts.
 */
export default async function BomDetailPage({ params }: { params: Promise<{ bomId: string }> }) {
  const { bomId } = await params;
  preloadFetches(initialBomRequests(bomId));
  return null;
}
