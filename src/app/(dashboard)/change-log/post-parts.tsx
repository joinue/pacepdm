"use client";

import { useState } from "react";
import { categoryLabel, postLines, readsAsList } from "@/lib/change-log";
import { cn } from "@/lib/utils";
import { fullTime, timeLabel } from "./feed-format";

/**
 * The small pieces a post and a reply are both drawn from: the category mark,
 * the time, and text that does not run on for a screen.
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

/**
 * "25m", with the whole date behind it for anyone who hovers.
 *
 * `dated` is for a reply: it can be days after the post it is under, so once
 * it is older than a day it says which day. A post sits under its day's
 * heading and only needs the clock time.
 */
export function PostTime({ iso, now, dated = false }: { iso: string; now: Date; dated?: boolean }) {
  return (
    <time dateTime={iso} title={fullTime(iso)} className="text-xs text-muted-foreground">
      {timeLabel(iso, now, dated)}
    </time>
  );
}

const CLAMP = { 4: "line-clamp-4", 8: "line-clamp-8" } as const;

function MoreToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className="cursor-pointer text-xs font-medium text-primary hover:underline"
    >
      {open ? "Show less" : "Show more"}
    </button>
  );
}

/**
 * Text that shows its first few lines and the rest on request.
 *
 * A feed is scanned; one long reply should not push the next three posts off
 * the screen. Judged from the text itself, by length and line breaks, so
 * there is nothing to measure after it has been drawn.
 */
export function ClampedText({ text, lines }: { text: string; lines: keyof typeof CLAMP }) {
  const [open, setOpen] = useState(false);
  const long = text.length > lines * 110 || text.split("\n").length > lines + 1;
  return (
    <div className="space-y-1">
      <p className={cn("text-sm wrap-anywhere whitespace-pre-wrap", long && !open && CLAMP[lines])}>
        {text}
      </p>
      {long && <MoreToggle open={open} onToggle={() => setOpen((was) => !was)} />}
    </div>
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
