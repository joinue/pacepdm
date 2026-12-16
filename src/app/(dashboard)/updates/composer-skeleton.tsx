"use client";

import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { usePermissions } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";

/**
 * The composer card while the page loads, drawn only for people who can post:
 * the same check the view makes before it renders the real one.
 *
 * A client component so the route's `loading.tsx` can ask. The fallback renders
 * inside the dashboard layout's `TenantProvider`, so the permissions are
 * already on the client and nothing waits on the server. Leaving the card out
 * for everyone made the page jump by its height for every poster, the moment
 * the view replaced the route skeleton.
 *
 * Mirrors the composer: the writer's face, the text box at its minimum
 * height, then the row of kind, attach and Post.
 */
export function ComposerSkeleton() {
  const { can } = usePermissions();
  if (!can(PERMISSIONS.CHANGELOG_POST)) return null;

  return (
    <Card>
      <CardContent className="flex gap-3">
        <Skeleton className="hidden size-8 shrink-0 rounded-full sm:block" />
        <div className="min-w-0 flex-1 space-y-3">
          <Skeleton className="h-16 w-full rounded-control" />
          <div className="flex items-center gap-2">
            <Skeleton className="h-7 w-28 rounded-control" />
            <Skeleton className="size-7 rounded-full" />
            <div className="flex-1" />
            <Skeleton className="h-8 w-16 rounded-control" />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
