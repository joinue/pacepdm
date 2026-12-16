import { PageContainer } from "@/components/ui/page-container";
import { CardStackSkeleton, PageHeaderSkeleton } from "@/components/ui/page-skeleton";

/**
 * Header with its description and New Lifecycle, then one full-width card per
 * lifecycle (its states, then its transitions). The page draws this too
 * while its first request is out.
 */
export default function LifecycleLoading() {
  return (
    <PageContainer>
      <PageHeaderSkeleton actions />
      <CardStackSkeleton count={2} rows={4} />
    </PageContainer>
  );
}
