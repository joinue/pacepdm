import { Skeleton } from "@/components/ui/skeleton";

/**
 * The release list while it loads: rows inside one card, each with the name
 * and ECO chip over the date/author/contents line, the part/file/BOM counts,
 * and the download button.
 *
 * Shared by the route's `loading.tsx` and the view's first load.
 */
export function ReleaseListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-1 rounded-card bg-card p-2 shadow-soft">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 px-3 py-3">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex items-center gap-2">
              <Skeleton className="h-5 w-48" />
              <Skeleton className="h-5 w-16" />
            </div>
            <Skeleton className="h-3 w-64" />
          </div>
          <div className="hidden shrink-0 items-center gap-3 sm:flex">
            <Skeleton className="h-3 w-8" />
            <Skeleton className="h-3 w-8" />
          </div>
          <Skeleton className="size-8 shrink-0 rounded-md" />
        </div>
      ))}
    </div>
  );
}
