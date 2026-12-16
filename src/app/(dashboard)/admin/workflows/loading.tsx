import { PageContainer } from "@/components/ui/page-container";
import { CardStackSkeleton, PageHeaderSkeleton } from "@/components/ui/page-skeleton";

/**
 * Header with its description and New Workflow, then one full-width card per
 * workflow (its steps and trigger assignments). The page draws this too while
 * its first requests are out.
 */
export default function WorkflowsLoading() {
  return (
    <PageContainer>
      <PageHeaderSkeleton actions />
      <CardStackSkeleton count={3} rows={3} />
    </PageContainer>
  );
}
