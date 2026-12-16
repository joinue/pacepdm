import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * The feed while it loads: a day heading, then post cards shaped like a post
 * (the author's face beside their name and the time, the kind of change, a
 * few lines of words, the row of actions).
 *
 * Shared by the route's `loading.tsx` and the view's first load so the two
 * cannot drift apart.
 */
export function ChangeLogFeedSkeleton({ posts = 3 }: { posts?: number }) {
  return (
    <section className="space-y-3">
      <Skeleton className="mx-1 h-3 w-16" />
      {Array.from({ length: posts }).map((_, i) => (
        <Card key={i}>
          <CardContent className="flex gap-3">
            <Skeleton className="hidden size-8 shrink-0 rounded-full sm:block" />
            <div className="min-w-0 flex-1 space-y-3">
              <div className="space-y-2">
                <div className="flex h-7 items-center gap-2">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-3 w-8" />
                </div>
                <Skeleton className="h-3 w-24" />
              </div>
              <div className="space-y-2">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-2/3" />
              </div>
              <div className="flex items-center gap-2">
                <Skeleton className="h-7 w-16 rounded-control" />
                <Skeleton className="h-7 w-24 rounded-control" />
              </div>
            </div>
          </CardContent>
        </Card>
      ))}
    </section>
  );
}
