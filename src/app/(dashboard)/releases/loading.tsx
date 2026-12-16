import { PageContainer } from "@/components/ui/page-container";
import { DataToolbarSkeleton, PageHeaderSkeleton } from "@/components/ui/page-skeleton";
import { ReleaseListSkeleton } from "./list-skeleton";

/** Header with its description, the search, then the flat table. */
export default function ReleasesLoading() {
  return (
    <PageContainer>
      <PageHeaderSkeleton />
      <DataToolbarSkeleton />
      <ReleaseListSkeleton />
    </PageContainer>
  );
}
