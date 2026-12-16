import { preloadFetches } from "@/lib/preload-fetches";
import { EcosView } from "../ecos-view";
import { ECOS_URL } from "../initial-requests";

/**
 * /ecos/[ecoId] — ECO detail page. Same list+detail view as `/ecos`,
 * with the route parameter as the initially-selected ECO. `params` is a
 * Promise in Next 16 App Router, so we await it before passing down.
 */
export default async function EcoDetailPage({ params }: { params: Promise<{ ecoId: string }> }) {
  preloadFetches([ECOS_URL]);
  const { ecoId } = await params;
  return <EcosView selectedEcoId={ecoId} />;
}
