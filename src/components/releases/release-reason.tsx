"use client";

import { useState } from "react";
import type { ReleaseChange } from "@/lib/release-change";

/** Past this, the description is clamped with a way to read the rest. */
const LONG = 320;

/**
 * Why a release was made: the ECO's title, its reason category and its
 * description.
 *
 * Shown on the Release page and on the page a shared release link opens, so
 * someone holding only the package can read why the change was made. Falls
 * back to the release's note, and renders nothing when there is neither.
 */
export function ReleaseReason({
  change,
  note,
}: {
  change: ReleaseChange | null | undefined;
  note: string | null | undefined;
}) {
  const [expanded, setExpanded] = useState(false);

  if (!change || (!change.title && !change.reasonLabel && !change.description)) {
    return note ? <div className="rounded-card bg-card p-4 text-sm shadow-soft">{note}</div> : null;
  }

  const long = (change.description?.length ?? 0) > LONG;
  return (
    <section
      aria-label="Why this change was made"
      data-testid="release-reason"
      className="space-y-1.5 rounded-card bg-card p-4 text-sm shadow-soft"
    >
      <p className="text-xs font-semibold text-muted-foreground">Why this change was made</p>
      {change.title && <p className="font-medium">{change.title}</p>}
      {change.reasonLabel && (
        <p>
          <span className="text-muted-foreground">Reason: </span>
          {change.reasonLabel}
        </p>
      )}
      {change.description && (
        <p className={`whitespace-pre-line ${long && !expanded ? "line-clamp-4" : ""}`}>
          {change.description}
        </p>
      )}
      {long && (
        <button
          type="button"
          className="text-xs font-medium text-primary hover:underline"
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? "Show less" : "Show all"}
        </button>
      )}
    </section>
  );
}
