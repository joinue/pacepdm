import { PageContainer } from "@/components/ui/page-container";
import { PageHeaderSkeleton } from "@/components/ui/page-skeleton";
import { ReleaseListSkeleton } from "./list-skeleton";

/** Header with its description and the search in the action slot, then the rows. */
export default function ReleasesLoading() {
  return (
    <PageContainer>
      <PageHeaderSkeleton actions="search" />
      <ReleaseListSkeleton />
    </PageContainer>
  );
}
