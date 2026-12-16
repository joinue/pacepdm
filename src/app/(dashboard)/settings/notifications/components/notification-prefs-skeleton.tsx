import { Fragment } from "react";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * The notification choices while they load: the two column headings, one row
 * per notification type with its two boxes, divided as the real rows are, and
 * the save button.
 */
export function NotificationPrefsSkeleton({ rows }: { rows: number }) {
  return (
    <>
      <div className="grid grid-cols-[1fr_auto_auto] items-start gap-x-6">
        <span />
        <Skeleton className="h-4 w-10" />
        <Skeleton className="h-4 w-10" />
        {Array.from({ length: rows }).map((_, i) => (
          <Fragment key={i}>
            <Separator className="col-span-3 my-3" />
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-3 w-56" />
            </div>
            <Skeleton className="mt-0.5 size-4 justify-self-center rounded-sm" />
            <Skeleton className="mt-0.5 size-4 justify-self-center rounded-sm" />
          </Fragment>
        ))}
      </div>
      <div className="pt-2">
        <Skeleton className="h-8 w-36 rounded-control" />
      </div>
    </>
  );
}
