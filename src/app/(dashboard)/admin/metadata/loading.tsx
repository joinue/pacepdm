import { ListPageSkeleton } from "@/components/ui/page-skeleton";

/** No description, New Field, no toolbar; four columns plus the row-action column. */
export default function AdminMetadataLoading() {
  return <ListPageSkeleton description={false} toolbar={false} rows={6} columns={5} />;
}
