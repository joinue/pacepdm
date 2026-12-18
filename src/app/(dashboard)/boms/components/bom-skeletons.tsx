import { DataToolbarSkeleton } from "@/components/ui/page-skeleton";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Placeholders the BOM view draws in place while its own requests are out.
 * The view lives in the layout and never unmounts, so these, not a route
 * `loading.tsx`, are what a visitor sees first. Each mirrors the markup it
 * stands in for in `boms-view.tsx`; a skeleton that lies is worse than a
 * spinner.
 */

/**
 * The BOM tree: the section label row, then free-standing single-line rows
 * (chevron gutter, thumbnail, name, then the sub-assembly count, revision
 * and status columns). `compact` is the 16rem sidebar beside a selected BOM.
 */
export function BomListSkeleton({ rows = 6, compact }: { rows?: number; compact: boolean }) {
  return (
    <div className="space-y-2" aria-busy="true" aria-label="Loading BOMs">
      {/* The toolbar: search, and the status segments beside it when the
          list has the page to itself. */}
      <div className="pb-2">
        <DataToolbarSkeleton filters={compact ? [] : ["w-96"]} />
      </div>
      <div className="flex h-6 items-center">
        <Skeleton className="h-3 w-32" />
      </div>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-stretch gap-1">
          <span className="w-6 shrink-0" aria-hidden="true" />
          <div className="flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2">
            <Skeleton
              className={compact ? "h-6 w-6 shrink-0 rounded" : "h-8 w-8 shrink-0 rounded"}
            />
            <div className="min-w-0 flex-1 space-y-1">
              <Skeleton className={compact ? "h-4 w-3/4" : "h-4 w-1/3"} />
              {compact && <Skeleton className="h-3 w-1/3" />}
            </div>
            {!compact && (
              <div className="flex shrink-0 items-center gap-6">
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-3 w-10" />
                <Skeleton className="h-4 w-20" />
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * The detail header: thumbnail, name, the status/revision/items/cost line,
 * and the action row. Shown only on a cold visit to `/boms/<id>`, before the
 * list has said which BOM that is; the items table loads beside it.
 */
export function BomHeaderSkeleton() {
  // The real header: image, name and facts, and Add item with the "⋯" menu in
  // the top-right corner at every width (Add item is a round "+" when the
  // pane is narrow).
  return (
    <div className="flex items-start gap-3" aria-busy="true">
      <Skeleton className="h-14 w-14 shrink-0 rounded-lg" />
      <div className="min-w-0 flex-1 space-y-2">
        <Skeleton className="h-6 w-48 max-w-full" />
        <Skeleton className="h-4 w-56 max-w-full" />
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <Skeleton className="h-7 w-24 rounded-control @max-lg:w-7 @max-lg:rounded-full" />
        <Skeleton className="size-7 rounded-full" />
      </div>
    </div>
  );
}

/** A panel's list rows (baselines, revision history) while they load. */
export function BomPanelRowsSkeleton({ rows = 2 }: { rows?: number }) {
  return (
    <div className="space-y-1 py-2" aria-busy="true">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-9 w-full rounded-lg" />
      ))}
    </div>
  );
}
