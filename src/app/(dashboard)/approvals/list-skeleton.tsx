import { Skeleton } from "@/components/ui/skeleton";

/** The "Needs my review / My requests" segments above the list. */
export function ApprovalTabsSkeleton() {
  return <Skeleton className="h-8 w-80 max-w-full rounded-control" />;
}

/**
 * The approval queue while it loads: flat rows divided by a rule, each with
 * the group and signature badges, the title, its description, the requester
 * line, and Rework, Reject and Approve on the right.
 *
 * Shared by the route's `loading.tsx` and the view's first load.
 */
export function ApprovalListSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="divide-y">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="py-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex items-center gap-2">
                <Skeleton className="h-5 w-28" />
                <Skeleton className="h-5 w-20" />
              </div>
              <Skeleton className="h-5 w-1/2" />
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-3 w-40" />
            </div>
            <div className="flex shrink-0 gap-2">
              <Skeleton className="h-7 w-20 rounded-sm" />
              <Skeleton className="h-7 w-20 rounded-sm" />
              <Skeleton className="h-7 w-24 rounded-sm" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
