"use client";

import { useState } from "react";
import { categoryLabel, postLines, readsAsList } from "@/lib/change-log";
import { cn } from "@/lib/utils";
import { ClampedText, MoreToggle } from "@/components/feed/feed-parts";

/**
 * The pieces only a post has: the category mark, and a body that reads as a
 * paragraph or a list. The time and the clamped text, which a reply uses too,
 * are in `components/feed/feed-parts`.
 */

/**
 * A dot per category rather than a filled pill.
 *
 * Five saturated badges down a feed read as five warnings; the dot says which
 * kind at a glance and leaves the words to carry the post. Five different
 * colours: two pairs used to share one, which made the dot say nothing.
 */
const CATEGORY_DOT: Record<string, string> = {
  DESIGN: "bg-info",
  LEAD_TIME: "bg-warning",
  PRICING: "bg-success",
  DOCUMENTATION: "bg-chart-1",
  GENERAL: "bg-neutral",
};

export function CategoryDot({ category }: { category: string }) {
  return (
    <span
      aria-hidden
      className={cn("size-2 shrink-0 rounded-full", CATEGORY_DOT[category] ?? "bg-neutral")}
    />
  );
}

export function CategoryMark({ category }: { category: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
      <CategoryDot category={category} />
      {categoryLabel(category)}
    </span>
  );
}

/** How many of a list's reasons show before the rest wait behind "Show more". */
const LIST_PREVIEW = 8;

/** A post's words: a paragraph as it was written, a list as a list. */
export function PostBody({ body }: { body: string }) {
  const [open, setOpen] = useState(false);
  const lines = postLines(body);
  if (!readsAsList(body)) return <ClampedText text={lines[0] ?? body} lines={8} />;

  // One more than the preview is shown whole: "Show more" for a single line
  // takes the room the line would have.
  const long = lines.length > LIST_PREVIEW + 1;
  const shown = long && !open ? lines.slice(0, LIST_PREVIEW) : lines;
  return (
    <div className="space-y-1">
      <ul className="list-disc space-y-1 pl-5 text-sm wrap-anywhere">
        {shown.map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ul>
      {long && <MoreToggle open={open} onToggle={() => setOpen((was) => !was)} />}
    </div>
  );
}
