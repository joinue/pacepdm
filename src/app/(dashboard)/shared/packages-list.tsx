"use client";

import { Package } from "@/components/icons";
import { EmptyState } from "@/components/ui/empty-state";
import { FormattedDate } from "@/components/ui/formatted-date";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { errorMessage } from "@/lib/api-client";

export interface PackageSummary {
  id: string;
  name: string;
  note: string | null;
  createdAt: string;
  createdByName: string | null;
  itemCount: number;
  activeLinkCount: number;
}

/** The workspace's share packages: what each holds and how many links reach it. */
export function PackagesList({
  packages,
  loading,
  error,
  onOpen,
}: {
  packages: PackageSummary[] | null;
  loading: boolean;
  error: Error | null;
  onOpen: (packageId: string) => void;
}) {
  if (error) return <p className="py-6 text-sm text-destructive">{errorMessage(error)}</p>;
  if (loading && !packages) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-11 w-full" />
        ))}
      </div>
    );
  }
  if (!packages || packages.length === 0) {
    return (
      <EmptyState
        icon={Package}
        title="No packages yet"
        description='A package is one link to several parts and files. Make one with "Add to package" on a part, or by selecting files in the vault and choosing Share.'
      />
    );
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Package</TableHead>
          <TableHead>Items</TableHead>
          <TableHead>Working links</TableHead>
          <TableHead>Created</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {packages.map((p) => (
          <TableRow
            key={p.id}
            data-testid="package-row"
            className="cursor-pointer"
            onClick={() => onOpen(p.id)}
          >
            <TableCell className="max-w-xs">
              <button
                type="button"
                className="truncate text-left font-medium underline-offset-2 hover:underline"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpen(p.id);
                }}
              >
                {p.name}
              </button>
              {p.note && <div className="truncate text-xs text-muted-foreground">{p.note}</div>}
            </TableCell>
            <TableCell className="text-xs">{p.itemCount}</TableCell>
            <TableCell className="text-xs">
              {p.activeLinkCount === 0 ? (
                <span className="text-muted-foreground">None</span>
              ) : (
                p.activeLinkCount
              )}
            </TableCell>
            <TableCell className="text-xs">
              <FormattedDate date={p.createdAt} variant="date" />
              <div className="text-muted-foreground">
                {p.createdByName ?? "Someone no longer here"}
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
