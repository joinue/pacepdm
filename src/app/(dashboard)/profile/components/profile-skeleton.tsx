import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { ReminderPauseSkeleton } from "./reminder-pause-skeleton";

/** A card's title and description, as every profile card opens. */
function CardHeadSkeleton() {
  return (
    <CardHeader className="space-y-2">
      <Skeleton className="h-5 w-40" />
      <Skeleton className="h-4 w-64" />
    </CardHeader>
  );
}

/**
 * The email-preference checkboxes while the saved prefs load: one row per
 * notification type, divided as the real rows are, and the save button.
 */
export function EmailPrefsSkeleton({ rows }: { rows: number }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i}>
          {i > 0 && <Separator className="my-3" />}
          <div className="flex items-start gap-3">
            <Skeleton className="mt-0.5 size-4 shrink-0 rounded-sm" />
            <div className="flex-1 space-y-1.5">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-3 w-56" />
            </div>
          </div>
        </div>
      ))}
      <div className="pt-2">
        <Skeleton className="h-8 w-36 rounded-control" />
      </div>
    </>
  );
}

/**
 * The profile page's cards: picture, account details, email notifications,
 * project board reminders (for those who see the board), change password. The route's `loading.tsx` used to draw one
 * generic form card.
 */
export function ProfileCardsSkeleton({ prefRows }: { prefRows: number }) {
  return (
    <>
      <Card>
        <CardHeadSkeleton />
        <CardContent className="flex items-center gap-4">
          <Skeleton className="size-16 shrink-0 rounded-full" />
          <div className="space-y-2">
            <Skeleton className="h-8 w-32 rounded-control" />
            <Skeleton className="h-3 w-64" />
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeadSkeleton />
        <CardContent>
          <div className="grid grid-cols-2 gap-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="contents">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-4 w-36" />
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeadSkeleton />
        <CardContent className="space-y-3">
          <EmailPrefsSkeleton rows={prefRows} />
        </CardContent>
      </Card>
      <ReminderPauseSkeleton />
      <Card>
        <CardHeadSkeleton />
        <CardContent className="space-y-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="space-y-2">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-8 w-full rounded-control" />
            </div>
          ))}
          <Skeleton className="h-8 w-36 rounded-control" />
        </CardContent>
      </Card>
    </>
  );
}
