import { Skeleton } from "@/components/ui/skeleton";
import { PageContainer } from "@/components/ui/page-container";
import {
  DataToolbarSkeleton,
  PageHeaderSkeleton,
  TableSkeleton,
} from "@/components/ui/page-skeleton";

/**
 * Header with its description, then `AuditLogClient`: search with Filters
 * beside it and Export on the right, the entry count, and the flat table
 * (When, Who, Action, Record, What happened).
 */
export default function AuditLogLoading() {
  return (
    <PageContainer>
      <PageHeaderSkeleton />
      <div className="space-y-4">
        <div className="flex flex-col gap-3">
          <DataToolbarSkeleton filters={["w-24"]} actions={1} />
          <Skeleton className="h-4 w-24" />
        </div>
        <TableSkeleton rows={12} columns={5} flat />
      </div>
    </PageContainer>
  );
}
