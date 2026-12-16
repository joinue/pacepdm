import { Skeleton } from "@/components/ui/skeleton";

/**
 * The list while it loads: flat rows divided by a rule, each with the number
 * and title, the line about it, and the status on the right. No card: like
 * the other lists, the rows sit on the page itself.
 *
 * Shared by the route's `loading.tsx` and the view's own loading, so the page
 * does not change shape between them.
 */
export function IssueListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="divide-y">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 py-3">
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-3 w-2/3" />
          </div>
          <Skeleton className="h-5 w-16 shrink-0" />
        </div>
      ))}
    </div>
  );
}
