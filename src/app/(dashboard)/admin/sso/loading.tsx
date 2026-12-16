import { Skeleton } from "@/components/ui/skeleton";
import { PageContainer } from "@/components/ui/page-container";
import { CardStackSkeleton, FormSkeleton, PageHeaderSkeleton } from "@/components/ui/page-skeleton";

/** Header with its description, the two-field "Add a domain" card, then the domain cards. */
export default function AdminSsoLoading() {
  return (
    <PageContainer width="medium">
      <PageHeaderSkeleton />
      <FormSkeleton fields={2} />
      <div className="space-y-4">
        <Skeleton className="h-4 w-20" />
        <CardStackSkeleton count={2} rows={2} />
      </div>
    </PageContainer>
  );
}
