import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/** Stand-ins shaped like each Home section: used by its Suspense and by loading.tsx. */

export function NeedsYouSkeleton() {
  return (
    <div className="space-y-2">
      <Skeleton className="h-4 w-20" />
      <div className="divide-y">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="flex items-center gap-3 py-3">
            <Skeleton className="size-8 shrink-0 rounded-md" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-3 w-1/2" />
            </div>
            <Skeleton className="h-5 w-14 shrink-0" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** The Start something row: one button-sized block per action. */
export function StartSomethingSkeleton({ count }: { count: number }) {
  return (
    <div className="flex flex-wrap gap-2">
      {Array.from({ length: count }).map((_, i) => (
        <Skeleton key={i} className="h-8 w-32" />
      ))}
    </div>
  );
}

export function ActivitySkeleton() {
  return (
    <div className="space-y-2">
      <Skeleton className="h-4 w-28" />
      <Card>
        <CardContent className="space-y-3">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="flex items-center justify-between py-1">
              <Skeleton className="h-4 w-64" />
              <Skeleton className="h-3 w-20" />
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * The getting-started line while its counts load: the same card, one row,
 * as tall as the row it stands in for, so nothing below it moves.
 *
 * Only drawn while the card can still show: a person who has finished every
 * step has it remembered as closed (see `GettingStarted`), so this does not
 * appear and then fold away on every visit.
 */
export function GettingStartedSkeleton() {
  return (
    <Card
      className="gap-0 bg-primary-tint py-0"
      aria-busy="true"
      aria-label="Loading getting started"
    >
      <div className="flex h-6 box-content items-center gap-3 px-4 py-2.5">
        <Skeleton className="size-4 rounded-full" />
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-3 w-16" />
        <Skeleton className="hidden h-4 w-48 max-w-full sm:block" />
      </div>
      {/* On a phone the next step is a line of its own. */}
      <div className="flex h-6 items-center px-4 pb-2.5 sm:hidden">
        <Skeleton className="h-4 w-48 max-w-full" />
      </div>
    </Card>
  );
}
