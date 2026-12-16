import { PageContainer } from "@/components/ui/page-container";
import { ListRowsSkeleton, PageHeaderSkeleton } from "@/components/ui/page-skeleton";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * The list's own column: the header with its description and the Report
 * button, the row of five tabs, then the issues as divided rows.
 */
export default function IssuesLoading() {
  return (
    <PageContainer width="medium" className="mx-auto">
      <PageHeaderSkeleton actions={1} />
      <Skeleton className="h-8 w-full rounded-control" />
      <ListRowsSkeleton rows={6} />
    </PageContainer>
  );
}
