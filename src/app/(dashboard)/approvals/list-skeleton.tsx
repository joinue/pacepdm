import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/** The "Needs My Review / My Requests" switcher above the list. */
export function ApprovalTabsSkeleton() {
  return <Skeleton className="h-10 w-72 rounded-lg" />;
}

/**
 * The approval queue while it loads: one card per decision — the group and
 * signature badges, the title, its description, the requester line — with
 * Return, Reject and Approve on the right.
 *
 * Shared by the route's `loading.tsx` and the view's first load. The view
 * used to hand off from the route's divided-rows skeleton to a centred
 * spinner, then to these cards.
 */
export function ApprovalListSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: count }).map((_, i) => (
        <Card key={i}>
          <CardContent className="p-4">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex items-center gap-2">
                  <Skeleton className="h-5 w-28" />
                  <Skeleton className="h-5 w-20" />
                </div>
                <Skeleton className="h-5 w-1/2" />
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-3 w-40" />
              </div>
              <div className="flex shrink-0 gap-2">
                <Skeleton className="h-7 w-20 rounded-sm" />
                <Skeleton className="h-7 w-20 rounded-sm" />
                <Skeleton className="h-7 w-24 rounded-sm" />
              </div>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
