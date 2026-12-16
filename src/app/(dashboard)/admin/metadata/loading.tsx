import { PageContainer } from "@/components/ui/page-container";
import { PageHeaderSkeleton, TableSkeleton } from "@/components/ui/page-skeleton";

/** No description, Add Field, no toolbar; the flat table of fields. */
export default function AdminMetadataLoading() {
  return (
    <PageContainer>
      <PageHeaderSkeleton description={false} actions />
      <TableSkeleton rows={6} columns={4} flat />
    </PageContainer>
  );
}
