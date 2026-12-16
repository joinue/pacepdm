import { PageContainer } from "@/components/ui/page-container";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeaderSkeleton, TableSkeleton } from "@/components/ui/page-skeleton";

/**
 * No description, one New Vendor button, a lone `max-w-md` search with no
 * filters beside it, then five columns (Name, Contact, Website, Used by,
 * actions). The view's first-load state is the same table.
 */
export default function VendorsLoading() {
  return (
    <PageContainer>
      <PageHeaderSkeleton description={false} actions />
      <Skeleton className="h-8 max-w-md rounded-control" />
      <TableSkeleton rows={8} columns={5} />
    </PageContainer>
  );
}
