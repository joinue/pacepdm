import { PageContainer } from "@/components/ui/page-container";
import { CardStackSkeleton, PageHeaderSkeleton, TabsSkeleton } from "@/components/ui/page-skeleton";

/** Header, the Open / Closed / All tabs, then the reports as cards. */
export default function Loading() {
  return (
    <PageContainer width="medium">
      <PageHeaderSkeleton />
      <TabsSkeleton tabs={3} />
      <CardStackSkeleton />
    </PageContainer>
  );
}
