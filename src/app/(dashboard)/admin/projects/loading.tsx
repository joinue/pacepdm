import { Card, CardContent } from "@/components/ui/card";
import { PageContainer } from "@/components/ui/page-container";
import { FormSkeleton, PageHeaderSkeleton } from "@/components/ui/page-skeleton";
import { Skeleton } from "@/components/ui/skeleton";

/** A section's label with its Add button, and the paragraph beneath it. */
function SectionHeadSkeleton() {
  return (
    <>
      <div className="flex items-center justify-between">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-7 w-20 rounded-sm" />
      </div>
      <Skeleton className="h-4 w-3/4" />
    </>
  );
}

/** One compact card of reorderable rows. `indent` is a project type's stages. */
function RowsCardSkeleton({ rows, indent = false }: { rows: number; indent?: boolean }) {
  return (
    <Card size="sm">
      <CardContent className="space-y-2 px-3.5">
        {indent && <Skeleton className="h-5 w-40" />}
        {Array.from({ length: rows }).map((_, i) => (
          <div
            key={i}
            className={indent ? "flex items-center gap-2 pl-6" : "flex items-center gap-2"}
          >
            <Skeleton className="size-5 shrink-0 rounded" />
            <Skeleton className="h-5 w-24 rounded-full" />
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

/**
 * Header with its description and "Open the board"; product lines beside
 * project types (each type a card with its stages under it) at the page's
 * 2:3 split; then the weekly-reporting form.
 */
export default function ProjectBoardSetupLoading() {
  return (
    <PageContainer>
      <PageHeaderSkeleton actions />
      <div className="grid items-start gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <section className="space-y-3">
          <SectionHeadSkeleton />
          <RowsCardSkeleton rows={5} />
        </section>
        <section className="space-y-3">
          <SectionHeadSkeleton />
          <RowsCardSkeleton rows={4} indent />
          <RowsCardSkeleton rows={3} indent />
        </section>
      </div>
      <section className="space-y-3">
        <SectionHeadSkeleton />
        <FormSkeleton fields={5} />
      </section>
    </PageContainer>
  );
}
