import { Card, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeaderSkeleton } from "@/components/ui/page-skeleton";

/**
 * The hub's sections: a label over a grid of link cards (icon tile and name
 * over a one-line description), in the page's `sm:grid-cols-2 xl:grid-cols-3`
 * grid. Three sections of three stand in for however many the caller sees.
 */
export default function AdminHubLoading() {
  return (
    <PageContainer>
      <PageHeaderSkeleton />
      {Array.from({ length: 3 }).map((_, s) => (
        <div key={s} className="space-y-3">
          <Skeleton className="h-5 w-28" />
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <Card key={i} className="h-full">
                <CardHeader className="space-y-2">
                  <div className="flex items-center gap-2.5">
                    <Skeleton className="size-7 rounded-md" />
                    <Skeleton className="h-5 w-32" />
                  </div>
                  <Skeleton className="h-4 w-full" />
                </CardHeader>
              </Card>
            ))}
          </div>
        </div>
      ))}
    </PageContainer>
  );
}
