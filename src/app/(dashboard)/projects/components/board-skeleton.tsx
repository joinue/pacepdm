import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Columns of cards, the shape the board resolves to. Used by the route's
 * `loading.tsx` and by the board itself while its first request is out, so
 * the two never show different placeholders.
 *
 * Columns size the way the board's do — sharing the width, between `min-w-64`
 * and `max-w-md` — not at a fixed `w-72`, which left-packed the skeleton on a
 * wide screen and then stretched when the board landed. Each card carries the
 * board card's lines: title, stage and health, target date, people and the
 * last update.
 */
export function BoardSkeleton({ columns = 4 }: { columns?: number }) {
  return (
    <div className="flex gap-4 overflow-hidden pb-2">
      {Array.from({ length: columns }).map((_, column) => (
        <div key={column} className="flex max-w-md min-w-64 flex-1 flex-col gap-3">
          <div className="flex items-center gap-2">
            <Skeleton className="h-5 w-28 rounded-full" />
            <Skeleton className="h-3 w-4" />
          </div>
          {Array.from({ length: 3 - (column % 2) }).map((_, card) => (
            <Card key={card} size="sm">
              <CardContent className="space-y-2">
                <Skeleton className="h-4 w-4/5" />
                <div className="flex gap-1.5">
                  <Skeleton className="h-5 w-16" />
                  <Skeleton className="h-5 w-16" />
                </div>
                <Skeleton className="h-3 w-32" />
                <div className="flex items-center justify-between">
                  <Skeleton className="h-6 w-16 rounded-full" />
                  <Skeleton className="h-3 w-20" />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ))}
    </div>
  );
}
