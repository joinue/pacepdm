import { PageContainer } from "@/components/ui/page-container";
import { PageHeaderSkeleton } from "@/components/ui/page-skeleton";
import { ApprovalListSkeleton, ApprovalTabsSkeleton } from "./list-skeleton";

/** Header with its description, the two filter segments, then the decision rows. */
export default function ApprovalsLoading() {
  return (
    <PageContainer>
      <PageHeaderSkeleton />
      <ApprovalTabsSkeleton />
      <ApprovalListSkeleton />
    </PageContainer>
  );
}
