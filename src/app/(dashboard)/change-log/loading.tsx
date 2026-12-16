import { PageContainer } from "@/components/ui/page-container";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeaderSkeleton } from "@/components/ui/page-skeleton";
import { ChangeLogFeedSkeleton } from "./feed-skeleton";

/**
 * Header with its description and no actions, the category select, then the
 * feed. The composer card is left out: only posters see it, and most readers
 * of this page are the people it is written for.
 */
export default function ChangeLogLoading() {
  return (
    <PageContainer>
      <PageHeaderSkeleton />
      <Skeleton className="h-8 w-48 rounded-control" />
      <ChangeLogFeedSkeleton />
    </PageContainer>
  );
}
