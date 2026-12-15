import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Columns of cards, the shape the board resolves to. Used by the route's
 * `loading.tsx` and by the board itself while its first request is out, so
 * the two never show different placeholders.
 */
export function BoardSkeleton({ columns = 4 }: { columns?: number }) {
  return (
    <div className="flex gap-4 overflow-hidden">
      {Array.from({ length: columns }).map((_, column) => (
        <div key={column} className="w-72 shrink-0 space-y-3">
          <Skeleton className="h-5 w-32" />
          {Array.from({ length: 3 - (column % 2) }).map((_, card) => (
            <Card key={card} size="sm">
              <CardContent className="space-y-3">
                <Skeleton className="h-4 w-4/5" />
                <div className="flex gap-2">
                  <Skeleton className="h-5 w-16" />
                  <Skeleton className="h-5 w-16" />
                </div>
                <div className="flex items-center justify-between">
                  <Skeleton className="h-6 w-16 rounded-full" />
                  <Skeleton className="h-3 w-24" />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ))}
    </div>
  );
}
