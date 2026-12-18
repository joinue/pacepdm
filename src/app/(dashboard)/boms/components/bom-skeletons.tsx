import { DataToolbarSkeleton } from "@/components/ui/page-skeleton";
import { Card, CardContent } from "@/components/ui/card";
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
      {/* Three rows as tall as the real ones: the name (text-lg), the
          status/revision/items/cost line, and the part line under it. */}
      <div className="min-w-0 flex-1">
        <div className="flex h-7 items-center">
          <Skeleton className="h-5 w-56 max-w-full" />
        </div>
        <div className="mt-1 flex h-5 items-center gap-2">
          <Skeleton className="h-5 w-20 rounded-full" />
          <Skeleton className="h-4 w-40 max-w-full" />
        </div>
        <div className="mt-1.5 flex h-4 items-center">
          <Skeleton className="h-3 w-32 max-w-full" />
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <Skeleton className="h-7 w-24 rounded-control @max-lg:w-7 @max-lg:rounded-full" />
        <Skeleton className="size-7 rounded-full" />
      </div>
    </div>
  );
}

/**
 * The items table: its header row, then lines as tall as the real ones (the
 * name over its part number). How many lines the BOM has is not known until
 * they arrive, which is why the view holds everything below the table until
 * then: only the table's own bottom edge can move.
 */
export function BomItemsSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="rounded-card bg-card shadow-soft" aria-busy="true" aria-label="Loading items">
      <div className="flex h-10 items-center gap-4 border-b px-2">
        <Skeleton className="h-3 w-12 shrink-0" />
        <Skeleton className="h-3 flex-[3]" />
        <Skeleton className="h-3 w-10 shrink-0" />
        <Skeleton className="h-3 w-10 shrink-0" />
        <Skeleton className="h-3 flex-[2]" />
        <Skeleton className="h-3 w-16 shrink-0" />
        <Skeleton className="h-3 w-16 shrink-0" />
      </div>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex h-13 items-center gap-4 border-b px-2 last:border-0">
          <Skeleton className="h-4 w-12 shrink-0" />
          <div className="flex-[3] space-y-1.5">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-3 w-1/3" />
          </div>
          <Skeleton className="h-4 w-10 shrink-0" />
          <Skeleton className="h-4 w-10 shrink-0" />
          <Skeleton className="h-4 flex-[2]" />
          <Skeleton className="h-4 w-16 shrink-0" />
          <Skeleton className="h-4 w-16 shrink-0" />
        </div>
      ))}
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

/**
 * The revision history while it loads. A BOM never revised gets the one line
 * that says so; one with a chain gets two of its cards (a chain is at least
 * two), built on the same `Card` so they are as tall as the real ones.
 */
export function BomRevisionsSkeleton({ chain }: { chain: boolean }) {
  if (!chain) {
    return (
      <div className="flex h-10 items-center" aria-busy="true">
        <Skeleton className="h-3 w-56 max-w-full" />
      </div>
    );
  }
  return (
    <div className="space-y-1.5" aria-busy="true">
      {[0, 1].map((i) => (
        <Card key={i} size="sm">
          <CardContent className="flex items-center gap-3">
            <Skeleton className="h-4 w-14 shrink-0" />
            <div className="min-w-0 flex-1">
              <Skeleton className="h-4 w-20 rounded-full" />
              <Skeleton className="mt-1 h-3 w-48 max-w-full" />
              <Skeleton className="mt-1.5 h-3 w-32 max-w-full" />
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
