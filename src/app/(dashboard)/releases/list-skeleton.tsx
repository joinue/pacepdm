import { TableSkeleton } from "@/components/ui/page-skeleton";

/**
 * The release table while it loads: flat, the shape of the real one.
 * Shared by the route's `loading.tsx` and the view's first load.
 */
export function ReleaseListSkeleton({ rows = 6 }: { rows?: number }) {
  return <TableSkeleton rows={rows} columns={5} flat />;
}
