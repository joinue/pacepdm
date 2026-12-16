import { PageContainer } from "@/components/ui/page-container";
import { CardStackSkeleton, PageHeaderSkeleton } from "@/components/ui/page-skeleton";

/** Header with its description and New Group, then group cards two to a row. */
export default function AdminApprovalGroupsLoading() {
  return (
    <PageContainer>
      <PageHeaderSkeleton actions />
      <CardStackSkeleton count={4} columns="two" />
    </PageContainer>
  );
}
