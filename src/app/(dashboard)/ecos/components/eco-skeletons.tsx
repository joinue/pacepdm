import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeaderSkeleton } from "@/components/ui/page-skeleton";
import { cn } from "@/lib/utils";

/**
 * Placeholders for the ECO page, shaped like `EcosView`: no `PageContainer`,
 * the header inside the list column, and the detail pane beside it.
 *
 * The route's `loading.tsx` files and `EcoList`'s first load both draw these,
 * so the page no longer goes skeleton → spinner → content, and the detail
 * pane no longer borrows the BOM editor's thumbnail-and-table shape.
 */

/** One ECO card: number and status, title, a line of description, priority, date. */
export function EcoListSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="space-y-1.5">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="rounded-xl bg-card p-3.5 shadow-soft">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex items-center gap-2">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-4 w-16" />
              </div>
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-3 w-1/2" />
            </div>
            <Skeleton className="h-4 w-12 shrink-0" />
          </div>
          <Skeleton className="mt-2 h-3 w-20" />
        </div>
      ))}
    </div>
  );
}

/** The list column: the page header (description, New ECO) above the cards. */
export function EcoListColumnSkeleton({ selected }: { selected: boolean }) {
  return (
    <div
      className={cn(
        "min-w-0 flex-1 space-y-4",
        selected && "hidden lg:block lg:max-w-md xl:max-w-lg"
      )}
    >
      <PageHeaderSkeleton actions />
      <EcoListSkeleton />
    </div>
  );
}

/**
 * The selected ECO: number and badges, title, "Created by", the icon
 * buttons; the transition buttons; the three tabs; then the Details tab's
 * description and two-column field grid.
 */
export function EcoDetailSkeleton() {
  return (
    <div className="@container min-w-0 flex-1 lg:ml-6 lg:pl-8">
      <div className="mb-5 flex flex-col gap-3 @2xl:flex-row @2xl:items-start @2xl:justify-between">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center gap-2">
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-5 w-20" />
            <Skeleton className="h-5 w-16" />
          </div>
          <Skeleton className="h-6 w-2/3" />
          <Skeleton className="h-3 w-48" />
        </div>
        <div className="flex gap-1">
          <Skeleton className="size-8 rounded-full" />
          <Skeleton className="size-8 rounded-full" />
        </div>
      </div>
      <div className="mb-5 flex gap-2">
        <Skeleton className="h-7 w-28 rounded-sm" />
      </div>
      <Skeleton className="h-8 w-80 rounded-control" />
      <div className="mt-4 space-y-5">
        <div className="space-y-2">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-4/5" />
        </div>
        <Separator />
        <div className="grid grid-cols-2 gap-x-6 gap-y-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="space-y-1.5">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-5 w-24" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
