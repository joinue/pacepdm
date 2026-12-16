import { PageContainer } from "@/components/ui/page-container";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeaderSkeleton } from "@/components/ui/page-skeleton";
import { ChangeLogFeedSkeleton } from "./feed-skeleton";
import { ComposerSkeleton } from "./composer-skeleton";

/**
 * Header with its description and no actions, the composer for those who can
 * post, the category select, then the feed.
 */
export default function ChangeLogLoading() {
  return (
    <PageContainer>
      <PageHeaderSkeleton />
      <ComposerSkeleton />
      <Skeleton className="h-8 w-48 rounded-control" />
      <ChangeLogFeedSkeleton />
    </PageContainer>
  );
}
