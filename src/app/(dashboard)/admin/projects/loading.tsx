import { PageContainer } from "@/components/ui/page-container";
import { ListRowsSkeleton, PageHeaderSkeleton } from "@/components/ui/page-skeleton";
import { Skeleton } from "@/components/ui/skeleton";

/** Three headed blocks, the shape of the page: product lines, stages, reporting. */
export default function ProjectBoardSetupLoading() {
  return (
    <PageContainer width="medium">
      <PageHeaderSkeleton />
      {[6, 5, 4].map((rows) => (
        <section key={rows} className="space-y-3">
          <div className="flex items-center justify-between">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-7 w-24" />
          </div>
          <ListRowsSkeleton rows={rows} />
        </section>
      ))}
    </PageContainer>
  );
}
