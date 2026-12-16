"use client";

import { useState } from "react";
import { fullTime, timeLabel } from "@/lib/feed-format";
import { cn } from "@/lib/utils";

/**
 * The small pieces anything written in a thread is drawn from: the time, and
 * text that does not run on for a screen. Updates and Issues both use them.
 */

/**
 * "25m", with the whole date behind it for anyone who hovers.
 *
 * `dated` is for a reply: it can be days after what it is under, so once it
 * is older than a day it says which day. A post sits under its day's heading
 * and only needs the clock time.
 */
export function PostTime({ iso, now, dated = false }: { iso: string; now: Date; dated?: boolean }) {
  return (
    <time dateTime={iso} title={fullTime(iso)} className="text-xs text-muted-foreground">
      {timeLabel(iso, now, dated)}
    </time>
  );
}

const CLAMP = { 4: "line-clamp-4", 8: "line-clamp-8" } as const;

export function MoreToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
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
