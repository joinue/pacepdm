import { PageContainer } from "@/components/ui/page-container";
import { CardStackSkeleton, PageHeaderSkeleton } from "@/components/ui/page-skeleton";

/**
 * One issue, before it arrives: the header with its two buttons, then the
 * report, who has it, and the thread, each on its own card. The route's
 * `loading.tsx` and the view's first render both draw this, so the page does
 * not change shape between them.
 */
export function IssueSkeleton() {
  return (
    <PageContainer width="medium" className="mx-auto">
      <PageHeaderSkeleton actions={2} />
      <CardStackSkeleton count={3} rows={2} />
    </PageContainer>
  );
}
