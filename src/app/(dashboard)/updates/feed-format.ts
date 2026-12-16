/**
 * How the feed says when and how big: the day a post belongs to, the time on
 * it, and an attachment's size. Plain functions, so the rules can be tested
 * without drawing anything.
 */

/**
 * The day a post belongs to, as a person would say it.
 *
 * The feed is read by someone catching up, and "what landed today" is the
 * question they are asking — so the days are the structure, and the time on
 * each post is the detail.
 */
export function dayLabel(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === now.toDateString()) return "Today";
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}

/** Items in the order given, grouped into the day each was written. */
export function byDay<T extends { createdAt: string }>(
  items: readonly T[],
  now: Date = new Date()
): { day: string; items: T[] }[] {
  const days: { day: string; items: T[] }[] = [];
  for (const item of items) {
    const day = dayLabel(item.createdAt, now);
    const last = days[days.length - 1];
    if (last && last.day === day) last.items.push(item);
    else days.push({ day, items: [item] });
  }
  return days;
}

/**
 * The time on a post or a reply, short enough to sit beside a name.
 *
 * Within the last day it is how long ago, which is what a feed is read for.
 * Older than that it is the clock time, with the date in front when `dated`:
 * a post sits under a heading that already says the day, a reply does not.
 */
export function timeLabel(iso: string, now: Date = new Date(), dated = true): string {
  const date = new Date(iso);
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h`;
  const clock = date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (!dated) return clock;
  const day = date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
  return `${day}, ${clock}`;
}

/** The whole date and time, for the tooltip behind a short one. */
export function fullTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "full", timeStyle: "short" });
}

export function fileSize(bytes: number | null): string {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const IMAGE = new Set(["png", "jpg", "jpeg", "webp", "gif"]);
const SHEET = new Set(["csv", "xlsx", "xlsm", "xls"]);

/** What kind of file an attachment is, for the icon beside its name. */
export function fileKind(fileName: string): "image" | "sheet" | "document" {
  const extension = fileName.includes(".") ? fileName.split(".").pop()!.toLowerCase() : "";
  if (IMAGE.has(extension)) return "image";
  if (SHEET.has(extension)) return "sheet";
  return "document";
}
