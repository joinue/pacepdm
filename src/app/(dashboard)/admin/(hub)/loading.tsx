import { Card, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeaderSkeleton } from "@/components/ui/page-skeleton";

/**
 * The hub's sections: a label over a grid of link cards (icon tile and name
 * over a description of up to two lines), in the page's `sm:grid-cols-2
 * xl:grid-cols-3` grid. An admin's three sections, People & access and
 * Change control of three cards and Workspace of five, stand in for however
 * many the caller sees.
 */
export default function AdminHubLoading() {
  return (
    <PageContainer>
      <PageHeaderSkeleton />
      {[3, 3, 5].map((cards, s) => (
        <div key={s} className="space-y-3">
          <Skeleton className="h-5 w-28" />
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: cards }).map((_, i) => (
              <Card key={i} className="h-full">
                <CardHeader>
                  <div className="flex items-center gap-2.5">
                    <Skeleton className="size-7 rounded-md" />
                    <Skeleton className="h-5 w-32" />
                  </div>
                  <div className="flex h-5 items-center">
                    <Skeleton className="h-3.5 w-full" />
                  </div>
                  <div className="flex h-5 items-center">
                    <Skeleton className="h-3.5 w-2/3" />
                  </div>
                </CardHeader>
              </Card>
            ))}
          </div>
        </div>
      ))}
    </PageContainer>
  );
}
