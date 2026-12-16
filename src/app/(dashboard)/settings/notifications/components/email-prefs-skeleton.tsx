import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";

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
