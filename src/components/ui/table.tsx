"use client";

import * as React from "react";

import { ArrowDown, ArrowUp } from "@/components/icons";
import { cn } from "@/lib/utils";
import type { SortDir, SortState } from "@/hooks/use-table-sort";

/**
 * `card`: the table sits in a card the caller draws (a table among other
 * content: a sheet, a BOM's items). `flat`: the table is the page, so it
 * sits straight on the panel with no box. Its first and last columns'
 * text lines up with the page title, and the row hover runs a little past
 * it. Its header row sticks to the top of the page as the rows scroll under
 * it. See docs/decisions/ios-design.md.
 */
type TableVariant = "card" | "flat";

const TableVariantContext = React.createContext<TableVariant>("card");

function Table({
  className,
  variant = "card",
  ...props
}: React.ComponentProps<"table"> & { variant?: TableVariant }) {
  return (
    <TableVariantContext.Provider value={variant}>
      <div
        data-slot="table-container"
        data-variant={variant}
        // A flat table clips sideways instead of scrolling: a box that scrolls
        // either way is a scroll container for both, and a sticky header
        // would stick to it (which never scrolls up and down) rather than to
        // the page. Flat tables are fixed-width and drop columns on a phone,
        // so nothing needs a sideways scroll. It stops at --page-sticky-top
        // (app-shell.tsx): under the sticky top bar on a phone, where the
        // page itself scrolls.
        className={cn(
          "relative",
          variant === "flat" ? "-mx-2 overflow-x-clip" : "w-full overflow-x-auto"
        )}
      >
        <table
          data-slot="table"
          className={cn("w-full caption-bottom text-sm", className)}
          {...props}
        />
      </div>
    </TableVariantContext.Provider>
  );
}

function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return <thead data-slot="table-header" className={cn("[&_tr]:border-b", className)} {...props} />;
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return (
    <tbody
      data-slot="table-body"
      className={cn("[&_tr:last-child]:border-0", className)}
      {...props}
    />
  );
}

function TableFooter({ className, ...props }: React.ComponentProps<"tfoot">) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn("border-t bg-muted/50 font-medium [&>tr]:last:border-b-0", className)}
      {...props}
    />
  );
}

function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  const flat = React.useContext(TableVariantContext) === "flat";
  return (
    <tr
      data-slot="table-row"
      className={cn(
        "border-b transition-colors data-[state=selected]:bg-muted",
        flat
          ? "duration-150 ease-ios [tbody_&]:hover:bg-muted/70 [tbody_&]:has-aria-expanded:bg-muted/70"
          : "hover:bg-muted/70 has-aria-expanded:bg-muted/70",
        className
      )}
      {...props}
    />
  );
}

function TableHead({ className, ...props }: React.ComponentProps<"th">) {
  const flat = React.useContext(TableVariantContext) === "flat";
  return (
    <th
      data-slot="table-head"
      className={cn(
        "px-2 text-left align-middle font-medium whitespace-nowrap [&:has([role=checkbox])]:pr-0",
        flat
          ? "sticky top-[var(--page-sticky-top,0px)] z-10 h-9 bg-panel text-xs text-muted-foreground shadow-rule"
          : "h-10 text-foreground",
        className
      )}
      {...props}
    />
  );
}

/**
 * A column header that sorts the table. Click to sort by it; click again to
 * flip. The arrow shows on the sorted column, and faintly under the pointer
 * on the others. `align="right"` for a number column keeps the label on the
 * column's right edge, the arrow on its inside.
 *
 * `firstDir` is the direction a first click picks: "desc" for counts and
 * dates (the most, the newest), "asc" for names.
 */
function TableSortHead<K extends string>({
  sortKey,
  sort,
  onSort,
  firstDir = "asc",
  align = "left",
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"th">, "align"> & {
  sortKey: K;
  sort: SortState<K>;
  onSort: (key: K, firstDir: SortDir) => void;
  firstDir?: SortDir;
  align?: "left" | "right";
}) {
  const active = sort.key === sortKey;
  const Arrow = (active ? sort.dir : firstDir) === "asc" ? ArrowUp : ArrowDown;
  return (
    <TableHead
      aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
      className={cn(align === "right" && "text-right", className)}
      {...props}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey, firstDir)}
        className={cn(
          "group/sort inline-flex max-w-full items-center gap-1 rounded-sm outline-none hover:text-foreground focus-visible:ring-4 focus-visible:ring-focus-ring",
          align === "right" && "flex-row-reverse",
          active && "text-foreground"
        )}
      >
        <span className="truncate">{children}</span>
        <Arrow
          aria-hidden="true"
          className={cn(
            "size-3 shrink-0 transition-opacity duration-150 ease-ios",
            active ? "opacity-100" : "opacity-0 group-hover/sort:opacity-60"
          )}
        />
      </button>
    </TableHead>
  );
}

function TableCell({ className, ...props }: React.ComponentProps<"td">) {
  const flat = React.useContext(TableVariantContext) === "flat";
  return (
    <td
      data-slot="table-cell"
      className={cn(
        "align-middle whitespace-nowrap [&:has([role=checkbox])]:pr-0",
        flat ? "h-12 px-2 py-1.5" : "p-2",
        className
      )}
      {...props}
    />
  );
}

function TableCaption({ className, ...props }: React.ComponentProps<"caption">) {
  return (
    <caption
      data-slot="table-caption"
      className={cn("mt-4 text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

export {
  Table,
  TableBody,
  TableFooter,
  TableHead,
  TableSortHead,
  TableRow,
  TableCell,
  TableCaption,
  TableHeader,
};
