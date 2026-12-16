"use client";

import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { usePermissions } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";

/**
 * The reminder pause form while its settings load: the date, the cover, the
 * button, and the two-line note under them.
 */
export function PauseFormSkeleton() {
  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-8 w-44 rounded-control" />
        </div>
        <div className="space-y-1.5">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-8 w-48 rounded-control" />
        </div>
        <Skeleton className="h-8 w-32 rounded-control" />
      </div>
      <div className="space-y-1.5">
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-2/3" />
      </div>
    </>
  );
}

/**
 * The reminder pause card in the route's skeleton, for the people the page
 * shows it to. Without it the password card dropped by a whole card's height
 * when the page landed. A client component because it asks the same
 * permission the card does; the fallback renders inside TenantProvider.
 */
export function ReminderPauseSkeleton() {
  const { can } = usePermissions();
  if (!can(PERMISSIONS.PROJECT_VIEW)) return null;
  return (
    <Card>
      <CardHeader className="space-y-2">
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-3/4" />
      </CardHeader>
      <CardContent className="space-y-4">
        <PauseFormSkeleton />
      </CardContent>
    </Card>
  );
}
