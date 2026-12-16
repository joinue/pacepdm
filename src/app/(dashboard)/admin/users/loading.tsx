import { PageContainer } from "@/components/ui/page-container";
import {
  DataToolbarSkeleton,
  PageHeaderSkeleton,
  TableSkeleton,
} from "@/components/ui/page-skeleton";

/** No description, Invite; search and the status segments; the flat table. */
export default function AdminUsersLoading() {
  return (
    <PageContainer>
      <PageHeaderSkeleton description={false} actions />
      <DataToolbarSkeleton filters={["w-80"]} />
      <TableSkeleton rows={8} columns={4} flat />
    </PageContainer>
  );
}
