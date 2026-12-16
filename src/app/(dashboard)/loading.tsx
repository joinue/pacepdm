import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { PageContainer } from "@/components/ui/page-container";
import { CardGridSkeleton, PageHeaderSkeleton } from "@/components/ui/page-skeleton";

/**
 * The dashboard home: a bare "Dashboard" title, the four "for you" cards, and
 * the recent-activity card (up to ten rows).
 *
 * This is also the fallback for any dashboard route without its own
 * `loading.tsx`, and for anything a layout awaits above a route's own
 * boundary — which is why the admin gates suspend with their segment's
 * skeleton rather than letting this one show on the way into /admin.
 */
export default function DashboardLoading() {
  return (
    <PageContainer>
      <PageHeaderSkeleton description={false} />
      <CardGridSkeleton count={4} />
      <Card>
        <CardHeader className="space-y-2">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-4 w-48" />
        </CardHeader>
        <CardContent className="space-y-3">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="flex items-center justify-between py-1">
              <Skeleton className="h-4 w-64" />
              <Skeleton className="h-3 w-20" />
            </div>
          ))}
        </CardContent>
      </Card>
    </PageContainer>
  );
}
