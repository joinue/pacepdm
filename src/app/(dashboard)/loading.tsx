import { cookies } from "next/headers";
import { PageContainer } from "@/components/ui/page-container";
import {
  ActivitySkeleton,
  GettingStartedSkeleton,
  NeedsYouSkeleton,
  StartSomethingSkeleton,
} from "./components/home/skeletons";
import { decodeHomeShape, HOME_SHAPE_COOKIE } from "./components/home/home-shape";

/**
 * Home, in the shape it last had for this person (docs/plans/home-page.md):
 * the getting-started card, the Start something row, "Needs you" and recent
 * activity, each only where the page drew it. The page records that shape in
 * a cookie (`HomeShapeCookie`); reading it costs nothing, unlike the
 * preferences it comes from. With no cookie, Home as it comes.
 *
 * This is also the fallback for any dashboard route without its own
 * `loading.tsx`, and for anything a layout awaits above a route's own
 * boundary — which is why the admin gates suspend with their segment's
 * skeleton rather than letting this one show on the way into /admin.
 */
export default async function DashboardLoading() {
  const shape = decodeHomeShape((await cookies()).get(HOME_SHAPE_COOKIE)?.value);
  return (
    <PageContainer>
      {shape.gettingStarted && <GettingStartedSkeleton />}
      {shape.startActions > 0 && <StartSomethingSkeleton count={shape.startActions} />}
      {shape.needsYou && <NeedsYouSkeleton />}
      {shape.activity && <ActivitySkeleton />}
    </PageContainer>
  );
}
