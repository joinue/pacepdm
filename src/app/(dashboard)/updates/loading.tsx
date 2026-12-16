import { PageContainer } from "@/components/ui/page-container";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeaderSkeleton } from "@/components/ui/page-skeleton";
import { ChangeLogFeedSkeleton } from "./feed-skeleton";
import { ComposerSkeleton } from "./composer-skeleton";

/**
 * The feed's own column: the header with its description and no actions, the
 * composer for those who can post, the row of category tabs, then the posts.
 */
export default function ChangeLogLoading() {
  return (
    <PageContainer width="narrow" className="mx-auto">
      <PageHeaderSkeleton />
      <ComposerSkeleton />
      <Skeleton className="h-8 w-full rounded-control" />
      <ChangeLogFeedSkeleton />
    </PageContainer>
  );
}
