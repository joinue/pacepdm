import { PageContainer } from "@/components/ui/page-container";
import { PageHeaderSkeleton, ToolbarSkeleton } from "@/components/ui/page-skeleton";
import { SearchResultsSkeleton } from "./results-skeleton";

/**
 * Header with its description (Save search only appears after a search), the
 * search field with the Filters button, then results. A visit without `?q=`
 * lands on the "start searching" state instead; this route cannot see the
 * query, and most arrivals here come from the header search, which has one.
 */
export default function SearchLoading() {
  return (
    <PageContainer>
      <PageHeaderSkeleton />
      <ToolbarSkeleton filters={1} inline />
      <SearchResultsSkeleton />
    </PageContainer>
  );
}
