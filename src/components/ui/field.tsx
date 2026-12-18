import * as React from "react";

import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/**
 * One form field: its label, the control, and an optional hint below. Owns
 * the space between them, so every form in the app spaces its fields the
 * same way instead of each picking `space-y-1`, `1.5` or `2`.
 *
 * Lay fields out in a grid that is one column on a phone:
 * `grid grid-cols-1 gap-4 sm:grid-cols-2`, and `sm:col-span-2` for a field
 * that takes the full width. Pass the control's id as `htmlFor`, so a tap on
 * the label reaches the field.
 *
 * Do not shrink the control's text from the call site (`text-sm`, `text-xs`
 * on an Input or Textarea): the primitive keeps 16px on phones because iOS
 * zooms the page into any field with smaller text.
 *
 * A Select inside a Field fills its column, as an Input does; a trigger
 * sized to its value leaves a row of fields ragged.
 */
function Field({
  label,
  htmlFor,
  hint,
  className,
  children,
}: {
  label: React.ReactNode;
  htmlFor?: string;
  /** A line of help under the control. */
  hint?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      data-slot="field"
      className={cn("flex min-w-0 flex-col gap-2 *:data-[slot=select-trigger]:w-full", className)}
    >
      <Label htmlFor={htmlFor} className="leading-snug">
        {label}
      </Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export { Field };
