import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { PageContainer, type PageContainerProps } from "@/components/ui/page-container";
import { cn } from "@/lib/utils";

/**
 * Page-shaped loading skeletons.
 *
 * Every dashboard route is dynamic (the layout reads the session cookie), so
 * `<Link>` prefetches the route only as far as the nearest loading boundary.
 * For a long time that boundary was the single generic `(dashboard)/loading`
 * — five stat cards and an activity feed — which is the right shape for the
 * dashboard home and the wrong shape for every list, detail, and form page
 * under it. The prefetched fallback appeared instantly and then shifted hard
 * into a completely different layout.
 *
 * These compositions exist so a route-level `loading.tsx` can declare the
 * shape it actually resolves to in two or three lines, rather than each one
 * hand-rolling `<Skeleton>` stacks that drift from the page they stand in for.
 *
 * Match the skeleton to the page's real chrome — same header, same table
 * columns, same card count. A skeleton that lies is worse than a spinner.
 */

/**
 * The `PageHeader` title block: title, optional description, and the action
 * slot. `actions` is a button count (`true` means one), because a header with
 * Export, Import and New collapses visibly into a single placeholder — or
 * `"search"` for a header whose action slot holds a search field (releases).
 *
 * `description` defaults to on, but most list pages have none — pass
 * `description={false}` wherever the real `PageHeader` omits it.
 */
export function PageHeaderSkeleton({
  description = true,
  actions = false,
}: {
  description?: boolean;
  actions?: boolean | number | "search";
}) {
  const actionCount = actions === "search" ? 0 : actions === true ? 1 : actions || 0;
  // Laid out like PageHeader: the actions pinned beside the title at every width,
  // small on a phone (icons for the secondary ones, a short word for the
  // primary), the description underneath both.
  return (
    <header className="space-y-2">
      <div className="flex items-start justify-between gap-4">
        <Skeleton className="h-8 w-48 max-sm:w-36" />
        {actions === "search" && <Skeleton className="h-8 w-40 shrink-0 rounded-control sm:w-64" />}
        {actionCount > 0 && (
          <div className="mt-0.5 flex shrink-0 items-center gap-2">
            {Array.from({ length: actionCount }).map((_, i) => (
              <Skeleton
                key={i}
                className={cn(
                  "h-7 rounded-control",
                  i === actionCount - 1 ? "w-28 max-sm:w-16" : "w-24 max-sm:w-7"
                )}
              />
            ))}
          </div>
        )}
      </div>
      {description && <Skeleton className="h-4 w-72 max-w-full" />}
    </header>
  );
}

/**
 * A table with a header row and `rows` body rows, on the same
 * `rounded-card bg-card shadow-soft` surface the real tables sit on — a
 * bordered box here swapped for a shadowed card the moment data landed.
 * Count `columns` the way the real table does, including the narrow
 * checkbox, thumbnail and row-action columns.
 */
export function TableSkeleton({
  rows = 8,
  columns = 4,
  flat = false,
}: {
  rows?: number;
  columns?: number;
  /** Stands in for a `<Table variant="flat">`: no card, rows as tall as the real ones. */
  flat?: boolean;
}) {
  if (flat) {
    return (
      <div>
        <div className="flex h-9 items-center gap-4 border-b">
          {Array.from({ length: columns }).map((_, i) => (
            <Skeleton key={i} className="h-3 flex-1" />
          ))}
        </div>
        {Array.from({ length: rows }).map((_, r) => (
          <div key={r} className="flex h-12 items-center gap-4 border-b last:border-0">
            {Array.from({ length: columns }).map((_, c) => (
              <Skeleton key={c} className="h-4 flex-1" />
            ))}
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="rounded-card bg-card shadow-soft">
      <div className="flex gap-4 border-b p-3">
        {Array.from({ length: columns }).map((_, i) => (
          <Skeleton key={i} className="h-4 flex-1" />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex gap-4 border-b p-3 last:border-0">
          {Array.from({ length: columns }).map((_, c) => (
            <Skeleton key={c} className="h-4 flex-1" />
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * The search + filter row above a list: a search field that fills the row,
 * then `filters` selects or buttons beside it. Every real toolbar here lets
 * the search grow (`flex-1`); a fixed-width search jumped when they landed.
 *
 * Two real toolbar shapes:
 *
 *   - Stacked on a phone (the default): full-width selects under the search,
 *     side by side from `sm`. `widths` gives each select its `sm:` width when
 *     it is not the default `sm:w-28`, so the search field does not resize
 *     when the page lands.
 *   - `inline`: one row at every size, the buttons icon-only below `sm`
 *     (audit log, search). Drawn stacked, the phone skeleton was two rows
 *     taller than the page it stood in for.
 */
export function ToolbarSkeleton({
  filters = 2,
  inline = false,
  widths = [],
}: {
  filters?: number;
  inline?: boolean;
  widths?: string[];
}) {
  return (
    <div className={cn("flex gap-2", !inline && "flex-col sm:flex-row")}>
      <Skeleton className="h-8 flex-1 rounded-control" />
      {Array.from({ length: filters }).map((_, i) => (
        <Skeleton
          key={i}
          className={cn(
            "h-8 shrink-0 rounded-control",
            inline ? "w-8" : "w-full",
            widths[i] ?? "sm:w-28"
          )}
        />
      ))}
    </div>
  );
}

/**
 * Stands in for a `DataToolbar`: the fixed-width search, then one block per
 * filter (give each its width, e.g. "w-72" for segments), then `actions`
 * small buttons on the right.
 */
export function DataToolbarSkeleton({
  filters = [],
  actions = 0,
}: {
  filters?: string[];
  actions?: number;
}) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <Skeleton className="h-8 w-full rounded-control sm:w-64" />
      {filters.map((width, i) => (
        <Skeleton key={i} className={cn("h-8 max-w-full rounded-control", width)} />
      ))}
      {actions > 0 && (
        <div className="flex gap-2 sm:ml-auto">
          {Array.from({ length: actions }).map((_, i) => (
            <Skeleton key={i} className="h-8 w-24 rounded-control" />
          ))}
        </div>
      )}
    </div>
  );
}

/** A row of summary cards. */
export function CardGridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
      {Array.from({ length: count }).map((_, i) => (
        <Card key={i}>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-4 w-4 rounded" />
          </CardHeader>
          <CardContent className="space-y-2">
            <Skeleton className="h-7 w-12" />
            <Skeleton className="h-3 w-20" />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

/** A stack of labelled form fields inside a card. */
export function FormSkeleton({ fields = 5 }: { fields?: number }) {
  return (
    <Card>
      <CardHeader className="space-y-2">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-4 w-64" />
      </CardHeader>
      <CardContent className="space-y-4">
        {Array.from({ length: fields }).map((_, i) => (
          <div key={i} className="space-y-2">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-8 w-full rounded-control" />
          </div>
        ))}
        <Skeleton className="h-8 w-24 rounded-control" />
      </CardContent>
    </Card>
  );
}

/** A stack of list rows — the card/divider layout most pages use over a table. */
export function ListRowsSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <Card>
      <CardContent className="divide-y p-0">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="flex items-center gap-3 p-3">
            <Skeleton className="h-8 w-8 shrink-0 rounded-md" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-3 w-1/2" />
            </div>
            <Skeleton className="h-5 w-16 shrink-0" />
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

/**
 * Records that each get their own card — a title and description in the
 * header, then `rows` lines of content (members, states, steps) — stacked, or
 * in the two-column grid that roles and approval groups use. Not rows divided
 * inside one card; that is `ListRowsSkeleton`.
 */
export function CardStackSkeleton({
  count = 3,
  rows = 3,
  columns = "one",
}: {
  count?: number;
  rows?: number;
  columns?: "one" | "two";
}) {
  return (
    <div className={columns === "two" ? "grid grid-cols-1 gap-4 lg:grid-cols-2" : "space-y-4"}>
      {Array.from({ length: count }).map((_, i) => (
        <Card key={i}>
          <CardHeader className="space-y-2">
            <div className="flex items-center gap-2">
              <Skeleton className="size-4 rounded" />
              <Skeleton className="h-5 w-40" />
            </div>
            <Skeleton className="h-4 w-64" />
          </CardHeader>
          <CardContent className="space-y-3">
            {Array.from({ length: rows }).map((_, r) => (
              <div key={r} className="flex items-center gap-3">
                <Skeleton className="size-6 shrink-0 rounded-full" />
                <Skeleton className={cn("h-4", r % 2 ? "w-1/3" : "w-1/2")} />
                <Skeleton className="ml-auto h-5 w-16" />
              </div>
            ))}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

/** A `TabsList`: the segmented control every Tabs variant draws now. */
const TABS_WIDTHS = { 2: "w-64", 3: "w-80" } as const;

export function TabsSkeleton({ tabs = 2 }: { tabs?: keyof typeof TABS_WIDTHS }) {
  return <Skeleton className={cn("h-8 rounded-control", TABS_WIDTHS[tabs])} />;
}

/**
 * A single record on its own page: title block, then stacked sections.
 *
 * Releases are the one detail page with no list beside them — they are opened
 * from a link, not picked out of a column — so they get the page's own
 * `max-w-5xl` reading width rather than a two-pane split.
 */
export function RecordPageSkeleton({
  sections = 3,
  columns = 5,
  rows = 3,
  summary = false,
}: {
  sections?: number;
  /** Every manifest table (parts, files, BOMs) has five. */
  columns?: number;
  rows?: number;
  /** A card of a few lines between the title block and the sections. */
  summary?: boolean;
}) {
  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <Skeleton className="h-3 w-16" />
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-4 w-72" />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Skeleton className="h-8 w-28" />
          <Skeleton className="h-8 w-32" />
        </div>
      </div>
      {summary && (
        <div className="space-y-2 rounded-card bg-card p-4 shadow-soft">
          <Skeleton className="h-3 w-40" />
          <Skeleton className="h-4 w-64 max-w-full" />
        </div>
      )}
      {Array.from({ length: sections }).map((_, i) => (
        <section key={i} className="space-y-2">
          <Skeleton className="h-4 w-32" />
          <TableSkeleton rows={rows} columns={columns} />
        </section>
      ))}
    </div>
  );
}

/**
 * The standard list page: header, toolbar, table. Covers most of the
 * dashboard, so those routes need only re-export it with counts that match
 * their real page — the header's description and buttons, the toolbar's
 * filters, and the table's columns.
 */
export function ListPageSkeleton({
  rows = 8,
  columns = 4,
  description = true,
  actions = 1,
  toolbar = true,
  filters = 2,
  filterWidths,
  width,
}: {
  rows?: number;
  columns?: number;
  description?: boolean;
  actions?: boolean | number | "search";
  toolbar?: boolean;
  filters?: number;
  /** Each filter's `sm:` width, where it is not the default; see `ToolbarSkeleton`. */
  filterWidths?: string[];
  width?: PageContainerProps["width"];
}) {
  return (
    <PageContainer width={width}>
      <PageHeaderSkeleton description={description} actions={actions} />
      {toolbar && <ToolbarSkeleton filters={filters} widths={filterWidths} />}
      <TableSkeleton rows={rows} columns={columns} />
    </PageContainer>
  );
}
