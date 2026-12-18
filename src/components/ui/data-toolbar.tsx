"use client";

import * as React from "react";

import { Search } from "@/components/icons";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

/**
 * The row above a list page's table: search on the left, the page's
 * filters beside it, and actions about the list (export, options) on the
 * right. One shape for every list, so the search box sits in the same place
 * on vendors, parts and lead times.
 *
 * The search is a fixed width from `sm`, not `flex-1`: a box that grew to
 * fill the row moved every time a filter beside it appeared. On a phone the
 * search takes the full width and filters and actions wrap below it.
 *
 * The page's create button stays in `PageHeader`. This row is about the
 * list, not about adding to it. Where a page has filters as wide as the
 * parts library's, its import and export stay in the header too, or the
 * row wraps at a laptop's width.
 */
export function DataToolbar({
  search,
  filters,
  actions,
  className,
}: {
  search?: {
    value: string;
    onChange: (value: string) => void;
    placeholder: string;
    /** For a screen reader when the placeholder is shorter than the job. */
    label?: string;
  };
  filters?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      data-slot="data-toolbar"
      className={cn("flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center", className)}
    >
      {search && (
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 w-3.5 h-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={search.value}
            onChange={(e) => search.onChange(e.target.value)}
            placeholder={search.placeholder}
            aria-label={search.label ?? search.placeholder}
            className="pl-8"
          />
        </div>
      )}
      {/* On a phone, filters and actions share the row under the search
          rather than taking a line each; from `sm` the wrapper dissolves
          (`contents`) and they sit in the search's row. */}
      {(filters || actions) && (
        <div className="flex flex-wrap items-center gap-2 sm:contents">
          {filters && <div className="flex min-w-0 flex-wrap items-center gap-2">{filters}</div>}
          {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
        </div>
      )}
    </div>
  );
}

/**
 * Quick filters as a segmented control, each with how many rows it holds:
 * "All 1,204 · WIP 310 · Released 862". Use it for the one field people
 * filter by most; the rest go in a select beside it.
 *
 * On a phone a row too wide for the screen scrolls sideways rather than
 * wrapping, so the thumb keeps sliding along one line.
 *
 * A count of `null` is one not known yet: it holds the room of a two-digit
 * number, so the row does not widen when the counts land. Beside an open ECO
 * that widening wrapped the segments onto a second line and pushed the list
 * down. Leave `count` out for a segment that never shows one.
 */
export function FilterSegments<V extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: V;
  onChange: (value: V) => void;
  options: readonly { value: V; label: string; count?: number | null }[];
  /** What the segments filter by, for a screen reader. */
  label: string;
}) {
  return (
    <Tabs value={value} onValueChange={(v) => onChange(v as V)} className="max-w-full min-w-0">
      <div className="max-w-full overflow-x-auto">
        {/* `max-w-none`: the list's own `max-w-full` with `justify-center`
            would centre an overflowing row, putting its start out of reach. */}
        <TabsList aria-label={label} className="max-w-none">
          {options.map((option) => (
            <TabsTrigger key={option.value} value={option.value} className="font-medium">
              {option.label}
              {option.count != null ? (
                <span className="tabular-nums text-xs font-normal text-muted-foreground">
                  {option.count.toLocaleString()}
                </span>
              ) : (
                option.count === null && (
                  <span className="invisible tabular-nums text-xs font-normal" aria-hidden="true">
                    00
                  </span>
                )
              )}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
    </Tabs>
  );
}
