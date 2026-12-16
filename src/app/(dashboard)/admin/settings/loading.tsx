import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeaderSkeleton } from "@/components/ui/page-skeleton";

/** Fields in each of the settings form's six cards, top to bottom. */
const CARD_FIELDS = [2, 3, 2, 2, 3, 2];

/**
 * Reading width and a bare "Settings" title, then the six titled cards of the
 * one settings form, with its Save button below them rather than inside.
 */
export default function AdminSettingsLoading() {
  return (
    <PageContainer width="narrow">
      <PageHeaderSkeleton description={false} />
      <div className="space-y-6">
        {CARD_FIELDS.map((fields, i) => (
          <Card key={i}>
            <CardHeader className="space-y-2">
              <div className="flex items-center gap-2">
                <Skeleton className="size-4 rounded" />
                <Skeleton className="h-5 w-32" />
              </div>
              <Skeleton className="h-4 w-64" />
            </CardHeader>
            <CardContent className="space-y-4">
              {Array.from({ length: fields }).map((_, f) => (
                <div key={f} className="space-y-2">
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-8 w-full rounded-control" />
                </div>
              ))}
            </CardContent>
          </Card>
        ))}
        <Skeleton className="h-8 w-full rounded-control sm:w-32" />
      </div>
    </PageContainer>
  );
}
