import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * The notification list while it loads: the full-width filter tabs, a date
 * bucket heading, then one card per notification (unread dot, avatar, title
 * with its type badge, message, time).
 *
 * Shared by the route's `loading.tsx` and the view's first load. They used to
 * disagree — eight divided rows in one card, then three bare bars — and
 * neither had the tabs the page lands with.
 */
export function NotificationListSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="space-y-4">
      <Skeleton className="h-8 w-full rounded-control" />
      <section className="space-y-2">
        <Skeleton className="mx-1 h-4 w-20" />
        {Array.from({ length: count }).map((_, i) => (
          <Card key={i}>
            <CardContent className="p-4">
              <div className="flex items-start gap-3">
                <div className="mt-1.5 size-2 shrink-0" />
                <Skeleton className="size-8 shrink-0 rounded-full" />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex items-center gap-2">
                    <Skeleton className="h-4 w-40" />
                    <Skeleton className="h-4 w-14" />
                  </div>
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-3 w-20" />
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </section>
    </div>
  );
}
