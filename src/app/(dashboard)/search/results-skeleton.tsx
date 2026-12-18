import { Skeleton } from "@/components/ui/skeleton";

/**
 * Search results while they load: the count-and-sort row, the full-width
 * type tabs, then a labelled section of result rows in a card — the shape
 * `SearchView` lands with.
 *
 * Shared by the route's `loading.tsx` and the view's own loading state,
 * which used to hand-roll three pulsing bars on `bg-muted/50`.
 */
export function SearchResultsSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    // The page's own rhythm (`space-y-6`) and an 8-tall sort button: a tighter
    // stack put the tabs and every result 12px above where they land.
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <Skeleton className="h-3 w-32" />
        <Skeleton className="h-8 w-36 rounded-control" />
      </div>
      <Skeleton className="h-8 w-full rounded-control" />
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <Skeleton className="size-4 rounded" />
          <Skeleton className="h-4 w-16" />
          <Skeleton className="h-4 w-6" />
        </div>
        <div className="rounded-card bg-card p-1.5 shadow-soft">
          {Array.from({ length: rows }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 px-2.5 py-2">
              <Skeleton className="size-8 shrink-0 rounded-md" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <Skeleton className="h-4 w-1/3" />
                <Skeleton className="h-3 w-1/2" />
              </div>
              <Skeleton className="h-5 w-16 shrink-0" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
