import { Skeleton } from "@/components/ui/skeleton";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeaderSkeleton, TableSkeleton, ToolbarSkeleton } from "@/components/ui/page-skeleton";

/**
 * Header with its description, then `AuditLogClient`: search with Filters and
 * CSV beside it, the entry count, and the five-column table (Timestamp, User,
 * Action, Entity, Details).
 */
export default function AuditLogLoading() {
  return (
    <PageContainer>
      <PageHeaderSkeleton />
      <div className="space-y-4">
        <div className="flex flex-col gap-3">
          <ToolbarSkeleton filters={2} inline />
          <Skeleton className="h-4 w-24" />
        </div>
        <TableSkeleton rows={12} columns={5} />
      </div>
    </PageContainer>
  );
}
