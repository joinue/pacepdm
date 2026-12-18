import { Card, CardContent } from "@/components/ui/card";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeaderSkeleton } from "@/components/ui/page-skeleton";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * One issue, before it arrives, row for row as `IssueView` draws an open one:
 * the header with its buttons; the report (who, then what they wrote); "Who
 * has it" (owner, customer, severity, then the work that answers it); then
 * Replies and History. The route's `loading.tsx` and the view's first render
 * both draw this, so the page does not change shape between them.
 *
 * What only some issues have (the record chips, the closed banner) is left
 * out: drawn here, it would vanish from every issue without one.
 */
export function IssueSkeleton() {
  return (
    <PageContainer width="medium" className="mx-auto">
      <PageHeaderSkeleton actions={2} />

      <Card>
        <CardContent className="flex items-start gap-3">
          <Skeleton className="mt-0.5 size-8 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex h-5 items-center">
              <Skeleton className="h-4 w-40" />
            </div>
            <div className="flex h-5 items-center">
              <Skeleton className="h-4 w-3/4" />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-4">
          <div className="flex h-5 items-center">
            <Skeleton className="h-3 w-20" />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="space-y-1">
                <Skeleton className="h-3 w-14" />
                <div className="flex h-6 items-center">
                  <Skeleton className="h-4 w-24" />
                </div>
              </div>
            ))}
          </div>
          <div className="flex h-5 items-center">
            <Skeleton className="h-3 w-36" />
          </div>
          <div className="flex h-5 items-center">
            <Skeleton className="h-4 w-72 max-w-full" />
          </div>
        </CardContent>
      </Card>

      <section className="space-y-2">
        <div className="flex h-5 items-center">
          <Skeleton className="h-3 w-16" />
        </div>
        <Skeleton className="h-20 w-full rounded-card" />
      </section>

      <section className="space-y-2">
        <div className="flex h-5 items-center">
          <Skeleton className="h-3 w-16" />
        </div>
        <Card>
          <CardContent className="space-y-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="space-y-1">
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="h-3 w-1/3" />
              </div>
            ))}
          </CardContent>
        </Card>
      </section>
    </PageContainer>
  );
}
