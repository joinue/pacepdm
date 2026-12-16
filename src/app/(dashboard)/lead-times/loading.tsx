import { PageContainer } from "@/components/ui/page-container";
import {
  DataToolbarSkeleton,
  PageHeaderSkeleton,
  TableSkeleton,
} from "@/components/ui/page-skeleton";

/**
 * Header with its description (the Add button is for editors only, so the
 * skeleton leaves it out); search, the All / Needs attention segments and
 * Export; then the flat table (Item, Typical, Current, Notes, Last
 * updated). The view's first-load state is the same table.
 */
export default function LeadTimesLoading() {
  return (
    <PageContainer>
      <PageHeaderSkeleton actions={false} />
      <DataToolbarSkeleton filters={["w-64"]} actions={1} />
      <TableSkeleton rows={10} columns={5} flat />
    </PageContainer>
  );
}
