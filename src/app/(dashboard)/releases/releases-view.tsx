"use client";
import { HelpArticleLink } from "@/components/help/help-article-link";
import { HelpButton } from "@/components/help/help-button";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download, ReleasesIcon, SearchX } from "@/components/icons";
import { useFetch } from "@/hooks/use-fetch";
import { errorMessage } from "@/lib/api-client";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { FormattedDate } from "@/components/ui/formatted-date";
import { DataToolbar } from "@/components/ui/data-toolbar";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableSortHead,
} from "@/components/ui/table";
import { sortRows, useTableSort } from "@/hooks/use-table-sort";
import { ReleaseListSkeleton } from "./list-skeleton";
import { RELEASES_URL } from "./initial-requests";
import { cn } from "@/lib/utils";

interface ReleaseListRow {
  id: string;
  name: string;
  ecoId: string;
  ecoNumber: string;
  releasedAt: string;
  note: string | null;
  releasedBy: { fullName: string | null } | null;
  partCount: number;
  fileCount: number;
  bomCount: number;
}

/** "3 parts · 12 files · 1 BOM", skipping whatever is zero. */
function contentsSummary(row: ReleaseListRow): string {
  const bits: string[] = [];
  if (row.partCount) bits.push(`${row.partCount} part${row.partCount === 1 ? "" : "s"}`);
  if (row.fileCount) bits.push(`${row.fileCount} file${row.fileCount === 1 ? "" : "s"}`);
  if (row.bomCount) bits.push(`${row.bomCount} BOM${row.bomCount === 1 ? "" : "s"}`);
  return bits.length ? bits.join(" · ") : "Empty release";
}

export function ReleasesView() {
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");

  // Local debounce feeding the fetch URL — same shape as the vendors and
  // parts pages. `useFetch` aborts the superseded request, so a slow early
  // search can't land on top of a fast later one.
  useEffect(() => {
    const id = setTimeout(() => setDebounced(search), 250);
    return () => clearTimeout(id);
  }, [search]);

  const url = useMemo(() => {
    const params = new URLSearchParams();
    if (debounced.trim()) params.set("q", debounced.trim());
    const qs = params.toString();
    return `${RELEASES_URL}${qs ? `?${qs}` : ""}`;
  }, [debounced]);

  const { data, loading, error } = useFetch<ReleaseListRow[]>(url);
  const router = useRouter();
  // The search runs on the server; the sort runs here, over every release
  // the search returned.
  const { sort, toggle: toggleSort } = useTableSort<"name" | "eco" | "released">({
    key: "released",
    dir: "desc",
  });
  const releases = useMemo(
    () =>
      sortRows(data ?? [], sort, {
        name: (r) => r.name,
        eco: (r) => r.ecoNumber,
        released: (r) => Date.parse(r.releasedAt),
      }),
    [data, sort]
  );

  return (
    <PageContainer>
      <PageHeader
        help={<HelpButton article="releases/release-a-revision" label="How releasing works" />}
        title="Releases"
        description="What each ECO released, frozen as the package that shipped with it. A file released on its own, without an ECO, is not listed here: its own History says when it was released."
      />

      <DataToolbar
        search={{
          value: search,
          onChange: setSearch,
          placeholder: "Search releases",
          label: "Search releases by name or ECO",
        }}
      />

      {error ? (
        <p className="py-12 text-center text-sm text-destructive">{errorMessage(error)}</p>
      ) : loading && !data ? (
        // First load only: each debounced search keystroke is a refetch, and
        // it used to swap the list for this skeleton while you typed.
        <ReleaseListSkeleton />
      ) : releases.length === 0 ? (
        debounced.trim() ? (
          <EmptyState
            icon={SearchX}
            title="No matching releases"
            description="No release name or ECO number matches that search."
          />
        ) : (
          <EmptyState
            icon={ReleasesIcon}
            title="No releases yet"
            help={
              <HelpArticleLink article="releases/release-a-revision">
                How releasing works
              </HelpArticleLink>
            }
            description="A release is recorded when an approved ECO releases its changes. A file released on its own, without an ECO, does not appear here."
          />
        )
      ) : (
        /* A flat table: a release is a record you scan and compare (when, by
           whom, how much went out), not a document you work inside. The
           counts are columns, right-aligned, so they line up down the list.
           On a phone they fold into the summary under the name. */
        <div className={cn("transition-opacity duration-150", loading && "opacity-60")}>
          <Table variant="flat" className="table-fixed">
            <TableHeader>
              <TableRow>
                <TableSortHead sortKey="name" sort={sort} onSort={toggleSort}>
                  Release
                </TableSortHead>
                <TableSortHead
                  sortKey="eco"
                  sort={sort}
                  onSort={toggleSort}
                  className="hidden w-28 sm:table-cell"
                >
                  ECO
                </TableSortHead>
                <TableSortHead
                  sortKey="released"
                  sort={sort}
                  onSort={toggleSort}
                  firstDir="desc"
                  className="hidden w-48 md:table-cell"
                >
                  Released
                </TableSortHead>
                <TableHead className="hidden w-16 text-right lg:table-cell">Parts</TableHead>
                <TableHead className="hidden w-16 text-right lg:table-cell">Files</TableHead>
                <TableHead className="hidden w-16 text-right lg:table-cell">BOMs</TableHead>
                <TableHead className="w-10">
                  <span className="sr-only">Download</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {releases.map((release) => (
                <TableRow
                  key={release.id}
                  className="cursor-pointer"
                  onClick={() => router.push(`/releases/${release.id}`)}
                >
                  <TableCell>
                    <Link
                      href={`/releases/${release.id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="block truncate font-medium focus-visible:underline focus-visible:outline-none"
                      title={release.name}
                    >
                      {release.name}
                    </Link>
                    <p className="truncate text-xs text-muted-foreground lg:hidden">
                      <span className="font-mono sm:hidden">{release.ecoNumber} · </span>
                      <span className="md:hidden">
                        <FormattedDate date={release.releasedAt} variant="date" />
                        {" · "}
                      </span>
                      {contentsSummary(release)}
                    </p>
                  </TableCell>
                  <TableCell className="hidden font-mono text-xs text-muted-foreground sm:table-cell">
                    {release.ecoNumber}
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    <FormattedDate date={release.releasedAt} variant="datetime" />
                    {release.releasedBy?.fullName && (
                      <p className="truncate text-xs text-muted-foreground">
                        {release.releasedBy.fullName}
                      </p>
                    )}
                  </TableCell>
                  {[release.partCount, release.fileCount, release.bomCount].map((n, i) => (
                    <TableCell
                      key={i}
                      className={cn(
                        "hidden text-right tabular-nums lg:table-cell",
                        !n && "text-muted-foreground"
                      )}
                    >
                      {n || "—"}
                    </TableCell>
                  ))}
                  <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                    <a
                      href={`/api/releases/${release.id}/zip`}
                      className="inline-flex rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                      aria-label={`Download ${release.name} as ZIP`}
                      title="Download ZIP"
                    >
                      <Download className="size-4" />
                    </a>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </PageContainer>
  );
}
