"use client";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * The Save for a long form, kept in view. It appears once the form holds a
 * change and stays stuck to the bottom of the screen until it is saved or
 * discarded, so nobody has to know to scroll down to find a button.
 *
 * Put it last inside the `<form>`: Save is the form's submit button, so Enter
 * in a field and a click here go through the same handler. Pair it with
 * `useUnsavedChangesGuard(dirty)` so leaving with the change asks first.
 *
 * For one-tick choices that are the person's own, save on change instead
 * (the notification preferences are the reference); this bar is for forms
 * whose change reaches everyone and deserves a deliberate Save.
 */
export function UnsavedChangesBar({
  dirty,
  saving,
  onDiscard,
  saveLabel = "Save changes",
  className,
}: {
  dirty: boolean;
  saving: boolean;
  onDiscard: () => void;
  saveLabel?: string;
  className?: string;
}) {
  // Kept on screen while saving, so the bar does not vanish under the click.
  if (!dirty && !saving) return null;
  return (
    <div
      role="region"
      aria-label="Unsaved changes"
      className={cn(
        "sticky bottom-4 z-20 flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 shadow-pop animate-in fade-in slide-in-from-bottom-2",
        className
      )}
    >
      <p className="flex-1 text-sm font-medium" aria-live="polite">
        {saving ? "Saving…" : "You have unsaved changes."}
      </p>
      <Button type="button" variant="ghost" size="sm" onClick={onDiscard} disabled={saving}>
        Discard
      </Button>
      <Button type="submit" size="sm" disabled={saving}>
        {saving ? "Saving…" : saveLabel}
      </Button>
    </div>
  );
}
