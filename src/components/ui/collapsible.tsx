"use client";

import * as React from "react";
import { Collapsible as CollapsiblePrimitive } from "@base-ui/react/collapsible";

import { ChevronRight } from "@/components/icons";
import { cn } from "@/lib/utils";

/**
 * Something that opens in place: a stored audit entry, a BOM's affected
 * items, a share link's activity, earlier replies.
 *
 * The panel unrolls rather than appearing in one frame, and rolls back up on
 * close. It animates `grid-template-rows` from 0fr to 1fr, not a measured
 * height, so content that grows after it opens (a list that fetches on
 * open) is never clipped to the height it had at first.
 *
 * `className` styles the content box inside the fold. Put padding there and
 * not on a wrapper outside, or the padding stays behind when the rest folds
 * away.
 */
function Collapsible({ ...props }: CollapsiblePrimitive.Root.Props) {
  return <CollapsiblePrimitive.Root data-slot="collapsible" {...props} />;
}

function CollapsibleTrigger({ ...props }: CollapsiblePrimitive.Trigger.Props) {
  return <CollapsiblePrimitive.Trigger data-slot="collapsible-trigger" {...props} />;
}

function CollapsibleContent({
  className,
  children,
  ...props
}: Omit<CollapsiblePrimitive.Panel.Props, "className"> & { className?: string }) {
  return (
    <CollapsiblePrimitive.Panel
      data-slot="collapsible-content"
      className="grid grid-rows-[1fr] transition-[grid-template-rows,opacity] duration-260 ease-ios data-starting-style:grid-rows-[0fr] data-starting-style:opacity-0 data-ending-style:grid-rows-[0fr] data-ending-style:opacity-0 data-ending-style:duration-200"
      {...props}
    >
      {/* The clip and the padding are two boxes: a box with padding cannot
          shrink below it, so padding on the clip would stay as a sliver. */}
      <div className="min-h-0 overflow-hidden">
        <div className={className}>{children}</div>
      </div>
    </CollapsiblePrimitive.Panel>
  );
}

/**
 * The chevron beside something that expands. It turns a quarter rather than
 * being swapped for a different glyph, so the eye sees the change.
 *
 * Inside a `CollapsibleTrigger` it follows the trigger by itself. A tree row
 * that manages its own open state passes `open`.
 */
function DisclosureChevron({ open, className }: { open?: boolean; className?: string }) {
  return (
    <ChevronRight
      aria-hidden="true"
      data-slot="disclosure-chevron"
      className={cn(
        "shrink-0 transition-transform duration-260 ease-ios",
        open === undefined ? "in-data-panel-open:rotate-90" : open && "rotate-90",
        className
      )}
    />
  );
}

export { Collapsible, CollapsibleTrigger, CollapsibleContent, DisclosureChevron };
