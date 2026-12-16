"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * `card`: the table sits in a card the caller draws (a table among other
 * content: a sheet, a BOM's items). `flat`: the table is the page, so it
 * sits straight on the panel with no box. Its first and last columns'
 * text lines up with the page title, and the row hover runs a little past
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
        className={cn("relative overflow-x-auto", variant === "flat" ? "-mx-2" : "w-full")}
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
        flat ? "h-9 text-xs text-muted-foreground" : "h-10 text-foreground",
        className
      )}
      {...props}
    />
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

export { Table, TableBody, TableFooter, TableHead, TableRow, TableCell, TableCaption, TableHeader };
