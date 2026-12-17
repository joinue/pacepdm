import { PageContainer } from "@/components/ui/page-container";
import { CardGridSkeleton, PageHeaderSkeleton, TableSkeleton } from "@/components/ui/page-skeleton";

/** The users page: header, the four counts, then the table of everyone. */
export default function PlatformLoading() {
  return (
    <PageContainer>
      <PageHeaderSkeleton />
      <CardGridSkeleton count={4} />
      <TableSkeleton rows={12} columns={6} flat />
    </PageContainer>
  );
}
