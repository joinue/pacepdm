import { Skeleton } from "@/components/ui/skeleton";
import { VaultListSkeleton } from "@/components/vault/vault-list-skeleton";

/**
 * The vault browser's real chrome: the breadcrumb heading (the vault icon and
 * the folder name) with its action buttons, the search row, then the list —
 * the card list on a phone, the table on a desktop. Spaced like
 * `VaultBrowser` (`space-y-4`), not like a `PageContainer`, so nothing moves
 * when the page lands.
 *
 * No state filter beside the search: the toolbar only shows it when the
 * folder holds files in more than one lifecycle state, which most don't.
 */
export default function VaultLoading() {
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <Skeleton className="size-6 rounded" />
          <Skeleton className="h-8 w-40" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-8 w-9 sm:w-28" />
          <Skeleton className="h-8 w-9 sm:w-20" />
          <Skeleton className="h-8 w-9 sm:w-24" />
        </div>
      </div>
      <Skeleton className="h-9 w-full" />
      <VaultListSkeleton />
    </div>
  );
}
