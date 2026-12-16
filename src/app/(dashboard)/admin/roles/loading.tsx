import { PageContainer } from "@/components/ui/page-container";
import { CardStackSkeleton, PageHeaderSkeleton } from "@/components/ui/page-skeleton";

/**
 * Header with its description and New Role, then role cards two to a row
 * (name, description, permission badges). The page draws this too while its
 * first request is out. Four system roles ship with every workspace.
 */
export default function AdminRolesLoading() {
  return (
    <PageContainer>
      <PageHeaderSkeleton actions />
      <CardStackSkeleton count={4} rows={2} columns="two" />
    </PageContainer>
  );
}
