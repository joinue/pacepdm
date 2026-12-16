import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/*
 * The vault list's own placeholder, shaped like what it stands in for: the
 * grouped card list on a phone, and on a desktop the fixed-layout table with
 * the same columns appearing at the same widths (see `COL` in
 * vault-file-list). Used by the route's loading.tsx and by the list's first
 * load, so the page goes skeleton → rows with no text step in between.
 */

// Name widths vary so the placeholder reads as a list of different names.
const NAME_WIDTHS = ["w-2/3", "w-1/2", "w-3/4", "w-2/5", "w-3/5", "w-1/2", "w-2/3", "w-1/3"];

function PhoneRows({ rows }: { rows: number }) {
  return (
    <div className="rounded-card bg-card p-1 shadow-soft md:hidden">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 py-2 pr-1 pl-2.5">
          <Skeleton className="size-10 shrink-0 rounded-md" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className={cn("h-4", NAME_WIDTHS[i % NAME_WIDTHS.length])} />
            <Skeleton className="h-3 w-1/2" />
          </div>
          <div className="size-11 shrink-0" />
        </div>
      ))}
    </div>
  );
}

function DesktopRows({ rows }: { rows: number }) {
  const cell = "h-12 px-2 align-middle";
  return (
    // Flat, like the table it stands in for: no card, and pulled out by the
    // same 8px so the first column lines up with the page title.
    <div className="-mx-2 hidden md:block">
      <table className="w-full table-fixed text-sm">
        <thead>
          <tr className="h-9 border-b">
            <th className="w-10" />
            <th className="w-12" />
            <th className={cell}>
              <Skeleton className="h-3.5 w-14" />
            </th>
            <th className={cn("hidden w-36 lg:table-cell", cell)}>
              <Skeleton className="h-3.5 w-12" />
            </th>
            <th className={cn("w-24", cell)}>
              <Skeleton className="h-3.5 w-8" />
            </th>
            <th className={cn("w-32", cell)}>
              <Skeleton className="h-3.5 w-10" />
            </th>
            <th className={cn("hidden w-24 xl:table-cell", cell)}>
              <Skeleton className="h-3.5 w-8" />
            </th>
            <th className={cn("hidden w-32 xl:table-cell", cell)}>
              <Skeleton className="h-3.5 w-16" />
            </th>
            <th className="w-12" />
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: rows }, (_, i) => (
            <tr key={i} className="border-b last:border-0">
              <td className={cell}>
                <Skeleton className="size-4 rounded" />
              </td>
              <td className={cell}>
                <Skeleton className="size-8 rounded-md" />
              </td>
              <td className={cn(cell, "space-y-2")}>
                <Skeleton className={cn("h-4", NAME_WIDTHS[i % NAME_WIDTHS.length])} />
                <Skeleton className="h-3 w-1/3 xl:hidden" />
              </td>
              <td className={cn("hidden lg:table-cell", cell)}>
                <Skeleton className="h-4 w-20" />
              </td>
              <td className={cell}>
                <Skeleton className="h-4 w-8" />
              </td>
              <td className={cell}>
                <Skeleton className="h-5 w-16 rounded-full" />
              </td>
              <td className={cn("hidden xl:table-cell", cell)}>
                <Skeleton className="h-4 w-14" />
              </td>
              <td className={cn("hidden xl:table-cell", cell)}>
                <Skeleton className="h-4 w-20" />
              </td>
              <td />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function VaultListSkeleton({ rows = 10 }: { rows?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading files">
      <PhoneRows rows={Math.min(rows, 8)} />
      <DesktopRows rows={rows} />
    </div>
  );
}
