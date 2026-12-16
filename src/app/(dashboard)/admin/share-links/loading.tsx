import { ListPageSkeleton } from "@/components/ui/page-skeleton";

/** A description, no header action, one filter and no search; six columns. */
export default function ShareLinksLoading() {
  return <ListPageSkeleton actions={false} filters={1} rows={6} columns={6} />;
}
