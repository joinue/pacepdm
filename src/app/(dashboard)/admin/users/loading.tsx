import { ListPageSkeleton } from "@/components/ui/page-skeleton";

/** No description, Invite, no toolbar; five columns plus the row-action column. */
export default function AdminUsersLoading() {
  return <ListPageSkeleton description={false} toolbar={false} rows={8} columns={6} />;
}
