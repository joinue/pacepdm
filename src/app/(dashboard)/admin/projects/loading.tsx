import { PageContainer } from "@/components/ui/page-container";
import { ListRowsSkeleton, PageHeaderSkeleton } from "@/components/ui/page-skeleton";
import { Skeleton } from "@/components/ui/skeleton";

function ListSkeleton({ rows }: { rows: number }) {
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-7 w-24" />
      </div>
      <ListRowsSkeleton rows={rows} />
    </section>
  );
}

/** The shape of the page: product lines beside stages, and reporting below them. */
export default function ProjectBoardSetupLoading() {
  return (
    <PageContainer>
      <PageHeaderSkeleton />
      <div className="grid items-start gap-x-8 gap-y-6 lg:grid-cols-2">
        <ListSkeleton rows={6} />
        <ListSkeleton rows={5} />
      </div>
      <ListSkeleton rows={6} />
    </PageContainer>
  );
}
