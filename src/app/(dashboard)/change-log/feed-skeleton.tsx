import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * The change-log feed while it loads: a day heading, then post cards with the
 * author line (avatar, name, category, time) above a few lines of body.
 *
 * Shared by the route's `loading.tsx` and the view's first load so the two
 * cannot drift apart — the route used to draw a two-column table here.
 */
export function ChangeLogFeedSkeleton({ posts = 3 }: { posts?: number }) {
  return (
    <section className="space-y-3">
      <Skeleton className="h-4 w-24" />
      {Array.from({ length: posts }).map((_, i) => (
        <Card key={i}>
          <CardContent className="space-y-3 py-4">
            <div className="flex items-center gap-2">
              <Skeleton className="size-6 shrink-0 rounded-full" />
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-5 w-20" />
              <Skeleton className="h-3 w-24" />
            </div>
            <div className="space-y-2">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-2/3" />
            </div>
          </CardContent>
        </Card>
      ))}
    </section>
  );
}
