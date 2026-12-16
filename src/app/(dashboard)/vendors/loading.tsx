import { PageContainer } from "@/components/ui/page-container";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeaderSkeleton, TableSkeleton } from "@/components/ui/page-skeleton";

/**
 * A description, Import and New Vendor buttons, a lone `max-w-xs` search
 * with no filters beside it, then a flat table (Name, Contact, Website,
 * Parts). The view's first-load state is the same table.
 */
export default function VendorsLoading() {
  return (
    <PageContainer>
      <PageHeaderSkeleton actions />
      <Skeleton className="h-8 w-full rounded-control sm:max-w-xs" />
      <TableSkeleton rows={8} columns={4} flat />
    </PageContainer>
  );
}
