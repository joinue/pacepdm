import { PageContainer } from "@/components/ui/page-container";
import { ActivitySkeleton, NeedsYouSkeleton } from "./components/home/skeletons";

/**
 * Home: "Needs you", then recent activity (docs/plans/home-page.md).
 *
 * This is also the fallback for any dashboard route without its own
 * `loading.tsx`, and for anything a layout awaits above a route's own
 * boundary — which is why the admin gates suspend with their segment's
 * skeleton rather than letting this one show on the way into /admin.
 */
export default function DashboardLoading() {
  return (
    <PageContainer>
      <NeedsYouSkeleton />
      <ActivitySkeleton />
    </PageContainer>
  );
}
