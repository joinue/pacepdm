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
 * Where the fields cannot sit in a `<form>` (the vault's file panel holds
 * buttons that would submit it), pass `onSave` and Save calls it instead.
 *
 * A form opened by an Edit button (the ECO details) passes `keepOpen`: the
 * bar stays for as long as the form does, since Cancel is the way out of it,
 * and only its words change once there is something to lose.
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
  discardLabel = "Discard",
  keepOpen = false,
  canSave = true,
  onSave,
  className,
}: {
  dirty: boolean;
  saving: boolean;
  onDiscard: () => void;
  saveLabel?: string;
  discardLabel?: string;
  /** Show the bar with no change yet, for a form that is closed with it. */
  keepOpen?: boolean;
  /** False while the form holds something the server would refuse. */
  canSave?: boolean;
  /** Save without a form: a plain button that calls this. */
  onSave?: () => void;
  className?: string;
}) {
  // Kept on screen while saving, so the bar does not vanish under the click.
  if (!dirty && !saving && !keepOpen) return null;
  return (
    <>
      {/* On a phone the bar is pinned to the screen rather than stuck in its
          scroll area: a scroll area that does not scroll there (the ECO
          panel's) would leave it below the fold. This keeps the last field
          from ending up underneath it. */}
      <div aria-hidden className="h-24 sm:hidden" />
      <div
        role="region"
        aria-label="Unsaved changes"
        className={cn(
          "z-20 flex flex-wrap items-center justify-end gap-x-3 gap-y-1.5 rounded-lg border border-border bg-card px-4 py-3 shadow-pop animate-in fade-in slide-in-from-bottom-2",
          "max-sm:fixed max-sm:inset-x-4 max-sm:bottom-[calc(1rem+env(safe-area-inset-bottom))] sm:sticky sm:bottom-4",
          className
        )}
      >
        {/* The words keep a line of their own when the bar is narrow (the
            vault's file panel) and the buttons drop below, rather than the
            words breaking a word to a line. */}
        <p className="min-w-0 flex-1 basis-36 text-sm font-medium" aria-live="polite">
          {saving ? "Saving…" : dirty ? "Unsaved changes" : "No changes yet"}
        </p>
        <div className="flex gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onDiscard} disabled={saving}>
            {discardLabel}
          </Button>
          <Button
            type={onSave ? "button" : "submit"}
            onClick={onSave}
            size="sm"
            disabled={saving || !canSave}
          >
            {saving ? "Saving…" : saveLabel}
          </Button>
        </div>
      </div>
    </>
  );
}
