import { Card, CardContent, CardHeader } from "@/components/ui/card";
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
 * The getting-started card while its counts load, built from the same card
 * pieces so it is as tall as the card: the title and "n of m done", the
 * progress bar, one row per step (two columns from `sm`), and the line under
 * them. Without it the card arrived above "Needs you" and pushed the whole
 * page down by its own height.
 *
 * Only drawn while the card can still show: a person who has finished every
 * step has it remembered as closed (see `GettingStarted`), so this does not
 * appear and then fold away on every visit.
 */
export function GettingStartedSkeleton({ steps }: { steps: number }) {
  return (
    <Card className="bg-primary-tint" aria-busy="true" aria-label="Loading getting started">
      <CardHeader className="flex flex-row items-start justify-between gap-4 pb-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex h-6 items-center">
            <Skeleton className="h-4 w-36" />
          </div>
          <div className="flex h-5 items-center">
            <Skeleton className="h-3 w-24" />
          </div>
        </div>
      </CardHeader>
      <CardContent className="pb-3">
        <Skeleton className="h-1 w-full rounded-full" />
      </CardContent>
      <CardContent className="pt-0">
        <div className="grid gap-2 sm:grid-cols-2">
          {Array.from({ length: steps }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 rounded-lg bg-fill p-3">
              <Skeleton className="size-7 shrink-0 rounded-full" />
              <Skeleton className="h-4 w-48 max-w-full" />
            </div>
          ))}
        </div>
        <div className="mt-3 flex h-4 items-center">
          <Skeleton className="h-3 w-72 max-w-full" />
        </div>
      </CardContent>
    </Card>
  );
}
