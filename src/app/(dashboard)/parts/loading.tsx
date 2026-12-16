import { PageContainer } from "@/components/ui/page-container";
import {
  DataToolbarSkeleton,
  PageHeaderSkeleton,
  TableSkeleton,
} from "@/components/ui/page-skeleton";

/**
 * A description with Export, Import and New Part; search, the state
 * segments and the category select; then the flat table (thumbnail, Part #, Name,
 * Category, State, Cost). The view's first-load state is the same table.
 */
export default function PartsLoading() {
  return (
    <PageContainer>
      <PageHeaderSkeleton actions={3} />
      <DataToolbarSkeleton filters={["w-96", "w-40"]} />
      <TableSkeleton rows={10} columns={6} flat />
    </PageContainer>
  );
}
