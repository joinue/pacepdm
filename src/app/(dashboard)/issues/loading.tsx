import { PageContainer } from "@/components/ui/page-container";
import { PageHeaderSkeleton } from "@/components/ui/page-skeleton";
import { Skeleton } from "@/components/ui/skeleton";
import { IssueListSkeleton } from "./components/issue-list-skeleton";

/**
 * The list's own column: the header with its description and the Report
 * button, the row of five tabs, then the issues as flat divided rows.
 */
export default function IssuesLoading() {
  return (
    <PageContainer width="medium" className="mx-auto">
      <PageHeaderSkeleton actions={1} />
      <Skeleton className="h-8 w-full rounded-control" />
      <IssueListSkeleton rows={6} />
    </PageContainer>
  );
}
