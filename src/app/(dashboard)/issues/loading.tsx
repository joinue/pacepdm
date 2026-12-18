import { PageContainer } from "@/components/ui/page-container";
import { DataToolbarSkeleton, PageHeaderSkeleton } from "@/components/ui/page-skeleton";
import { Skeleton } from "@/components/ui/skeleton";
import { IssueListSkeleton } from "./components/issue-list-skeleton";

/**
 * The list's own column: the header with its description and the Report
 * button, the search, the row of five tabs (a menu on a phone), then the
 * issues as flat divided rows.
 */
export default function IssuesLoading() {
  return (
    <PageContainer width="medium" className="mx-auto">
      <PageHeaderSkeleton actions={1} />
      <DataToolbarSkeleton />
      <Skeleton className="hidden h-8 w-full rounded-control sm:block" />
      <Skeleton className="h-8 w-56 max-w-full rounded-control sm:hidden" />
      <IssueListSkeleton rows={6} />
    </PageContainer>
  );
}
