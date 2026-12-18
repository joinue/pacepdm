"use client";

import { AlertTriangle } from "@/components/icons";
import { FormattedDate } from "@/components/ui/formatted-date";

/**
 * Above a shared file, part or BOM that has been released at a new revision
 * since this link was last opened. Whoever saved a copy that time has an older
 * one, and this page is the only place they will learn it. Says what to do,
 * not why it changed: no change order numbers, no reasons.
 */
export function RevisedNotice({ since }: { since: string }) {
  return (
    <div role="status" className="mb-6 rounded-xl bg-card p-4 shadow-soft">
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
        <div className="space-y-1 text-sm">
          <p className="font-semibold">Revised since this link was last opened</p>
          <p className="text-muted-foreground">
            A new revision has been released since <FormattedDate date={since} variant="date" />. If
            you saved or printed anything from this link before then, replace it with what is shown
            here.
          </p>
        </div>
      </div>
    </div>
  );
}
