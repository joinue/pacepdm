import { PageContainer } from "@/components/ui/page-container";
import { ListRowsSkeleton, PageHeaderSkeleton } from "@/components/ui/page-skeleton";

/** Header with its description, then the two lists: articles and searches. */
export default function OperatorHelpLoading() {
  return (
    <PageContainer width="medium">
      <PageHeaderSkeleton />
      <ListRowsSkeleton rows={6} />
      <ListRowsSkeleton rows={4} />
    </PageContainer>
  );
}
