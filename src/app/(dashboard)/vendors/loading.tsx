import { PageContainer } from "@/components/ui/page-container";
import {
  DataToolbarSkeleton,
  PageHeaderSkeleton,
  TableSkeleton,
} from "@/components/ui/page-skeleton";

/**
 * A description, Import and New Vendor buttons, a lone search
 * with no filters beside it, then a flat table (Name, Contact, Website,
 * Parts). The view's first-load state is the same table.
 */
export default function VendorsLoading() {
  return (
    <PageContainer>
      <PageHeaderSkeleton actions />
      <DataToolbarSkeleton />
      <TableSkeleton rows={8} columns={4} flat />
    </PageContainer>
  );
}
